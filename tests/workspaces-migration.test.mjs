import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const directory = new URL('../migrations/', import.meta.url);
const files = readdirSync(directory).filter(file => file.endsWith('.sql')).sort();
function apply(db, file) {
  db.exec('BEGIN');
  try {
    db.exec(readFileSync(new URL(file, directory), 'utf8'));
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

test('the workspace migration preserves site history, personal names, invitations and foreign keys', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  files.filter(file => Number(file.slice(0, 4)) <= 6).forEach(file => apply(db, file));
  db.exec(`
    INSERT INTO user VALUES('ana','Ana','ana@example.test',1,NULL,0,0),('luis','Luis','luis@example.test',1,NULL,0,0);
    INSERT INTO workspaces VALUES('ana','Estudio de Ana',101),('luis','Taller de Luis',102);
    INSERT INTO sites(id,owner,name,created,updated) VALUES('web','ana','Marca',103,104),('other','ana','Otra',105,106);
    INSERT INTO members VALUES('web','luis','design-cms');
    INSERT INTO invitations VALUES('invite','web','other@example.test','design','existing-token-hash',9999999999999,'ana');
    INSERT INTO mutations VALUES('web','edit','luis','fingerprint',1,'design-cms');
    INSERT INTO resources VALUES('web','design/styles','[]',1);
    INSERT INTO site_assets VALUES('web','asset','image/png');
    INSERT INTO preferences VALUES('luis','web','prefs','{}');
    INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated)
      VALUES('release','web','ana','production','{}',1,'ready',107,108);
    INSERT INTO live_releases VALUES('web','production','release');
    INSERT INTO release_assets VALUES('release','asset');
  `);
  files.filter(file => Number(file.slice(0, 4)) === 7).forEach(file => apply(db, file));
  const columns = db.prepare('PRAGMA foreign_key_list(sites)').all();
  assert.ok(columns.some(key => key.from === 'workspace_id' && key.table === 'workspaces' && key.to === 'id'),
    'Every existing site must belong to a workspace');
  assert.equal(db.prepare("SELECT name FROM workspaces WHERE id='ana' AND owner='ana' AND created=101").get().name, 'Estudio de Ana');
  assert.deepEqual(db.prepare("SELECT site_id,role FROM site_access WHERE user_id='luis'").all().map(r => [r.site_id, r.role]),
    [['web', 'design-cms']]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM workspace_members WHERE workspace_id='ana' AND user_id='luis'").get().n, 0);
  assert.equal(db.prepare("SELECT seq FROM sites WHERE id='web'").get().seq, 1);
  for (const sql of [
    "SELECT 1 FROM invitations WHERE site_id='web' AND digest='existing-token-hash'",
    "SELECT 1 FROM mutations WHERE site_id='web' AND actor='luis' AND revision=1",
    "SELECT 1 FROM resources WHERE site_id='web' AND value='[]' AND rev=1",
    "SELECT 1 FROM live_releases JOIN release_assets USING(release_id) JOIN site_assets USING(site_id,sha) WHERE release_id='release'",
    "SELECT 1 FROM preferences WHERE user_id='luis' AND site_id='web'",
  ]) assert.ok(db.prepare(sql).get());
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

const roles = ['admin', 'site-manager', 'designer', 'marketer', 'content-editor', 'reviewer'];
const migrateRoles = db => files.filter(file => Number(file.slice(0, 4)) === 13).forEach(file => apply(db, file));

function previousDatabase(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('PRAGMA foreign_keys=ON');
  files.filter(file => Number(file.slice(0, 4)) <= 12).forEach(file => apply(db, file));
  for (const id of ['owner','design','cms','both','direct','guest']) {
    db.prepare('INSERT INTO user VALUES(?,?,?,1,NULL,1,1)').run(id, id, id+'@example.test');
  }
  db.exec(`
    INSERT INTO session(id,expiresAt,token,createdAt,updatedAt,userId)
      VALUES('local-session',1234567890123,'fixture-only',1,1,'owner');
    INSERT INTO account(id,accountId,providerId,userId,createdAt,updatedAt)
      VALUES('local-account','owner','credential','owner',1,1);
    INSERT INTO workspaces(id,owner,name,created,description,default_invite_role,archived_at)
      VALUES('work','owner','Studio',1,'Original description','design-cms',111),
            ('other','guest','Partner',2,'Other description','admin',NULL);
    INSERT INTO workspaces(id,owner,name,created) VALUES('personal','design','Personal',3);
    INSERT INTO workspace_members VALUES('work','design','design'),('work','cms','design-cms'),('work','both','design');
    INSERT INTO site_folders(id,workspace_id,name,created,updated) VALUES('folder','work','Sites',2,2);
    INSERT INTO sites(id,workspace_id,name,folder_id,created,updated,archived_at)
      VALUES('web','work','Original','folder',4,5,222),('second','work','Second',NULL,6,6,NULL);
    INSERT INTO members VALUES('web','both','design-cms'),('web','direct','design'),('web','guest','admin');
    INSERT INTO workspace_invitations VALUES('iw','work','future@example.test','design','digest-w',1234567890123,'owner');
    INSERT INTO invitations VALUES('is','web','future@example.test','design-cms','digest-s',1234567890124,'owner');
    INSERT INTO mutations VALUES('web','legacy-operation','both','digest-m',1,'design-cms');
    INSERT INTO resources VALUES('web','design/styles','[]',1);
    INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated)
      VALUES('publication','web','owner','production','prj_existing',1,'ready',101,102);
    INSERT INTO live_releases VALUES('web','production','publication');
    INSERT INTO release_assets VALUES('publication','media');
    INSERT INTO site_assets VALUES('web','media','image/png');
    INSERT INTO preferences VALUES('both','web','display','{}');
    INSERT INTO site_duplications(site_id,source_id,workspace_id,actor,name,source_revision,created)
      VALUES('pending-copy','web','work','owner','Copy',1,5);
  `);
  return db;
}

function foreignKeys(db) {
  return db.prepare(`SELECT s.name AS child,k.id,k.seq,k."table" AS parent,k."from",k."to",k.on_update,k.on_delete
    FROM sqlite_schema s,pragma_foreign_key_list(s.name) k WHERE s.type='table' ORDER BY s.name,k.id,k.seq`).all();
}

function preservedData(db) {
  const tables = ['user','session','account','sites','site_folders','managed_hosting','resources','releases','live_releases','release_assets',
    'site_assets','audit','mutations','preferences','site_duplications','site_duplication_resources'];
  return Object.fromEntries(tables.map(name => [name, db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()]));
}

test('the six-role migration preserves workspaces, grants, pending invitations, revisions and publication history', t => {
  const db = previousDatabase(t);
  const original = preservedData(db);
  const references = foreignKeys(db);
  const workspaceColumns = db.prepare('PRAGMA table_info(workspaces)').all().map(column => column.name);
  const pending = () => db.prepare(`SELECT id,digest,expires,inviter FROM workspace_invitations
    UNION ALL SELECT id,digest,expires,inviter FROM invitations ORDER BY id`).all();
  const originalInvites = pending();
  migrateRoles(db);
  assert.equal(db.prepare("SELECT default_invite_role FROM workspaces WHERE id='work'").get().default_invite_role, 'designer');
  const workspace = db.prepare('SELECT id,owner,name,created,description,archived_at,default_invite_role FROM workspaces ORDER BY id').all();
  assert.deepEqual(workspace.map(Object.values), [
    ['other','guest','Partner',2,'Other description',null,'admin'],
    ['personal','design','Personal',3,'',null,'designer'],
    ['work','owner','Studio',1,'Original description',111,'designer'],
  ]);
  assert.deepEqual(db.prepare('PRAGMA table_info(workspaces)').all().map(column => column.name), workspaceColumns);
  assert.deepEqual(foreignKeys(db), references);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.deepEqual(preservedData(db), original);
  assert.deepEqual(pending(), originalInvites);
  for (const table of ['workspace_invitations','invitations'])
    assert.equal(db.prepare('SELECT role FROM '+table).get().role, 'designer');
  assert.deepEqual(db.prepare("SELECT user_id,role FROM workspace_members WHERE workspace_id='work' ORDER BY user_id")
    .all().map(Object.values), [['both','designer'],['cms','designer'],['design','designer'],['owner','admin']]);
  assert.deepEqual(db.prepare("SELECT user_id,role FROM members WHERE site_id='web' ORDER BY user_id")
    .all().map(Object.values), [['both','designer'],['direct','designer'],['guest','admin']]);
  db.exec("INSERT INTO workspaces(id,owner,name,created) VALUES('new','owner','New',99)");
  assert.equal(db.prepare("SELECT default_invite_role FROM workspaces WHERE id='new'").get().default_invite_role, 'reviewer');
  assert.equal(db.prepare("SELECT role FROM workspace_members WHERE workspace_id='new' AND user_id='owner'").get().role,'admin');
  db.exec(`UPDATE workspaces SET default_invite_role='marketer' WHERE id='new';
    UPDATE workspace_invitations SET role='content-editor' WHERE id='iw';`);
  // A repeated batch must preserve canonical roles, receipts and the original audit count.
  migrateRoles(db);
  assert.deepEqual(preservedData(db), original);
  assert.deepEqual(foreignKeys(db), references);
  assert.equal(db.prepare("SELECT default_invite_role FROM workspaces WHERE id='new'").get().default_invite_role,'marketer');
  assert.equal(db.prepare("SELECT role FROM workspace_invitations WHERE id='iw'").get().role,'content-editor');
});

test('all role pairs produce one effective site role while retaining both independent grants', t => {
  const db = previousDatabase(t);
  migrateRoles(db);
  const workspace = db.prepare("UPDATE workspace_members SET role=? WHERE workspace_id='work' AND user_id='both'");
  const site = db.prepare("UPDATE members SET role=? WHERE site_id='web' AND user_id='both'");
  const effective = db.prepare("SELECT role,site_role,workspace_role FROM site_access WHERE site_id='web' AND user_id='both'");
  for (const [i, direct] of roles.entries()) for (const [j, inherited] of roles.entries()) {
    workspace.run(inherited);
    site.run(direct);
    assert.deepEqual(effective.all().map(Object.values), [[roles[Math.min(i,j)],direct,inherited]]);
  }
  db.exec("UPDATE members SET role='site-manager' WHERE user_id='direct'");
  assert.deepEqual(db.prepare("SELECT site_id,role,workspace_role FROM site_access WHERE user_id='direct'")
    .all().map(Object.values), [['web','site-manager',null]]);
  assert.deepEqual(db.prepare("SELECT role,site_role,workspace_role FROM site_access WHERE site_id='second' AND user_id='both'")
    .all().map(Object.values), [['reviewer',null,'reviewer']]);
  db.exec("INSERT INTO deleted_sites VALUES('web',555,'owner')");
  assert.equal(effective.all().length,0);
});

test('role constraints reject retired values and legacy mutation receipts remain replayable across a role change', t => {
  const db = previousDatabase(t);
  const replay = () => db.prepare("SELECT actor,digest,revision,role FROM mutations WHERE site_id='web' AND id='legacy-operation'").get();
  const original = replay();
  migrateRoles(db);
  assert.deepEqual(replay(), original);
  assert.equal(replay().role,'design-cms');
  for (const [table, where] of [
    ['workspace_members',"user_id='both'"],['members',"user_id='both'"],
    ['workspace_invitations',"id='iw'"],['invitations',"id='is'"],['workspaces',"id='personal'"],
  ]) {
    const column = table==='workspaces' ? 'default_invite_role' : 'role';
    const update = db.prepare('UPDATE '+table+' SET '+column+'=? WHERE '+where);
    for (const invalid of ['design','design-cms','invalid',''])
      assert.throws(() => update.run(invalid),/CHECK/);
    for (const role of roles) update.run(role);
  }
  db.exec("UPDATE workspace_members SET role='designer' WHERE workspace_id='work' AND user_id='both'");
  const insert = db.prepare("INSERT INTO mutations VALUES('web',?,'both','new-digest',?,?)");
  assert.throws(() => insert.run('stale',2,'design-cms'),/permission_changed/);
  assert.throws(() => insert.run('wrong-revision',4,'designer'),/revision_changed/);
  insert.run('current',2,'designer');
  assert.deepEqual(replay(), original);
  assert.equal(db.prepare("SELECT seq FROM sites WHERE id='web'").get().seq,2);
  assert.equal(db.prepare("SELECT count(*) AS n FROM mutations WHERE site_id='web'").get().n,2);
});

test('a migrated D1 site acknowledges the original sync request without writing a second revision', async t => {
  const { createTestHarness, unstable_splitSqlQuery } = await import('wrangler');
  const temporary = await mkdtemp(join(tmpdir(),'forma-roles-migration-'));
  const workspaceRoute = fileURLToPath(new URL('../cloud/workspace.ts',import.meta.url));
  await writeFile(join(temporary,'worker.ts'), `
    import { workspaceRoute } from ${JSON.stringify(workspaceRoute)};
    export default { fetch(request,env,ctx) {
      return workspaceRoute(request,env,{ id:'editor-fixture',email:'editor@example.test',name:'Editor',emailVerified:true },
        ['sites','web','sync'],ctx);
    } };
  `);
  const harness = createTestHarness({root:temporary,workers:[{config:{
    name:'forma-role-migration-test',main:'worker.ts',compatibility_date:'2026-11-01',compatibility_flags:['nodejs_compat'],
    d1_databases:[{binding:'DB',database_name:'roles-fixture',database_id:randomUUID()}],
    vars:{APP_ORIGIN:'http://localhost',VERCEL_TOKEN:''},
  }}]});
  t.after(async () => {try {await harness.close();} finally {await rm(temporary,{recursive:true,force:true});}});
  await harness.listen();
  const worker = harness.getWorker();
  const {DB:db} = await worker.getEnv();
  const migrate = async names => {
    for(const name of names) {
      const sql = readFileSync(new URL(name,directory),'utf8');
      await db.batch(unstable_splitSqlQuery(sql).map(statement=>db.prepare(statement)));
    }
  };
  await migrate(files.filter(file=>Number(file.slice(0,4))<=12));
  const edits = [{key:'design/styles',base:0,value:'[]'}];
  const fingerprint = createHash('sha256').update(JSON.stringify(edits)).digest('hex');
  await db.batch([
    db.prepare("INSERT INTO user VALUES('owner','Owner','owner@example.test',1,NULL,1,1),('editor-fixture','Editor','editor@example.test',1,NULL,1,1)"),
    db.prepare("INSERT INTO workspaces(id,owner,name,created) VALUES('workspace','owner','Team',1)"),
    db.prepare("INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('web','workspace','Site',1,1)"),
    db.prepare("INSERT INTO members VALUES('web','editor-fixture','design')"),
    db.prepare("INSERT INTO mutations VALUES('web','retry-id','editor-fixture',?,1,'design')").bind(fingerprint),
    db.prepare("INSERT INTO resources VALUES('web','design/styles','[]',1)"),
  ]);
  await migrate(files.filter(file=>Number(file.slice(0,4))===13));
  for(let attempt=0;attempt<2;attempt++) {
    const response = await worker.fetch('http://localhost/api/sites/web/sync', {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:'retry-id',edits}),
    });
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{revision:1,replayed:true});
  }
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
  assert.equal(await db.prepare("SELECT role FROM members WHERE user_id='editor-fixture'").first('role'),'designer');
  assert.equal(await db.prepare("SELECT count(*) AS n FROM mutations WHERE site_id='web'").first('n'),1);
  assert.equal(await db.prepare("SELECT seq FROM sites WHERE id='web'").first('seq'),1);
});
