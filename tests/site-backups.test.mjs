import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createTestHarness, unstable_splitSqlQuery } from 'wrangler';

const root = fileURLToPath(new URL('..', import.meta.url));
const migrations = new URL('../migrations/', import.meta.url);
const origin = 'http://localhost';
const actor = id => ({ id, name: id, email: id + '@example.test', emailVerified: true });
const page = (id, title) => ({
  id, frames: [{ component: { type: 'wrapper',
    formaPage: { id, name: title, path: id === 'home' ? '/' : '/' + id + '/', seoTitle: '', description: '' },
    components: [{ tagName: 'section', components: [{ tagName: 'p', components: [{ type: 'textnode', content: title }] }] }],
  } }],
});

async function fixture(t) {
  const server = createTestHarness({ root, workers: [{ config: {
    name: 'forma-site-backups-test', main: 'cloud/worker.ts',
    compatibility_date: '2026-11-01', compatibility_flags: ['nodejs_compat'],
    d1_databases: [{ binding: 'DB', database_id: randomUUID(), database_name: 'backups-test' }],
    r2_buckets: [{ binding: 'FILES', bucket_name: 'backups-test-files' }],
    vars: { APP_ORIGIN: origin, LOCAL_MAIL: '1', BETTER_AUTH_SECRET: randomBytes(32).toString('hex'), VERCEL_TOKEN: '' },
  } }] });
  t.after(() => server.close());
  await server.listen();
  const worker = server.getWorker(), { DB: db, FILES: files } = await worker.getEnv();
  for (const name of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
    if (name === '0020_site_backups.sql') {
      await db.batch([
        db.prepare("INSERT INTO user VALUES('former-owner','Former','former@example.test',1,NULL,1,1)"),
        db.prepare("INSERT INTO workspaces(id,owner,name,created) VALUES('existing','former-owner','Existing',1)"),
        db.prepare("INSERT INTO sites(id,workspace_id,name,seq,created,updated) VALUES('never-published','existing','Existing',6,1,1),('empty','existing','Unsynced',0,1,1)"),
        db.prepare("INSERT INTO resources VALUES('never-published','pages','[\"home\"]',6),('never-published','settings','{\"name\":\"Existing\"}',6),('never-published','page/home',?,6)")
          .bind(JSON.stringify(page('home','Existing draft'))),
      ]);
    }
    const sql = await readFile(new URL(name, migrations), 'utf8');
    await db.batch(unstable_splitSqlQuery(sql).map(query => db.prepare(query)));
  }
  const code = await build({ stdin: { resolveDir: root,
    contents: "export {workspaceRoute} from './cloud/workspace'; export {processDueSiteBackups} from './cloud/siteBackups'; export {deleteManagedSite} from './cloud/siteHosting';" },
    bundle: true, write: false, platform: 'node', packages: 'external', format: 'cjs',
  });
  const module = { exports: {} };
  new Function('module','exports','require',code.outputFiles[0].text)(module,module.exports,createRequire(import.meta.url));
  const { workspaceRoute, processDueSiteBackups, deleteManagedSite } = module.exports;
  const env = { DB: db, FILES: files, APP_ORIGIN: origin };
  for (const id of ['owner','manager','designer','reviewer','other'])
    await db.prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,1,1,1)')
      .bind(id, id, id + '@example.test').run();
  await db.prepare("INSERT INTO workspaces(id,owner,name,created) VALUES('ws','owner','Studio',1)").run();
  for (const [user, role] of [['manager','site-manager'],['designer','designer'],['reviewer','reviewer']])
    await db.prepare("INSERT INTO workspace_members VALUES('ws',?,?)").bind(user,role).run();

  async function site(id) {
    const original = {
      pages: ['home'], 'page/home': page('home', 'Original'),
      settings: { name: 'Original', domain: 'old.example', hosting: 'static', language: 'es' },
      'design/assets': [{ src: '/first.png', name: 'First' }], 'design/site': { assetFolders: [{ id: 'first', name: 'First' }] },
      'design/styles': [{ selectors: ['body'], style: { color: 'black' } }],
      collections: ['blog'], 'schema/blog': { id: 'blog', name: 'Blog', fields: [] },
      'entries/blog': ['a'], 'entry/blog/a': { id: 'a', slug: 'original', values: { title: 'Original' } },
    };
    await db.prepare("INSERT INTO sites(id,workspace_id,name,seq,created,updated) VALUES(?,'ws','Original',1,1,1)").bind(id).run();
    const raw = Object.fromEntries(Object.entries(original).map(([key, value]) => [key, JSON.stringify(value)]));
    await db.batch(Object.entries(raw).map(([key, value]) => db.prepare('INSERT INTO resources VALUES(?,?,?,1)').bind(id,key,value)));
    async function route(path, data, user = 'owner', bindings = env) {
      const url = new URL('/api/sites/' + id + '/' + path, origin);
      const request = new Request(url, { method: data === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: data === undefined ? undefined : JSON.stringify(data) });
      const response = await workspaceRoute(request, bindings, actor(user), url.pathname.split('/').slice(2), { waitUntil() {} });
      assert.ok(response.ok, 'Unexpected HTTP status ' + response.status);
      return response.json();
    }
    const row = key => db.prepare('SELECT value,rev FROM resources WHERE site_id=? AND key=?').bind(id, key).first();
    async function edit(values) {
      const edits = await Promise.all(Object.entries(values).map(async ([key, value]) =>
        ({ key, base: (await row(key))?.rev ?? 0, value: value === null ? null : JSON.stringify(value) })));
      return route('sync', { id: randomUUID(), edits });
    }
    async function release(run, environment, state = 'ready', created = 100, extra = {}) {
      await db.prepare(`INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated,request_key,target_domain,withdraws)
        VALUES(?,?,'owner',?,'independent-history',1,?,?,?,?,?,?)`)
        .bind(run,id,environment,state,created,created,extra.requestKey ?? null,extra.domain ?? null,extra.withdraws ?? null).run();
      if (state === 'ready' && !extra.withdraws) await files.put('releases/' + id + '/' + (extra.requestKey ?? run) + '/manifest.json',
        JSON.stringify({ ...raw, 'design/assets': '[]', 'page/home': JSON.stringify(page('home',run)) }));
    }
    return { route, row, edit, release, original, raw };
  }
  return { db, files, worker, env, site, scheduled: now => processDueSiteBackups(env, now), remove: id => deleteManagedSite(env,id,'owner') };
}

const status = value => error => error.status === value;
const pageName = snapshot => snapshot.data.pages[0].frames[0].component.formaPage.name;

test('site backups use immutable archives, site membership and the normal D1 revision stream', async t => {
  const { db, files, worker, env, site, scheduled, remove } = await fixture(t);

  await t.test('migration schedules a baseline for an existing synchronized draft before its first publication', async () => {
    assert.deepEqual(await db.prepare('SELECT site_id,changed_revision FROM site_backup_schedule').all().then(r => r.results),
      [{site_id:'never-published',changed_revision:6}]);
    await scheduled(Date.now());
    assert.deepEqual(await db.prepare('SELECT site_id,revision,kind FROM site_backups').all().then(r => r.results),
      [{site_id:'never-published',revision:6,kind:'automatic'}]);
  });

  await t.test('manual and historical versions paginate by a stable date and ID across current, legacy and reassigned releases', async () => {
    const { route, edit, release } = await site('history');
    await release('old-stage','preview');
    await release('actual-stage','preview','ready',100,{domain:'stage.example'});
    await release('production','production','ready',100,{requestKey:'previous-request'});
    await release('not-ready','production','failed',1000);
    await release('withdrawn','production','unpublished',1500,{withdraws:'production'});
    const request = { requestId: randomUUID() };
    const { backup } = await route('backups', request, 'manager');
    assert.deepEqual([backup.kind,backup.pages,backup.styles,backup.elements,backup.entries], ['manual',1,1,2,1]);
    await edit({ 'page/home': page('home','Latest draft') });
    assert.deepEqual((await route('backups',request,'manager')).backup,backup);
    await assert.rejects(route('backups',request,'owner'),status(409));
    let cursor, ids = [], kinds = [];
    do {
      const result = await route('backups?limit=2' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),undefined,'reviewer');
      assert.equal(result.revision,2);
      ids.push(...result.backups.map(row => row.id));
      kinds.push(...result.backups.map(row => row.kind));
      assert(result.backups.every(row => row.pages === 1 && row.styles === 1 && row.elements === 2 && row.entries === 1));
      cursor = result.nextCursor;
    } while (cursor);
    assert.deepEqual(ids,[backup.id,'r-production','r-old-stage','r-actual-stage']);
    assert.deepEqual(kinds,['manual','publication','preview','staging']);
    assert.equal(await db.prepare('SELECT count(*) AS n FROM release_backup_counts').first('n'),3);
    const preview = id => route('backups/' + id + '/preview',undefined,'reviewer');
    assert.equal(pageName((await preview(backup.id)).snapshot),'Original');
    assert.equal(pageName((await preview('r-production')).snapshot),'production');
    assert.equal(pageName((await preview('r-old-stage')).snapshot),'old-stage');
    const noManifestReads = { ...env, FILES: { get() { throw Error('Counts should already be cached'); } } };
    assert.equal((await route('backups',undefined,'reviewer',noManifestReads)).backups.length,4);
    await assert.rejects(route('backups?cursor=broken'),status(400));
    await assert.rejects(route('backups?limit=100000'),status(400));
    await assert.rejects(route('backups', {requestId:randomUUID()}, 'designer'),status(403));
    await assert.rejects(route('backups/' + backup.id + '/restore', {requestId:randomUUID(),expectedRevision:2}, 'reviewer'),status(403));
    await assert.rejects(route('backups/' + backup.id + '/preview',undefined,'other'),status(404));
    await assert.rejects(route('backups/r-not-ready/preview'),status(404));
    const signedOut = await worker.fetch(origin + '/api/sites/history/backups/' + backup.id + '/preview');
    assert.equal(signedOut.status,401);
    const other = await site('second-site');
    await assert.rejects(other.route('backups/' + backup.id + '/preview'),status(404));
    await assert.rejects(other.route('backups/r-production/preview'),status(404));
  });

  await t.test('restore replaces design and CMS, emits tombstones, keeps operational data and can be undone and replayed', async () => {
    const id = 'restored';
    const { route,row,edit,release,original } = await site(id);
    const { backup } = await route('backups',{requestId:randomUUID()});
    await release('kept-live','production');
    await db.prepare("INSERT INTO live_releases VALUES(?,'production','kept-live','prod.example')").bind(id).run();
    await db.prepare("UPDATE managed_hosting SET domain='prod.example',staging_domain='stage.example' WHERE site_id=?").bind(id).run();
    await db.prepare("INSERT INTO site_assets VALUES(?,'registered-image','image/png')").bind(id).run();
    const {revision:latest} = await edit({
      settings: { name:'Latest', domain:'retained.example',hosting:'vercel',language:'en',favicon:'new.png',seo:{canonicalBase:'https://later.example/base',indexStaging:true} },
      pages:['home','more'], 'page/home':page('home','Latest'), 'page/more':page('more','More'),
      'design/styles':[], 'design/assets': [{src:'/first.png'},{src:'/added.png',formaFolder:'new'}],
      'design/site':{ largeBreakpoints:[], assetFolders:[{id:'first',name:'First'},{id:'new',name:'New'}] },
      'entries/blog':['a','b'],'entry/blog/a':{id:'a',slug:'revised',values:{}},'entry/blog/b':{id:'b',slug:'new',values:{}},
      'thread/home/t':{id:'t',resolved:false,anchor:{x:1,y:1}},
      'message/home/t/m':{id:'m',createdAt:'2026-01-01T00:00:00Z',text:'Discussion survives'},
    });
    const req = { requestId:randomUUID(), expectedRevision:latest };
    const start = await route('backups/' + backup.id + '/restore',req,'manager');
    assert.equal(start.revision,latest+1);
    assert.deepEqual(await route('backups/' + backup.id + '/restore',req,'manager'),start);
    await assert.rejects(route('backups/r-kept-live/restore',req,'manager'),status(409));
    await assert.rejects(route('backups/' + backup.id + '/restore',{requestId:randomUUID(),expectedRevision:latest}),status(409));
    assert.deepEqual(JSON.parse((await row('settings')).value),{name:'Original',domain:'retained.example',hosting:'vercel',language:'es'});
    assert.equal(JSON.parse((await row('page/home')).value).frames[0].component.formaPage.name,'Original');
    assert.equal((await row('page/more')).value,null);
    assert.deepEqual(JSON.parse((await row('entry/blog/a')).value),original['entry/blog/a']);
    assert.deepEqual(await row('entry/blog/b'),{value:null,rev:start.revision});
    assert.equal(JSON.parse((await row('message/home/t/m')).value).text,'Discussion survives');
    assert.equal((await row('message/home/t/m')).rev,latest);
    assert.deepEqual(JSON.parse((await row('design/assets')).value).map(asset => asset.src),['/first.png','/added.png']);
    assert.deepEqual(JSON.parse((await row('design/site')).value).assetFolders.map(folder => folder.id),['first','new']);
    const sync = await route('sync?since=' + latest);
    assert.equal(sync.until,start.revision);
    assert(sync.rows.some(resource => resource.key === 'page/more' && resource.value === null && resource.rev === start.revision));
    assert(!sync.rows.some(resource => resource.key.startsWith('message/') || resource.key.startsWith('thread/')));
    assert.deepEqual(await db.prepare('SELECT domain,staging_domain FROM managed_hosting WHERE site_id=?').bind(id).first(),
      {domain:'prod.example',staging_domain:'stage.example'});
    assert.equal(await db.prepare('SELECT release_id FROM live_releases WHERE site_id=?').bind(id).first('release_id'),'kept-live');
    assert.equal(await db.prepare('SELECT count(*) AS n FROM releases WHERE site_id=?').bind(id).first('n'),1);
    assert.equal(await db.prepare('SELECT count(*) AS n FROM site_assets WHERE site_id=?').bind(id).first('n'),1);
    assert.equal(await db.prepare("SELECT count(*) AS n FROM audit WHERE site_id=? AND event='backup.restore'").bind(id).first('n'),1);
    const before = (await route('backups')).backups.filter(version => version.kind==='before-restore');
    assert.deepEqual(before.map(version => version.id),[start.previousBackupId]);
    const privateSnapshot = (await route('backups/' + start.previousBackupId + '/preview')).snapshot;
    assert.equal(pageName(privateSnapshot),'Latest');
    assert.equal(privateSnapshot.data.pages[0].frames[0].component.formaComments,undefined);
    await route('backups/' + start.previousBackupId + '/restore',{requestId:randomUUID(),expectedRevision:start.revision});
    assert.deepEqual(JSON.parse((await row('settings')).value).seo, {canonicalBase:'https://later.example/base',indexStaging:true});
    assert.deepEqual(JSON.parse((await row('pages')).value),['home','more']);
    assert.deepEqual(JSON.parse((await row('entries/blog')).value),['a','b']);
    const afterUndo = (await route('backups')).revision;
    await route('backups/r-kept-live/restore',{requestId:randomUUID(),expectedRevision:afterUndo});
    assert.equal(JSON.parse((await row('page/home')).value).frames[0].component.formaPage.name,'kept-live');
    assert.equal(JSON.parse((await row('design/assets')).value).length,2);
  });

  await t.test('review links return only renderable pages, reachable components, bound CMS fields and referenced records', async () => {
    const {route,edit,row} = await site('private-preview');
    const article = page('home','Articles');
    const root = article.frames[0].component;
    const custom = encodeURIComponent(JSON.stringify([{name:'',value:'',nameField:'attribute',valueField:'edition'}]));
    root.components = [{ attributes: { 'data-forma-collection':'blog', 'data-forma-filter-field':'featured' }, components:[
      { __symbol:'author-link' }, {tagName:'h2',attributes:{'data-forma-bind-heading':'level','data-forma-custom-attributes':custom}},
      '<div data-forma-bind-visibility="visible"></div>',
    ] }, '<div data-forma-collection="blog" data-forma-filter-field="topic"></div>',
    '<select data-forma-options-collection="options"></select>'];
    const hiddenTemplate = page('template','Private template');
    Object.assign(hiddenTemplate.frames[0].component.formaPage,{kind:'template',path:''});
    const fields = [{key:'title',name:'Title',type:'text'},{key:'author',name:'Author',type:'reference',collectionId:'people'},
      {key:'level',name:'Level',type:'number'},{key:'attribute',name:'Attribute',type:'text'},{key:'edition',name:'Edition',type:'text'},
      {key:'visible',name:'Visible',type:'switch'},{key:'pay',name:'Payroll',type:'number'},
      {key:'featured',name:'Featured',type:'switch'},{key:'topic',name:'Topic',type:'text'}];
    const publicValues = {title:'Article',author:'used',level:'3',attribute:'data-edition',edition:'November',visible:'true',featured:'true',topic:'Travel'};
    await edit({
      pages:['home','template'],'page/home':article,'page/template':hiddenTemplate,
      'design/symbols':[{attributes:{id:'author-link','data-forma-bind-text':'author'}},{attributes:{id:'unplaced'},content:'Private component'}],
      'design/dataSources':[{id:'forma-lists',records:[{id:'obsolete',secret:'Unrelated former data'}]}],
      collections:['blog','people','internal','options'],'schema/blog':{id:'blog',name:'News',fields},
      'entry/blog/a':{id:'a',slug:'original',values:{...publicValues,pay:'Private field'}},
      'schema/people':{id:'people',name:'People',fields:[{key:'name',name:'Name',type:'text'}]},
      'entries/people':['used','private'],'entry/people/used':{id:'used',slug:'used',values:{name:'Featured author'}},
      'entry/people/private':{id:'private',slug:'private',values:{name:'Unreferenced person'}},
      'schema/internal':{id:'internal',name:'Confidential',fields:[]},'entries/internal':['secret'],
      'entry/internal/secret':{id:'secret',slug:'secret',values:{title:'Private collection'}},
      'schema/options':{id:'options',name:'Options',fields:[{key:'title',name:'Title',type:'text'},{key:'note',name:'Note',type:'text'}]},
      'entries/options':['a'],'entry/options/a':{id:'a',slug:'a',values:{title:'Visible option',note:'Private option note'}},
    });
    const {backup} = await route('backups',{requestId:randomUUID()});
    assert.equal(backup.entries,5);
    const {snapshot} = await route('backups/' + backup.id + '/preview',undefined,'reviewer');
    assert.deepEqual(snapshot.data.pages.map(page => page.id),['home']);
    assert.deepEqual(snapshot.data.assets,[]);
    assert.deepEqual(snapshot.data.dataSources,[]);
    assert.deepEqual(snapshot.data.symbols.map(node => node.attributes.id),['author-link']);
    const details = snapshot.data.pages[0].frames[0].component.formaSite;
    assert.equal(details.assetFolders,undefined);
    assert.deepEqual(details.collections.map(collection => collection.id),['blog','people','options']);
    assert.deepEqual(details.collections[0].entries[0].values,publicValues);
    assert.deepEqual(details.collections[1].entries.map(entry => entry.id),['used']);
    assert.deepEqual(details.collections[2].entries[0].values,{title:'Visible option'});
    const text = JSON.stringify(snapshot);
    for (const value of ['Private field','Unreferenced person','Private collection','Private component','Private option note','Unrelated former data','/first.png'])
      assert(!text.includes(value));
    const { revision } = await edit({'entry/internal/secret':{id:'secret',slug:'secret',values:{title:'Updated private value'}}});
    await route('backups/' + backup.id + '/restore',{requestId:randomUUID(),expectedRevision:revision});
    assert.equal(JSON.parse((await row('entry/internal/secret')).value).values.title,'Private collection');
  });

  await t.test('a historical backup cannot recreate a permanently deleted CMS record', async () => {
    const { route,row } = await site('permanent-cms-delete');
    const { backup } = await route('backups',{requestId:randomUUID()});
    const entry = await row('entry/blog/a');
    const deletion = await route('cms/lifecycle',{requestId:randomUUID(),action:'delete',entries:[{key:'entry/blog/a',revision:entry.rev}]});
    await route('backups/'+backup.id+'/restore',{requestId:randomUUID(),expectedRevision:deletion.revision});
    assert.equal((await row('entry/blog/a')).value,null);
    assert.deepEqual(JSON.parse((await row('entries/blog')).value),[]);
  });

  await t.test('a concurrent edit, revoked role or unavailable archive cannot partially restore the draft', async () => {
    const id = 'races', {route,edit,row} = await site(id);
    const {backup} = await route('backups',{requestId:randomUUID()});
    const latest = await edit({'page/home':page('home','Newer')});
    const prefix = 'releases/' + id + '/.backups/';
    const losing = callback => ({...env,FILES:{
      get: key => files.get(key), delete: key => files.delete(key),
      async put(key,value,options) { const write = await files.put(key,value,options); await callback(); return write; },
    }});
    const race = losing(() => edit({'page/home':page('home','Concurrent')}));
    const go = (revision, bindings = env, user = 'owner') => route('backups/' + backup.id + '/restore',
      {requestId:randomUUID(),expectedRevision:revision},user,bindings);
    await assert.rejects(go(latest.revision,race),status(409));
    assert.equal((await route('backups')).backups.length,1);
    assert.equal((await files.list({prefix})).objects.length,1);
    assert.equal(JSON.parse((await row('page/home')).value).frames[0].component.formaPage.name,'Concurrent');
    const downgrade = losing(() => db.prepare("UPDATE workspace_members SET role='designer' WHERE workspace_id='ws' AND user_id='manager'").run());
    await assert.rejects(go(latest.revision+1,downgrade,'manager'),status(403));
    assert.equal((await files.list({prefix})).objects.length,1);
    await files.delete(prefix + backup.id + '.json');
    await assert.rejects(go(latest.revision+1),status(409));
    assert.equal((await route('backups')).revision,latest.revision+1);
  });

  await t.test('automatic checkpoints survive a closed editor, skip comments and identical content, and retain pending edits', async () => {
    const {route,edit} = await site('autosaved');
    const now = Date.now(), interval = 15 * 60_000;
    const automatic = async () => (await route('backups')).backups.filter(row => row.kind==='automatic');
    await scheduled(now);
    assert.equal((await automatic()).length,1);
    await edit({'thread/home/t':{id:'t',resolved:false,anchor:{x:0,y:0}}});
    await scheduled(now + interval);
    assert.equal((await automatic()).length,1);
    const latest = { 'page/home':page('home','Saved while editing') };
    await edit(latest);
    await scheduled(now + interval - 1);
    assert.equal((await automatic()).length,1);
    await Promise.all([scheduled(now + interval),scheduled(now + interval)]);
    const versions = await automatic();
    assert.equal(versions.length,2);
    assert.equal(pageName((await route('backups/' + versions[0].id + '/preview')).snapshot),'Saved while editing');
    await edit({'page/home':page('home','Transient')});
    await edit(latest);
    await scheduled(now + 2 * interval);
    assert.equal((await automatic()).length,2);
    await edit({'page/home':page('home','Another change')});
    await scheduled(now + 3 * interval);
    assert.equal((await automatic()).length,3);
  });

  await t.test('lost storage acknowledgements and an in-flight capture during site deletion leave no orphaned archive', async () => {
    const id = 'deleting', {route,release} = await site(id);
    const prefix = 'releases/' + id + '/';
    const override = put => ({...env,FILES:{put,delete:key => files.delete(key)}});
    const lost = override(async (key,value,options) => {
      await files.put(key,value,options);
      throw Error('Storage acknowledgement lost');
    });
    await assert.rejects(route('backups',{requestId:randomUUID()},'owner',lost),/acknowledgement lost/);
    assert.equal((await files.list({prefix})).objects.length,0);
    await route('backups',{requestId:randomUUID()});
    await release('cleanup-history','preview');
    await route('backups');
    const late = override(async (key,value,options) => {
      assert.equal((await remove(id)).status,200);
      return files.put(key,value,options);
    });
    await assert.rejects(route('backups',{requestId:randomUUID()},'owner',late),status(404));
    assert.equal((await files.list({prefix})).objects.length,0);
    assert.equal(await db.prepare('SELECT count(*) AS n FROM site_backups WHERE site_id=?').bind(id).first('n'),0);
    assert.equal(await db.prepare('SELECT count(*) AS n FROM site_backup_schedule WHERE site_id=?').bind(id).first('n'),0);
    assert.equal(await db.prepare("SELECT count(*) AS n FROM release_backup_counts WHERE release_id='cleanup-history'").first('n'),0);
  });
});
