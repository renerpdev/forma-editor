import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const migrations = new URL('../migrations/', import.meta.url);
const emptyForms = { enabled: false, captcha: 'none', delivery: 'inbox', recipient: '' };
const status = value => error => error.status === value;
const actor = id => ({ id, name: id, email: id + '@example.test', emailVerified: true });
const mapsKey = 'AIza' + 'x'.repeat(35);
const tagConfig = { tags: [{ name: 'Analytics', id: 'G-TEST123' }] };
const pixelConfig = { pixelId: '123456789012345', waitForConsent: true };
const captcha = { siteKey: 'fixture_public_key', secret: 'fixture_private_token' };
const resend = { sender: 'sender@example.test', secret: 're_fixture_private_token' };

let service;
async function handlersForTest() {
  if (!service) {
    const result = await build({
      stdin: { resolveDir: fileURLToPath(new URL('../', import.meta.url)),
        contents: "export * from './cloud/siteIntegrations'; export {releaseRoute} from './cloud/releases';" },
      bundle: true, write: false, platform: 'node', packages: 'external', format: 'cjs',
    });
    const module = { exports: {} };
    new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
    service = module.exports;
  }
  return service;
}

async function database(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('PRAGMA foreign_keys=ON');
  for (const name of (await readdir(migrations)).filter(name => /^\d{4}_.+\.sql$/.test(name) && name < '0022').sort()) {
    sql.exec('BEGIN;\n' + await readFile(new URL(name, migrations), 'utf8') + '\nCOMMIT;');
  }
  for (const id of ['owner', 'manager', 'designer', 'stranger'])
    sql.prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,1,1,1)').run(id,id,id + '@example.test');
  sql.exec(`INSERT INTO workspaces(id,owner,name,created) VALUES('ws','owner','Studio',1);
    INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('site','ws','First',1,1),('sibling','ws','Second',1,1);
    INSERT INTO members VALUES('site','manager','site-manager'),('site','designer','designer');`);
  return sql;
}

async function fixture(t) {
  const sql = await database(t), handlers = await handlersForTest();
  const env = { DB: { prepare(query) {
    const statement = sql.prepare(query);
    return { bind(...args) {
      const params = /\?[1-9]/.test(query) ? [Object.fromEntries(args.map((value, i) => [i + 1, value]))] : args;
      return {
        first: column => { const row = statement.get(...params); return column ? row?.[column] ?? null : row ?? null; },
        all: () => ({ results: statement.all(...params) }),
        run: () => ({ meta: { changes: statement.run(...params).changes } }),
      };
    } };
  }, async batch(statements) {
    sql.exec('BEGIN');
    try {
      const results = statements.map(statement => statement.all());
      sql.exec('COMMIT');
      return results;
    } catch (error) {
      sql.exec('ROLLBACK');
      throw error;
    }
  } } };
  const route = async (method = 'GET', provider, data, user = 'owner', site = 'site') => {
    const request = new Request('https://editor.example.test/api/sites/' + site + '/integrations', {
      method, headers: { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data),
    });
    const response = provider === 'forms'
      ? await handlers.formSettingsRoute(request, env, actor(user), site)
      : await handlers.integrationSettingsRoute(request, env, actor(user), site, provider);
    return response.json();
  };
  return { sql, env, route, handlers,
    put: (provider, revision, config, user, site) => route('PUT',provider,{ revision, config }, user, site),
    forms: (revision, forms, site) => route('PUT','forms',{ revision, forms }, 'owner', site),
    remove: (provider, revision) => route('DELETE',provider,{ revision }),
    projection: (site = 'site') => handlers.publicIntegrationConfig(env,site),
    runtime: (site = 'site') => handlers.readFormIntegrationRuntime(env,site),
  };
}

test('site integration storage has an independent revision and follows the site lifetime', async t => {
  const sql = await database(t);
  assert(sql.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='site_integrations'").get(),
    'per-site integration storage is missing');
  assert(sql.prepare('PRAGMA foreign_key_list(site_integrations)').all().some(key => key.table === 'sites' && key.on_delete === 'CASCADE'));
  assert.equal(sql.prepare('SELECT count(*) AS n FROM site_integrations').get().n, 0);
});

test('existing sites opt in to forms, and only site settings managers can inspect or change integrations', async t => {
  const { route, put, forms, projection, runtime, sql } = await fixture(t);
  const initial = { revision: 0, apps: {}, forms: emptyForms };
  assert.deepEqual(await route(), initial);
  assert.deepEqual(await route('GET', undefined, undefined, 'manager'), initial);
  assert.deepEqual(await projection(), {});
  assert.deepEqual(await runtime(), { revision: 0, forms: emptyForms });
  for (const [user, code] of [['designer',403],['stranger',404]]) {
    await assert.rejects(route('GET',undefined,undefined,user),status(code));
    await assert.rejects(put('googleTag',0,tagConfig,user),status(code));
    await assert.rejects(route('PUT','forms',{ revision:0, forms:emptyForms },user),status(code));
  }
  await assert.rejects(put('googleTag',0,tagConfig,'manager','sibling'),status(404));
  await assert.rejects(projection('missing'),status(404));
  assert.equal((await put('googleTag',0,tagConfig,'manager')).revision,1);
  await forms(1,{ ...emptyForms, enabled:true });
  sql.exec("UPDATE sites SET archived_at=1 WHERE id='site'");
  assert.deepEqual(await projection(),{ googleTagIds:['G-TEST123'], forms:{ captcha:'none' } });
  sql.exec("INSERT INTO deleted_sites VALUES('site',1,'owner')");
  assert.equal(sql.prepare("SELECT count(*) AS n FROM site_integrations WHERE site_id='site'").get().n,0);
  await assert.rejects(route(),status(404));
  await assert.rejects(runtime(),status(404));
  await assert.rejects(projection(),status(404));
});

test('parallel editors cannot overwrite the same initial or later revision, or write after losing their role', async t => {
  const { env, sql, route, put, forms } = await fixture(t);
  for (const revision of [0,1]) {
    const results = await Promise.allSettled([put('googleTag',revision,tagConfig), put('metaPixel',revision,pixelConfig)]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length,1);
    assert.deepEqual(results.filter(result => result.status === 'rejected').map(result => result.reason.status),[409]);
  }
  await assert.rejects(forms(0,emptyForms),status(409));
  assert.deepEqual(await route('GET',undefined,undefined,'owner','sibling'),{revision:0,apps:{},forms:emptyForms});
  env.SITE_INTEGRATIONS_KEY = randomBytes(32).toString('base64');
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = query => {
    if (/INSERT\s+INTO\s+site_integrations/i.test(query)) {
      sql.exec("UPDATE members SET role='reviewer' WHERE site_id='site' AND user_id='manager'");
      env.DB.prepare = prepare;
    }
    return prepare(query);
  };
  await assert.rejects(put('googleMaps',2,{apiKey:mapsKey},'manager'),status(403));
  assert.equal((await route()).revision,2);
});

test('rejects invalid public IDs, duplicate destinations and unexpected fields before persisting', async t => {
  const { put, route, forms } = await fixture(t);
  for (const [provider, config] of [
    ['googleTag',{tags:[]}], ['googleTag',{tags:[{name:'Missing',id:'G-'}]}],
    ['googleTag',{tags:[{name:'Ads',id:'AW-letters'}]}], ['googleTag',{tags:[{name:'x'.repeat(81),id:'G-TEST'}]}],
    ['googleTag',{tags:[{name:'a',id:'G-TEST'},{name:'b',id:'g-test'}]}],
    ['googleMaps',{apiKey:'re_private'}], ['googleMaps',{apiKey:mapsKey,secret:'private'}],
    ['metaPixel',{pixelId:'123x',waitForConsent:true}], ['metaPixel',{...pixelConfig,waitForConsent:'yes'}],
    ['turnstile',{siteKey:[],secret:'abc'}], ['recaptcha',{siteKey:'key',secret:{}}],
    ['resend',{sender:'from@example.test,other@example.test',secret:'re_fixture'}],
    ['resend',{sender:'one@example.test',secret:'wrong_provider_key'}],
  ]) await assert.rejects(put(provider,0,config),status(400));
  await assert.rejects(put('__proto__',0,{}),status(404));
  await assert.rejects(put('googleTag','0',tagConfig),status(400));
  await assert.rejects(forms(0,{...emptyForms,captcha:'other'}),status(400));
  await assert.rejects(forms(0,{...emptyForms,recipient:'a@example.test\nBcc:other@example.test'}),status(400));
  await assert.rejects(forms(0,{...emptyForms,delivery:'resend'}),status(400));
  assert.equal((await route()).revision,0);
  const result = await put('googleTag',0,{tags:[{name:'Analytics',id:'g-test'}, {name:'Tag',id:'GT-TEST'},
    {name:'Container',id:'GTM-TEST'},{name:'Ads',id:'AW-123456'}]});
  assert.deepEqual(result.apps.googleTag.tags.map(tag => tag.id),['G-TEST','GT-TEST','GTM-TEST','AW-123456']);
});

test('encrypted secrets stay out of management, public exports and editing documents', async t => {
  const { env, sql, route, put, forms, remove, projection, runtime } = await fixture(t);
  const active = { enabled:true, captcha:'turnstile', delivery:'resend', recipient:'destination@example.test' };
  await assert.rejects(put('turnstile',0,{siteKey:captcha.siteKey}),status(400));
  await assert.rejects(put('turnstile',0,captcha),status(503));
  await assert.rejects(forms(0,active),status(409));
  env.SITE_INTEGRATIONS_KEY = randomBytes(32).toString('base64');
  await put('turnstile',0,captcha);
  await put('recaptcha',1,{...captcha,siteKey:'different_site_key'});
  await put('resend',2,resend);
  await put('googleMaps',3,{apiKey:mapsKey});
  await put('googleTag',4,tagConfig);
  await put('metaPixel',5,pixelConfig);
  const current = await forms(6,active);
  assert.deepEqual(current.apps.turnstile,{siteKey:captcha.siteKey,hasSecret:true});
  assert.deepEqual(current.apps.resend,{sender:resend.sender,hasSecret:true});
  const publicConfig = {googleMapsKey:mapsKey,googleTagIds:['G-TEST123'],metaPixel:pixelConfig,
    forms:{captcha:'turnstile',siteKey:captcha.siteKey}};
  assert.deepEqual(await projection(),publicConfig);
  assert.deepEqual(await runtime(),{revision:7,forms:active,captcha:{provider:'turnstile',...captcha},resend});
  const stored = () => sql.prepare("SELECT * FROM site_integrations WHERE site_id='site'").get();
  assert(!JSON.stringify(stored()).includes(mapsKey));
  const sources = [stored(),await route(),publicConfig,sql.prepare('SELECT * FROM resources').all()];
  for (const source of sources) for (const secret of [captcha.secret,resend.secret]) assert(!JSON.stringify(source).includes(secret));
  assert.deepEqual(sql.prepare('SELECT * FROM resources').all(),[]);
  await assert.rejects(remove('resend',7),status(409));
  await assert.rejects(remove('turnstile',7),status(409));
  const firstCipher = JSON.parse(stored().secrets).turnstile;
  await put('turnstile',7,{siteKey:'changed_key',secret:''});
  assert.equal(JSON.parse(stored().secrets).turnstile,firstCipher);
  assert.equal((await runtime()).captcha.secret,captcha.secret);
  await put('turnstile',8,{siteKey:'changed_key'});
  assert.equal(JSON.parse(stored().secrets).turnstile,firstCipher);
  await put('turnstile',9,captcha);
  assert.notEqual(JSON.parse(stored().secrets).turnstile,firstCipher);
  await forms(10,{...active,captcha:'recaptcha'});
  assert.deepEqual((await runtime()).captcha,{provider:'recaptcha',siteKey:'different_site_key',secret:captcha.secret});
  await remove('turnstile',11);
  assert.equal(JSON.parse(stored().secrets).turnstile,undefined);
  assert.equal((await route()).apps.turnstile,undefined);
  const paused = {...active,captcha:'recaptcha',enabled:false};
  await forms(12,paused);
  await assert.rejects(remove('resend',13),status(409));
  assert.equal((await projection()).forms,undefined);
  assert.deepEqual(await runtime(),{revision:13,forms:paused});
});

test('Maps is encrypted per site and remains editable and publishable without coupling the form inbox to its key', async t => {
  const { env, sql, put, forms, remove, projection, runtime, route } = await fixture(t);
  const rootKey = randomBytes(32).toString('base64'), replacement = 'AIza' + 'y'.repeat(35);
  await assert.rejects(put('googleMaps',0,{apiKey:mapsKey}),status(503));
  env.SITE_INTEGRATIONS_KEY = rootKey;
  assert.deepEqual((await put('googleMaps',0,{apiKey:mapsKey})).apps.googleMaps,{apiKey:mapsKey});
  await put('googleMaps',0,{apiKey:replacement},'owner','sibling');
  await forms(1,{...emptyForms,enabled:true});
  const row = site => sql.prepare('SELECT apps,secrets FROM site_integrations WHERE site_id=?').get(site);
  for (const site of ['site','sibling']) {
    const stored = row(site);
    assert.equal(JSON.parse(stored.apps).googleMaps,undefined);
    assert(!JSON.stringify(stored).includes(mapsKey) && !JSON.stringify(stored).includes(replacement));
    assert.equal(typeof JSON.parse(stored.secrets).googleMaps,'string');
  }
  const original = row('site').secrets;
  sql.prepare("UPDATE site_integrations SET secrets=? WHERE site_id='site'").run(row('sibling').secrets);
  await assert.rejects(projection(),status(503));
  assert.deepEqual((await runtime()).forms,{...emptyForms,enabled:true});
  sql.prepare("UPDATE site_integrations SET secrets=? WHERE site_id='site'").run(original);
  delete env.SITE_INTEGRATIONS_KEY;
  assert.deepEqual((await route()).apps.googleMaps,{apiKey:''});
  await assert.rejects(projection(),status(503));
  assert.equal((await put('googleTag',2,tagConfig)).revision,3);
  assert.equal((await put('metaPixel',3,pixelConfig)).revision,4);
  assert.deepEqual((await runtime()).forms,{...emptyForms,enabled:true});
  assert.equal((await forms(4,{...emptyForms,enabled:true})).revision,5);
  assert.equal(row('site').secrets,original);
  env.SITE_INTEGRATIONS_KEY = rootKey;
  assert.deepEqual((await route()).apps.googleMaps,{apiKey:mapsKey});
  assert.equal((await projection()).googleMapsKey,mapsKey);
  await put('googleMaps',5,{apiKey:replacement});
  assert(!JSON.stringify(row('site')).includes(replacement));
  assert.equal((await projection()).googleMapsKey,replacement);
  assert.equal((await remove('googleMaps',6)).apps.googleMaps,undefined);
  assert.equal(JSON.parse(row('site').secrets).googleMaps,undefined);
  assert.equal((await projection()).googleMapsKey,undefined);
});

test('legacy Maps metadata is sealed once the key is available without advancing its revision or interrupting forms', async t => {
  const { env, sql, route, put, projection, runtime } = await fixture(t);
  const active = {...emptyForms,enabled:true};
  sql.prepare('INSERT INTO site_integrations(site_id,revision,apps,secrets,forms) VALUES(?,1,?,?,?)')
    .run('site',JSON.stringify({googleMaps:{apiKey:mapsKey}}),'{}',JSON.stringify(active));
  const stored = () => sql.prepare("SELECT revision,apps,secrets FROM site_integrations WHERE site_id='site'").get();
  assert.deepEqual(await runtime(),{revision:1,forms:active});
  assert.equal((await put('googleTag',1,tagConfig)).apps.googleMaps.apiKey,'');
  assert.deepEqual(JSON.parse(stored().apps).googleMaps,{apiKey:mapsKey});
  env.SITE_INTEGRATIONS_KEY = randomBytes(32).toString('base64');
  await assert.rejects(route('GET',undefined,undefined,'designer'),status(403));
  const [view,published] = await Promise.all([route(),projection()]);
  assert.deepEqual(view.apps.googleMaps,{apiKey:mapsKey});
  assert.deepEqual(published,{googleTagIds:['G-TEST123'],googleMapsKey:mapsKey,forms:{captcha:'none'}});
  assert.equal(stored().revision,2);
  assert.equal(JSON.parse(stored().apps).googleMaps,undefined);
  assert.equal(typeof JSON.parse(stored().secrets).googleMaps,'string');
  assert(!JSON.stringify(stored()).includes(mapsKey));
  assert.deepEqual((await route()).apps.googleTag,tagConfig);
});

test('missing or substituted keys fail closed while unrelated public and inbox settings remain usable', async t => {
  const { env, sql, put, forms, projection, runtime, route } = await fixture(t);
  const key = randomBytes(32).toString('base64');
  env.SITE_INTEGRATIONS_KEY = key;
  const active = { ...emptyForms, enabled:true, captcha:'turnstile' };
  await put('turnstile',0,captcha);
  await put('recaptcha',1,{...captcha,secret:'other_captcha_token'});
  await forms(2,active);
  await put('turnstile',0,captcha,'owner','sibling');
  await forms(1,active,'sibling');
  const row = id => sql.prepare('SELECT secrets FROM site_integrations WHERE site_id=?').get(id).secrets;
  const original = row('site'), parsed = JSON.parse(original), other = JSON.parse(row('sibling'));
  const replace = encrypted => sql.prepare("UPDATE site_integrations SET secrets=? WHERE site_id='site'").run(JSON.stringify(encrypted));
  for (const forged of [parsed.recaptcha,other.turnstile,parsed.turnstile.slice(0,-6)]) {
    replace({...parsed,turnstile:forged});
    await assert.rejects(runtime(),error => error.status === 503 && !error.message.includes(captcha.secret));
  }
  replace(parsed);
  for (const bad of [undefined,'not-base64',randomBytes(16).toString('base64'),randomBytes(32).toString('base64')]) {
    env.SITE_INTEGRATIONS_KEY = bad;
    await assert.rejects(runtime(),status(503));
    await assert.rejects(projection(),status(503));
    assert.deepEqual((await route()).forms,active);
    await assert.rejects(put('turnstile',3,{siteKey:'changed_key'}),status(503));
  }
  delete env.SITE_INTEGRATIONS_KEY;
  await put('googleTag',3,tagConfig);
  await forms(4,{ ...emptyForms, enabled:true });
  assert.deepEqual(await runtime(),{revision:5,forms:{...emptyForms,enabled:true}});
  assert.deepEqual(await projection(),{googleTagIds:['G-TEST123'],forms:{captcha:'none'}});
});

test('full releases project each site independently and entry-only releases keep the target’s published integrations', async t => {
  const { env, sql, handlers, put, forms, route } = await fixture(t);
  env.SITE_INTEGRATIONS_KEY = randomBytes(32).toString('base64');
  env.VERCEL_TOKEN = 'fixture-hosting-token';
  env.FORMS_PUBLIC_ORIGIN = 'https://forms.example.test';
  const archives = new Map();
  env.FILES = {
    async put(key,value) { assert(!archives.has(key)); archives.set(key,value); return {key}; },
    async get(key) { return archives.has(key) ? {json: async () => JSON.parse(archives.get(key))} : null; },
  };
  // Exercise the release API through immutable manifest creation. Rendering and uploading run in a separate job.
  sql.exec("CREATE TEMP TRIGGER hold_rendering_job AFTER INSERT ON releases WHEN NEW.state='queued' BEGIN" +
    " UPDATE releases SET lease_until=9000000000000 WHERE id=NEW.id; END;");
  const entryKey = 'entry/blog/story';
  const entry = title => ({id:'story',slug:'story',values:{title}});
  const resources = {pages:['home'],settings:{name:'Fixture'},collections:['blog'],'entries/blog':['story'],
    'schema/blog':{id:'blog',fields:[]},[entryKey]:entry('Original')};
  for (const site of ['site','sibling']) {
    sql.prepare("UPDATE managed_hosting SET state='ready',project_name=?,project_id=?,account_id='account',team_id='',domain=? WHERE site_id=?")
      .run('managed-' + site,'prj_' + site,site + '.example.test',site);
    for (const [key,value] of Object.entries(resources))
      sql.prepare('INSERT INTO resources VALUES(?,?,?,1)').run(site,key,JSON.stringify(value));
  }
  t.mock.method(globalThis,'fetch',async (url,options) => {
    assert.equal(url.origin,'https://api.vercel.com');
    assert.equal(options.method ?? 'GET','GET');
    const match = /^\/v9\/projects\/prj_(site|sibling)(\/domains)?$/.exec(url.pathname);
    if (match) {
      const [,site,domains] = match, projectId = 'prj_' + site;
      return Response.json(domains ? {domains:[{name:site + '.example.test',verified:true,projectId}]}
        : {id:projectId,name:'managed-' + site,accountId:'account'});
    }
    assert.match(url.pathname,/^\/v4\/aliases\/(site|sibling)\.example\.test$/);
    return Response.json({}, {status:404});
  });
  async function publish(site, requestId, scope) {
    const domain = site + '.example.test', work = [];
    const records = scope === 'entry' ? [{ key: entryKey, revision: sql.prepare('SELECT rev FROM resources WHERE site_id=? AND key=?')
      .get(site,entryKey).rev, queueToken:null }] : undefined;
    const request = new Request('https://editor.example.test/api/sites/' + site + '/releases',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({environment:'production',requestId,domain,records}),
    });
    const response = await handlers.releaseRoute(request,env,actor('owner'),site,{waitUntil:task => work.push(task)});
    assert.equal(response.status,202);
    await Promise.all(work);
    const {id} = await response.json();
    const archive = JSON.parse(archives.get('releases/' + site + '/' + id + '/manifest.json'));
    // The following request should base its selection on exactly this site's live destination.
    sql.prepare("UPDATE releases SET state='ready',host=target_domain WHERE id=?").run(id);
    sql.prepare("INSERT INTO live_releases(site_id,env,domain,release_id) VALUES(?,'production',?,?)" +
      " ON CONFLICT(site_id,env,domain) DO UPDATE SET release_id=excluded.release_id").run(site,domain,id);
    return archive;
  }

  await put('googleTag',0,tagConfig);
  await put('turnstile',1,captcha);
  await put('resend',2,resend);
  const active = {enabled:true,captcha:'turnstile',delivery:'resend',recipient:'private-recipient@example.test'};
  await forms(3,active);
  await put('metaPixel',0,pixelConfig,'owner','sibling');
  const first = await publish('site','first','site'), sibling = await publish('sibling','first','site');
  const oldPublic = {apps:{googleTagIds:['G-TEST123'],forms:{captcha:'turnstile',siteKey:captcha.siteKey}},
    formEndpoint:'https://forms.example.test/api/public/forms/site'};
  assert.deepEqual(JSON.parse(first['publication/apps']),oldPublic);
  assert.deepEqual(JSON.parse(sibling['publication/apps']),{apps:{metaPixel:pixelConfig}});
  for (const archive of [first,sibling]) {
    for (const value of [captcha.secret,resend.secret,resend.sender,active.recipient]) assert(!JSON.stringify(archive).includes(value));
  }
  await put('googleTag',4,{tags:[{name:'Replacement',id:'G-NEW123'}]});
  await put('turnstile',5,{siteKey:'replacement_public_key'});
  sql.prepare("UPDATE resources SET value=?,rev=rev+1 WHERE site_id='site' AND key=?")
    .run(JSON.stringify(entry('Revised')),entryKey);
  const partial = await publish('site','entries','entry');
  assert.deepEqual(JSON.parse(partial[entryKey]),entry('Revised'));
  assert.equal(partial['publication/apps'],first['publication/apps']);
  const next = await publish('site','next','site');
  assert.deepEqual(JSON.parse(next['publication/apps']),{...oldPublic,apps:{googleTagIds:['G-NEW123'],
    forms:{captcha:'turnstile',siteKey:'replacement_public_key'}}});
  assert.equal((await publish('sibling','entries','entry'))['publication/apps'],sibling['publication/apps']);
  await route('DELETE','metaPixel',{revision:1},'owner','sibling');
  assert.equal((await publish('sibling','remove-last','site'))['publication/apps'],undefined);
  await put('googleTag',2,tagConfig,'owner','sibling');
  assert.equal((await publish('sibling','old-version-without-apps','entry'))['publication/apps'],undefined);
});
