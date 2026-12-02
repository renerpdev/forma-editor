import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createTestHarness, unstable_splitSqlQuery } from 'wrangler';

const root = fileURLToPath(new URL('..', import.meta.url));
const migrations = new URL('../migrations/', import.meta.url);
const origin = 'http://localhost';
let clientNumber = 0;

async function actor(worker, db, name) {
  const cookies = new Map();
  const address = '192.0.2.' + ++clientNumber;
  async function request(path, method = 'GET', data, expected = 200) {
    const url = new URL(path, origin);
    const response = await worker.fetch(url.href, {
      method, redirect: 'manual',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': address,
        Cookie: [...cookies].map(([k,v]) => k + '=' + v).join('; ') },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    for (const value of response.headers.getSetCookie()) {
      const field = value.split(';')[0], at = field.indexOf('=');
      cookies.set(field.slice(0, at), field.slice(at + 1));
    }
    const text = await response.text();
    const result = text && response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : {};
    assert.ok([expected].flat().includes(response.status), method + ' ' + url.pathname + ' returned ' + response.status + ' ' + (result.message ?? ''));
    return result;
  }
  const email = name.toLowerCase() + '@example.test';
  await request('/api/auth/sign-up/email', 'POST', { email, name, password: randomBytes(24).toString('base64url'), callbackURL: origin + '/' });
  const link = await db.prepare('SELECT url FROM local_mail WHERE recipient=? ORDER BY id DESC LIMIT 1').bind(email).first('url');
  await request(link, 'GET', undefined, [200, 302, 303]);
  // Membership fixtures are created before the later account migrations.
  const user = await db.prepare('SELECT id,emailVerified FROM user WHERE email=?').bind(email).first();
  assert.ok(user.emailVerified);
  return { id: user.id, request };
}

test('folders, archives and workspace transfers keep content and enforce scope on local D1', async t => {
  const server = createTestHarness({ root, workers: [{ config: {
    name: 'forma-organization-test', main: 'cloud/worker.ts', compatibility_date: '2026-11-01', compatibility_flags: ['nodejs_compat'],
    d1_databases: [{ binding: 'DB', database_id: randomUUID(), database_name: 'organization-test' }],
    r2_buckets: [{binding: 'FILES', bucket_name: 'organization-test-files'}],
    vars: { APP_ORIGIN: origin, LOCAL_MAIL: '1', VERCEL_TOKEN: '', BETTER_AUTH_SECRET: randomBytes(32).toString('hex') },
  }}] });
  t.after(() => server.close());
  await server.listen();
  const worker = server.getWorker();
  const { DB: db } = await worker.getEnv();
  const names = (await readdir(migrations)).filter(n => n.endsWith('.sql')).sort();
  async function apply(files) {
    for (const name of files) {
      const sql = await readFile(new URL(name, migrations), 'utf8');
      await db.batch(unstable_splitSqlQuery(sql).map(query => db.prepare(query)));
    }
  }
  await apply(names.filter(n => Number(n.slice(0, 4)) < 10));
  const owner = await actor(worker, db, 'Owner');
  const reader = await actor(worker, db, 'Reader');
  const guest = await actor(worker, db, 'Guest');
  const destination = await actor(worker, db, 'Destination');
  const previousToken = randomUUID() + randomUUID();
  const oldHash = createHash('sha256').update(previousToken).digest('hex');
  await db.batch([
    db.prepare("INSERT INTO workspaces(id,owner,name,created) VALUES('source',?,'Origen',1),('destination',?,'Destino',1),('foreign',?,'Otro',1)").bind(owner.id, owner.id, guest.id),
    db.prepare("INSERT INTO workspace_members VALUES('source',?,'design'),('destination',?,'design-cms')").bind(reader.id, destination.id),
    db.prepare("INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('site','source','Sitio',1000,2000),('sibling','source','Otro',1,1)"),
    db.prepare("INSERT INTO members VALUES('site',?,'admin')").bind(guest.id),
    db.prepare("INSERT INTO invitations VALUES('invite','site','reader@example.test','design',?,?,?)").bind(oldHash, Date.now()+86400000, owner.id),
    db.prepare("INSERT INTO mutations VALUES('site','first',?,'hash',1,'admin')").bind(owner.id),
    db.prepare("INSERT INTO resources VALUES('site','design/styles','[]',1)"),
    db.prepare("INSERT INTO site_assets VALUES('site','asset','image/png')"),
    db.prepare("UPDATE managed_hosting SET state='ready',project_id='prj_fixture',team_id='',account_id='acct' WHERE site_id='site'"),
    db.prepare(`INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated,ready_at,host)
      VALUES('prod','site',?1,'production','prj_fixture',1,'ready',3000,4500,4000,'sitio.vercel.app'),
            ('preview','site',?1,'preview','prj_fixture',1,'ready',5000,6500,6000,'privado.vercel.app'),
            ('failed','site',?1,'production','prj_fixture',1,'failed',7000,9000,NULL,NULL)`).bind(owner.id),
    db.prepare("INSERT INTO live_releases VALUES('site','production','prod'),('site','preview','preview')"),
    db.prepare("INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('history','foreign','Publicado',1,1)"),
    db.prepare("UPDATE managed_hosting SET state='ready',project_id='prj_history',team_id='',account_id='acct' WHERE site_id='history'"),
    db.prepare(`INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated)
      VALUES('old-prod','history',?,'production','prj_history',0,'pending',3500,3900)`).bind(guest.id),
    db.prepare("UPDATE releases SET state='ready',updated=9500 WHERE id='old-prod'"),
    db.prepare("INSERT INTO live_releases VALUES('history','production','old-prod')"),
    db.prepare("UPDATE releases SET updated=12500 WHERE id='old-prod'"),
  ]);
  await apply(names.filter(n => Number(n.slice(0, 4)) >= 10));
  const source = '/api/workspaces/source', dest = '/api/workspaces/destination', site = '/api/sites/site';
  const legacy = await owner.request(site);
  assert.equal(legacy.folderId, null);
  assert.equal(legacy.archivedAt, null);
  assert.equal(legacy.lastPublishedAt, new Date(4000).toISOString());
  assert.equal(legacy.publishedHost, 'sitio.vercel.app');
  assert.deepEqual((await owner.request(source)).folders, []);
  assert.deepEqual((await guest.request('/api/workspace')).folders, []);
  assert.equal((await owner.request('/api/sites/sibling')).lastPublishedAt, null);
  assert.equal((await guest.request('/api/sites/history')).lastPublishedAt, new Date(9500).toISOString());
  await db.batch([
    db.prepare(`INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated)
      VALUES('next-prod','history',?,'production','prj_history',0,'pending',15000,16000)`).bind(guest.id),
    db.prepare("UPDATE releases SET state='ready',updated=20000 WHERE id='next-prod'"),
    db.prepare("UPDATE live_releases SET release_id='next-prod' WHERE site_id='history' AND env='production'"),
    db.prepare("UPDATE releases SET updated=25000 WHERE id='next-prod'"),
  ]);
  assert.equal((await guest.request('/api/sites/history')).lastPublishedAt, new Date(20000).toISOString());
  await db.prepare("UPDATE releases SET host=NULL WHERE id='prod'").run();
  assert.equal((await owner.request(site)).publishedHost, null);
  await db.prepare("UPDATE releases SET host='sitio.vercel.app' WHERE id='prod'").run();
  await db.prepare("UPDATE releases SET link='prj_old' WHERE id='prod'").run();
  assert.equal((await owner.request(site)).lastPublishedAt, null);
  assert.equal((await owner.request(site)).publishedHost, null);
  await db.prepare("UPDATE releases SET link='prj_fixture' WHERE id='prod'").run();

  const first = randomUUID(), second = randomUUID(), outside = randomUUID();
  const folder = (user, base, id, name, status = 201) => user.request(base + '/folders', 'POST', {id, name}, status);
  const patch = (user, base, key, fields, status = 200) => user.request(base + '/sites/' + key, 'PATCH', fields, status);
  const created = await folder(owner, source, first, 'Cliente');
  assert.equal(created.id, first);
  assert.equal(created.createdAt, created.updatedAt);
  await folder(owner, source, second, 'Entregas');
  await folder(owner, dest, outside, 'Campañas');
  await folder(reader, source, randomUUID(), 'Sin permiso', 403);
  await folder(guest, source, randomUUID(), 'No invitado', 404);
  await folder(owner, source, 'invalid', 'Nombre', 400);
  await owner.request(source + '/folders/' + first, 'PATCH', {name:'Final'});
  assert.equal((await folder(owner, source, first, 'Cliente', 200)).name, 'Final');
  assert.equal((await folder(owner, source, first.toUpperCase(), 'Mismo UUID', 200)).id, first);
  assert.equal((await reader.request(source)).folders.length, 2);
  await owner.request(source + '/folders/' + outside, 'PATCH', {name:'Ajena'}, 404);
  await owner.request(source + '/folders/' + outside, 'DELETE', undefined, 404);
  await patch(owner, source, 'site', {folderId:outside}, 404);
  await patch(owner, source, 'site', {folderId:first.toUpperCase()});
  assert.equal((await reader.request(site)).folderId, first);
  assert.equal((await guest.request(site)).folderId, null);
  assert.equal((await guest.request('/api/workspace')).sites[0].folderId, null);
  await patch(reader, source, 'site', {archived:true}, 403);
  await patch(guest, source, 'site', {archived:true}, 404);
  await patch(owner, dest, 'site', {archived:true}, 404);
  await patch(owner, source, 'site', {archived:'yes'}, 400);
  await patch(owner, source, 'site', {archived:true,folderId:null}, 400);

  const createSite = (id, folderId, status = 201) => owner.request('/api/sites', 'POST', {id, name:id, workspaceId:'source', folderId}, status);
  await createSite('wrong', outside, 404);
  await createSite('filed', first);
  await patch(owner, source, 'filed', {folderId:second});
  await createSite('filed', first);
  assert.equal((await owner.request('/api/sites/filed')).folderId, second);
  const archived = await patch(owner, source, 'site', {archived:true});
  assert.ok(Number.isFinite(Date.parse(archived.archivedAt)));
  assert.equal((await patch(owner, source, 'site', {archived:true})).archivedAt, archived.archivedAt);
  const archiveView = await owner.request(source);
  assert.equal(archiveView.siteCount, 2);
  assert.ok(archiveView.sites.some(s => s.id === 'site' && s.archivedAt));
  assert.equal((await reader.request(site + '/sync')).rows[0].value, '[]');
  await owner.request(source + '/folders/' + first, 'DELETE');
  await owner.request(source + '/folders/' + first, 'DELETE');
  assert.equal((await owner.request(site)).folderId, null);
  assert.equal((await owner.request(site)).archivedAt, archived.archivedAt);
  assert.ok(!(await owner.request(source)).folders.some(f => f.id === first));
  await createSite('filed', first);
  assert.equal((await owner.request('/api/sites/filed')).folderId, second);
  await createSite('after-delete', first, 404);
  await folder(owner, source, first, 'Reintento obsoleto', 410);
  assert.equal((await patch(owner, source, 'site', {archived:false})).archivedAt, null);
  await patch(owner, source, 'site', {folderId:second});

  const requestId = randomUUID();
  const transfer = (user, into, status=200) => user.request(source + '/sites/site/transfer', 'POST', {workspaceId:into, requestId}, status);
  await transfer(owner, 'foreign', 404);
  await transfer(reader, 'destination', 403);
  await destination.request(site, 'GET', undefined, 404);
  const moved = await transfer(owner, 'destination');
  assert.equal(moved.id, 'site');
  assert.equal(moved.workspaceId, 'destination');
  assert.equal(moved.folderId, null);
  assert.equal(moved.lastPublishedAt, legacy.lastPublishedAt);
  assert.equal(moved.publishedHost, legacy.publishedHost);
  await reader.request(site, 'GET', undefined, 404);
  await guest.request(site, 'GET', undefined, 404);
  await reader.request('/api/invitations/accept','POST',{token:previousToken},404);
  assert.equal((await destination.request(site + '/sync')).rows[0].value, '[]');
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM site_assets WHERE site_id='site'").first('n'), 1);
  assert.equal(await db.prepare("SELECT project_id FROM managed_hosting WHERE site_id='site'").first('project_id'), 'prj_fixture');
  assert.equal((await owner.request(source)).siteCount, 2);
  assert.equal((await owner.request(dest)).siteCount, 1);
  await db.prepare("INSERT INTO members VALUES('site',?,'marketer')").bind(guest.id).run();
  await patch(owner, dest, 'site', {folderId:outside});
  assert.equal((await transfer(owner, 'destination')).folderId, outside);
  assert.equal((await guest.request(site)).role, 'marketer');
  await createSite('site', second, 409);
  assert.equal((await owner.request(site)).workspaceId, 'destination');
  const otherArchive = await patch(owner, source, 'filed', {archived:true});
  const otherTransfer = await owner.request(source + '/sites/filed/transfer', 'POST', {workspaceId:'destination'});
  assert.equal(otherTransfer.archivedAt, otherArchive.archivedAt);
  assert.equal(otherTransfer.folderId, null);
  await owner.request(dest + '/sites/site/transfer', 'POST', {workspaceId:'source', requestId:randomUUID()});
  await db.prepare("INSERT INTO members VALUES('site',?,'designer')").bind(guest.id).run();
  await transfer(owner, 'destination', 409);
  assert.equal((await owner.request(site)).workspaceId, 'source');
  assert.equal((await guest.request(site)).role, 'designer');
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
});
