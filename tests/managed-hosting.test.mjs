import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import JSZip from 'jszip';
import { deploymentResult } from '../cloud/vercelApi.ts';
import { automaticPreviewTarget } from '../shared/publishTypes.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const migrations = new URL('../migrations/', import.meta.url);
const productionHost = 'midominio.vercel.app', stagingHost = 'review.example.test';

function database(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('PRAGMA foreign_keys = ON');
  // The Worker uses the D1 statement interface; SQLite executes every query and constraint.
  const DB = {
    prepare(query) {
      const statement = sql.prepare(query);
      function bound(values = []) {
        const named = /\?[1-9]/.test(query);
        const params = named ? [Object.fromEntries(values.map((v, i) => [String(i + 1), v]))] : values;
        return {
          bind: (...args) => bound(args),
          first(column) {
            const row = statement.get(...params);
            return column ? row?.[column] ?? null : row ?? null;
          },
          all: () => ({ results: statement.all(...params) }),
          run: () => ({ meta: { changes: statement.run(...params).changes } }),
          batch() {
            const results = statement.all(...params);
            return { results, meta: { changes: sql.prepare('SELECT changes() AS n').get().n } };
          },
        };
      }
      return bound();
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const result = statements.map(statement => statement.batch());
        sql.exec('COMMIT');
        return result;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { sql, DB };
}

async function fixture(t, beforeHostingMigration) {
  const { sql, DB } = database(t);
  const scripts = (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort();
  for (const name of scripts.filter(name => name < '0007')) {
    sql.exec('BEGIN;\n' + await readFile(new URL(name, migrations), 'utf8') + '\nCOMMIT;');
  }
  for (const id of ['owner', 'designer', 'stranger']) {
    sql.prepare('INSERT INTO user VALUES(?,?,?,1,NULL,1,1)').run(id, id, id + '@example.test');
  }
  sql.exec(`INSERT INTO workspaces VALUES('owner','Studio',1);
    INSERT INTO sites(id,owner,name,created,updated) VALUES('site','owner','Legacy site',1,1);
    INSERT INTO members VALUES('site','designer','design');
    INSERT INTO destinations VALUES('site','personal','old-team','prj_legacy','original','original.vercel.app');
    INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated)
      VALUES('old','site','owner','production','{"projectId":"prj_legacy"}',0,'queued',1,1),
            ('legacy-live','site','owner','production','{"projectId":"prj_legacy"}',0,'ready',0,0);
    INSERT INTO live_releases VALUES('site','production','legacy-live');
    INSERT INTO release_assets VALUES('legacy-live','legacy-image');`);
  for (const name of scripts.filter(name => name >= '0007')) {
    if (name.startsWith('0008')) beforeHostingMigration?.(sql);
    sql.exec('BEGIN;\n' + await readFile(new URL(name, migrations), 'utf8') + '\nCOMMIT;');
  }
  const objects = new Map(), metadata = new Map(), etags = new Map();
  let nextEtag = 0;
  const FILES = {
    async list({ prefix, limit }) {
      const keys = [...objects.keys()].filter(key => key.startsWith(prefix));
      return { objects: keys.slice(0, limit).map(key => ({key})), truncated: keys.length > limit };
    },
    async delete(keys) { for (const key of [keys].flat()) objects.delete(key); },
    async put(key, data, options) {
      if (options?.onlyIf?.etagDoesNotMatch==='*' && objects.has(key)) return null;
      if (options?.onlyIf?.etagMatches && options.onlyIf.etagMatches!==etags.get(key)) return null;
      objects.set(key,data); metadata.set(key,options?.customMetadata);
      etags.set(key,String(++nextEtag));
      return {key};
    },
    async get(key) {
      const value = objects.get(key);
      return value === undefined ? null : {
        etag:etags.get(key),
        customMetadata:metadata.get(key),
        text:async()=>value,
        json: async () => JSON.parse(value),
        arrayBuffer: async () => value,
      };
    },
  };
  return { sql, objects, env: { DB, FILES, VERCEL_TEAM_ID: 'team_forma' } };
}

let runtime;
async function services() {
  if (!runtime) {
    const result = await build({
      stdin: {
        contents: "export * from './cloud/siteHosting'; export * from './cloud/releases'; export * from './cloud/publicationDomains'; export {cmsRecordsRoute} from './cloud/cmsQueue'; export {cmsLifecycleRoute} from './cloud/cmsLifecycle'; export {processCmsWithdrawals} from './cloud/cmsWithdrawals';",
        resolveDir: root,
      },
      bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external',
    });
    const module = {exports: {}};
    new Function('module', 'exports', 'require', result.outputFiles[0].text)(
      module, module.exports, createRequire(import.meta.url),
    );
    runtime = module.exports;
  }
  return runtime;
}

function provider(t, defaultTeam = 'team_forma') {
  const state = {
    projects: new Map(), deployments: new Map(), created: 0, deleted: [], calls: [], sends: [], domains: [],
    loseCreate: false, failDelete: false, loseDelete: false, deferDelete: false, defaultTeam, aliases: new Map(), assignments:[],
  };
  const error = status => Response.json({ error: { code: 'fixture_error' } }, { status });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url.origin, 'https://api.vercel.com');
    const method = init.method || 'GET';
    assert.equal(init.headers.get('authorization'), 'Bearer fixture-managed-token');
    state.calls.push([method, url.pathname]);
    if (url.pathname === '/v2/user') {
      assert.equal(url.searchParams.get('teamId'), null);
      return Response.json({ user: { id: 'user_forma', defaultTeamId: state.defaultTeam } });
    }
    assert.equal(url.searchParams.get('teamId'), defaultTeam || null);
    if (url.pathname === '/v2/teams/' + defaultTeam) return Response.json({ id: defaultTeam });
    if (method === 'POST' && url.pathname === '/v11/projects') {
      const data = JSON.parse(init.body);
      if ([...state.projects.values()].some(project => project.name === data.name)) return error(409);
      if (state.beforeCreate) await state.beforeCreate();
      const id = 'prj_managed' + ++state.created;
      const project = {
        id, name: data.name, accountId: defaultTeam || 'user_forma', variables: data.environmentVariables,
        ssoProtection: data.ssoProtection,
      };
      state.projects.set(id, project);
      if (!state.emptyProjectDomains) {
        state.domains.push({name:project.name+'.vercel.app',verified:true,projectId:id});
        if (!state.domains.some(domain => domain.projectId===id && domain.name!==project.name+'.vercel.app')) {
          state.domains.push({name:productionHost,verified:true,projectId:id},
            {name:stagingHost,verified:true,projectId:id,gitBranch:'review'});
        }
      }
      if (state.loseCreate) { state.loseCreate = false; throw new TypeError('Connection closed'); }
      return Response.json(project);
    }
    if (url.pathname === '/v2/files' && method === 'POST') {
      if (state.beforeUpload) await state.beforeUpload(init);
      return new Response(null, { status: 200 });
    }
    if (url.pathname === '/v13/deployments' && method === 'POST') {
      const body = JSON.parse(init.body);
      const project = state.projects.get(body.project);
      assert(project);
      state.sends.push(body);
      const first = ![...state.deployments.values()].some(deployment=>deployment.projectId===project.id);
      const prod = first || body.target === 'production' || (state.wrongEnvironment && !body.target);
      const id = 'dpl_fixture' + state.sends.length;
      if (prod) {
        if (body.autoAssignCustomDomains !== false) project.targets = { production: { id, readyState: 'READY' } };
      }
      const deployment = {
        id, projectId: project.id, ownerId: project.accountId, target: prod ? 'production' : null,
        readyState: state.deferAlias ? 'BUILDING' : 'READY', meta: body.meta, url: 'version-forma-'+state.sends.length+'.vercel.app',
        alias: prod && body.autoAssignCustomDomains!==false && !state.deferAlias ? state.domains.map(d=>d.name) : [],
        aliasAssigned: prod && body.autoAssignCustomDomains!==false && !state.deferAlias,
      };
      state.deployments.set(id, deployment);
      if (state.loseDeployment) { state.loseDeployment=false; throw new TypeError('Connection closed'); }
      for (const alias of deployment.alias) {
        state.aliases.set(alias,{alias,uid:'alias_'+alias,projectId:project.id,deploymentId:id});
      }
      return Response.json(deployment);
    }
    if (url.pathname.startsWith('/v2/deployments/') && url.pathname.endsWith('/aliases')) {
      const id=url.pathname.split('/')[3], deploy=state.deployments.get(id);
      if (!deploy) return error(404);
      if (method==='GET') return Response.json({aliases:[...state.aliases.values()].filter(a=>a.deploymentId===id)});
      assert.equal(method,'POST');
      const {alias}=JSON.parse(init.body);
      assert(state.domains.some(d=>d.name===alias && d.projectId===deploy.projectId));
      const record={alias,uid:'alias_'+alias,projectId:deploy.projectId,deploymentId:id};
      state.aliases.set(alias,record);
      state.assignments.push([alias,id]);
      if (state.loseAssignment) { state.loseAssignment=false; throw new TypeError('Connection closed'); }
      return Response.json(record);
    }
    if (url.pathname.startsWith('/v4/aliases/') && method === 'GET') {
      const alias = state.aliases.get(url.pathname.split('/').at(-1));
      return alias ? Response.json(alias) : error(404);
    }
    if (url.pathname.startsWith('/v2/aliases/') && method === 'DELETE') {
      const alias = [...state.aliases.values()].find(a=>a.uid===url.pathname.split('/').at(-1));
      if (!alias) return error(404);
      state.aliases.delete(alias.alias);
      if (state.loseAliasResponse) { state.loseAliasResponse=false; throw new TypeError('Connection closed'); }
      return Response.json({status:'SUCCESS'});
    }
    if (url.pathname.startsWith('/v13/deployments/')) {
      const id = url.pathname.split('/').at(-1);
      if (!state.deployments.has(id)) return error(404);
      if (method === 'GET') return Response.json(state.deployments.get(id));
      assert.equal(method,'DELETE');
      state.deployments.delete(id);
      return Response.json({uid:id,state:'DELETED'});
    }
    if (url.pathname === '/v7/deployments') return Response.json({ deployments:[...state.deployments.values()]
      .filter(d=>d.projectId===url.searchParams.get('projectId') && (!url.searchParams.has('target') || d.target===url.searchParams.get('target')))
      .map(d=>({...d,uid:d.id})) });
    const [, , resource, selector, section] = url.pathname.split('/');
    assert.equal(resource, 'projects', 'Unexpected provider request ' + url.pathname);
    const project = [...state.projects.values()].find(p => p.id === selector || p.name === selector);
    if (!project) return error(404);
    if (section==='domains' && method==='POST') {
      const data=JSON.parse(init.body);
      assert.deepEqual(data,{name:project.name+'.vercel.app'});
      if (state.domains.some(domain=>domain.name===data.name)) return error(409);
      const added = {name:data.name,verified:true,projectId:project.id};
      state.domains.push(added);
      return Response.json(added);
    }
    if (method === 'GET') {
      if (section === 'env') return Response.json({ envs: project.variables || [] });
      if (section === 'domains') return Response.json({ domains: state.domains, pagination: { next: null } });
      return Response.json(project);
    }
    assert.equal(method, 'DELETE');
    assert.equal(selector, project.id, 'Deletion must address an immutable project ID');
    if (state.failDelete) return error(503);
    if (state.deferDelete) return new Response(null, { status: 202 });
    state.deleted.push(project.id);
    state.projects.delete(project.id);
    if (state.loseDelete) { state.loseDelete = false; throw new TypeError('Connection closed'); }
    return new Response(null, { status: 204 });
  });
  return state;
}

const owner = { id: 'owner', email: 'owner@example.test', emailVerified: true, name: 'Owner' };
const statusRequest = () => new Request('https://forma.test/api/sites/site/releases');
const noWork = { waitUntil() { throw new Error('Status scheduled unexpected work'); } };
const optionsUrl = 'https://forma.test/api/sites/site/publication-domains';
async function setDomain(env,environment,domain,previous,actor=owner) {
  const {productionDomainsRoute}=await services();
  if (previous === undefined) {
    const settings = await (await productionDomainsRoute(new Request(optionsUrl),env,owner,'site')).json();
    previous = environment === 'preview' ? settings.stagingSelected : settings.selected;
  }
  return productionDomainsRoute(new Request(optionsUrl,{method:'PATCH',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({environment,domain,previous})}),env,actor,'site');
}
async function configureDomains(env) {
  await setDomain(env,'production',productionHost);
  await setDomain(env,'preview',stagingHost);
}

function runContext() {
  const work = [];
  return {
    waitUntil(promise) { work.push(promise); },
    async finish() { await Promise.all(work.splice(0)); },
  };
}

const publish = (environment, requestId = environment, extra = {}) => new Request(statusRequest(), {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ environment, requestId, domain:environment==='preview'?stagingHost:productionHost, ...extra }),
});

const unpublish = (environment, releaseId, requestId = releaseId, domain = environment==='preview'?stagingHost:productionHost) => new Request(statusRequest().url+'/unpublish',{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({environment,releaseId,requestId,domain}),
});

async function seedRenderedRelease(env, sql, objects) {
  sql.exec(`INSERT INTO resources VALUES('site','pages','["home"]',0),
    ('site','settings','{"name":"Selected design"}',0),
    ('site','page/home','{"id":"home","frames":[{"component":{}}]}',0);`);
  // A cached archive isolates Browser Rendering; the job still verifies, uploads, and deploys it.
  const zip = new JSZip().file('index.html', '<h1>Selected design</h1>');
  const bytes = await zip.generateAsync({type: 'arraybuffer'});
  const put = env.FILES.put;
  env.FILES.put = async (key, value, options) => {
    const stored = await put(key,value,options);
    if (stored && key.endsWith('/manifest.json')) objects.set(key.replace('manifest.json','site.zip'),bytes);
    return stored;
  };
}

test('CMS queues publish the latest saved records to the selected domain and keep concurrent changes', async t => {
  const {env,sql,objects} = await fixture(t);
  const {requestSiteHosting,releaseRoute,cmsRecordsRoute} = await services();
  const remote = provider(t), ctx = runContext();
  env.VERCEL_TOKEN = 'fixture-managed-token';
  await requestSiteHosting(env,'site'); await seedRenderedRelease(env,sql,objects); await configureDomains(env);
  function put(key, value) {
    sql.prepare(`INSERT INTO resources(site_id,key,value,rev) VALUES('site',?,?,1)
      ON CONFLICT(site_id,key) DO UPDATE SET value=excluded.value,rev=resources.rev+1`).run(key,JSON.stringify(value));
  }
  const a = 'entry/blog/alpha', b = 'entry/blog/beta', c = 'entry/blog/gamma';
  const item = (id,title) => ({id,slug:id,values:{title}});
  put('collections',['blog']); put('schema/blog',{id:'blog',name:'Blog',fields:[{key:'title',type:'text'}]});
  put('entries/blog',['alpha','beta','gamma']); put(a,item('alpha','First')); put(b,item('beta','Second')); put(c,item('gamma','Private'));
  const domain = env => env === 'preview' ? stagingHost : productionHost;
  const selection = (environment,key) => sql.prepare(`SELECT r.key,r.rev AS revision,q.token AS queueToken
    FROM resources r LEFT JOIN cms_publication_queue q ON q.site_id=r.site_id AND q.key=r.key AND q.env=? AND q.domain=?
    WHERE r.site_id='site' AND r.key=?`).get(environment,domain(environment),key);
  async function enqueue(environment,key) {
    const req = new Request('https://forma.example.test/api/sites/site/cms/records',{method:'PATCH',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({environment,domain:domain(environment),action:'enqueue',entries:[selection(environment,key)]})});
    assert.equal((await cmsRecordsRoute(req,env,owner,'site')).status,200);
  }
  async function send(environment,requestId,extra) {
    const response = await releaseRoute(publish(environment,requestId,extra),env,owner,'site',ctx);
    assert.equal(response.status,202); const {id} = await response.json(); await ctx.finish();
    return {id,state:sql.prepare('SELECT state FROM releases WHERE id=?').get(id).state,
      content:JSON.parse(objects.get('releases/site/'+id+'/manifest.json'))};
  }
  await enqueue('production',a); await enqueue('preview',b);
  put(a,item('alpha','Latest saved'));
  const prod = await send('production','cms-prod-first');
  assert.equal(prod.state,'ready'); assert.deepEqual(JSON.parse(prod.content[a]),item('alpha','Latest saved'));
  assert.equal(prod.content[b],undefined); assert.equal(prod.content[c],undefined);
  assert.equal(selection('production',a).queueToken,null); assert.ok(selection('preview',b).queueToken);
  const staging = await send('preview','cms-stage-first');
  assert.equal(staging.state,'ready'); assert.ok(staging.content[b]); assert.equal(staging.content[a],undefined);
  assert.equal(selection('preview',b).queueToken,null);

  // A record-only release uses the destination's live design, even when the draft has a new one.
  put('settings',{name:'Unpublished redesign'}); put(b,item('beta','Staged revision'));
  const direct = {records:[selection('preview',b)]};
  const record = await send('preview','cms-direct',direct);
  assert.equal(record.state,'ready'); assert.equal(record.content.settings,staging.content.settings);
  assert.deepEqual(JSON.parse(record.content[b]),item('beta','Staged revision'));
  assert.equal((await send('preview','cms-direct',direct)).id,record.id);
  await assert.rejects(send('preview','cms-direct',{records:[selection('preview',a)]}),cause=>cause.status===409);
  const stale = selection('preview',b); put(b,item('beta','Changed again'));
  await assert.rejects(send('preview','cms-stale',{records:[stale]}),cause=>cause.status===409);
  const withdrawn = await send('preview','cms-withdraw-record',{recordAction:'unpublish',records:[selection('preview',b)]});
  assert.equal(withdrawn.state,'ready'); assert.equal(withdrawn.content[b],undefined);
  assert.equal(withdrawn.content.settings,staging.content.settings); assert.equal(selection('preview',b).revision,stale.revision+1);

  await enqueue('production',a);
  remote.beforeUpload = () => { delete remote.beforeUpload; put(a,item('alpha','Edited during deployment')); };
  const concurrent = await send('production','cms-concurrent');
  assert.equal(concurrent.state,'ready'); assert.equal(JSON.parse(concurrent.content[a]).values.title,'Latest saved');
  assert.ok(selection('production',a).queueToken);
  const latest = await send('production','cms-new-revision');
  assert.equal(JSON.parse(latest.content[a]).values.title,'Edited during deployment');
  assert.equal(selection('production',a).queueToken,null);
  await enqueue('preview',b);
  remote.beforeUpload = () => { delete remote.beforeUpload; delete remote.domains.find(row=>row.name===stagingHost).gitBranch; };
  const failed = await send('preview','cms-failed');
  assert.equal(failed.state,'failed'); assert.ok(selection('preview',b).queueToken);
  assert.equal(sql.prepare("SELECT release_id FROM live_releases WHERE site_id='site' AND env='production' AND domain=?")
    .get(productionHost).release_id,latest.id);
});

test('archiving withdraws only the live records on their exact aliases, unarchive recalls them and deletion is permanent', t => checkCmsWithdrawals(t, stagingHost));
test('CMS queues and withdrawals follow the current generated staging URL', t => checkCmsWithdrawals(t, automaticPreviewTarget));
async function checkCmsWithdrawals(t, stageTarget) {
  const {env,sql,objects} = await fixture(t);
  const {requestSiteHosting,releaseRoute,cmsRecordsRoute,cmsLifecycleRoute,processCmsWithdrawals} = await services();
  const remote = provider(t), ctx = runContext();
  env.VERCEL_TOKEN='fixture-managed-token';
  await requestSiteHosting(env,'site'); await seedRenderedRelease(env,sql,objects); await configureDomains(env);
  if (stageTarget === automaticPreviewTarget) await setDomain(env,'preview',stageTarget,stagingHost);
  const a='entry/blog/a', b='entry/blog/b', historical='original.example.test';
  remote.domains.push({name:historical,verified:true,projectId:'prj_managed1'});
  const resource = key => sql.prepare("SELECT rev AS revision,value FROM resources WHERE site_id='site' AND key=?").get(key);
  const row = key => ({key,revision:resource(key).revision});
  for (const [key,value] of Object.entries({collections:['blog'],'schema/blog':{id:'blog',fields:[]},'entries/blog':['a','b'],
    [a]:{id:'a',slug:'a',values:{}},[b]:{id:'b',slug:'b',values:{}}}))
    sql.prepare("INSERT INTO resources VALUES('site',?,?,1)").run(key,JSON.stringify(value));
  const request = (path,method,data) => new Request('https://forma.example.test/api/sites/site/cms/'+path,{
    method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data),
  });
  async function queue(environment,domain,keys) {
    await cmsRecordsRoute(request('records','PATCH',{environment,domain,action:'enqueue',entries:keys.map(key=>({...row(key),queueToken:null}))}),env,owner,'site');
  }
  async function publishDesign(environment,domain,requestId) {
    await releaseRoute(publish(environment,requestId,{domain}),env,owner,'site',ctx); await ctx.finish();
  }
  const lifecycle = (action,keys) => cmsLifecycleRoute(request('lifecycle','POST',
    {action,requestId:crypto.randomUUID(),entries:keys.map(row)}),env,owner,'site',ctx);
  const live = domain => {
    const pointer=sql.prepare("SELECT release_id FROM live_releases WHERE site_id='site' AND domain=?").get(domain);
    return JSON.parse(objects.get('releases/site/'+pointer.release_id+'/manifest.json'));
  };
  const queued = key => sql.prepare("SELECT domain FROM cms_publication_queue WHERE site_id='site' AND key=? ORDER BY domain")
    .all(key).map(row=>row.domain);
  async function drain() {
    const pending=()=>sql.prepare("SELECT count(*) AS n FROM cms_record_withdrawals WHERE state IN ('pending','submitted')").get().n;
    for (let tick=0;tick<12 && pending();tick++) {
      sql.exec("UPDATE cms_record_withdrawals SET next_attempt=0");
      await processCmsWithdrawals(env,'site');
    }
    assert.equal(pending(),0,JSON.stringify(sql.prepare('SELECT state,last_error FROM cms_record_withdrawals').all()));
  }
  await queue('production',productionHost,[a]); await publishDesign('production',productionHost,'life-prod');
  await queue('preview',stageTarget,[a,b]); await publishDesign('preview',stageTarget,'life-stage');
  await setDomain(env,'production',historical,productionHost);
  await queue('production',historical,[a]); await publishDesign('production',historical,'life-old-domain');
  await setDomain(env,'production',productionHost,historical);
  sql.prepare("UPDATE resources SET value=?,rev=rev+1 WHERE site_id='site' AND key='settings'").run('{"name":"Private draft"}');
  await lifecycle('archive',[a,b]);
  assert.equal(JSON.parse(resource(a).value).archived,true);
  // A rapid unarchive must retain the new queue token while the old redaction is confirmed.
  await lifecycle('unarchive',[a,b]);
  assert.deepEqual(queued(a),[historical,productionHost,stageTarget].sort()); assert.deepEqual(queued(b),[stageTarget]);
  remote.loseAssignment=true;
  await drain();
  for (const host of [historical,productionHost,stageTarget]) {
    assert.equal(live(host)[a],undefined); assert.equal(live(host)[b],undefined);
    assert.equal(JSON.parse(live(host).settings).name,'Selected design');
  }
  assert.equal(queued(a).length,3);
  await publishDesign('preview',stageTarget,'life-restored-stage');
  assert.ok(live(stageTarget)[a]); assert.ok(live(stageTarget)[b]);
  assert.deepEqual(queued(a),[historical,productionHost].sort()); assert.equal(live(productionHost)[a],undefined);
  await lifecycle('delete',[a]); await drain();
  assert.equal(resource(a).value,null); assert.deepEqual(queued(a),[]);
  assert.equal(live(stageTarget)[a],undefined); assert.ok(live(stageTarget)[b]);
  assert.throws(()=>sql.prepare("UPDATE resources SET value=? WHERE site_id='site' AND key=?").run('{"id":"a","slug":"a","values":{}}',a),/cms_record_deleted/);
}

test('migration detaches personal releases and queues an empty managed project while leaving the site editable', async t => {
  const { env, sql } = await fixture(t);
  assert.notEqual(sql.prepare('SELECT state FROM releases WHERE id=?').get('old').state, 'queued');
  const { requestSiteHosting, processDue, releaseRoute } = await services();
  const remote = provider(t);
  await requestSiteHosting(env, 'site');
  await processDue(env);
  const view = await (await releaseRoute(statusRequest(), env, owner, 'site', noWork)).json();
  assert.deepEqual(view, { hosting: 'unavailable', runs: {}, live: {}, history: [] });
  assert.equal(sql.prepare("SELECT release_id FROM live_releases WHERE site_id='site'").get().release_id, 'legacy-live');
  assert.equal(sql.prepare("SELECT sha FROM release_assets WHERE release_id='legacy-live'").get().sha, 'legacy-image');
  assert.equal(sql.prepare("SELECT count(*) AS n FROM site_access WHERE site_id='site' AND user_id='designer'").get().n, 1);
  assert.deepEqual(remote.calls, []);
});

test('a lost create response is reconciled once and an authorized delete finishes after a provider retry', async t => {
  const { env, sql, objects } = await fixture(t);
  const { requestSiteHosting, processHostingDue, deleteManagedSite, releaseRoute } = await services();
  env.VERCEL_TOKEN = 'fixture-managed-token';
  const remote = provider(t);
  remote.loseCreate = true;
  await requestSiteHosting(env, 'site');
  sql.exec('UPDATE managed_hosting SET next_attempt=0');
  await processHostingDue(env);
  await requestSiteHosting(env, 'site');
  const ready = await (await releaseRoute(statusRequest(), env, owner, 'site', noWork)).json();
  assert.equal(ready.domain, remote.projects.get('prj_managed1').name + '.vercel.app');
  assert.equal(ready.hosting, 'ready');
  assert.deepEqual(ready.live, {});
  assert.equal(remote.created, 1);
  assert.equal(remote.calls.filter(([method, path]) => method === 'POST' && path === '/v11/projects').length, 1);
  for (const user of ['stranger', 'designer']) {
    await assert.rejects(deleteManagedSite(env, 'site', user), error => [403,404].includes(error.status));
  }
  assert.equal(sql.prepare('SELECT count(*) AS n FROM deleted_sites').get().n, 0);
  objects.set('assets/site/photo', 'photo');
  objects.set('releases/site/old/site.zip', 'archive');
  objects.set('assets/other/photo', 'other');
  remote.failDelete = true;
  assert.equal((await deleteManagedSite(env, 'site', 'owner')).status, 202);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM site_access WHERE site_id='site'").get().n, 0);
  remote.failDelete = false;
  sql.exec('UPDATE managed_hosting SET next_attempt=0');
  await processHostingDue(env);
  const again = await deleteManagedSite(env, 'site', 'owner');
  assert.equal(again.status, 200);
  assert.deepEqual(await again.json(), { deleted: true });
  assert.deepEqual(remote.deleted, ['prj_managed1']);
  assert.deepEqual([...objects.keys()], ['assets/other/photo']);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM sites WHERE id='site'").get().n, 0);
  await requestSiteHosting(env, 'site');
  assert.equal(remote.created, 1);
});

test('a site already marked for removal when hosting is introduced never gets a new remote project', async t => {
  const { env, sql } = await fixture(t, db => db.exec("INSERT INTO deleted_sites VALUES('site',2,'owner')"));
  const { processHostingDue } = await services();
  env.VERCEL_TOKEN = 'fixture-managed-token';
  const remote = provider(t);
  await processHostingDue(env);
  assert.equal(remote.created, 0);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM sites').get().n, 0);
});

test('project name collisions and changes of scope cannot claim or delete someone else’s project', async t => {
  const { env, sql } = await fixture(t);
  const { requestSiteHosting, processHostingDue, deleteManagedSite } = await services();
  env.VERCEL_TOKEN = 'fixture-managed-token';
  const remote = provider(t);
  const name = sql.prepare('SELECT project_name FROM managed_hosting').get().project_name;
  remote.projects.set('prj_other', {id: 'prj_other', name, accountId: 'team_forma', variables: []});
  await requestSiteHosting(env, 'site');
  sql.exec('UPDATE managed_hosting SET next_attempt=0');
  await processHostingDue(env);
  assert.equal(remote.created, 1);
  assert.equal(sql.prepare('SELECT project_id FROM managed_hosting').get().project_id, 'prj_managed1');
  env.VERCEL_TEAM_ID = 'team_elsewhere';
  assert.equal((await deleteManagedSite(env, 'site', 'owner')).status, 202);
  assert.deepEqual(remote.deleted, []);
  env.VERCEL_TEAM_ID = 'team_forma';
  sql.exec('UPDATE managed_hosting SET next_attempt=0');
  await processHostingDue(env);
  assert.deepEqual(remote.deleted, ['prj_managed1']);
  assert(remote.projects.has('prj_other'));
});

test('a service token with no configured team pins its default team even if the account default changes', async t => {
  const { env, sql } = await fixture(t);
  const { requestSiteHosting, deleteManagedSite, processHostingDue } = await services();
  delete env.VERCEL_TEAM_ID;
  env.VERCEL_TOKEN = 'fixture-managed-token';
  const remote = provider(t, 'team_default');
  await requestSiteHosting(env, 'site');
  assert.equal(sql.prepare('SELECT state FROM managed_hosting').get().state, 'ready');
  remote.defaultTeam = 'team_other';
  remote.loseDelete = true;
  assert.equal((await deleteManagedSite(env, 'site', 'owner')).status, 202);
  sql.exec('UPDATE managed_hosting SET next_attempt=0');
  await processHostingDue(env);
  assert.deepEqual(remote.deleted, ['prj_managed1']);
  assert.equal((await deleteManagedSite(env, 'site', 'owner')).status, 200);
});

test('status starts hosting and publishing roles can publish the selected snapshot to its managed project', async t => {
  const { env, sql, objects } = await fixture(t);
  const { publishedPreview, releaseRoute } = await services();
  const remote = provider(t);
  env.VERCEL_TOKEN = 'fixture-managed-token';
  const ctx = runContext();
  const pending = await (await releaseRoute(statusRequest(), env, owner, 'site', ctx)).json();
  assert.equal(pending.hosting, 'pending');
  await ctx.finish();
  await seedRenderedRelease(env, sql, objects);
  sql.exec("INSERT INTO user VALUES('reviewer','Revisor','reviewer@example.test',1,NULL,1,1); INSERT INTO members VALUES('site','reviewer','reviewer')");
  await assert.rejects(releaseRoute(publish('production'), env, {...owner,id:'reviewer'}, 'site', ctx), e => e.status === 403);
  await assert.rejects(releaseRoute(publish('preview'), env, owner, 'site', ctx), e => e.status === 409);
  assert.equal(remote.sends.length, 0);
  await configureDomains(env);
  const prod = await releaseRoute(publish('production', 'first', {projectId:'prj_legacy', token:'browser-credential'}), env, owner, 'site', ctx);
  assert.equal(prod.status, 202);
  await ctx.finish();
  const published = await (await releaseRoute(statusRequest(), env, owner, 'site', ctx)).json();
  assert.equal(published.domain, productionHost);
  assert.equal(published.runs.production.state, 'ready');
  assert.equal(published.live.production.host, productionHost);
  assert.equal(published.history.length, 1);
  assert(!/prj_|team_forma|fixture-managed-token|FORMA_MANAGED_|"link":/.test(JSON.stringify(published)));
  const project = remote.projects.get('prj_managed1');
  delete project.ssoProtection;
  delete project.passwordProtection;
  await releaseRoute(publish('preview'), env, owner, 'site', ctx);
  await ctx.finish();
  const status = await (await releaseRoute(statusRequest(), env, owner, 'site', ctx)).json();
  assert.equal(status.live.preview.host,stagingHost);
  assert.equal(project.ssoProtection,undefined);
  assert(!remote.calls.some(([method])=>method==='PATCH'));
  assert(!JSON.stringify(status).includes('version-forma-'));
  assert.deepEqual(remote.sends.map(body => [body.project, body.target]), [
    ['prj_managed1', 'production'], ['prj_managed1', undefined],
  ]);
  sql.exec(`UPDATE resources SET value='{"name":"Unpublished change"}' WHERE key='settings'`);
  delete env.VERCEL_TOKEN;
  await assert.rejects(publishedPreview(env, 'site', 'designer'),e=>e.status===404);
  // Preserve previously issued authenticated URLs for old, domainless previews.
  sql.prepare("UPDATE releases SET target_domain=NULL WHERE id=?").run(status.live.preview.id);
  sql.prepare("UPDATE live_releases SET domain='' WHERE release_id=?").run(status.live.preview.id);
  const legacy = await (await publishedPreview(env, 'site', 'designer')).json();
  assert.equal(legacy.snapshot.data.pages[0].frames[0].component.formaSite.name, 'Selected design');
  await assert.rejects(publishedPreview(env, 'site', 'stranger'), e => e.status === 404);
});

test('an unpublish request affects only its live destination and can recover a lost provider response', async t=>{
  const {env,sql,objects}=await fixture(t);
  const {requestSiteHosting,releaseRoute,processDue,publishedPreview}=await services();
  const remote=provider(t), ctx=runContext();
  env.VERCEL_TOKEN='fixture-managed-token';
  await requestSiteHosting(env,'site'); await seedRenderedRelease(env,sql,objects);
  await configureDomains(env);
  const send=(req,actor=owner)=>releaseRoute(req,env,actor,'site',ctx);
  const view=async()=> (await send(statusRequest())).json();
  await send(publish('production')); await ctx.finish();
  await send(publish('preview')); await ctx.finish();
  const {live}=await view(), host=live.production.host;
  sql.exec("INSERT INTO members VALUES('site','stranger','reviewer')");
  await assert.rejects(send(unpublish('production',live.production.id),{...owner,id:'stranger'}),e=>e.status===403);
  await assert.rejects(send(unpublish('production',live.preview.id)),e=>e.status===409);
  const alias=remote.aliases.get(host);
  alias.deploymentId='other-version';
  await send(unpublish('production',live.production.id,'moved')); await ctx.finish();
  assert.equal((await view()).live.production.id,live.production.id);
  assert.equal((await view()).runs.production.state,'unpublish-failed');
  assert.equal(remote.calls.filter(([m])=>m==='DELETE').length,0);
  alias.deploymentId='dpl_fixture1';
  remote.loseAliasResponse=true;
  const designer = {...owner,id:'designer'};
  await send(unpublish('production',live.production.id),designer); await ctx.finish();
  assert.equal((await view()).runs.production.state,'unpublishing');
  await assert.rejects(send(publish('production','racing')),e=>e.status===409);
  // The removal already took effect remotely. Recording that fact needs no second destructive action.
  sql.exec("UPDATE members SET role='reviewer' WHERE site_id='site' AND user_id='designer'");
  await processDue(env);
  const withdrawn=await view();
  assert.equal(withdrawn.live.production,undefined);
  assert.equal(withdrawn.runs.production.state,'unpublished');
  assert.equal(withdrawn.live.preview.id,live.preview.id);
  assert(withdrawn.previewEnabled);
  assert(!remote.aliases.has(host)); assert.equal(remote.deleted.length,0);
  assert(withdrawn.history.some(row=>row.id===live.production.id));
  await assert.rejects(publishedPreview(env,'site',owner.id),e=>e.status===404);
  await assert.rejects(send(publish('production','restore',{restore:live.production.id})),e=>e.status===409 && /Respaldos/.test(e.message));
  await send(publish('production','publish-again')); await ctx.finish();
  const restored=(await view()).live.production;
  assert.equal(restored.host,host); assert.notEqual(restored.id,live.production.id);
  sql.exec("UPDATE members SET role='designer' WHERE site_id='site' AND user_id='designer'");
  await send(unpublish('production',live.production.id),designer); await ctx.finish();
  await assert.rejects(send(unpublish('production',live.production.id,'stale-tab')),e=>e.status===409);
  await send(unpublish('preview',live.preview.id),{...owner,id:'designer'}); await ctx.finish();
  const final=await view();
  assert.equal(final.live.preview,undefined); assert.equal(final.live.production.id,restored.id);
  assert(remote.aliases.has(host)); assert.equal(remote.calls.filter(([m])=>m==='DELETE').length,2);
  await assert.rejects(publishedPreview(env,'site',owner.id),e=>e.status===404);
});

test('the verified project domain becomes the production default when available after provisioning', async t => {
  const {env,sql} = await fixture(t);
  const {requestSiteHosting,productionDomainsRoute} = await services();
  const remote = provider(t);
  env.VERCEL_TOKEN = 'fixture-managed-token';
  remote.emptyProjectDomains = true;
  await requestSiteHosting(env,'site');
  const project = remote.projects.get('prj_managed1');
  const host = project.name+'.vercel.app';
  remote.domains.push({name:host,projectId:project.id,verified:true});
  const read = () => productionDomainsRoute(new Request(optionsUrl),env,owner,'site');
  const settings = await (await read()).json();
  assert.deepEqual(settings.domains,[host]);
  assert.equal(settings.selected,host);
  assert.equal(settings.projectName,project.name);
  assert.equal(sql.prepare("SELECT domain FROM managed_hosting WHERE site_id='site'").get().domain,host);
  remote.projects.delete(project.id);
  await assert.rejects(read(), error => error.status === 404);
});

test('site settings select a verified domain and staged releases update only that alias, including shared legacy deployments', async t => {
  const {env,sql,objects} = await fixture(t);
  const {requestSiteHosting,productionDomainsRoute,releaseRoute,processDue} = await services();
  const remote = provider(t), ctx = runContext();
  env.VERCEL_TOKEN='fixture-managed-token';
  const generated=sql.prepare("SELECT project_name||'.vercel.app' AS host FROM managed_hosting WHERE site_id='site'").get().host;
  const originalHost='original.example.org';
  const chosen='midominio.vercel.app', custom='estudio.example.org', project='prj_managed1';
  remote.domains=[originalHost,chosen,custom].map(name=>({name,projectId:project,verified:true}));
  remote.domains.push({name:'foreign.vercel.app',projectId:'prj_foreign',verified:true},
    {name:'unverified.example.org',projectId:project,verified:false},
    {name:'redirect.example.org',projectId:project,verified:true,redirect:chosen});
  await requestSiteHosting(env,'site'); await seedRenderedRelease(env,sql,objects);
  const send=(req,actor=owner)=>releaseRoute(req,env,actor,'site',ctx);
  const status=async()=> (await send(statusRequest())).json();
  const endpoint='https://forma.test/api/sites/site/publication-domains';
  const options=async()=> (await productionDomainsRoute(new Request(endpoint),env,owner,'site')).json();
  const save=(domain,previous,actor=owner)=>productionDomainsRoute(new Request(endpoint,{
    method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({domain,previous}),
  }),env,actor,'site');
  assert.deepEqual((await options()).domains,[generated,originalHost,chosen,custom].sort());
  assert.equal((await options()).selected,generated);
  await save(originalHost,generated);
  await assert.rejects(save(chosen,originalHost,{...owner,id:'designer'}),e=>e.status===403);
  await assert.rejects(save('foreign.vercel.app',originalHost),e=>e.status===409);
  await assert.rejects(save('https://other.example.org/path',originalHost),e=>e.status===409);
  await send(publish('production','first',{domain:originalHost})); await ctx.finish();
  const first=(await status()).live.production;
  assert.deepEqual(remote.assignments,[[originalHost,'dpl_fixture1']]);
  // Before this migration Vercel automatically pointed every production domain at the same release.
  sql.prepare('UPDATE releases SET target_domain=NULL WHERE id=?').run(first.id);
  remote.aliases.set(chosen,{alias:chosen,uid:'second_alias',projectId:project,deploymentId:'dpl_fixture1'});
  const writes=remote.calls.filter(([method])=>method!=='GET').length;
  await save(chosen,originalHost);
  assert.equal(remote.calls.filter(([method])=>method!=='GET').length,writes);
  assert.deepEqual((await status()).live.production,{...first,host:chosen});
  await assert.rejects(save(custom,originalHost),e=>e.status===409);
  await assert.rejects(send(publish('production','stale',{domain:originalHost})),e=>e.status===409);
  await send(unpublish('production',first.id,'legacy-withdrawal',chosen)); await ctx.finish();
  assert(!remote.aliases.has(chosen)); assert.equal(remote.aliases.get(originalHost).deploymentId,'dpl_fixture1');
  assert.deepEqual(sql.prepare("SELECT domain FROM live_releases WHERE release_id=?").all(first.id).map(r=>r.domain),[originalHost]);
  sql.prepare('INSERT INTO release_assets VALUES(?,?)').run(first.id,'old-image');

  remote.beforeUpload=async()=>{ delete remote.beforeUpload; await save(originalHost,chosen); };
  remote.loseAssignment=true;
  await send(publish('production','second',{domain:chosen})); await ctx.finish();
  assert.equal((await status()).live.production.host,originalHost);
  await processDue(env);
  assert.deepEqual(remote.assignments,[[originalHost,'dpl_fixture1'],[chosen,'dpl_fixture2']]);
  assert(remote.sends.every(body=>body.autoAssignCustomDomains===false));
  assert.equal(remote.aliases.get(originalHost).deploymentId,'dpl_fixture1');
  assert.equal(remote.aliases.get(chosen).deploymentId,'dpl_fixture2');
  assert.equal(remote.sends.length,2);
  assert.equal((await status()).live.production.id,first.id);
  assert(sql.prepare("SELECT 1 FROM live_releases l JOIN release_assets a ON a.release_id=l.release_id WHERE l.domain=? AND a.sha='old-image'").get(originalHost));
  await save(chosen,originalHost);
  const second=(await status()).live.production;
  assert.equal(second.host,chosen); assert.notEqual(second.id,first.id);
  await save(custom,chosen);
  assert.equal((await status()).live.production,undefined);
  await send(publish('production','custom',{domain:custom})); await ctx.finish();
  assert.equal((await status()).live.production.host,custom);
  assert.equal(remote.aliases.get(chosen).deploymentId,'dpl_fixture2');
  assert.equal(sql.prepare("SELECT host FROM site_production_links WHERE site_id='site' AND position=1").get().host,custom);

});

test('deletion during creation keeps its receipt and releases already uploading cannot send after deletion', async t => {
  const { env, sql, objects } = await fixture(t);
  const { requestSiteHosting, processHostingDue, deleteManagedSite, processDue, releaseRoute } = await services();
  const remote = provider(t);
  env.VERCEL_TOKEN = 'fixture-managed-token';
  sql.exec("INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('new','owner','New site',1,1)");
  remote.beforeCreate = async () => {
    assert.equal((await deleteManagedSite(env, 'new', 'owner')).status, 202);
  };
  await requestSiteHosting(env, 'new');
  delete remote.beforeCreate;
  await processHostingDue(env);
  assert.deepEqual(remote.deleted, ['prj_managed1']);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM sites WHERE id='new'").get().n, 0);
  assert.throws(() => sql.exec("INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('new','owner','Resurrected',1,1)"));
  await seedRenderedRelease(env, sql, objects);
  const ctx = runContext();
  await configureDomains(env);
  remote.beforeUpload = async () => {
    assert.equal((await deleteManagedSite(env, 'site', 'owner')).status, 202);
  };
  await releaseRoute(publish('production'), env, owner, 'site', ctx);
  await ctx.finish();
  await processDue(env);
  sql.exec('UPDATE managed_hosting SET next_attempt=0');
  await processHostingDue(env);
  assert.deepEqual(remote.sends, []);
  assert.deepEqual(remote.deleted, ['prj_managed1', 'prj_managed2']);
  assert.equal(objects.size, 0);
});

test('deleting before any create needs no provider token and an uncertain create is found by its ownership mark', async t => {
  const { env, sql } = await fixture(t);
  const { requestSiteHosting, deleteManagedSite } = await services();
  const remote = provider(t);
  sql.exec("INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('unused','owner','Unused',1,1)");
  assert.equal((await deleteManagedSite(env, 'unused', 'owner')).status, 200);
  assert.deepEqual(remote.calls, []);
  env.VERCEL_TOKEN = 'fixture-managed-token';
  remote.loseCreate = true;
  await requestSiteHosting(env, 'site');
  assert.equal(sql.prepare('SELECT project_id FROM managed_hosting').get().project_id, null);
  assert.equal((await deleteManagedSite(env, 'site', 'owner')).status, 200);
  assert.deepEqual(remote.deleted, ['prj_managed1']);
});

test('public status only shares a confirmed production alias while protected deployment URLs stay private', () => {
  const job = { requestId: 'publication', startedAt: Date.now(), state: 'pending' };
  const deployment = {
    id: 'dpl_immutable', projectId: 'prj_site', target: 'production', readyState: 'READY',
    url: 'private-immutable.vercel.app', alias: [], aliasAssigned: false,
  };
  const link = { projectId: 'prj_site', accountId: 'team_forma', teamId: 'team_forma', domain: '' };
  const pending = deploymentResult(job, deployment, link, 'production').run;
  assert.equal(pending.state, 'pending');
  assert.equal(pending.host, undefined);
  const timedOut = deploymentResult({ ...job, readyAt: Date.now() - 100000 }, deployment, link, 'production').run;
  assert.equal(timedOut.state, 'ready');
  assert.equal(timedOut.host, undefined);
  const ready = deploymentResult(job, { ...deployment, alias: ['public-forma.vercel.app'], aliasAssigned: true },
    {...link,domain:'public-forma.vercel.app'}, 'production').run;
  assert.equal(ready.host, 'public-forma.vercel.app');
});

test('an accepted remote delete and a paginated media purge remain pending until both finish', async t => {
  const { env, sql, objects } = await fixture(t);
  const { requestSiteHosting, deleteManagedSite, processHostingDue } = await services();
  const remote = provider(t);
  env.VERCEL_TOKEN = 'fixture-managed-token';
  await requestSiteHosting(env, 'site');
  for (let i = 0; i < 1001; i++) objects.set('assets/site/' + i, 'photo');
  remote.deferDelete = true;
  assert.equal((await deleteManagedSite(env, 'site', 'owner')).status, 202);
  assert.equal(objects.size, 1001);
  remote.deferDelete = false;
  sql.exec('UPDATE managed_hosting SET next_attempt=0');
  await processHostingDue(env);
  assert.equal(objects.size, 1);
  assert.equal(sql.prepare('SELECT remote_deleted FROM managed_hosting').get().remote_deleted, 1);
  delete env.VERCEL_TOKEN;
  sql.exec('UPDATE managed_hosting SET next_attempt=0');
  await processHostingDue(env);
  assert.equal((await deleteManagedSite(env, 'site', 'owner')).status, 200);
  assert.deepEqual(remote.deleted, ['prj_managed1']);
  assert.equal(objects.size, 0);
});

test('an empty managed project stays editable and waits for a configured domain', async t=>{
  const {env,sql,objects}=await fixture(t);
  const {requestSiteHosting,releaseRoute}=await services();
  const remote=provider(t), ctx=runContext();
  remote.emptyProjectDomains=true; env.VERCEL_TOKEN='fixture-managed-token';
  await requestSiteHosting(env,'site');
  const initial=await (await releaseRoute(statusRequest(),env,owner,'site',ctx)).json();
  assert.equal(initial.domain,undefined);
  assert.equal(remote.sends.length,0);
  await seedRenderedRelease(env,sql,objects);
  await assert.rejects(releaseRoute(publish('production','initial',{domain:initial.domain}),env,owner,'site',ctx),e=>e.status===409);
  assert.deepEqual(remote.assignments,[]);
  assert(!remote.calls.some(([method,path])=>method==='POST' && path.endsWith('/domains')));
});

test('automatic staging requires production first and serves a different generated URL for every release',async t=>{
  const {env,sql,objects}=await fixture(t);
  const {requestSiteHosting,releaseRoute,publishedPreview}=await services();
  const remote=provider(t), ctx=runContext();
  env.VERCEL_TOKEN='fixture-managed-token';
  await requestSiteHosting(env,'site');
  await seedRenderedRelease(env,sql,objects);
  const send=req=>releaseRoute(req,env,owner,'site',ctx);
  const view=async()=> (await send(statusRequest())).json();
  const stage=requestId=>send(publish('preview',requestId,{domain:automaticPreviewTarget}));
  const initial=await view(), production=remote.projects.get('prj_managed1').name+'.vercel.app';
  assert.equal(initial.domain,production);
  assert.equal(initial.stagingDomain,automaticPreviewTarget);
  assert.equal(initial.previewEnabled,false);
  await assert.rejects(stage('too-early'),error=>error.status===409);
  assert.equal(remote.sends.length,0);
  await send(publish('production','first',{domain:production})); await ctx.finish();
  const published=await view();
  assert.equal(published.previewEnabled,true);
  assert.equal(published.live.production.host,production);
  await stage('staging-one'); await ctx.finish();
  const first=(await view()).live.preview;
  await stage('staging-two'); await ctx.finish();
  const state=await view(), second=state.live.preview;
  assert.equal(first.host,'version-forma-2.vercel.app');
  assert.equal(second.host,'version-forma-3.vercel.app');
  assert.deepEqual(remote.assignments,[[production,'dpl_fixture1']]);
  assert.deepEqual(remote.sends.map(d=>d.target),['production',undefined,undefined]);
  assert.equal(state.live.production.id,published.live.production.id);
  assert.equal(sql.prepare("SELECT domain FROM live_releases WHERE env='preview'").get().domain,automaticPreviewTarget);
  assert(sql.prepare('SELECT 1 FROM form_publication_origins WHERE host=?').get(second.host));
  assert(!sql.prepare('SELECT 1 FROM form_publication_origins WHERE host=?').get(first.host));
  // The private Forma snapshot and its membership check are independent of hosting deployments.
  await assert.rejects(publishedPreview(env,'site',owner.id),error=>error.status===404);
  await assert.rejects(publishedPreview(env,'site','stranger'),error=>error.status===404);
  remote.aliases.set('shared.example.test',{alias:'shared.example.test',uid:'shared',projectId:'prj_managed1',deploymentId:'dpl_fixture3'});
  await send(unpublish('preview',second.id,'staging-now-aliased',automaticPreviewTarget)); await ctx.finish();
  assert(remote.deployments.has('dpl_fixture3'));
  assert.equal((await view()).runs.preview.state,'unpublish-failed');
  remote.aliases.delete('shared.example.test');
  await send(unpublish('preview',second.id,'withdraw-staging',automaticPreviewTarget)); await ctx.finish();
  assert(!remote.deployments.has('dpl_fixture3'));
  assert(remote.deployments.has('dpl_fixture2'));
  assert.equal((await view()).live.preview,undefined);
  assert.deepEqual((await view()).live.production,published.live.production);
});

test('automatic staging resumes a many-file archive after a temporary upload failure',async t=>{
  const {env,sql,objects}=await fixture(t);
  const {requestSiteHosting,releaseRoute,processDue}=await services();
  const remote=provider(t), ctx=runContext();
  env.VERCEL_TOKEN='fixture-managed-token';
  await requestSiteHosting(env,'site');
  await seedRenderedRelease(env,sql,objects);
  const send=req=>releaseRoute(req,env,owner,'site',ctx);
  const production=remote.projects.get('prj_managed1').name+'.vercel.app';
  await send(publish('production','baseline',{domain:production})); await ctx.finish();
  const liveProduction=(await (await send(statusRequest())).json()).live.production;

  const zip=new JSZip();
  for (let index=0;index<42;index++) zip.file('assets/file-'+index+'.txt','Asset '+index);
  const archive=await zip.generateAsync({type:'arraybuffer'});
  const put=env.FILES.put;
  env.FILES.put=async (key,value,options)=>{
    const stored=await put(key,value,options);
    if (stored && key.endsWith('/manifest.json')) objects.set(key.replace('manifest.json','site.zip'),archive);
    return stored;
  };

  let invocation=0, attempts=0;
  const uploaded=new Map();
  remote.beforeUpload=init=>{
    attempts++;
    if (attempts>12 || (invocation===1 && attempts===1)) throw new TypeError('Connection closed');
    const sha=init.headers.get('x-vercel-digest');
    uploaded.set(sha,(uploaded.get(sha) ?? 0)+1);
  };
  const {id}=await (await send(publish('preview','many-files',{domain:automaticPreviewTarget}))).json();
  await ctx.finish();
  const status=()=>sql.prepare('SELECT state FROM releases WHERE id=?').get(id).state;
  assert.equal(status(),'building');
  assert.equal(remote.sends.length,1);
  const completedFirstBatch=[...uploaded.keys()];
  assert(completedFirstBatch.length>0);
  for (invocation=1; invocation<=12 && status()==='building'; invocation++) {
    attempts=0;
    await processDue(env);
    assert(attempts<=12);
  }
  const live=(await (await send(statusRequest())).json()).live;
  assert.equal(status(),'ready');
  assert.equal(live.preview.host,'version-forma-2.vercel.app');
  assert.deepEqual(live.production,liveProduction);
  assert.equal(remote.sends.length,2);
  assert.equal(remote.sends[1].files.length,42);
  assert(remote.sends[1].files.every(file=>uploaded.has(file.sha)));
  assert(completedFirstBatch.every(sha=>uploaded.get(sha)===1));
});

test('the first staging release initializes an empty project without aliases and retries a lost bootstrap receipt',async t=>{
  const {env,sql,objects}=await fixture(t);
  const {requestSiteHosting,releaseRoute,processDue}=await services();
  const remote=provider(t), ctx=runContext();
  env.VERCEL_TOKEN='fixture-managed-token';
  await requestSiteHosting(env,'site');
  await seedRenderedRelease(env,sql,objects);
  await setDomain(env,'preview',stagingHost);
  const send=req=>releaseRoute(req,env,owner,'site',ctx);
  const initial=await (await send(statusRequest())).json();
  assert.equal(initial.previewEnabled,true);
  assert.equal(initial.stagingDomain,stagingHost);
  assert.equal(initial.domain,remote.projects.get('prj_managed1').name+'.vercel.app');
  await assert.rejects(send(publish('preview','missing',{domain:undefined})),e=>e.status===409);
  remote.loseDeployment=true;
  await send(publish('preview')); await ctx.finish();
  assert.deepEqual(remote.sends.map(d=>d.files),[[{file:'public/404.html',data:'<!doctype html><title>404</title>'}]]);
  assert.equal(remote.sends[0].target,'production');
  assert.equal(remote.sends[0].autoAssignCustomDomains,false);
  assert(!remote.calls.some(([,path])=>path==='/v2/files'));
  assert.equal(remote.aliases.size,0);
  await processDue(env);
  const status=await (await send(statusRequest())).json();
  assert.equal(status.live.preview.host,stagingHost);
  assert.equal(status.live.production,undefined);
  assert.equal(status.history.length,1);
  assert.equal(remote.sends.length,2);
  assert.equal(remote.sends[1].target,undefined);
  assert.equal(remote.sends[1].autoAssignCustomDomains,false);
  assert.deepEqual(remote.assignments,[[stagingHost,'dpl_fixture2']]);
  assert(!JSON.stringify(status).includes('version-forma-'));
  const {id}=status.live.preview;
  await send(unpublish('preview',id)); await ctx.finish();
  assert.equal(remote.aliases.size,0);
  assert.equal((await (await send(statusRequest())).json()).live.preview,undefined);
});

test('each environment pins its selected domain and checks its Vercel assignment again before sending',async t=>{
  const {env,sql,objects}=await fixture(t);
  const {requestSiteHosting,releaseRoute,productionDomainsRoute}=await services();
  const remote=provider(t),ctx=runContext(),projectId='prj_managed1',other='staging-two.vercel.app';
  env.VERCEL_TOKEN='fixture-managed-token';
  await requestSiteHosting(env,'site');
  await seedRenderedRelease(env,sql,objects);
  remote.domains.push({name:other,projectId,verified:true,gitBranch:'other-review'},
    {name:'staging-but-prod.example.test',projectId,verified:true},
    {name:'custom.example.test',projectId,verified:true,customEnvironmentId:'env_custom',gitBranch:'review'},
    {name:'redirect.example.test',projectId,verified:true,gitBranch:'review',redirect:other});
  const options=async()=> (await productionDomainsRoute(new Request(optionsUrl),env,owner,'site')).json();
  const send=req=>releaseRoute(req,env,owner,'site',ctx);
  const view=async()=> (await send(statusRequest())).json();
  await configureDomains(env);
  assert.deepEqual((await options()).stagingDomains,[automaticPreviewTarget,...[stagingHost,other].sort()]);
  await assert.rejects(setDomain(env,'preview','staging-but-prod.example.test',stagingHost),e=>e.status===409);
  await assert.rejects(setDomain(env,'production',stagingHost,productionHost),e=>e.status===409);
  await setDomain(env,'preview',other,stagingHost);
  await assert.rejects(setDomain(env,'preview',stagingHost,''),e=>e.status===409);
  await assert.rejects(send(publish('preview','stale')),e=>e.status===409);
  assert.equal((await options()).selected,productionHost);
  await send(publish('production')); await ctx.finish();
  const pinned=(await view()).live.production;
  await send(publish('preview','other',{domain:other})); await ctx.finish();
  const staged=(await view()).live.preview;
  assert.equal(staged.host,other);
  await assert.rejects(send(publish('preview','other',{domain:stagingHost})),e=>e.status===409);
  await setDomain(env,'preview',stagingHost,other);
  assert.equal((await view()).live.preview,undefined);
  remote.beforeUpload=()=>{delete remote.beforeUpload; delete remote.domains.find(row=>row.name===stagingHost).gitBranch;};
  const {id}=await (await send(publish('preview','moved-before-send'))).json(); await ctx.finish();
  assert.equal(sql.prepare('SELECT state FROM releases WHERE id=?').get(id).state,'failed');
  assert.equal((await view()).stagingDomain,undefined);
  assert.deepEqual((await view()).live.production,pinned);
  assert.equal(remote.aliases.get(other).deploymentId,'dpl_fixture2');
  assert(!remote.aliases.has(stagingHost));
  assert.equal(remote.sends.length,2);
});

test('a mismatched deployment environment or an externally moved alias never gets overwritten',async t=>{
  const {env,sql,objects}=await fixture(t);
  const {requestSiteHosting,releaseRoute}=await services();
  const remote=provider(t),ctx=runContext();
  env.VERCEL_TOKEN='fixture-managed-token';
  await requestSiteHosting(env,'site'); await configureDomains(env); await seedRenderedRelease(env,sql,objects);
  const send=req=>releaseRoute(req,env,owner,'site',ctx);
  const status=async()=> (await send(statusRequest())).json();
  await send(publish('production')); await ctx.finish();
  const prod=(await status()).live.production;
  remote.wrongEnvironment=true;
  await send(publish('preview','wrong-environment')); await ctx.finish();
  assert.equal((await status()).runs.preview.state,'failed');
  assert.equal((await status()).live.preview,undefined);
  assert.deepEqual((await status()).live.production,prod);
  remote.wrongEnvironment=false;
  remote.beforeUpload=()=>remote.aliases.set(stagingHost,{alias:stagingHost,uid:'external-alias',
    projectId:'prj_managed1',deploymentId:'external-deployment'});
  await send(publish('preview','concurrent-change')); await ctx.finish();
  assert.equal((await status()).runs.preview.state,'failed');
  assert.equal(remote.aliases.get(stagingHost).deploymentId,'external-deployment');
  assert.deepEqual(remote.assignments,[[productionHost,'dpl_fixture1']]);
});

test('simultaneous first staging and production requests independently assign only their chosen aliases',async t=>{
  const {env,sql,objects}=await fixture(t);
  const {requestSiteHosting,releaseRoute}=await services();
  const remote=provider(t),ctx=runContext();
  env.VERCEL_TOKEN='fixture-managed-token';
  await requestSiteHosting(env,'site'); await configureDomains(env); await seedRenderedRelease(env,sql,objects);
  const send=req=>releaseRoute(req,env,owner,'site',ctx);
  await Promise.all([send(publish('preview','both')),send(publish('production','both'))]); await ctx.finish();
  const {live}=await (await send(statusRequest())).json();
  assert.equal(live.production.host,productionHost);
  assert.equal(live.preview.host,stagingHost);
  assert.notEqual(live.preview.id,live.production.id);
  assert.equal(remote.deployments.get(remote.aliases.get(productionHost).deploymentId).target,'production');
  assert.equal(remote.deployments.get(remote.aliases.get(stagingHost).deploymentId).target,null);
  assert.deepEqual([...remote.aliases.keys()].sort(),[productionHost,stagingHost].sort());
});

test('a previously live generated project domain can be selected and withdrawn',async t=>{
  const {env,sql}=await fixture(t);
  const {requestSiteHosting,releaseRoute}=await services();
  const remote=provider(t),ctx=runContext(),project='prj_managed1';
  env.VERCEL_TOKEN='fixture-managed-token'; await requestSiteHosting(env,'site');
  const host=remote.projects.get(project).name+'.vercel.app';
  sql.prepare("UPDATE managed_hosting SET domain=? WHERE site_id='site'").run(host);
  sql.prepare(`INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated,host,remote_id)
    VALUES('old-default','site','owner','production',?,0,'ready',1,1,?,'old-deployment')`).run(project,host);
  sql.prepare("INSERT INTO live_releases VALUES('site','production','old-default',?)").run(host);
  remote.aliases.set(host,{alias:host,uid:'default-alias',projectId:project,deploymentId:'old-deployment'});
  const send=req=>releaseRoute(req,env,owner,'site',ctx);
  const state=await (await send(statusRequest())).json();
  assert.equal(state.domain,host); assert.equal(state.live.production.host,host);
  await send(unpublish('production','old-default','withdraw-old',host)); await ctx.finish();
  assert.equal(remote.aliases.size,0);
  assert.equal((await (await send(statusRequest())).json()).live.production,undefined);
});

test('a retry cannot attach a previously prepared manifest to a different domain',async t=>{
  const {env,sql,objects}=await fixture(t);
  const {requestSiteHosting,releaseRoute}=await services();
  const remote=provider(t),ctx=runContext(),other='second.example.test';
  env.VERCEL_TOKEN='fixture-managed-token';
  await requestSiteHosting(env,'site'); await configureDomains(env); await seedRenderedRelease(env,sql,objects);
  remote.domains.push({name:other,verified:true,projectId:'prj_managed1',gitBranch:'next'});
  const put=env.FILES.put;
  env.FILES.put=async(...args)=>{
    const stored=await put(...args);
    if (args[0].endsWith('/manifest.json')) {
      env.FILES.put=put;
      await setDomain(env,'preview',other,stagingHost);
    }
    return stored;
  };
  const send=req=>releaseRoute(req,env,owner,'site',ctx);
  await assert.rejects(send(publish('preview','same')),e=>e.status===409);
  await assert.rejects(send(publish('preview','same',{domain:other})),e=>e.status===409);
  assert.equal(remote.sends.length,0);
  await send(publish('preview','fresh',{domain:other})); await ctx.finish();
  assert.equal(remote.assignments[0][0],other);
});

test('a late alias on a legacy production deployment becomes shareable without another deployment', async t => {
  const { env, sql, objects } = await fixture(t);
  const { requestSiteHosting, processDue, releaseRoute } = await services();
  const remote = provider(t);
  env.VERCEL_TOKEN = 'fixture-managed-token';
  remote.deferAlias = true;
  await requestSiteHosting(env, 'site');
  await seedRenderedRelease(env, sql, objects);
  await configureDomains(env);
  const ctx = runContext();
  await releaseRoute(publish('production'), env, owner, 'site', ctx);
  await ctx.finish();
  sql.exec("UPDATE managed_hosting SET domain=''; UPDATE releases SET ready_at=1,target_domain=NULL WHERE remote_id='dpl_fixture1'");
  remote.deployments.get('dpl_fixture1').readyState='READY';
  await processDue(env);
  const status = async () => (await releaseRoute(statusRequest(), env, owner, 'site', ctx)).json();
  const waiting = await status();
  assert.equal(waiting.runs.production.state, 'ready');
  assert.equal(waiting.live.production.host, '');
  const deployment = remote.deployments.get('dpl_fixture1');
  deployment.alias = [productionHost];
  deployment.aliasAssigned = true;
  remote.aliases.set(productionHost,{uid:'legacy_alias',alias:productionHost,projectId:'prj_managed1',deploymentId:'dpl_fixture1'});
  sql.exec("UPDATE releases SET updated=1 WHERE remote_id='dpl_fixture1'");
  await processDue(env);
  const confirmed = await status();
  assert.equal(confirmed.live.production.host, productionHost);
  assert.equal(confirmed.domain, productionHost);
  assert.equal(remote.sends.length, 1);
});
