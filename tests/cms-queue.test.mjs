import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..',import.meta.url));
const migrations = new URL('../migrations/',import.meta.url);
const files = await Promise.all((await readdir(migrations)).filter(file=>file.endsWith('.sql')).sort()
  .map(async file=>[file,await readFile(new URL(file,migrations),'utf8')]));
const compiled = await build({stdin:{resolveDir:root,contents:"export * from './cloud/cmsQueue'; export * from './cloud/cmsLifecycle';"},bundle:true,write:false,platform:'node',format:'esm'});
const api = await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'));
const prod = 'news.example.test', stage = 'news-preview.example.test';
const key = id=>'entry/news/'+id;
const article = (id,title,extra={})=>JSON.stringify({id,slug:id,values:{name:title},...extra});
const schema = JSON.stringify({id:'news',name:'News',fields:[{type:'text',key:'name'}]});
const selection = ({key,revision,queueToken})=>({key,revision,queueToken});

function binding(sql) {
  return {
    beforeBatch: null,
    prepare(query) {
      const statement = sql.prepare(query);
      const bind = (...values)=>{
        const args = /\?[1-9]/.test(query) ? [Object.fromEntries(values.map((value,index)=>[index+1,value]))] : values;
        return {bind,values,first:()=>statement.get(...args)??null,all:()=>({results:statement.all(...args)}),
          run:()=>({meta:{changes:statement.run(...args).changes}}),
          batch:()=>({results:statement.all(...args),meta:{changes:sql.prepare('SELECT changes() n').get().n}})};
      };
      return bind();
    },
    async batch(statements) {
      this.beforeBatch?.();
      sql.exec('BEGIN');
      try { const result = statements.map(statement=>statement.batch()); sql.exec('COMMIT'); return result; }
      catch (error) { sql.exec('ROLLBACK'); throw error; }
    },
  };
}

function fixture(t,legacy=false) {
  const sql = new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  const apply = sources=>sources.forEach(([,source])=>sql.exec('BEGIN;\n'+source+'\nCOMMIT;'));
  apply(legacy ? files.filter(([file])=>file.slice(0,4)<'0019') : files);
  for (const id of ['owner','manager','designer','editor','marketer','reviewer','outside'])
    sql.prepare('INSERT INTO user VALUES(?,?,?,1,NULL,1,1)').run(id,id,id+'@example.test');
  sql.exec(`INSERT INTO workspaces(id,owner,name,created) VALUES('w','owner','Studio',1),('other','outside','Other',1);
    INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('site','w','News',1,2),('private','other','Private',1,2);
    INSERT INTO workspace_members VALUES('w','manager','site-manager'),('w','designer','designer'),
      ('w','editor','content-editor'),('w','marketer','marketer'),('w','reviewer','reviewer');`);
  const db=binding(sql), objects=new Map(), reads=[];
  const env={DB:db,FILES:{async get(path) { reads.push(path); return objects.has(path) ? {json:async()=>objects.get(path)} : null; }}};
  function finishMigration() { apply(files.filter(([file])=>file.slice(0,4)>='0019')); }
  function configure() {
    sql.prepare("UPDATE managed_hosting SET project_id='prj_news',state='ready',account_id='team',team_id='team',domain=?,staging_domain=? WHERE site_id='site'").run(prod,stage);
  }
  if (!legacy) configure();
  let revision = 0;
  function save(key,value,site='site') {
    revision=Math.max(revision+1,sql.prepare('SELECT seq+1 AS rev FROM sites WHERE id=?').get(site).rev);
    sql.prepare('INSERT INTO resources VALUES(?,?,?,?) ON CONFLICT(site_id,key) DO UPDATE SET value=excluded.value,rev=excluded.rev')
      .run(site,key,value,revision);
    sql.prepare('UPDATE sites SET seq=max(seq,?) WHERE id=?').run(revision,site);
    return revision;
  }
  const route = async (method,params,payload,actor='owner',site='site')=>{
    const url = 'https://forma.test/api/sites/'+site+'/cms/records?'+new URLSearchParams(params);
    const request = new Request(url,{method,...(payload&&{headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})});
    return (await api.cmsRecordsRoute(request,env,{id:actor},site)).json();
  };
  const list = (params={},actor,site)=>route('GET',{environment:'production',domain:prod,collectionId:'news',...params},null,actor,site);
  const queue = (action,rows,overrides={},actor)=>route('PATCH',{},{
    environment:'production',domain:prod,action,entries:rows.map(selection),...overrides},actor);
  const capture = (environment='production',domain=prod,keys)=>api.cmsQueueCaptureStatement(db,'site',environment,domain,keys).all().results;
  const lifecycle = async (action,rows,actor='owner',requestId=randomUUID())=>{
    const req=new Request('https://forma.test/api/sites/site/cms/lifecycle',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action,requestId,entries:rows.map(({key,revision})=>({key,revision}))})});
    return (await api.cmsLifecycleRoute(req,env,{id:actor},'site')).json();
  };
  const guard = (receipt,all)=>!!db.prepare('SELECT 1 WHERE '+api.cmsQueueCaptureGuard('?4','?1','?2','?3',all))
    .bind('site','production',prod,JSON.stringify(receipt)).first();
  async function publish(id,manifest,at,{environment='production',domain=prod,receipts=null,index=true}={}) {
    sql.prepare(`INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated,ready_at,host,target_domain,cms_queue_receipts)
      VALUES(?,'site','owner',?,'prj_news',1,'ready',?,?,?,?,?,?)`).run(id,environment,at,at,at,domain,domain,receipts&&JSON.stringify(receipts));
    sql.prepare(`INSERT INTO live_releases(site_id,env,domain,release_id) VALUES('site',?,?,?)
      ON CONFLICT(site_id,env,domain) DO UPDATE SET release_id=excluded.release_id`).run(environment,domain,id);
    objects.set('releases/site/'+id+'/manifest.json',manifest);
    if (index) await db.batch(api.cmsLiveStatements(db,'site',environment,domain,id,manifest,at));
  }
  return {sql,db,env,reads,objects,save,list,queue,capture,guard,publish,configure,finishMigration,lifecycle};
}
const errorStatus = status=>error=>error.status===status;

test('record dates and labels follow server writes, restores and schema changes',async t=>{
  const f=fixture(t);
  const raw=article('first','Título',{createdAt:17,modifiedAt:18});
  f.save(key('first'),raw);
  assert.equal((await f.list()).items[0].name,'first');
  f.save('schema/news',schema);
  let row=(await f.list()).items[0];
  assert.equal(row.name,'Título'); assert.equal(row.id,'first'); assert.equal(row.status,'draft');
  assert.ok(row.createdAt>18); assert.equal(row.modifiedAt,row.createdAt);
  f.sql.prepare('UPDATE cms_entry_metadata SET modified_at=20 WHERE key=?').run(row.key);
  const same=f.save(row.key,raw);
  row=(await f.list({entryId:row.id})).items[0];
  assert.equal(row.modifiedAt,20); assert.equal(row.revision,same);
  const created=row.createdAt;
  f.save(row.key,article('first','Actualizado'));
  row=(await f.list({domain:''})).items[0];
  assert.equal(row.createdAt,created); assert.ok(row.modifiedAt>20); assert.equal(row.name,'Actualizado');
  f.save('schema/news',JSON.stringify({fields:[]}));
  assert.equal((await f.list()).items[0].name,'first');
  f.save(row.key,null);
  assert.equal((await f.list()).total,0);
  f.save(row.key,raw);
  assert.equal((await f.list()).items[0].createdAt,created);
});

test('large collections are filtered and ordered before pagination with stable key ties',async t=>{
  const f=fixture(t);
  await assert.rejects(f.list(),errorStatus(404));
  f.save('schema/news',schema);
  assert.equal((await f.list({entryId:'missing'})).total,0);
  for (let index=2135;index>=1;index--) {
    const id=String(index).padStart(4,'0');
    f.save(key(id),article(id,'Árbol '+id));
  }
  const scoped=await f.list({search:'arbol',sort:'name',direction:'desc',page:'2',pageSize:'50'});
  assert.equal(scoped.total,2135); assert.equal(scoped.items.length,50); assert.equal(scoped.items[0].id,'2085');
  const last=await f.list({page:'999',pageSize:'50',sort:'slug'});
  assert.equal(last.page,43); assert.equal(last.items.length,35); assert.equal(last.items.at(-1).id,'2135');
  const empty=await f.list({status:'changed'});
  assert.deepEqual(empty,{items:[],total:0,page:1,pageSize:50});
  assert.equal((await f.list({entryId:'0099'})).total,1);
  assert.deepEqual(f.reads,[]);
});

test('queue mutations are tenant- and destination-scoped and authorize the complete batch at write time',async t=>{
  const f=fixture(t);
  f.save('schema/news',schema);
  for (const id of ['a','b']) f.save(key(id),article(id,id));
  const {items}=await f.list();
  assert.equal((await f.list({},'editor')).total,2);
  for (const actor of ['marketer','reviewer']) await assert.rejects(f.list({},actor),errorStatus(403));
  for (const actor of ['editor','marketer','reviewer'])
    await assert.rejects(f.queue('enqueue',items,{},actor),errorStatus(403));
  await assert.rejects(f.list({},'outside'),errorStatus(404));
  await assert.rejects(f.list({},'owner','private'),errorStatus(404));
  await assert.rejects(f.queue('enqueue',items,{domain:stage}),errorStatus(409));
  await assert.rejects(f.queue('enqueue',[items[0],{...items[1],revision:999}]),errorStatus(409));
  assert.equal(f.capture().length,0);
  f.db.beforeBatch=()=>{ f.db.beforeBatch=null; f.sql.exec("UPDATE workspace_members SET role='reviewer' WHERE user_id='manager'"); };
  await assert.rejects(f.queue('enqueue',items,{},'manager'),errorStatus(403));
  assert.equal(f.capture().length,0);
  await f.queue('enqueue',items,{},'designer');
  const initial=f.capture(), queued=(await f.list({status:'queued'})).items;
  assert.ok(f.guard(initial,true)); assert.equal(initial.length,2);
  assert.equal((await f.list({environment:'preview',domain:stage})).items[0].queued,false);
  await f.queue('enqueue',[queued[0]]);
  assert.equal(f.guard(initial,true),false);
  assert.equal(f.guard([initial[1]],false),true);
  await assert.rejects(f.queue('dequeue',queued),errorStatus(409));
  assert.equal(f.capture().length,2);
  await f.queue('dequeue',(await f.list()).items);
  assert.equal(f.capture().length,0);
});

test('a confirmed manifest consumes matching tokens and revisions and preserves per-entry publication times',async t=>{
  const f=fixture(t);
  f.save('schema/news',schema);
  const base={'schema/news':schema};
  for (const id of ['a','b','c']) { base[key(id)]=article(id,'Primero '+id); f.save(key(id),base[key(id)]); }
  await f.queue('enqueue',(await f.list()).items);
  const receipt=f.capture();
  f.save(key('a'),article('a','Después de iniciar'));
  await f.queue('enqueue',(await f.list({entryId:'b'})).items);
  assert.equal(f.capture('production',prod,[key('b')]).length,1);
  await f.publish('first',base,1000,{receipts:receipt});
  let rows=(await f.list({sort:'slug'})).items;
  assert.deepEqual(rows.map(row=>[row.id,row.status,row.publishedAt]),[['a','queued',1000],['b','queued',1000],['c','published',1000]]);
  assert.deepEqual(f.capture().map(row=>row.key),[key('a'),key('b')]);
  await f.queue('dequeue',rows.slice(0,2));
  assert.equal((await f.list({entryId:'a'})).items[0].status,'changed');
  const changed={...base,[key('a')]:article('a','Después de iniciar')};
  await f.publish('second',changed,2000);
  rows=(await f.list()).items;
  assert.deepEqual(rows.map(row=>[row.id,row.publishedAt]).sort(),[['a',2000],['b',1000],['c',1000]]);
  f.save(key('c'),null);
  const removed=(await f.list({status:'removed'})).items[0];
  assert.equal(removed.name,'Primero c'); assert.equal(removed.removed,true);
  await f.queue('enqueue',[removed]); const withdrawn=f.capture();
  const next={...changed}; delete next[key('c')];
  await f.publish('third',next,3000,{receipts:withdrawn});
  assert.equal((await f.list({entryId:'c'})).total,0);
  await f.db.batch(api.cmsLiveStatements(f.db,'site','production',prod,'first',base,1000));
  assert.equal((await f.list({entryId:'c'})).total,0);
  await f.queue('enqueue',(await f.list({entryId:'b'})).items);
  f.sql.prepare("DELETE FROM live_releases WHERE site_id='site' AND env='production' AND domain=?").run(prod);
  const after=(await f.list({entryId:'b'})).items[0];
  assert.equal(after.status,'queued'); assert.equal(after.publishedAt,null);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM cms_live_entries').get().n,0);
});

test('legacy live addresses read one active manifest and index domains independently',async t=>{
  const f=fixture(t,true);
  f.save('schema/news',schema); f.save(key('a'),article('a','Original'));
  f.finishMigration(); f.configure();
  const manifest={'schema/news':schema,[key('a')]:article('a','Original'),[key('deleted')]:article('deleted','Retirado')};
  await f.publish('old',manifest,123,{index:false});
  const first=await f.list();
  const current=first.items.find(row=>row.id==='a');
  assert.equal(current.status,'published'); assert.equal(current.publishedAt,123);
  assert.equal(current.createdAt,null); assert.equal(current.modifiedAt,null);
  assert.equal(first.items.find(row=>row.removed).name,'Retirado');
  assert.equal((await f.list({entryId:'deleted'})).total,1);
  assert.deepEqual(f.reads,['releases/site/old/manifest.json']);
  f.save(key('a'),article('a','Nuevo'));
  const edited=(await f.list({entryId:'a'})).items[0];
  assert.equal(edited.status,'changed'); assert.equal(edited.createdAt,null); assert.ok(edited.modifiedAt>123);
  assert.equal((await f.list({environment:'preview',domain:stage})).items[0].publishedAt,null);
  assert.equal((await f.list({domain:''})).total,1);
});

test('date, status and indexing filters intersect across the whole collection and respect the destination',async t=>{
  const f=fixture(t), now=Date.now(), day=86_400_000;
  const template = (id='route',other={})=>JSON.stringify({id,frames:[{component:{formaPage:{id,collectionId:'news',...other}}}]});
  f.save('pages',JSON.stringify(['route']));
  f.save('page/route',template());
  f.save('schema/news',schema);
  const a=article('a','Árbol'),b=article('b','Barco',{noIndex:true}),c=article('c','Cielo',{archived:true});
  f.save(key('a'),a); f.save(key('b'),b); f.save(key('c'),c);
  f.save(key('old'),article('old','Anterior'));
  await f.publish('initial',{'schema/news':schema,[key('a')]:a,[key('b')]:b,[key('old')]:article('old','Anterior')},now-day*4);
  f.save(key('old'),null);
  f.sql.prepare('UPDATE cms_entry_metadata SET created_at=NULL WHERE key=?').run(key('b'));
  f.sql.prepare('UPDATE cms_entry_metadata SET modified_at=? WHERE key=?').run(now-day*10,key('a'));
  const page=await f.list({indexing:'yes',publishedWithin:'7d',createdWithin:'24h',modifiedWithin:'30d',pageSize:'1'});
  assert.deepEqual(page.items.map(row=>row.id),['a']); assert.equal(page.total,1);
  assert.equal((await f.list({indexing:'yes',publishedWithin:'24h'})).total,0);
  assert.equal((await f.list({indexing:'yes',modifiedWithin:'7d'})).total,0);
  assert.equal((await f.list({indexing:'yes',environment:'preview',domain:stage})).total,0);
  assert.deepEqual((await f.list({indexing:'no'})).items.map(row=>row.id).sort(),['b','c','old']);
  assert.deepEqual((await f.list({indexing:'no',createdWithin:'7d'})).items.map(row=>row.id).sort(),['c','old']);
  const archived=(await f.list({status:'archived'})).items[0];
  assert.equal(archived.archived,true); assert.equal(archived.publishedAt,null);
  await assert.rejects(f.queue('enqueue',[page.items[0],archived]),errorStatus(409));
  assert.equal(f.capture().length,0);
  assert.equal((await f.list({entryId:'b'})).items[0].noIndex,true);
  f.save('settings',JSON.stringify({seo:{indexStaging:true}}));
  assert.deepEqual((await f.list({indexing:'yes',environment:'preview',domain:stage})).items.map(row=>row.id),['a']);
  f.save('settings',JSON.stringify({seo:{indexStaging:true,allowIndexing:false}}));
  assert.equal((await f.list({indexing:'yes'})).total,0);
  f.save('settings','{}');
  for (const settings of [{noIndex:true},{kind:'template'},{kind:'not-found'}]) {
    f.save('page/route',template('route',settings));
    assert.equal((await f.list({indexing:'yes'})).total,0);
  }
  f.save('page/route',template());
  f.save('pages','[]');
  assert.equal((await f.list({indexing:'yes'})).total,0);
  await assert.rejects(f.list({createdWithin:'never'}),errorStatus(400));
});

test('revoking CMS access during a legacy manifest read protects the index transaction and response',async t=>{
  const f=fixture(t);
  await f.publish('legacy',{'schema/news':schema,[key('legacy')]:article('legacy','Privado')},50,{index:false});
  await assert.rejects(f.list({},'reviewer'),errorStatus(403));
  assert.deepEqual(f.reads,[]);
  const get=f.env.FILES.get;
  f.env.FILES.get=async path=>{
    const object=await get(path);
    f.sql.exec("UPDATE workspace_members SET role='reviewer' WHERE user_id='editor'");
    return object;
  };
  await assert.rejects(f.list({},'editor'),errorStatus(403));
  assert.equal(f.sql.prepare('SELECT count(*) n FROM cms_live_entries').get().n,0);
});

test('archive stores every active address, withdraws records there and restores only those address queues',async t=>{
  const f=fixture(t), alternate='previous-news.example.test';
  f.save('schema/news',schema);
  const manifest={'schema/news':schema};
  for(const id of ['a','b','c']) { manifest[key(id)]=article(id,id); f.save(key(id),manifest[key(id)]); }
  const only=id=>({'schema/news':schema,[key(id)]:manifest[key(id)]});
  await f.publish('p',only('a'),100);
  await f.publish('s',{...only('a'),...only('b')},100,{environment:'preview',domain:stage});
  await f.publish('old-address',only('b'),100,{domain:alternate,index:false});
  const initial=(await f.list()).items;
  await f.queue('enqueue',initial);
  const request=randomUUID();
  const archived=await f.lifecycle('archive',initial,'owner',request);
  assert.equal(archived.pendingWithdrawals,3);
  assert.deepEqual(await f.lifecycle('archive',initial,'owner',request),archived);
  await assert.rejects(f.lifecycle('delete',initial,'owner',request),errorStatus(409));
  assert.equal(f.capture().length,0);
  assert.deepEqual(f.sql.prepare('SELECT domain,keys FROM cms_record_withdrawals ORDER BY domain').all().map(r=>[r.domain,JSON.parse(r.keys).sort()]),
    [[stage,[key('a'),key('b')]],[prod,[key('a')]],[alternate,[key('b')]]]);
  const rows=(await f.list({status:'archived'})).items;
  assert.equal(rows.length,3);
  await assert.rejects(f.lifecycle('unarchive',rows,'editor'),errorStatus(403));
  for(const [id,environment,domain] of [['p2','production',prod],['s2','preview',stage],['other2','production',alternate]])
    await f.publish(id,{'schema/news':schema},110,{environment,domain});
  await f.lifecycle('unarchive',rows);
  assert.deepEqual(f.capture().map(item=>item.key),[key('a')]);
  assert.deepEqual(f.capture('preview',stage).map(item=>item.key),[key('a'),key('b')]);
  assert.deepEqual(f.capture('production',alternate).map(item=>item.key),[key('b')]);
  assert.equal(f.sql.prepare("SELECT count(*) count FROM audit WHERE event='cms.archive'").get().count,1);
});

test('permanent removal is revision-safe, erases membership, prevents ID revival and catches late publications',async t=>{
  const f=fixture(t),original=article('a','Original'), doc={'schema/news':schema,[key('a')]:original};
  f.save('schema/news',schema); f.save(key('a'),original); f.save(key('b'),article('b','Segundo'));
  f.save('entries/news',JSON.stringify(['a','b']));
  await f.publish('first',doc,10);
  const initial=(await f.list({sort:'slug'})).items;
  await assert.rejects(f.lifecycle('delete',initial,'editor'),errorStatus(403));
  await assert.rejects(f.lifecycle('archive',[{...initial[0],revision:0},initial[1]]),errorStatus(409));
  assert.equal((await f.list({status:'archived'})).total,0);
  const result=await f.lifecycle('delete',[initial[0]]);
  assert.equal(result.pendingWithdrawals,1); assert.equal((await f.list({entryId:'a'})).total,0);
  assert.deepEqual(JSON.parse(f.sql.prepare("SELECT value FROM resources WHERE key='entries/news'").get().value),['b']);
  assert.equal(f.sql.prepare('SELECT value FROM resources WHERE key=?').get(key('a')).value,null);
  assert.throws(()=>f.save(key('a'),original),/cms_record_deleted/);
  await f.publish('late',doc,20);
  await f.db.batch(api.cmsLiveStatements(f.db,'site','production',prod,'late',doc,20));
  assert.equal(f.sql.prepare("SELECT count(*) n FROM cms_record_withdrawals WHERE reason='delete'").get().n,2);
  assert.equal((await f.list({entryId:'a'})).total,0);
  await f.lifecycle('delete',[initial[1]],'editor');
  assert.equal((await f.list()).total,0);
});

test('ordinary sync cannot bypass lifecycle commands; publication history and queues restrict a limited editor',async t=>{
  const f=fixture(t);
  f.save('schema/news',schema); const raw=article('a','A'); f.save(key('a'),raw);
  f.save('entries/news','["a"]');
  const row=(await f.list()).items[0];
  assert.equal(row.requiresPublisher,false);
  const seq=f.sql.prepare("SELECT seq FROM sites WHERE id='site'").get().seq+1;
  f.sql.prepare("INSERT INTO mutations(site_id,id,actor,digest,revision,role) VALUES('site','sync','owner','digest',?,'admin')").run(seq);
  const write=f.sql.prepare("UPDATE resources SET value=?,rev=? WHERE site_id='site' AND key=?");
  assert.throws(()=>write.run(null,seq,row.key),/cms_lifecycle_required/);
  assert.throws(()=>write.run(article('a','A',{archived:true}),seq,row.key),/cms_lifecycle_required/);
  assert.throws(()=>write.run('[]',seq,'entries/news'),/cms_lifecycle_required/);
  await f.lifecycle('archive',[row],'editor');
  await f.lifecycle('unarchive',(await f.list()).items,'editor');
  await f.queue('enqueue',(await f.list()).items,{environment:'preview',domain:stage});
  const cross=(await f.list({},'editor')).items[0];
  assert.equal(cross.requiresPublisher,true);
  await assert.rejects(f.lifecycle('archive',[cross],'editor'),errorStatus(403));
  await f.queue('dequeue',(await f.list({environment:'preview',domain:stage})).items,{environment:'preview',domain:stage});
  await f.publish('history',{'schema/news':schema,[row.key]:raw},1,{index:false});
  f.sql.exec('DELETE FROM live_releases');
  const historical=(await f.list({},'editor')).items[0];
  assert.equal(historical.requiresPublisher,true);
  assert.equal(f.reads.filter(path=>path.includes('history')).length,1);
  await assert.rejects(f.lifecycle('delete',[historical],'editor'),errorStatus(403));
  assert.equal(f.reads.filter(path=>path.includes('history')).length,1);
});

test('confirmed deltas omit unchanged large entries and reload the full manifest when the live baseline moves',async t=>{
  const f=fixture(t), large=article('large','Uno',{values:{name:'Uno',alternate:'Público',body:'x'.repeat(1_200_000)}});
  const base={'schema/news':schema,[key('large')]:large,[key('short')]:article('short','Conservar')};
  f.save('schema/news',schema); f.save(key('large'),large); f.save(key('short'),base[key('short')]);
  await f.publish('original',base,100);
  const changedSchema=JSON.stringify({fields:[{key:'alternate',type:'text'}]});
  const design={...base,'schema/news':changedSchema};
  const plan=(id,manifest,prev,keys,receipts=null)=>api.prepareCmsLiveStatements(f.db,'site','production',prod,id,manifest,200,
    JSON.stringify({base:prev,keys}),JSON.stringify(receipts??[]));
  const designWrites=await plan('design',design,'original',null);
  assert.ok(designWrites.every(stmt=>!stmt.values.includes(large)));
  await f.publish('design',design,200,{index:false});
  await f.db.batch(designWrites);
  f.save(key('large'),null);
  const removed=(await f.list({status:'removed'})).items[0];
  assert.equal(removed.name,'Público'); assert.equal(removed.publishedAt,100);
  const next={...design,[key('short')]:article('short','Nuevo')};
  const response=await plan('response',next,'design',[key('short')]);
  assert.ok(response.every(stmt=>!stmt.values.includes(large)));
  await f.publish('response',next,200,{index:false}); await f.db.batch(response);
  assert.equal((await f.list({entryId:'short'})).items[0].publishedAt,200);
  const retired={...next}; delete retired[key('large')];
  const sparse=await plan('retired',retired,'response',null,[{key:key('large'),revision:1,token:'none'}]);
  await f.publish('competing',next,250);
  await f.publish('retired',retired,300,{index:false});
  await assert.rejects(f.db.batch([f.db.prepare("UPDATE sites SET name='rolled back' WHERE id='site'"),...sparse]),/cms_index_changed/);
  assert.equal(f.sql.prepare("SELECT name FROM sites WHERE id='site'").get().name,'News');
  const fallback=await plan('retired',retired,'response',[]);
  assert.ok(fallback.some(stmt=>stmt.values.includes(next[key('short')])));
  await f.db.batch(fallback);
  assert.equal((await f.list({entryId:'large'})).total,0);
});

test('a content editor cannot remove a record included in a running immediate publication',async t=>{
  const f=fixture(t);
  f.save('schema/news',schema); f.save(key('a'),article('a','Directo')); f.save(key('b'),article('b','Libre'));
  f.sql.prepare(`INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated,cms_queue_receipts,cms_index_selection)
    VALUES('active','site','owner','production','prj_news',1,'pending',1,1,'[]',?)`).run(JSON.stringify({base:null,keys:[key('a')]}));
  const [protectedRow,other]=(await f.list({sort:'slug'},'editor')).items;
  assert.equal(protectedRow.requiresPublisher,true); assert.equal(other.requiresPublisher,false);
  await assert.rejects(f.lifecycle('delete',[protectedRow],'editor'),errorStatus(403));
  await f.lifecycle('delete',[other],'editor');
});

test('revocation immediately before a lifecycle write preserves the draft and creates no withdrawal',async t=>{
  const f=fixture(t);
  f.save('schema/news',schema); f.save(key('a'),article('a','A'));
  const selected=(await f.list()).items,prepare=f.db.prepare.bind(f.db);
  f.db.prepare=query=>{
    if(query.startsWith('INSERT INTO cms_lifecycle_requests'))
      f.sql.exec("UPDATE workspace_members SET role='reviewer' WHERE user_id='designer'");
    return prepare(query);
  };
  await assert.rejects(f.lifecycle('archive',selected,'designer'),errorStatus(403));
  assert.equal((await f.list()).items[0].archived,false);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM cms_lifecycle_requests').get().n,0);
});

test('archiving discovers other verified domains still serving a historical shared production deployment',async t=>{
  const f=fixture(t), sibling='sibling.example.test', foreign='another.example.test';
  f.env.VERCEL_TOKEN='ephemeral-fixture';
  f.save('schema/news',schema); const raw=article('old','Histórico'); f.save(key('old'),raw);
  await f.publish('old',{'schema/news':schema,[key('old')]:raw},100);
  f.sql.exec("UPDATE releases SET target_domain=NULL,remote_id='dpl_test' WHERE id='old'");
  t.mock.method(globalThis,'fetch',async (input,init)=>{
    const path=new URL(input).pathname;
    assert.equal(init?.method??'GET','GET');
    if(path==='/v9/projects/prj_news') return Response.json({id:'prj_news',accountId:'team',name:'news'});
    if(path==='/v9/projects/prj_news/domains') return Response.json({domains:[prod,sibling,foreign].map(name=>({name,projectId:'prj_news',verified:true}))});
    if(path==='/v2/deployments/dpl_test/aliases') return Response.json({aliases:[prod,sibling].map(alias=>({alias}))});
    throw Error('Unexpected provider resource '+path);
  });
  const row=(await f.list({entryId:'old'})).items[0];
  const result=await f.lifecycle('archive',[row]);
  assert.equal(result.pendingWithdrawals,2);
  assert.deepEqual(f.sql.prepare('SELECT domain FROM cms_archived_destinations ORDER BY domain').all().map(r=>r.domain),[prod,sibling]);
});
