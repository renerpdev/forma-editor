import assert from 'node:assert/strict';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { crc32, deflateSync } from 'node:zlib';
import test from 'node:test';
import { createTestHarness, unstable_splitSqlQuery } from 'wrangler';

const root = fileURLToPath(new URL('..', import.meta.url));
const migrations = new URL('../migrations/', import.meta.url);
const origin = 'http://localhost';
const profile = '/api/account/profile';
const avatar = '/api/account/avatar';

function pngChunk(type, data) {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length);
  chunk.write(type, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, chunk.length - 4)),chunk.length - 4);
  return chunk;
}
function picture(width = 2, height = 2, fill = 0, rasterBytes) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 6;
  const pixels = Buffer.alloc(rasterBytes ?? (width * 4 + 1) * height, fill);
  for (let offset = 0; offset < pixels.length; offset += width * 4 + 1) pixels[offset] = 0;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',header),
    pngChunk('IDAT',deflateSync(pixels)),pngChunk('IEND',Buffer.alloc(0))]);
}
async function apply(db, files) {
  for (const file of files) {
    const sql = await readFile(new URL(file,migrations),'utf8');
    await db.batch(unstable_splitSqlQuery(sql).map(query => db.prepare(query)));
  }
}
async function client(worker, db, name, address, password = randomBytes(24).toString('base64url')) {
  const cookies = new Map();
  async function request(path, method = 'GET', data, status = 200, media = false) {
    const url = new URL(path,origin);
    const response = await worker.fetch(url.href,{
      method,redirect:'manual',
      headers:{ Origin:origin, 'CF-Connecting-IP':address, 'Content-Type':media || 'application/json',
        Cookie:[...cookies].map(([key,val]) => key + '=' + val).join('; ') },
      body:data === undefined ? undefined : media ? data : JSON.stringify(data),
    });
    for (const value of response.headers.getSetCookie()) {
      const field=value.split(';')[0], at=field.indexOf('=');
      cookies.set(field.slice(0,at),field.slice(at+1));
    }
    assert.ok([status].flat().includes(response.status),method+' '+url.pathname+' returned '+response.status);
    return response;
  }
  const email = name.toLowerCase().split(' ')[0] + '@example.test';
  await request('/api/auth/sign-up/email','POST',{name,email,password,callbackURL:origin+'/'});
  const link=await db.prepare('SELECT url FROM local_mail WHERE recipient=? ORDER BY id DESC LIMIT 1').bind(email).first('url');
  await request(link,'GET',undefined,[200,302,303]);
  // These identities predate 0014. Use the persisted verified account during migration setup.
  const user = await db.prepare('SELECT id,emailVerified FROM user WHERE email=?').bind(email).first();
  assert.ok(user.emailVerified);
  const json = async (...args) => (await request(...args)).json();
  function frozenSession() {
    const signed = [...cookies].find(([key]) => key.endsWith('.session_token') || key.endsWith('-session_token'));
    assert.ok(signed, 'The verified account must have a session cookie');
    const token = decodeURIComponent(signed[1]).split('.')[0];
    const cookie = [...cookies].map(([key,value]) => key + '=' + value).join('; ');
    const fingerprint = createHash('sha256').update(token).digest('hex');
    return {
      encrypted: () => db.prepare('SELECT 1 FROM private_auth WHERE fingerprint=? AND ciphertext IS NOT NULL AND expires>?')
        .bind(fingerprint,Date.now()).first('1'),
      async json(path, status = 200) {
        const res = await worker.fetch(origin + path,{headers:{Origin:origin,Cookie:cookie,'CF-Connecting-IP':address}});
        assert.equal(res.status,status,path);
        return res.json();
      },
    };
  }
  return {id:user.id,email,request,json,frozenSession};
}

async function runtime(t, authVars = {}) {
  const server=createTestHarness({root,workers:[{config:{
    name:'forma-account-profile-test',main:'cloud/worker.ts',compatibility_date:'2026-11-01',compatibility_flags:['nodejs_compat'],
    d1_databases:[{binding:'DB',database_name:'account-profile-test',database_id:randomUUID()}],
    r2_buckets:[{binding:'FILES',bucket_name:'account-profile-test-files'}],
    vars:{APP_ORIGIN:origin,LOCAL_MAIL:'1',VERCEL_TOKEN:'',BETTER_AUTH_SECRET:randomBytes(32).toString('hex'),...authVars},
  }}]});
  t.after(()=>server.close());
  await server.listen();
  const worker=server.getWorker(), {DB:db}=await worker.getEnv();
  const files=(await readdir(migrations)).filter(name=>name.endsWith('.sql')).sort();
  return {worker,db,files};
}

test('browser sign-in keeps session credentials in HttpOnly cookies', async t => {
  const providerSecret = randomBytes(32).toString('hex');
  const { worker, db, files } = await runtime(t, {
    GOOGLE_CLIENT_ID: 'forma-test-client.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: providerSecret,
  });
  await apply(db, files);
  const password = randomBytes(24).toString('base64url');
  const actor = await client(worker, db, 'Local Tester', '192.0.2.9', password);
  const email = await actor.request('/api/auth/sign-in/email', 'POST', { email: actor.email, password });
  assert.ok(email.headers.getSetCookie().some(cookie =>
    /^forma\.session_token=/.test(cookie) && /; HttpOnly\b/i.test(cookie) && /; SameSite=Lax\b/i.test(cookie)),
  'The session cookie must be HttpOnly and SameSite=Lax');
  assert.ok(!Object.hasOwn(await email.json(), 'token'));
  const session = await actor.json('/api/auth/get-session');
  assert.equal(session.user.id, actor.id);
  assert.ok(!Object.hasOwn(session.session, 'token'));

  const social = await actor.request('/api/auth/sign-in/social', 'POST', {
    provider: 'google', callbackURL: '/', disableRedirect: true,
  });
  assert.equal(social.headers.get('Cache-Control'), 'private, no-store');
  const data = await social.json();
  assert.deepEqual(Object.keys(data).sort(), ['redirect', 'url']);
  assert.ok(!data.url.includes(providerSecret));
  assert.equal(new URL(data.url).hostname, 'accounts.google.com');
});

test('profile names, username collisions, real counts and private raster avatars on local D1',async t => {
  const {worker,db,files}=await runtime(t);
  await apply(db,files.filter(name=>Number(name.slice(0,4))<14));
  const a=await client(worker,db,'Ana María Pardo','192.0.2.10');
  const b=await client(worker,db,'Bruno Santos','192.0.2.11');
  const stranger=await client(worker,db,'Person','192.0.2.12');
  const originalDate='2004-02-29T14:35:26.000Z';
  await db.batch([
    db.prepare("UPDATE user SET createdAt=?,image='https://images.example.test/me.png#unused' WHERE id=?").bind(originalDate,a.id),
    db.prepare("UPDATE user SET createdAt=946684800,image='http://images.example.test/unsafe.png' WHERE id=?").bind(b.id),
    db.prepare("UPDATE user SET createdAt=1700000000000 WHERE id=?").bind(stranger.id),
    db.prepare("INSERT INTO workspaces(id,owner,name,created) VALUES(?,?,'Personal',1),('shared',?,'Equipo',1),('external',?,'Externos',1),('old-space',?,'Archivado',1)")
      .bind(a.id,a.id,b.id,b.id,a.id),
    db.prepare("UPDATE workspaces SET archived_at=9 WHERE id='old-space'"),
    db.prepare("INSERT INTO workspace_members VALUES('shared',?,'designer')").bind(a.id),
    db.prepare(`INSERT INTO sites(id,workspace_id,name,created,updated) VALUES
      ('mine',?,'Mine',1,1),('archived',?,'Archived',1,1),('deleted',?,'Deleted',1,1),
      ('shared-site','shared','Shared',1,1),('direct','external','Direct',1,1),('hidden','external','Hidden',1,1),
      ('old','old-space','Old workspace',1,1)`).bind(a.id,a.id,a.id),
    db.prepare("UPDATE sites SET archived_at=2 WHERE id='archived'"),
    db.prepare("INSERT INTO deleted_sites VALUES('deleted',3,?)").bind(a.id),
    db.prepare("INSERT INTO members VALUES('direct',?,'reviewer'),('shared-site',?,'marketer')").bind(a.id,a.id),
    db.prepare("UPDATE managed_hosting SET state='ready',team_id='',account_id='acct',project_id='prj_'||site_id"),
    db.prepare(`INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated) VALUES
      ('prod','mine',?1,'production','prj_mine',0,'ready',1,2),
      ('preview','shared-site',?1,'preview','prj_shared-site',0,'ready',1,2),
      ('old-prod','direct',?1,'production','prj_previous',0,'ready',1,2)`).bind(a.id),
    db.prepare("INSERT INTO live_releases VALUES('mine','production','prod'),('shared-site','preview','preview'),('direct','production','old-prod')"),
  ]);
  await apply(db,files.filter(name=>Number(name.slice(0,4))>=14));
  const initial=await a.json(profile);
  assert.deepEqual(initial,{
    firstName:'Ana María Pardo',lastName:'',username:'',name:'Ana María Pardo',email:a.email,
    image:'https://images.example.test/me.png',createdAt:originalDate,workspaceCount:2,siteCount:3,publishedSiteCount:1,
  });
  assert.equal((await b.json(profile)).image,null);
  assert.equal((await b.json(profile)).createdAt,'2000-01-01T00:00:00.000Z');
  assert.equal((await stranger.json(profile)).createdAt,'2023-11-14T22:13:20.000Z');
  await db.prepare("UPDATE user SET image='https://account:password@example.test/image.png' WHERE id=?").bind(stranger.id).run();
  assert.equal((await stranger.json(profile)).image,null);

  const renamed=await a.json(profile,'PATCH',{firstName:'  Ana María  ',lastName:' Pardo Ruiz ',username:'   ANA.PARDO   '});
  assert.deepEqual([renamed.firstName,renamed.lastName,renamed.username,renamed.name],['Ana María','Pardo Ruiz','ana.pardo','Ana María Pardo Ruiz']);
  assert.equal(await db.prepare('SELECT name FROM user WHERE id=?').bind(a.id).first('name'),renamed.name);
  await b.request(profile,'PATCH',{firstName:'Otro',lastName:'Nombre',username:'Ana.Pardo'},409);
  assert.equal((await b.json(profile)).name,'Bruno Santos');
  for(const invalid of [
    {},null,{firstName:''},{firstName:'a'.repeat(161)},{lastName:'mal\nnombre'},{username:'ab'},
    {username:'_ends'},{username:'maria/'},{username:'a'.repeat(33)},{username:null},{email:'wrong@example.test'},
  ]) await a.request(profile,'PATCH',invalid,400);
  await Promise.all([a.request(profile,'PATCH',{firstName:'Ángela'}),a.request(profile,'PATCH',{lastName:'Ríos'})]);
  assert.equal((await a.json(profile)).name,'Ángela Ríos');
  await a.request(profile,'PATCH',{username:''});
  assert.equal((await b.json(profile,'PATCH',{username:'Ana.Pardo'})).username,'ana.pardo');
  assert.equal((await a.json(profile)).username,'');
  const same=await Promise.all([a.request(profile,'PATCH',{username:'same.handle'},[200,409]),b.request(profile,'PATCH',{username:'SAME.HANDLE'},[200,409])]);
  assert.deepEqual(same.map(r=>r.status).sort(),[200,409]);

  const image=picture(), changed=picture(2,2,180);
  const pictureResult=await a.json(avatar,'PUT',image,200,'image/png');
  const url=pictureResult.image;
  assert.match(url,new RegExp('^/api/account/avatar/'+a.id+'\\?v=[a-f0-9]{64}$'));
  assert.equal(pictureResult.name,'Ángela Ríos');
  assert.equal(await db.prepare('SELECT image FROM user WHERE id=?').bind(a.id).first('image'),url);
  const session=await a.json('/api/session');
  assert.equal(session.user.name,pictureResult.name);
  assert.equal(session.user.image,url);
  const team=await b.json('/api/workspaces/shared/members');
  assert.equal(team.members.find(m=>m.id===a.id).image,url);
  assert.equal((await worker.fetch(origin+url)).status,401);
  const self=await a.request(url), peer=await b.request(url);
  assert.equal(self.headers.get('content-type'),'image/png');
  assert.match(peer.headers.get('cache-control'),/private/);
  assert.match(peer.headers.get('cache-control'),/no-store/);
  assert.equal(peer.headers.get('x-content-type-options'),'nosniff');
  assert.deepEqual(Buffer.from(await self.arrayBuffer()),image);
  const head=await a.request(url,'HEAD');
  assert.equal(head.headers.get('Content-Length'),String(image.length));
  assert.equal((await head.arrayBuffer()).byteLength,0);
  await stranger.request(url,'GET',undefined,404);
  await db.prepare("DELETE FROM workspace_members WHERE workspace_id='shared' AND user_id=?").bind(a.id).run();
  await b.request(url);
  await db.prepare('DELETE FROM members WHERE user_id=?').bind(a.id).run();
  await b.request(url,'GET',undefined,404);
  await db.prepare("INSERT INTO workspaces(id,owner,name,created) VALUES('empty-team',?,'Equipo vacío',1)").bind(a.id).run();
  await db.prepare("INSERT INTO workspace_members VALUES('empty-team',?,'reviewer')").bind(b.id).run();
  await b.request(url);
  await db.prepare("UPDATE workspaces SET archived_at=2 WHERE id='empty-team'").run();
  await b.request(url,'GET',undefined,404);

  const invalidImage=Buffer.from(image); invalidImage[29] ^= 1;
  for (const [data,mime,status] of [
    [Buffer.from('<svg/>'),'image/svg+xml',415], [image,'image/jpeg',415], [Buffer.from('not a png'),'image/png',422],
    [image.subarray(0,24),'image/png',422],[invalidImage,'image/png',422], [picture(257,1),'image/png',422],
    [picture(1,1,0,20000),'image/png',422], [Buffer.alloc(256*1024+1),'image/png',413],
  ]) await a.request(avatar,'PUT',data,status,mime);
  assert.equal((await a.json(profile)).image,url);
  await Promise.all([a.request(profile,'PATCH',{lastName:'Nueva'}),a.request(avatar,'PUT',changed,200,'image/png')]);
  const final=await a.json(profile);
  assert.equal(final.name,'Ángela Nueva');
  assert.notEqual(final.image,url);
  await a.request(url,'GET',undefined,404);
  assert.deepEqual(Buffer.from(await (await a.request(final.image)).arrayBuffer()),changed);
  assert.equal((await a.json(avatar,'PUT',changed,200,'image/png')).image,final.image);
  await stranger.request(avatar,'PUT',image,200,'image/png');
  await db.prepare('DELETE FROM user WHERE id=?').bind(stranger.id).run();
  assert.equal(await db.prepare('SELECT user_id FROM account_profiles WHERE user_id=?').bind(stranger.id).first(),null);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});

test('an existing cookie sees live profile data and stops authorizing as soon as deletion starts',async t => {
  const {worker,db,files}=await runtime(t);
  await apply(db,files);
  const closing=await client(worker,db,'Cuenta existente','192.0.2.21');
  const observer=await client(worker,db,'Colaborador','192.0.2.22');
  const old=closing.frozenSession();
  const unchanged=observer.frozenSession();
  assert.equal(await old.encrypted(),1);
  assert.equal((await old.json('/api/session')).user.name,'Cuenta existente');
  assert.equal((await old.json('/api/auth/get-session')).user.name,'Cuenta existente');
  await closing.request(profile,'PATCH',{firstName:'Flor',lastName:'Pérez'});
  const {image}=await closing.json(avatar,'PUT',picture(),200,'image/png');
  for (const endpoint of ['/api/session','/api/auth/get-session']) {
    const session=await old.json(endpoint);
    assert.equal(session.user.name,'Flor Pérez');
    assert.equal(session.user.image,image);
  }

  const space=await closing.json('/api/workspace');
  await db.prepare("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES(?,?,'reviewer')").bind(space.id,observer.id).run();
  await observer.request(image);
  const plan=await closing.json('/api/account/deletion');
  const requestId=randomUUID();
  const pending=await closing.json('/api/account/deletion','POST',{
    requestId,scopeVersion:plan.scopeVersion,decisions:plan.workspaces.map(w=>({workspaceId:w.id,successorId:null})),
  });
  assert.equal(pending.status,'pending');
  const scheduledNotice = () => db.prepare('SELECT url FROM local_mail WHERE recipient=? AND subject=?')
    .bind(closing.email,'Programamos la eliminación de tu cuenta de Forma').first('url');
  let link;
  for (let attempt=0; attempt<30 && !(link=await scheduledNotice()); attempt++) await pause(25);
  assert.equal(link,origin+'/#/cuenta/ajustes');
  assert.equal((await old.json('/api/session')).user.id,closing.id);

  const due=Date.now()-1000;
  // Pause this fixture after the real deadline claim and before session cleanup.
  // The existing cookie must already be unusable during that interval.
  await db.prepare(`CREATE TRIGGER delay_fixture_account_cleanup AFTER UPDATE OF state ON account_deletions
    WHEN OLD.state='pending' AND NEW.state='processing' BEGIN
      UPDATE account_deletions SET next_attempt=NEW.started_at+3600000
      WHERE user_id=NEW.user_id AND request_id=NEW.request_id;
    END`).run();
  await db.prepare(`UPDATE account_deletions SET scheduled_for=?1,requested_at=?1-172800000,next_attempt=0
    WHERE user_id=?2 AND request_id=?3`).bind(due,closing.id,requestId).run();
  await worker.scheduled({cron:'*/2 * * * *'});
  assert.equal(await db.prepare('SELECT state FROM account_deletions WHERE user_id=?').bind(closing.id).first('state'),'processing');
  assert.ok(await db.prepare('SELECT id FROM user WHERE id=?').bind(closing.id).first());
  assert.equal(await old.encrypted(),1);
  async function checkAccess() {
    assert.equal((await old.json('/api/session')).user,null);
    assert.equal(await old.json('/api/auth/get-session'),null);
    await old.json(profile,401);
    await old.json('/api/auth/list-accounts',401);
    assert.equal((await unchanged.json('/api/session')).user.id,observer.id);
    assert.equal((await unchanged.json('/api/auth/get-session')).user.id,observer.id);
    assert.equal((await unchanged.json(profile)).email,observer.email);
  }
  await checkAccess();
  await observer.request(image,'GET',undefined,404);
  await db.prepare('DROP TRIGGER delay_fixture_account_cleanup').run();
  await db.prepare('UPDATE account_deletions SET next_attempt=0 WHERE user_id=? AND request_id=?').bind(closing.id,requestId).run();
  await worker.scheduled({cron:'*/2 * * * *'});
  assert.equal(await db.prepare('SELECT id FROM user WHERE id=?').bind(closing.id).first(),null);
  const letters = await db.prepare('SELECT subject,url FROM local_mail WHERE recipient=?').bind(closing.email).all();
  assert.deepEqual(letters.results,[{ subject:'Tu cuenta de Forma se eliminó',url:'' }]);
  assert.equal(await db.prepare('SELECT user_id FROM account_profiles WHERE user_id=?').bind(closing.id).first(),null);
  await checkAccess();
  await observer.request(image,'GET',undefined,404);
});
