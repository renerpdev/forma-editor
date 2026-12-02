import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const migrations = new URL('../migrations/', import.meta.url);
const app = 'https://forma.example.test', production = 'https://published.example.test', staging = 'https://staging.vercel.app';
const mailUrl = 'https://api.resend.com/emails';
const turnstileUrl = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const recaptchaUrl = 'https://www.google.com/recaptcha/api/siteverify';
const user = id => ({ id, name: id, email: id + '@example.test', emailVerified: true });

function binding(sql) {
  return {
    prepare(query) {
      const statement = sql.prepare(query);
      function bound(values = []) {
        const args = /\?[1-9]/.test(query)
          ? [Object.fromEntries(values.map((value, i) => [i + 1, value]))] : values;
        return {
          bind: (...values) => bound(values),
          first(column) {
            const row = statement.get(...args);
            return column ? row?.[column] ?? null : row ?? null;
          },
          all: () => ({ results: statement.all(...args) }),
          run: () => ({ meta: { changes: statement.run(...args).changes } }),
          batch: () => ({ results: statement.all(...args), meta: {changes: sql.prepare('SELECT changes() AS n').get().n} }),
        };
      }
      return bound();
    },
    async batch(items) {
      sql.exec('BEGIN');
      try {
        const result = items.map(item => item.batch());
        sql.exec('COMMIT');
        return result;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

async function runtime() {
  const { outputFiles } = await build({ stdin: { resolveDir: root, contents:
    "export * from './cloud/siteForms'; export * from './cloud/siteIntegrations';" },
    bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external' });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

function submission(changes = {}) {
  return { requestId: randomUUID(), formName: 'Contacto', pagePath: '/contacto/',
    fields: { nombre: 'Ana', mensaje: '<b>Texto</b>\nOtra línea', intereses: ['Web', 'Diseño'] }, ...changes };
}

async function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('PRAGMA foreign_keys=ON');
  for (const file of (await readdir(migrations)).filter(n => n.endsWith('.sql')).sort())
    sql.exec('BEGIN;\n' + await readFile(new URL(file, migrations), 'utf8') + '\nCOMMIT;');
  assert.equal(sql.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table' AND name='form_submissions'").get().n,1);
  const handlers = await runtime();
  const env = { DB: binding(sql), APP_ORIGIN: app, BETTER_AUTH_SECRET: randomUUID(), SITE_INTEGRATIONS_KEY: randomBytes(32).toString('base64'),
    RESEND_API_KEY: 'fixture-resend-account-key', MAIL_FROM: 'account@example.test' };
  for (const id of ['owner', 'manager', 'designer', 'reviewer', 'other'])
    sql.prepare('INSERT INTO user VALUES(?,?,?,1,NULL,1,1)').run(id,id,id + '@example.test');
  sql.exec(`INSERT INTO workspaces(id,owner,name,created) VALUES('studio','owner','Studio',1),('other','other','Other',1);
    INSERT INTO workspace_members VALUES('studio','manager','site-manager'),('studio','designer','designer'),('studio','reviewer','reviewer');
    INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('site','studio','Site',1,1),('another','other','Another',1,1);
    UPDATE managed_hosting SET state='ready',team_id='team_1',account_id='team_1',project_id='prj_test' WHERE site_id='site';`);
  function publish(environment, origin, version = randomUUID()) {
    const hostname = new URL(origin).hostname;
    sql.prepare(`INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated,host,remote_id)
      VALUES(?,'site','owner',?,'prj_test',1,'ready',1,1,?,?)`).run(version, environment, hostname, 'dpl_' + version);
    sql.prepare(`INSERT INTO live_releases VALUES('site',?,?,?)
      ON CONFLICT(site_id,env,domain) DO UPDATE SET release_id=excluded.release_id`).run(environment, version, hostname);
  }
  publish('production', production);
  publish('preview', staging);
  const background = [], calls = [];
  let remote = () => { throw Error('Unexpected provider call'); };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const request = new Request(url, init);
    const bodyText = await request.text();
    const call = { url: request.url, headers: request.headers, body: bodyText };
    calls.push(call);
    return remote(call);
  });
  const context = { waitUntil(promise) { background.push(promise); } };
  const drain = () => Promise.all(background.splice(0));
  async function send(data, overrides = {}) {
    const { method = 'POST', origin = production, site = 'site', headers, raw, receiver = app } = overrides;
    const request = new Request(receiver + '/api/public/forms/' + site,
      { method, headers: { ...(origin && { Origin: origin }), 'Content-Type': 'application/json',
        'CF-Connecting-IP': '192.0.2.5', ...headers },
        body: method === 'POST' ? raw ?? JSON.stringify(data) : undefined });
    return handlers.publicSiteFormRoute(request,env,site,context);
  }
  async function configure(kind, config, id = 'site', actor = 'owner') {
    const revision = sql.prepare('SELECT revision FROM site_integrations WHERE site_id=?').get(id)?.revision ?? 0;
    const isForms = kind === 'forms';
    const request = new Request(app + '/', {method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(isForms ? {revision,forms:config} : {revision,config})});
    const response = isForms ? await handlers.formSettingsRoute(request,env,user(actor),id)
      : await handlers.integrationSettingsRoute(request,env,user(actor),id,kind);
    assert.equal(response.status,200);
  }
  const settings = (changes = {}) => ({ enabled:true,captcha:'none',delivery:'inbox',recipient:'',...changes });
  async function notify() {
    await configure('resend',{sender:'forms@example.test',secret:'re_fixture_site_key'});
    await configure('forms',settings({delivery:'resend',recipient:'inbox@example.test'}));
  }
  const list = async (actor = 'owner', query = '', site = 'site') => (await handlers.siteFormSubmissionsRoute(
    new Request(app + '/api/sites/' + site + '/forms/submissions' + query),env,user(actor),site)).json();
  const retry = async () => {
    sql.exec("UPDATE form_submissions SET due_at=0 WHERE delivery_status='pending'");
    await handlers.processFormDeliveries(env);
  };
  return {sql,env,send,drain,calls,configure,settings,notify,publish,list,retry,
    publicConfig: () => handlers.publicIntegrationConfig(env,'site'),
    process: () => handlers.processFormDeliveries(env), provider(fn) { remote = fn; }};
}

test('the public endpoint only accepts credential-free requests from a current published alias', async t => {
  const f = await fixture(t);
  const data = submission();
  assert.equal((await f.send(data)).status,403);
  await f.configure('forms',f.settings());
  for (const origin of [null,'null',app,'http://published.example.test',production + ':8443',production + '/path','https://other.example.test']) {
    const response = await f.send(data,{origin});
    assert.equal(response.status,403);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'),null);
  }
  assert.equal((await f.send(data,{site:'another'})).status,403);
  for (const headers of [{Cookie:'session=unused'},{Authorization:'Bearer unused'}])
    assert.equal((await f.send(data,{headers})).status,403);
  const preflight = await f.send(null,{method:'OPTIONS',origin:staging,headers:{
    'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type'}});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),staging);
  assert.equal(preflight.headers.get('Access-Control-Allow-Credentials'),null);
  assert.match(preflight.headers.get('Vary'),/Origin/i);
  assert.equal((await f.send(null,{method:'OPTIONS',headers:{
    'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization'}})).status,403);
  for (const origin of [production,staging]) {
    const response = await f.send(submission(),{origin});
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{ok:true});
    assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin);
    assert.equal(response.headers.get('Access-Control-Allow-Credentials'),null);
  }
  f.sql.prepare('UPDATE sites SET archived_at=1 WHERE id=?').run('site');
  assert.equal((await f.send(submission())).status,200);
  f.sql.prepare("DELETE FROM live_releases WHERE env='production'").run();
  assert.equal((await f.send(submission())).status,403);
  assert.equal((await f.send(submission(),{origin:staging})).status,200);
  f.sql.prepare("UPDATE managed_hosting SET project_id='prj_other' WHERE site_id='site'").run();
  assert.equal((await f.send(submission(),{origin:staging})).status,403);
  assert.deepEqual(f.calls,[]);
});

test('an explicitly configured public receiver still requires a real published caller', async t => {
  const f = await fixture(t), receiver = 'https://forms.example.test';
  await f.configure('forms',f.settings());
  assert.equal((await f.send(submission(),{receiver})).status,403);
  for (const invalid of ['http://forms.example.test',receiver + '/path','https://user@forms.example.test','invalid']) {
    f.env.FORMS_PUBLIC_ORIGIN = invalid;
    assert.equal((await f.send(submission(),{receiver})).status,403);
  }
  f.env.FORMS_PUBLIC_ORIGIN = receiver;
  assert.equal((await f.send(submission(),{receiver})).status,200);
  assert.equal((await f.send(submission())).status,200);
  assert.equal((await f.send(submission(),{receiver,origin:'https://unknown.example.test'})).status,403);
});

test('conflicting site claims and hosting scopes cannot authorize an origin', async t => {
  const f = await fixture(t);
  await f.configure('forms',f.settings());
  f.sql.exec(`UPDATE managed_hosting SET state='ready',team_id='team_2',account_id='team_2',project_id='prj_other' WHERE site_id='another';
    INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated,host,remote_id)
      VALUES('other-release','another','other','production','prj_other',1,'ready',1,1,'published.example.test','dpl_other');
    INSERT INTO live_releases VALUES('another','production','other-release','published.example.test');`);
  assert.equal((await f.send(submission())).status,403);
  assert.equal((await f.send(submission(),{origin:staging})).status,200);
  f.sql.exec("UPDATE managed_hosting SET account_id='unrelated' WHERE site_id='site'");
  assert.equal((await f.send(submission(),{origin:staging})).status,403);
});

test('receipts are idempotent and only site managers can page through the stored fields', async t => {
  const f = await fixture(t);
  await f.configure('forms',f.settings());
  const first = submission();
  const parallel = await Promise.all([f.send(first),f.send(first)]);
  for (const response of parallel) assert.deepEqual(await response.json(),{ok:true});
  assert.equal((await f.send({...first,fields:{...first.fields,nombre:'Changed'}})).status,409);
  assert.equal((await f.send({...first,fields:Object.fromEntries(Object.entries(first.fields).reverse())})).status,200);
  await f.send(submission({formName:'Otro'}));
  f.sql.exec('UPDATE form_submissions SET created_at=1000');
  const one = await f.list('manager','?limit=1');
  const two = await f.list('owner','?limit=1&cursor=' + encodeURIComponent(one.nextCursor));
  assert.equal(two.nextCursor,null);
  const rows = [...one.submissions,...two.submissions];
  assert.equal(new Set(rows.map(r => r.id)).size,2);
  assert.deepEqual(rows.map(r => r.formName).sort(),['Contacto','Otro']);
  assert.deepEqual(rows[0].fields,first.fields);
  assert.equal(rows[0].deliveryStatus,'stored');
  assert.deepEqual(Object.keys(rows[0]).sort(),['createdAt','deliveryStatus','fields','formName','id','pagePath','sourceHost']);
  for (const actor of ['reviewer','designer','other'])
    await assert.rejects(f.list(actor),e => e.status === (actor === 'other' ? 404 : 403));
  await assert.rejects(f.list('manager','?cursor=bad'),e => e.status === 400);
  await assert.rejects(f.list('manager','?limit=150'),e => e.status === 400);
  assert.deepEqual((await f.list('other','','another')).submissions,[]);
  f.sql.exec("DELETE FROM workspace_members WHERE user_id='manager'");
  await assert.rejects(f.list('manager'),e => e.status === 404);
});

test('invalid, oversized and rate-limited requests are rejected before contacting a provider', async t => {
  const f = await fixture(t);
  await f.configure('forms',f.settings());
  for (const [i, values] of [
    {requestId:'invalid'}, {fields:{}}, {fields:{x:{nested:true}}}, {fields:{x:'a'.repeat(5000)}},
    {fields:{'cf-turnstile-response':'private-token'}}, {fields:{colors:Array(30).fill('a')}},
    {formName:'Contact\r\nBcc: external'}, {pagePath:'//other.test/'},
    {fields:Object.fromEntries(Array.from({length:70},(_,i) => [String(i),'x']))},
  ].entries()) {
    const response = await f.send(submission(values),{headers:{'CF-Connecting-IP':'192.0.2.' + (i+50)}});
    assert.equal(response.status,400);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'),production);
  }
  assert.equal((await f.send(null,{raw:'x'.repeat(70000)})).status,413);
  assert.equal((await f.send(null,{raw:'broken'})).status,400);
  assert.equal((await f.send(submission(),{headers:{'Content-Type':'text/plain'}})).status,415);
  const many = await Promise.all(Array.from({length:24},(_,i) => f.send(submission(),{
    headers:{'CF-Connecting-IP':'192.0.2.200','X-Forwarded-For':'198.51.100.' + i}})));
  assert.ok(many.some(r => r.status === 200));
  assert.ok(many.some(r => r.status === 429 && Number(r.headers.get('Retry-After')) > 0));
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM form_submissions').get().n,many.filter(r => r.status === 200).length);
  assert.deepEqual(f.calls,[]);
});

test('JSON media types are case-insensitive and rate limits also cover distributed clients', async t => {
  const f = await fixture(t);
  await f.configure('forms',f.settings());
  const response = await f.send(submission(),{headers:{'Content-Type':'Application/JSON; charset=utf-8'}});
  assert.equal(response.status,200);
  const siteLimit = await Promise.all(Array.from({length:126},(_,i) => f.send(submission(),{
    headers:{'CF-Connecting-IP':'198.51.100.' + i},
  })));
  assert.equal(siteLimit.filter(r => r.status === 200).length,119);
  assert.equal(siteLimit.filter(r => r.status === 429).length,7);
});

test('CAPTCHA follows current site settings, validates proof for the submitting domain and fails closed', async t => {
  const f = await fixture(t);
  for (const provider of ['turnstile','recaptcha']) {
    await f.configure(provider,{siteKey:'public-' + provider,secret:'private-' + provider});
    await f.configure('forms',f.settings({captcha:provider}));
    const data = submission({captchaToken:'a-' + provider,provider:'none'});
    const lastCount = f.calls.length;
    assert.equal((await f.send({...data,captchaToken:undefined})).status,422);
    assert.equal(f.calls.length,lastCount);
    const success = {success:true,hostname:'published.example.test',...(provider==='turnstile' && {action:'forma_submit'})};
    for (const reply of [{success:false},{...success,hostname:'staging.vercel.app'},
      ...(provider==='turnstile' ? [{...success,action:'other'}] : [])]) {
      f.provider(() => Response.json(reply));
      assert.equal((await f.send(data)).status,422);
    }
    f.provider(() => new Response('upstream unavailable',{status:503}));
    assert.equal((await f.send(data)).status,503);
    f.provider(() => Response.json(success));
    const accepted = await f.send(data);
    assert.equal(accepted.status,200);
    assert.deepEqual(await accepted.json(),{ok:true});
    const call = f.calls.at(-1);
    assert.equal(call.url,provider==='turnstile' ? turnstileUrl : recaptchaUrl);
    assert.equal(new URLSearchParams(call.body).get('secret'),'private-' + provider);
    const count = f.calls.length;
    assert.equal((await f.send(data)).status,200);
    assert.equal(f.calls.length,count);
    assert.equal((await f.send({...data,requestId:randomUUID()},{headers:{'CF-Connecting-IP':'192.0.2.10'}})).status,422);
    assert.equal((await f.list()).submissions.length,provider==='turnstile'?1:2);
    f.sql.exec('DELETE FROM private_auth');
  }
  f.provider(async () => {
    await f.configure('forms',f.settings({enabled:false}));
    return Response.json({success:true,hostname:'published.example.test'});
  });
  assert.ok((await f.send(submission({captchaToken:'rotating'}))).status>=400);
  assert.equal((await f.list()).submissions.length,2);
});

test('Resend retries the same persisted plain-text message after a replacement release without duplicating it', async t => {
  const f = await fixture(t);
  await f.notify();
  const data = submission({to:'visitor@example.test',from:'spoof@example.test'});
  f.provider(() => { throw Error('Lost provider acknowledgement'); });
  assert.equal((await f.send(data)).status,200);
  await f.drain();
  assert.equal((await f.list()).submissions[0].deliveryStatus,'pending');
  assert.equal(f.calls.length,1);
  const first = f.calls[0], message=JSON.parse(first.body);
  assert.equal(first.url,mailUrl);
  assert.equal(first.headers.get('Authorization'),'Bearer re_fixture_site_key');
  assert.equal(message.from,'forms@example.test');
  assert.deepEqual(message.to,['inbox@example.test']);
  assert.equal(message.html,undefined);
  assert.match(message.text,/<b>Texto<\/b>/);
  const key = first.headers.get('Idempotency-Key');
  assert.ok(key);
  f.publish('production',production);
  f.provider(() => Response.json({id:randomUUID()}));
  await Promise.all([f.retry(),f.process()]);
  await f.send(data);
  await f.drain();
  assert.equal((await f.list()).submissions[0].deliveryStatus,'sent');
  assert.equal(f.calls.length,2);
  assert.equal(f.calls[1].headers.get('Idempotency-Key'),key);
  assert.equal(f.calls[1].body,first.body);
});

test('queued private submissions are never sent after delivery authorization is withdrawn', async t => {
  const changes = {
    disable: async f => {
      await f.configure('forms',f.settings({enabled:false,delivery:'resend',recipient:'inbox@example.test'}));
      await f.configure('forms',f.settings({delivery:'resend',recipient:'inbox@example.test'}));
    },
    recipient: f => f.configure('forms',f.settings({delivery:'resend',recipient:'new@example.test'})),
    credential: f => f.configure('resend',{sender:'forms@example.test',secret:'re_rotated_site_key'}),
    withdrawal: f => {
      f.sql.exec("DELETE FROM live_releases WHERE env='production'");
      f.publish('production',production);
    },
    hostingAccount: f => f.sql.exec("UPDATE managed_hosting SET account_id='other' WHERE site_id='site'"),
    closing: f => f.sql.exec("INSERT INTO deleted_sites(site_id,actor,deleted) VALUES('site','owner',1)"),
  };
  for (const [name,change] of Object.entries(changes)) await t.test(name,async t => {
    const f=await fixture(t);
    await f.notify();
    f.provider(() => new Response(null,{status:429}));
    await f.send(submission());
    await f.drain();
    assert.equal(f.calls.length,1);
    await change(f);
    f.provider(() => Response.json({id:randomUUID()}));
    await f.retry();
    assert.equal(f.calls.length,1);
    assert.equal(f.sql.prepare('SELECT delivery_status FROM form_submissions').get().delivery_status,'failed');
  });
});

test('mail rejects permanent provider errors and stops ambiguous retries before its idempotency key expires',async t => {
  const f=await fixture(t);
  await f.notify();
  f.provider(() => new Response(null,{status:401}));
  await f.send(submission());
  await f.drain();
  assert.equal((await f.list()).submissions[0].deliveryStatus,'failed');
  f.provider(() => new Response(null,{status:503}));
  await f.send(submission());
  await f.drain();
  f.sql.exec("UPDATE form_submissions SET first_attempt_at=1 WHERE delivery_status='pending'");
  await f.retry();
  assert.equal(f.calls.length,2);
  assert.ok((await f.list()).submissions.every(row=>row.deliveryStatus==='failed'));
});

test('site notification settings produce an immutable plain-text message for every configured recipient', async t => {
  const f = await fixture(t);
  await f.notify();
  const options = {
    senderName: 'Equipo del estudio',
    subject: '{{siteName}} / {{formName}}',
    replyTo: '{{email}}',
    body: 'Respuesta de {{siteName}} · {{formName}}\r\n\r\n{{formData}}\r\n\r\n{{formDashboardUrl}}',
  };
  const settings = f.settings({
    delivery: 'resend', recipient: ' one@example.test,two@example.test ', notifications: options,
  });
  for (const [actor, status] of [['designer', 403], ['reviewer', 403], ['other', 404]])
    await assert.rejects(f.configure('forms', settings, 'site', actor), error => error.status === status);
  await f.configure('forms', settings, 'site', 'manager');
  assert.deepEqual(await f.publicConfig(), {forms: {captcha: 'none'}});
  const storedSettings = () => JSON.parse(f.sql.prepare("SELECT forms FROM site_integrations WHERE site_id='site'").get().forms);
  assert.equal(storedSettings().recipient, 'one@example.test, two@example.test');
  assert.equal(storedSettings().notifications.body.includes('\r'), false);
  const { notifications, ...legacySettings } = settings;
  await f.configure('forms', legacySettings);
  assert.equal(storedSettings().notifications.subject, notifications.subject);

  const data = submission({formName: 'Pedido', fields: {
    email: 'visitor@example.test', mensaje: '<b>{{formDashboardUrl}}</b>', opciones: ['A', 'B'],
  }});
  f.provider(() => new Response(null, {status: 429}));
  assert.equal((await f.send(data)).status, 200);
  await f.drain();
  assert.equal((await f.list()).submissions[0].deliveryStatus, 'pending');
  const first = f.calls[0];
  assert.deepEqual(JSON.parse(first.body), {
    from: 'Equipo del estudio <forms@example.test>',
    to: ['one@example.test', 'two@example.test'],
    subject: 'Site / Pedido',
    reply_to: 'visitor@example.test',
    text: 'Respuesta de Site · Pedido\n\nemail: visitor@example.test\nmensaje: <b>{{formDashboardUrl}}</b>\nopciones: A, B\n\n' +
      app + '/#/sitios/site/ajustes/formularios',
  });
  await f.configure('forms', {...settings, notifications: {
    senderName: 'Otro equipo', subject: 'Otro asunto', body: 'Otro cuerpo', replyTo: 'staff@example.test',
  }});
  f.sql.prepare('UPDATE sites SET name=? WHERE id=?').run('Renamed', 'site');
  f.provider(() => Response.json({id: 'receipt'}));
  await f.retry();
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].body, first.body);
  assert.equal(f.calls[1].headers.get('Idempotency-Key'), first.headers.get('Idempotency-Key'));
  assert.equal((await f.list()).submissions[0].deliveryStatus, 'sent');
  await f.configure('forms', {...settings, notifications: {}});
  assert.deepEqual(storedSettings().notifications, {});
});

test('invalid visitor reply fields omit Reply-To and literal settings select one fixed mailbox', async t => {
  const f = await fixture(t);
  await f.notify();
  const settings = f.settings({delivery: 'resend', recipient: 'inbox@example.test'});
  await f.configure('forms', {...settings, notifications: {replyTo: '{{address}}'}});
  f.provider(() => Response.json({id: 'receipt'}));
  for (const address of [undefined, ['one@example.test'], 'invalid', 'one@example.test,two@example.test', 'one@example.test\r\nBcc: two@example.test']) {
    assert.equal((await f.send(submission({fields: {name: 'Ana', address}}))).status, 200);
    await f.drain();
    const mail = JSON.parse(f.calls.at(-1).body);
    assert.equal(mail.reply_to, undefined);
    assert.deepEqual(mail.to, ['inbox@example.test']);
  }
  await f.configure('forms', {...settings, notifications: {replyTo: 'support@example.test'}});
  assert.equal((await f.send(submission({fields: {reply_to: 'other@example.test'}}))).status, 200);
  await f.drain();
  assert.equal(JSON.parse(f.calls.at(-1).body).reply_to, 'support@example.test');
});

test('invalid notification addresses, header values and unsupported variables cannot overwrite settings', async t => {
  const f = await fixture(t);
  await f.notify();
  const settings = f.settings({delivery: 'resend', recipient: 'inbox@example.test'});
  for (const recipient of ['a@example.test,bad', 'a@example.test,', 'a@example.test\n', '{{email}}',
    Array.from({length: 51}, (_, i) => 'person' + i + '@example.test').join(',')])
    await assert.rejects(f.configure('forms', {...settings, recipient}), error => error.status === 400);
  for (const notifications of [
    {senderName: 'Forma\r\nBcc: other@example.test'}, {senderName: 'Alias <external@example.test>'},
    {subject: '{{formData}}'}, {subject: 'Hello\nBcc'}, {body: '{{secrets}}'},
    {replyTo: 'one@example.test,two@example.test'}, {replyTo: 'prefix {{email}}'}, {replyTo: '{{person.email}}'},
    {replyTo: '{{constructor}}'}, {replyTo: '{{email}}\r\n'}, {cc: 'other@example.test'}, null,
  ]) await assert.rejects(f.configure('forms', {...settings, notifications}), error => error.status === 400);
});

test('an unavailable mail encryption key leaves a durable submission and can retry the original message', async t => {
  const f = await fixture(t);
  await f.notify();
  const key = f.env.SITE_INTEGRATIONS_KEY;
  delete f.env.SITE_INTEGRATIONS_KEY;
  assert.deepEqual(await f.publicConfig(), {forms: {captcha: 'none'}});
  const data = submission();
  assert.equal((await f.send(data)).status, 200);
  await f.drain();
  assert.equal(f.calls.length, 0);
  const [row] = (await f.list()).submissions;
  assert.deepEqual(row.fields, data.fields);
  assert.equal(row.deliveryStatus, 'pending');
  f.env.SITE_INTEGRATIONS_KEY = key;
  f.provider(() => Response.json({id: 'receipt'}));
  await f.retry();
  assert.equal(f.calls.length, 1);
  assert.equal((await f.list()).submissions[0].deliveryStatus, 'sent');
});

test('missing or malformed mail settings retain the accepted submission without sending to another address', async t => {
  const changes = {
    absentSender: "apps=json_remove(apps,'$.resend')",
    brokenSender: "apps=json_set(apps,'$.resend.sender','unusable')",
    brokenRecipient: "forms=json_set(forms,'$.recipient','unusable')",
    brokenNotification: "forms=json_set(forms,'$.notifications.subject',42)",
    absentCredential: "secrets=json_remove(secrets,'$.resend')",
  };
  for (const [name, change] of Object.entries(changes)) await t.test(name, async t => {
    const f = await fixture(t);
    await f.notify();
    f.sql.exec("UPDATE site_integrations SET " + change + " WHERE site_id='site'");
    const data = submission();
    assert.equal((await f.send(data)).status, 200);
    await f.drain();
    assert.equal(f.calls.length, 0);
    const [row] = (await f.list()).submissions;
    assert.deepEqual(row.fields, data.fields);
    assert.equal(row.deliveryStatus, 'failed');
  });
});

test('corrupt mail cannot disable CAPTCHA checks or discard submissions with a valid proof', async t => {
  const f = await fixture(t);
  await f.notify();
  await f.configure('turnstile', {siteKey: 'public-test', secret: 'private-test'});
  await f.configure('forms', f.settings({delivery: 'resend', recipient: 'inbox@example.test', captcha: 'turnstile'}));
  f.sql.exec("UPDATE site_integrations SET secrets=json_set(secrets,'$.resend','unreadable') WHERE site_id='site'");
  assert.equal((await f.send(submission())).status, 422);
  f.provider(() => Response.json({success: true, hostname: 'published.example.test', action: 'forma_submit'}));
  assert.equal((await f.send(submission({captchaToken: 'proof-one'}))).status, 200);
  await f.drain();
  f.sql.exec("UPDATE site_integrations SET secrets=json_set(secrets,'$.turnstile','unreadable') WHERE site_id='site'");
  assert.equal((await f.send(submission({captchaToken: 'proof-two'}))).status, 503);
  assert.deepEqual(f.calls.map(call => call.url), [turnstileUrl]);
  assert.equal((await f.list()).submissions.length, 1);
});

test('previously queued plain messages keep their original sender, content and recipient after personalization', async t => {
  const f = await fixture(t);
  await f.notify();
  f.provider(() => new Response(null, {status: 429}));
  await f.send(submission());
  await f.drain();
  const legacy = JSON.stringify({from: 'forms@example.test', to: ['inbox@example.test'],
    subject: 'Nuevo envío de Contacto', text: 'Contacto\n' + production + '/contacto/\n\nnombre: Ana'});
  f.sql.prepare('UPDATE form_submissions SET delivery_payload=?').run(legacy);
  await f.configure('forms', f.settings({delivery: 'resend', recipient: 'inbox@example.test',
    notifications: {senderName: 'Estudio, "Norte"', replyTo: 'support@example.test'}}));
  f.provider(() => Response.json({id: 'receipt'}));
  await f.retry();
  assert.equal(f.calls.at(-1).body, legacy);

  await f.send(submission());
  await f.drain();
  assert.equal(JSON.parse(f.calls.at(-1).body).from, '"Estudio, \\"Norte\\"" <forms@example.test>');
  assert.ok((await f.list()).submissions.every(row => row.deliveryStatus === 'sent'));
});

test('dropping one recipient revokes the entire queued notification even if the list is restored', async t => {
  const f = await fixture(t);
  await f.notify();
  const two = f.settings({delivery: 'resend', recipient: 'one@example.test, two@example.test'});
  await f.configure('forms', two);
  f.provider(() => new Response(null, {status: 429}));
  await f.send(submission());
  await f.drain();
  assert.equal(f.calls.length, 1);
  await f.configure('forms', {...two, recipient: 'one@example.test'});
  await f.configure('forms', two);
  await f.retry();
  assert.equal(f.calls.length, 1);
  assert.equal((await f.list()).submissions[0].deliveryStatus, 'failed');
});

test('oversized expanded mail leaves all original fields available in the inbox', async t => {
  const f = await fixture(t);
  await f.notify();
  await f.configure('forms', f.settings({delivery: 'resend', recipient: 'inbox@example.test',
    notifications: {body: '{{formData}}'.repeat(600)}}));
  const data = submission({fields: {message: 'a'.repeat(4096)}});
  assert.equal((await f.send(data)).status, 200);
  await f.drain();
  assert.equal(f.calls.length, 0);
  const [row] = (await f.list()).submissions;
  assert.deepEqual(row.fields, data.fields);
  assert.equal(row.deliveryStatus, 'failed');
});
