import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import JSZip from 'jszip';
import { createTestHarness, unstable_splitSqlQuery } from 'wrangler';

const root = fileURLToPath(new URL('..', import.meta.url));
const migrations = new URL('../migrations/', import.meta.url);
const owner = { id: 'owner', name: 'Owner', email: 'owner@example.test', emailVerified: true };
const editor = { id: 'editor', name: 'Editor', email: 'editor@example.test', emailVerified: true };
const site = 'example';
const project = 'prj_fixture';
const team = 'team_fixture';
const domain = 'public-site.vercel.app';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1HsAAAAASUVORK5CYII=', 'base64');
const hash = value => createHash('sha256').update(value).digest('hex');
const permissionError = error => error.status === 403;
const request = (path, method = 'GET', data) => new Request('http://localhost/api/' + path, {
  method, headers: { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data),
});

async function fixture(t) {
  const server = createTestHarness({ root, workers: [{ config: {
    name: 'forma-role-permissions', main: 'cloud/worker.ts', compatibility_date: '2026-11-01', compatibility_flags: ['nodejs_compat'],
    d1_databases: [{ binding: 'DB', database_id: randomUUID(), database_name: 'role-test' }],
    r2_buckets: [{ binding: 'FILES', bucket_name: 'role-test-files' }],
    vars: { APP_ORIGIN: 'http://localhost', LOCAL_MAIL: '1', BETTER_AUTH_SECRET: randomBytes(32).toString('hex'), VERCEL_TOKEN: '' },
  }}] });
  t.after(() => server.close());
  await server.listen();
  const runtime = await server.getWorker().getEnv();
  const apiCode = await build({
    stdin: { resolveDir: root, contents: "export {workspaceRoute} from './cloud/workspace'; export {assetRoute,storeFontAsset} from './cloud/assets'; export {releaseRoute,processDue} from './cloud/releases'; export {deliverCommentMentions} from './cloud/commentMentions';" },
    bundle: true, format: 'cjs', platform: 'node', packages: 'external', write: false,
  });
  const module = {exports:{}};
  new Function('module','exports','require',apiCode.outputFiles[0].text)(module,module.exports,createRequire(import.meta.url));
  const api = module.exports;
  const db = runtime.DB;
  for (const file of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
    const contents = await readFile(new URL(file,migrations),'utf8');
    await db.batch(unstable_splitSqlQuery(contents).map(q => db.prepare(q)));
  }
  await db.batch([owner, editor].map(user =>
    db.prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,1,1,1)').bind(user.id,user.name,user.email)));
  const env = { ...runtime, DB: db, FILES: runtime.FILES, APP_ORIGIN: 'http://localhost', LOCAL_MAIL: '1' };
  const pending = [];
  const ctx = { waitUntil: task => pending.push(task) };
  async function route(path, method = 'GET', data, user = editor) {
    return api.workspaceRoute(request(path,method,data),env,user,path.split('/'),ctx);
  }
  const role = value => db.prepare("INSERT INTO workspace_members VALUES('ws',?,?) ON CONFLICT DO UPDATE SET role=excluded.role")
    .bind(editor.id,value).run();
  async function row(key) { return db.prepare('SELECT value,rev FROM resources WHERE site_id=? AND key=?').bind(site,key).first(); }
  async function sync(key,value,user=editor) {
    const old = await row(key);
    return route('sites/' + site + '/sync','POST',{id:randomUUID(),edits:[
      {key,base:old?.rev ?? 0,value:value===null?null:JSON.stringify(value)},
    ]},user);
  }
  await db.prepare("INSERT INTO workspaces(id,owner,name,created) VALUES('ws',?,'Studio',1)").bind(owner.id).run();
  await db.prepare("INSERT INTO sites(id,workspace_id,name,created,updated) VALUES(?,'ws','Sitio',1,1)").bind(site).run();
  const home = {id:'home',name:'Inicio',frames:[{component:{
    type:'wrapper',formaPage:{id:'home',name:'Inicio',path:'/',seoTitle:'',description:''},components:[],
  }}]};
  for (const [key,value] of Object.entries({
    settings:{name:'Sitio'}, pages:['home'], 'page/home':home, collections:['blog'], 'schema/blog':{id:'blog',name:'Blog',fields:[]},
    'design/symbols':[{tagName:'section',name:'Banner',attributes:{id:'comp-root'},__symbols:[],
      components:[{tagName:'h2',attributes:{id:'comp-child'},__symbols:[],content:'Hola'}]}],
  })) await sync(key,value,owner);
  return { db,env,api,ctx,pending,role,row,route,sync };
}

test('font uploads, private reads and historical restores respect the site role and registered files', async t => {
  const { db, env, api, role, row, route, sync } = await fixture(t);
  const binary = await readFile(new URL('./fixtures/forma-test.woff2', import.meta.url));
  const sha = hash(binary), src = '/api/sites/' + site + '/assets/' + sha;
  const file = { src, format: 'woff2', size: binary.length };
  const family = { id: 'example-font', name: 'Example', source: 'custom', fallback: ['system-ui'],
    faces: [{ weight: 400, style: 'normal', display: 'swap', files: [file] }] };
  const upload = (value, mime, digest = hash(value), extra = {}) => api.assetRoute(new Request('http://localhost' + src, {
    method: 'PUT', body: value, headers: { 'Content-Type': mime, ...extra },
  }), env, site, digest, editor);
  const read = (user, method = 'GET') => api.assetRoute(new Request('http://localhost' + src, { method }), env, site, sha, user);
  const save = fonts => sync('settings', { name: 'Sitio', fonts });
  const backup = async () => (await (await route('sites/' + site + '/backups', 'POST', { requestId: randomUUID() }, owner)).json()).backup;
  const restore = async (id, revision) => (await (await route('sites/' + site + '/backups/' + id + '/restore', 'POST',
    { requestId: randomUUID(), expectedRevision: revision }, owner)).json());

  const old = await backup();
  for (const limited of ['designer', 'marketer', 'content-editor', 'reviewer']) {
    await role(limited);
    await assert.rejects(upload(binary, 'font/woff2'), permissionError);
    await assert.rejects(api.storeFontAsset(env, site, editor, binary, 'woff2'), permissionError);
    await assert.rejects(save([family]), permissionError);
  }
  assert.equal(await env.FILES.head('assets/' + site + '/' + sha), null);
  await role('site-manager');
  await assert.rejects(save([family]), error => error.status === 400);
  await assert.rejects(upload(png, 'font/woff2'), error => error.status === 422);
  await assert.rejects(upload(binary, 'font/woff'), error => error.status === 422);
  await assert.rejects(upload(binary, 'font/woff2', '0'.repeat(64)), error => error.status === 422);
  await assert.rejects(upload(binary, 'font/woff2', sha, { 'Content-Length': String(8 * 1024 * 1024 + 1) }), error => error.status === 413);
  assert.equal((await upload(binary, 'font/woff2')).status, 200);
  assert.deepEqual(await api.storeFontAsset(env, site, owner, binary, 'woff2'), file);
  assert.equal((await upload(png, 'image/png')).status, 200);
  const largeLibrary = Array.from({ length: 20 }, (_, index) => ({ ...family, id: 'fixture-' + index, name: 'Fixture ' + index,
    license: { name: 'Fixture license', text: '\\'.repeat(16_000) } }));
  await assert.rejects(sync('settings', { name: 'Sitio', fonts: largeLibrary, seo: { llmsText: '\\'.repeat(100_000) } }),
    error => error.status === 413);
  for (const incorrect of [
    { ...file, src: '/api/sites/foreign/assets/' + sha }, { ...file, src: '/api/sites/' + site + '/assets/' + hash(png) },
    { ...file, format: 'otf' }, { ...file, size: file.size - 1 }, { ...file, src: 'data:font/woff2;base64,' + binary.toString('base64') },
    { ...file, src: 'https://example.test/fonts.woff2' },
  ]) {
    await assert.rejects(save([{ ...family, faces: [{ ...family.faces[0], files: [incorrect] }] }]), error => error.status === 400);
  }
  await save([family]);
  const installed = await backup();
  const emptied = await (await save([])).json();
  await role('designer');
  await assert.rejects(sync('design/site', { fonts: [family] }), permissionError);
  await role('reviewer');
  const privateResponse = await read(editor);
  assert.equal(privateResponse.headers.get('Content-Type'), 'font/woff2');
  assert.match(privateResponse.headers.get('Cache-Control'), /private/);
  assert.deepEqual(Buffer.from(await privateResponse.arrayBuffer()), binary);
  assert.equal((await read(editor, 'HEAD')).headers.get('Content-Length'), String(binary.length));
  await assert.rejects(read({ ...editor, id: 'outsider' }), error => error.status === 404);
  await assert.rejects(read(undefined), error => error.status === 404);
  const restored = await restore(installed.id, emptied.revision);
  assert.deepEqual(JSON.parse((await row('settings')).value).fonts, [family]);
  await restore(old.id, restored.revision);
  assert.equal(JSON.parse((await row('settings')).value).fonts, undefined);
  assert.equal(await db.prepare('SELECT mime FROM site_assets WHERE site_id=? AND sha=?').bind(site, sha).first('mime'), 'font/woff2');
  assert.deepEqual(Buffer.from(await (await read(owner)).arrayBuffer()), binary);

  // A role change while R2 is receiving a new file cannot register that upload.
  await role('site-manager');
  const late = await readFile(new URL('./fixtures/forma-test.otf', import.meta.url));
  const revoked = { ...env, FILES: { async put(...args) { await role('designer'); return env.FILES.put(...args); } } };
  await assert.rejects(api.storeFontAsset(revoked, site, editor, late, 'otf'), permissionError);
  assert.equal(await db.prepare('SELECT 1 FROM site_assets WHERE site_id=? AND sha=?').bind(site, hash(late)).first(), null);
  await assert.rejects(api.assetRoute(new Request('http://localhost/asset'), env, site, hash(late), owner), error => error.status === 404);
});

test('mention suggestions and deliveries use effective site access, survive sync replays and identify the exact thread',async t=>{
  const {db,env,api,ctx,pending,role,row,route,sync}=await fixture(t);
  await role('reviewer');
  const person={id:'sol',name:'Sol',email:'sol@example.test',emailVerified:true};
  const stranger={...person,id:'other',email:'other@example.test'};
  const limited={...person,id:'cms',email:'cms@example.test'};
  for(const user of [person,stranger,limited])
    await db.prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,1,1,1)').bind(user.id,user.name,user.email).run();
  await db.prepare("INSERT INTO members(site_id,user_id,role) VALUES(?,'sol','reviewer'),(?,'cms','content-editor')").bind(site,site).run();
  await db.prepare("INSERT INTO account_profiles(user_id,username) VALUES('sol','sole')").run();
  const directory=async (who,q='') => (await api.workspaceRoute(request('sites/example/mention-candidates?q='+encodeURIComponent(q)),env,who,['sites',site,'mention-candidates'],ctx)).json();
  assert.deepEqual((await directory(editor,'ole')).people,[{id:'sol',name:'Sol',username:'sole'}]);
  assert.deepEqual((await directory(editor)).people.map(p=>p.id).sort(),['editor','owner','sol']);
  await assert.rejects(directory(stranger),e=>e.status===404);
  await assert.rejects(directory(limited),e=>e.status===403);
  await sync('thread/home/t',{id:'t',device:'desktop',anchor:{x:.5,y:5},resolved:false});
  const key='message/home/t/m';
  const message={id:'m',author:'Falso',authorId:'stranger',createdAt:new Date().toISOString(),text:'@Sol, @Sol y @Otro',
    mentions:[{userId:'sol',start:0,end:4},{userId:'sol',start:6,end:10},{userId:'other',start:13,end:18}]};
  const mutation={id:randomUUID(),edits:[{key,base:0,value:JSON.stringify(message)}]};
  const send=()=>route('sites/example/sync','POST',mutation);
  await send(); await Promise.all(pending.splice(0));
  assert.equal((await (await send()).json()).replayed,true);
  assert.deepEqual(JSON.parse((await row(key)).value).mentions.map(m=>m.userId),['sol','sol']);
  const mail=async()=> (await db.prepare("SELECT recipient,url FROM local_mail WHERE subject='Te mencionaron en Forma' ORDER BY id").all()).results;
  assert.deepEqual(await mail(),[{recipient:person.email,url:'http://localhost/#/sitios/example/revision/home/t/m'}]);
  await sync(key,{...message,text:'Sin mención',mentions:[]});
  await sync(key,message); await Promise.all(pending.splice(0)); assert.equal((await mail()).length,1);
  await sync('message/home/t/plain',{...message,id:'plain',text:'@Sol',mentions:undefined});
  await assert.rejects(sync('message/home/t/bad',{...message,id:'bad',mentions:[{userId:'sol',start:1,end:3}]}),e=>e.status===400);
  await sync('message/home/t/reply',{...message,id:'reply'}); await Promise.all(pending.splice(0));
  assert.equal((await mail()).length,2);

  // Simulate a delivery accepted before the Worker could record the receipt.
  await db.prepare("UPDATE comment_mention_notifications SET due_at=0").run();
  await Promise.all([api.deliverCommentMentions(env),api.deliverCommentMentions(env)]);
  assert.equal((await mail()).length,2);
});

test('mention delivery retries a transport failure with one provider key and rechecks access before sending',async t=>{
  const {db,env,api,pending,role,sync}=await fixture(t);
  await role('reviewer');
  await sync('thread/home/notice',{id:'notice',device:'desktop',anchor:{x:0,y:2},resolved:false});
  Object.assign(env,{APP_ORIGIN:'https://forma.example.test',LOCAL_MAIL:'',RESEND_API_KEY:'fixture',MAIL_FROM:'forma@example.test'});
  const realFetch=globalThis.fetch, calls=[]; let fail=true;
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    if(String(url)!=='https://api.resend.com/emails') return realFetch(url,init);
    calls.push({key:new Headers(init.headers).get('Idempotency-Key'),body:JSON.parse(init.body),redirect:init.redirect});
    return Response.json({}, {status:fail?503:200});
  });
  const message={id:'first',createdAt:new Date().toISOString(),text:'@Editor',mentions:[{userId:editor.id,start:0,end:7}]};
  await sync('message/home/notice/first',message,owner); await Promise.all(pending.splice(0));
  assert.equal(calls.length,1);
  fail=false;
  await db.prepare('UPDATE comment_mention_notifications SET due_at=0').run();
  await api.deliverCommentMentions(env); assert.deepEqual(calls[1],calls[0]);
  assert(calls[0].key); assert.equal(calls[0].redirect,'manual'); assert.deepEqual(calls[0].body.to,[editor.email]);
  assert.match(calls[0].body.text,/Owner.*Inicio.*Sitio/s);
  assert.match(calls[0].body.html,/#\/sitios\/example\/revision\/home\/notice/);
  fail=true;
  await sync('message/home/notice/second',{...message,id:'second'},owner); await Promise.all(pending.splice(0));
  await role('content-editor'); fail=false;
  await db.prepare('UPDATE comment_mention_notifications SET due_at=0 WHERE due_at IS NOT NULL').run();
  await api.deliverCommentMentions(env); assert.equal(calls.length,3);
});

test('offline message batches wait for their page and thread and use the current mentions before delivery',async t=>{
  const {db,env,api,pending,role,sync}=await fixture(t);
  await role('designer');
  const key='message/pricing/details/first';
  const message={id:'first',createdAt:new Date().toISOString(),text:'@Owner y @Editor',mentions:[
    {userId:owner.id,start:0,end:6},{userId:editor.id,start:9,end:16},
  ]};
  const inbox=async()=> (await db.prepare("SELECT recipient FROM local_mail WHERE subject='Te mencionaron en Forma' ORDER BY recipient").all()).results;
  const retry=async()=>{
    await db.prepare('UPDATE comment_mention_notifications SET due_at=0 WHERE due_at IS NOT NULL').run();
    await api.deliverCommentMentions(env);
  };
  await sync(key,message,owner); await Promise.all(pending.splice(0));
  assert.deepEqual(await inbox(),[]);
  await sync('thread/pricing/details',{id:'details',device:'desktop',anchor:{x:0,y:2},resolved:false},owner);
  await retry(); assert.deepEqual(await inbox(),[]);
  await sync(key,{...message,text:'Revisar con @Editor',mentions:[{userId:editor.id,start:12,end:19}]},owner);
  const page={id:'pricing',name:'Precios',path:'/precios/',seoTitle:'',description:''};
  await sync('page/pricing',{id:page.id,name:page.name,frames:[{component:{type:'wrapper',formaPage:page}}]},owner);
  await sync('pages',['home',page.id],owner);
  await retry();
  assert.deepEqual(await inbox(),[{recipient:editor.email}]);
});

test('card previews return ordered draft pages and a bounded CMS sample after checking site access', async t => {
  const {env,api,ctx,role,sync} = await fixture(t);
  const preview = async (query = '', actor = editor) => (await api.workspaceRoute(request('sites/example/card-preview'+query),
    env,actor,['sites','example','card-preview'],ctx)).json();
  await assert.rejects(preview(), error => error.status === 404);
  const entryIds = Array.from({length:15},(_,i) => 'story-' + i);
  for (const id of entryIds) await sync('entry/blog/'+id,{id,slug:id,values:{title:id}},owner);
  await sync('entries/blog',entryIds,owner);
  await role('reviewer');
  const result = await preview();
  assert.equal(result.next,null);
  const wrapper = result.snapshot.data.pages[0].frames[0].component;
  assert.equal(wrapper.formaPage.path,'/');
  assert.deepEqual(wrapper.formaSite.collections[0].entries.map(entry => entry.id),entryIds.slice(0,12));
  assert.deepEqual(result.snapshot.data.assets,[]);
  assert.deepEqual(await preview('?known='+result.seq),{seq:result.seq,unchanged:true});
  await assert.rejects(preview('?known='+result.seq,{...editor,id:'outsider'}),error => error.status === 404);
  await assert.rejects(preview('?offset=-1'),error => error.status===400);
});

test('each site role can write only its permitted documents and commands', async t => {
  const {db,env,api,role,row,route,sync} = await fixture(t);
  const created = await (await route('workspaces','POST',{name:'Nueva'},owner)).json();
  assert.equal(created.defaultInviteRole,'reviewer');
  const actions = [
    ['design/styles',[]], ['schema/blog',{id:'blog',name:'Blog',fields:[]}],
    ['entry/blog/post',{id:'post',slug:'post',values:{heading:'Hola'}}], ['settings',{name:'Sitio',seo:{generateSitemap:false}}],
  ];
  const matrix = {
    admin:[true,true,true,true], 'site-manager':[true,true,true,true], designer:[true,true,true,false],
    marketer:[false,false,false,false], 'content-editor':[false,false,true,false], reviewer:[false,false,false,false],
  };
  for (const [assigned,expected] of Object.entries(matrix)) {
    await role(assigned);
    assert.equal((await route('sites/example/sync')).status,200);
    for (const [index,[key,value]] of actions.entries()) {
      if (expected[index]) assert.equal((await sync(key,value)).status,200);
      else await assert.rejects(sync(key,value), permissionError);
    }
    const upload = () => api.assetRoute(new Request('http://localhost/asset',{method:'PUT',body:png,headers:{'Content-Type':'image/png'}}),
      env,site,hash(png),editor);
    if (expected[0]) assert.equal((await upload()).status,200);
    else await assert.rejects(upload(),permissionError);
    const member = () => route('sites/example/members');
    if (assigned==='admin'||assigned==='site-manager') assert.equal((await member()).status,200);
    else await assert.rejects(member(),permissionError);
    const workspaceManagement = () => route('workspaces/ws','PATCH',{name:'Equipo'});
    if (assigned==='admin') assert.equal((await workspaceManagement()).status,200);
    else await assert.rejects(workspaceManagement(),permissionError);
  }
  await role('designer');
  await assert.rejects(sync('design/site',{favicon:'changed'}),permissionError);
  await assert.rejects(sync('design/site',{seo:{indexStaging:true}}),permissionError);
  await assert.rejects(sync('settings',{name:'Sitio',seo:{canonicalBase:'relative-url'}},owner), error => error.status === 400);
  await sync('design/site',{ largeBreakpoints: ['wide1280', 'wide1440', 'wide1920'] });
  await sync('design/site',{ largeBreakpoints: { added: ['wide1440'] } });
  await assert.rejects(sync('design/site',{largeBreakpoints:{added:['mobile']}}), error => error.status === 400);
  await assert.rejects(sync('design/site',{largeBreakpoints:['unknown-size']}), error => error.status === 400);
  await role('content-editor');
  await sync('entries/blog',['post']);
  await assert.rejects(sync('entry/blog/post',{id:'post',slug:'ruta con espacios',values:{}}),error=>error.status===400);
  await assert.rejects(sync('page/home',JSON.parse((await row('page/home')).value)),permissionError);
  await assert.rejects(sync('entry/missing/record',{id:'record',slug:'record',values:{}}),error=>[403,404].includes(error.status));
  await role('reviewer');
  const thread = {id:'thread',device:'desktop',resolved:false,anchor:{x:0.5,y:25}};
  const message = {id:'mine',text:'Revisado',author:'Otra',authorId:owner.id,createdAt:new Date().toISOString()};
  await sync('thread/home/thread',thread);
  await sync('message/home/thread/mine',message);
  assert.equal(JSON.parse((await row('message/home/thread/mine')).value).authorId,editor.id);
  await sync('message/home/thread/mine',{...message,text:'Corregido'});
  await sync('message/home/thread/other',{...message,id:'other'},owner);
  await assert.rejects(sync('message/home/thread/other',null),permissionError);
  await assert.rejects(sync('thread/home/thread',null),permissionError);
  await role('marketer');
  await assert.rejects(sync('thread/home/thread',thread),permissionError);
  const selectors = [{selectors:['#comp-child'],style:{color:'red'}},{selectors:['global'],style:{color:'blue'}}];
  await sync('design/styles',selectors,owner);
  const compose = data => route('sites/example/pages/compose','POST',data);
  const first = { requestId:randomUUID(),pageId:'landing',name:'Landing',path:'/landing/',symbolIds:['comp-root'] };
  const duplicateRequests = await Promise.all([compose(first),compose(first)]);
  const registered = await duplicateRequests[0].json();
  assert.equal((await duplicateRequests[1].json()).revision,registered.revision);
  assert.equal(registered.pageId,'landing');
  assert.equal((await (await compose(first)).json()).revision,registered.revision);
  let page = JSON.parse((await row('page/landing')).value);
  const instance = page.frames[0].component.components[0];
  assert.equal(instance.__symbol,'comp-root');
  assert.equal(instance.components[0].__symbol,'comp-child');
  assert.notEqual(instance.attributes.id,'comp-root');
  assert.ok(JSON.parse((await row('design/symbols')).value)[0].__symbols.includes(instance.attributes.id));
  assert.deepEqual(JSON.parse((await row('design/styles')).value),[
    ...selectors,{selectors:['#'+instance.components[0].attributes.id],style:{color:'red'}},
  ]);
  const append = {requestId:randomUUID(),pageId:'landing',appendSymbolId:'comp-root'};
  await compose(append);
  await compose(append);
  page=JSON.parse((await row('page/landing')).value);
  assert.equal(page.frames[0].component.components.length,2);
  assert.notEqual(...page.frames[0].component.components.map(n=>n.attributes.id));
  await sync('pages',['home','landing','template'],owner);
  await sync('page/template',{id:'template',name:'Blog',frames:[{component:{type:'wrapper',
    formaPage:{id:'template',name:'Blog',path:'/blog/',seoTitle:'',description:'',collectionId:'blog'},components:[]}}]},owner);
  await assert.rejects(compose({...first,requestId:randomUUID(),pageId:'overlap',path:'/blog/post/'}),error=>error.status===409);
  await assert.rejects(compose({...append,requestId:randomUUID(),pageId:'template'}),permissionError);
  await assert.rejects(compose({...first,pageId:'other',requestId:randomUUID()}),error=>error.status===409);
  await assert.rejects(compose({...append,requestId:randomUUID(),appendSymbolId:'unknown'}),error=>[400,404,409].includes(error.status));
  await assert.rejects(compose({...append,requestId:randomUUID(),components:[{tagName:'div'}]}),error=>error.status===400);
  await assert.rejects(sync('page/landing',page),permissionError);
  await assert.rejects(sync('pages',['landing']),permissionError);
  await assert.rejects(sync('design/symbols',[]),permissionError);
  await role('reviewer');
  await assert.rejects(compose({...first,requestId:randomUUID()}),permissionError);
  await db.prepare("UPDATE workspace_members SET role='site-manager' WHERE workspace_id='ws' AND user_id=?").bind(editor.id).run();
  await route('sites/example/invites','POST',{email:'direct@example.test',role:'reviewer'});
  await db.prepare("INSERT INTO user VALUES('guest','Guest','guest@example.test',1,NULL,1,1)").run();
  await db.prepare("INSERT INTO members VALUES('example','guest','reviewer')").run();
  await route('sites/example/members/guest','PATCH',{role:'content-editor'});
  assert.equal(await db.prepare("SELECT role FROM members WHERE site_id='example' AND user_id='guest'").first('role'),'content-editor');
  await route('sites/example/members/guest','DELETE');
  await assert.rejects(route('sites/example/members/owner','DELETE'),error=>error.status===409);
  await assert.rejects(route('workspaces/ws/invites','POST',{email:'space@example.test',role:'admin'}),permissionError);
});

test('publishing checks the role when enqueuing, sending and finalizing', async t => {
  const {db,env,api,ctx,pending,role} = await fixture(t);
  const configured = {...env,VERCEL_TOKEN:'test-only',VERCEL_TEAM_ID:team};
  await db.prepare("UPDATE managed_hosting SET state='ready',project_id=?,project_name='project',domain=?,team_id=?,account_id=? WHERE site_id=?")
    .bind(project,domain,team,team,site).run();
  const original = globalThis.fetch;
  let onProject, beforeDeploy, onDeployment, assigned, deploys=0;
  t.mock.method(globalThis,'fetch',async (input,init)=>{
    const url = new URL(typeof input==='string'||input instanceof URL?input:input.url);
    if (url.hostname !== 'api.vercel.com') {
      assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
      return original(input,init);
    }
    const path=url.pathname;
    if(path==='/v9/projects/'+project) {
      if(onProject)await onProject();
      return Response.json({id:project,name:'project',accountId:team});
    }
    if(path==='/v9/projects/'+project+'/domains') return Response.json({domains:[{name:domain,projectId:project,verified:true}]});
    if(path==='/v4/aliases/'+domain) return assigned ? Response.json({uid:'alias',alias:domain,projectId:project,deploymentId:assigned}) :
      Response.json({}, {status:404});
    if(path.startsWith('/v2/deployments/') && path.endsWith('/aliases') && init?.method==='POST') {
      assigned = path.split('/')[3];
      return Response.json({uid:'alias',alias:domain});
    }
    if(path==='/v2/files'){if(beforeDeploy)await beforeDeploy();return Response.json({});}
    if(path==='/v13/deployments' && init?.method==='POST'){
      deploys++;
      if(onDeployment)await onDeployment();
      return Response.json({id:'dpl_'+deploys,projectId:project,ownerId:team,target:'production',readyState:'READY',
        aliasAssigned:false,alias:[],url:'private-deploy.vercel.app'});
    }
    throw Error('Unexpected provider request '+path);
  });
  const zip = new JSZip();
  zip.file('index.html','<main>Forma</main>');
  const bytes = await zip.generateAsync({type:'uint8array'});
  async function publish() {
    const requestId=randomUUID();
    const id=hash(JSON.stringify([site,project,editor.id,'production',requestId]));
    await env.FILES.put('releases/'+site+'/'+id+'/site.zip',bytes);
    const response=await api.releaseRoute(request('sites/example/releases','POST',{requestId,environment:'production',domain}),
      configured,editor,site,ctx);
    assert.equal(response.status,202);
    await Promise.all(pending.splice(0));
    return id;
  }
  const live = () => db.prepare("SELECT release_id FROM live_releases WHERE site_id=? AND env='production'").bind(site).first('release_id');
  for (const capable of ['admin','site-manager','designer']) {
    await role(capable);
    const id=await publish();
    assert.equal(await live(),id);
  }
  for(const limited of ['marketer','content-editor','reviewer']){
    await role(limited);
    await assert.rejects(publish(),permissionError);
  }
  const previous=await live(), sent=deploys;
  await role('site-manager');
  onProject=()=>role('reviewer');
  await assert.rejects(publish(),permissionError);
  assert.equal(deploys,sent);
  onProject=undefined;
  await role('site-manager');
  beforeDeploy=()=>role('reviewer');
  await publish();
  assert.equal(deploys,sent);
  assert.equal(await live(),previous);
  beforeDeploy=undefined;
  await api.processDue(configured);
  await role('designer');
  onDeployment=()=>role('reviewer');
  await publish();
  assert.equal(deploys,sent+1);
  assert.equal(await live(),previous);
});
