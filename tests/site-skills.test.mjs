import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createTestHarness, unstable_splitSqlQuery } from 'wrangler';

const root = fileURLToPath(new URL('..', import.meta.url));
const migrations = new URL('../migrations/', import.meta.url);
const origin = 'http://localhost';
const library = (workspace, id) => '/api/workspaces/' + workspace + '/ai/skills' + (id ? '/' + id : '');
const fields = { name: 'Editorial', description: 'A shared voice', markdown: '    An indented example\n\n# Title\n' };
const pin = ({ id, revision }) => ({ id, revision });
const summary = ({ markdown, ...rest }) => rest;

async function account(worker, db, name) {
  const cookies = new Map();
  async function request(path, method = 'GET', data, expected = 200) {
    const response = await worker.fetch(new URL(path, origin).href, {
      method, redirect: 'manual', headers: { Origin: origin, 'Content-Type': 'application/json',
        Cookie: Array.from(cookies, ([key, value]) => key + '=' + value).join('; ') },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [field] = cookie.split(';'), separator = field.indexOf('=');
      cookies.set(field.slice(0, separator), field.slice(separator + 1));
    }
    const payload = await response.text();
    const result = payload && response.headers.get('content-type')?.includes('application/json') ? JSON.parse(payload) : {};
    assert.ok([expected].flat().includes(response.status),
      method + ' ' + new URL(path, origin).pathname + ' returned ' + response.status + ' ' + (result.message ?? ''));
    return result;
  }
  const email = name + '@example.test';
  await request('/api/auth/sign-up/email', 'POST', { name, email, password: randomBytes(24).toString('base64url') });
  const link = await db.prepare('SELECT url FROM local_mail WHERE recipient=? ORDER BY id DESC LIMIT 1').bind(email).first('url');
  assert.ok(link);
  await request(link, 'GET', undefined, [200, 302, 303]);
  const { user } = await request('/api/session');
  assert.ok(user?.emailVerified);
  return { id: user.id, request };
}

test('site skill libraries and pinned selections enforce current permissions on local D1', async t => {
  const harness = createTestHarness({ root, workers: [{ config: {
    name: 'forma-site-skills-test', main: 'cloud/worker.ts', compatibility_date: '2026-11-01', compatibility_flags: ['nodejs_compat'],
    d1_databases: [{ binding: 'DB', database_id: randomUUID(), database_name: 'skills-test' }],
    vars: { APP_ORIGIN: origin, LOCAL_MAIL: '1', BETTER_AUTH_SECRET: randomBytes(32).toString('hex') },
  } }] });
  t.after(() => harness.close());
  await harness.listen();
  const worker = harness.getWorker(), { DB: db } = await worker.getEnv();
  for (const name of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
    const sql = await readFile(new URL(name, migrations), 'utf8');
    await db.batch(unstable_splitSqlQuery(sql).map(query => db.prepare(query)));
  }
  const owner = await account(worker, db, 'owner');
  const collaborator = await account(worker, db, 'collaborator');
  await db.batch([
    db.prepare("INSERT INTO workspaces(id,owner,name,created) VALUES('studio',?,'Studio',1),('other',?,'Other',1)").bind(owner.id,owner.id),
    db.prepare("INSERT INTO workspace_members VALUES('studio',?,'admin')").bind(collaborator.id),
  ]);
  assert.deepEqual(await owner.request(library('studio')), { skills: [] });
  const { outputFiles } = await build({ absWorkingDir: root, entryPoints: ['cloud/siteSkills.ts'],
    bundle: true, write: false, platform: 'node', format: 'esm' });
  const { openSiteSkillLibrary } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
  async function resolve(user, workspace, refs) {
    const read = await openSiteSkillLibrary(db, user.id, workspace);
    return read(refs);
  }
  const create = async (user, scope, overrides = {}, workspace = 'studio') =>
    (await user.request(library(workspace), 'POST', { ...fields, ...overrides, scope }, 201)).skill;
  const mine = await create(owner, 'personal', { name: 'My voice' });
  const shared = await create(owner, 'workspace', { name: 'Studio voice' });

  await t.test('library summaries and details expose only the right personal and workspace documents', async () => {
    assert.deepEqual(mine, { ...fields, ...pin(mine), name: 'My voice', scope: 'personal' });
    assert.equal(mine.revision, 1);
    assert.deepEqual((await owner.request(library('studio'))).skills, [summary(mine), summary(shared)]);
    assert.deepEqual((await collaborator.request(library('studio'))).skills, [summary(shared)]);
    assert.deepEqual((await owner.request(library('other'))).skills, [summary(mine)]);
    assert.deepEqual(await owner.request(library('other', mine.id)), { skill: mine });
    await collaborator.request(library('studio', mine.id), 'GET', undefined, 404);
    await collaborator.request(library('studio', mine.id), 'PATCH', { ...fields, revision: 1 }, 404);
    await collaborator.request(library('studio', mine.id), 'DELETE', { revision: 1 }, 404);
    await owner.request(library('other', shared.id), 'GET', undefined, 404);
    await collaborator.request(library('other'), 'GET', undefined, 404);
    assert.deepEqual(await resolve(owner, 'studio'), []);
    assert.deepEqual(await resolve(owner, 'studio', [pin(shared), pin(mine)]), [shared, mine]);
    await assert.rejects(resolve(collaborator, 'studio', [pin(shared), pin(mine)]), { status: 404 });
    await assert.rejects(resolve(owner, 'other', [pin(shared)]), { status: 404 });
  });

  await t.test('one concurrent writer wins and previous revisions remain pinned until removal', async () => {
    const updates = await Promise.all(['First edit', 'Other edit'].map(name =>
      collaborator.request(library('studio', shared.id), 'PATCH', { ...fields, name, revision: 1 }, [200, 409])));
    const saved = updates.filter(result => result.skill);
    assert.equal(saved.length, 1);
    const current = saved[0].skill;
    assert.equal(current.revision, 2);
    assert.deepEqual((await owner.request(library('studio', shared.id))).skill, current);
    assert.deepEqual(await resolve(owner, 'studio', [pin(shared)]), [shared]);
    assert.deepEqual(await resolve(owner, 'studio', [pin(current)]), [current]);
    await owner.request(library('studio', shared.id), 'DELETE', { revision: 1 }, 409);
    assert.deepEqual(await owner.request(library('studio', shared.id), 'DELETE', { revision: 2 }), { ok: true });
    await owner.request(library('studio', shared.id), 'GET', undefined, 404);
    await assert.rejects(resolve(owner, 'studio', [pin(shared)]), { status: 404 });
    await assert.rejects(resolve(owner, 'studio', [pin(current)]), { status: 404 });
  });

  await t.test('selection validates references, count and cumulative UTF-8 size', async () => {
    for (const input of [null, {}, ['internal'], [{ id: mine.id, revision: 0 }], [pin(mine), pin(mine)],
      [{ ...pin(mine), markdown: '# Caller override' }], Array.from({ length: 6 }, () => ({ id: randomUUID(), revision: 1 }))]) {
      await assert.rejects(resolve(owner, 'studio', input), { status: 400 });
    }
    await assert.rejects(resolve(owner, 'studio', [{ id: 'forma-internal', revision: 1 }]), { status: 404 });
    await assert.rejects(resolve(owner, 'studio', [{ id: mine.id, revision: 2 }]), { status: 404 });
    const unicode = 'é'.repeat(8192);
    const a = await create(owner, 'personal', { markdown: unicode });
    const b = await create(owner, 'personal', { markdown: unicode });
    assert.equal((await resolve(owner, 'studio', [pin(a), pin(b)])).length, 2);
    await assert.rejects(resolve(owner, 'studio', [pin(a), pin(b), pin(mine)]), { status: 413 });
    for (const change of [{ scope: 'internal' }, { name: ' ' }, { description: false }, { markdown: '\t\n' },
      { markdown: 'bad\u0000input' }, { id: 'internal' }])
      await owner.request(library('studio'), 'POST', { ...fields, scope: 'personal', ...change }, 400);
    await owner.request(library('studio'), 'POST', { ...fields, scope: 'personal', markdown: unicode + 'a' }, 413);
    await owner.request(library('studio', mine.id), 'PATCH', { ...fields, scope: 'workspace', revision: 1 }, 400);
  });

  await t.test('downgraded, removed and archived workspaces lose access on the next request', async () => {
    const team = await create(owner, 'workspace');
    const privateSkill = await create(collaborator, 'personal');
    await db.prepare("UPDATE workspace_members SET role='designer' WHERE workspace_id='studio' AND user_id=?").bind(collaborator.id).run();
    await collaborator.request(library('studio'), 'GET', undefined, 403);
    await collaborator.request(library('studio'), 'POST', { ...fields, scope: 'workspace' }, 403);
    await assert.rejects(resolve(collaborator, 'studio', [pin(privateSkill), pin(team)]), { status: 403 });
    await db.prepare("DELETE FROM workspace_members WHERE workspace_id='studio' AND user_id=?").bind(collaborator.id).run();
    await assert.rejects(resolve(collaborator, 'studio', [pin(team)]), { status: 404 });
    assert.deepEqual(await resolve(collaborator, collaborator.id, [pin(privateSkill)]), [privateSkill]);
    await db.prepare("UPDATE workspaces SET archived_at=1 WHERE id='studio'").run();
    await owner.request(library('studio'), 'GET', undefined, 409);
    await assert.rejects(resolve(owner, 'studio', [pin(team)]), { status: 409 });
  });

  await t.test('storage keeps one owner per skill and retains its revisions until that owner or skill is deleted', async () => {
    const personal = await create(collaborator, 'personal', {}, collaborator.id);
    const team = await create(collaborator, 'workspace', {}, collaborator.id);
    const revisions = id => db.prepare('SELECT count(*) AS n FROM site_skill_revisions WHERE skill_id=?').bind(id).first('n');
    for (const owners of [[null, null], [collaborator.id, collaborator.id]])
      await assert.rejects(db.prepare('INSERT INTO site_skills(id,user_id,workspace_id) VALUES(?,?,?)')
        .bind(randomUUID(), ...owners).run(), /CHECK constraint failed/);
    await assert.rejects(db.prepare('UPDATE site_skills SET user_id=? WHERE id=?').bind(owner.id, personal.id).run(), /immutable_skill_owner/);
    await assert.rejects(db.prepare("UPDATE site_skill_revisions SET markdown='Changed' WHERE skill_id=?")
      .bind(personal.id).run(), /immutable_skill_revision/);
    await assert.rejects(db.prepare('DELETE FROM site_skill_revisions WHERE skill_id=?').bind(personal.id).run(), /immutable_skill_revision/);
    await db.prepare('DELETE FROM workspaces WHERE id=?').bind(collaborator.id).run();
    assert.equal(await revisions(team.id), 0);
    assert.equal(await revisions(personal.id), 1);
    await db.prepare('DELETE FROM user WHERE id=?').bind(collaborator.id).run();
    assert.equal(await revisions(personal.id), 0);
  });
});
