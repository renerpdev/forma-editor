import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createTestHarness, unstable_splitSqlQuery } from 'wrangler';

const root = fileURLToPath(new URL('..', import.meta.url));
const migrations = new URL('../migrations/', import.meta.url);
const origin = 'http://localhost';

function client(worker) {
  const cookies = new Map();
  return async (path, method = 'GET', data, expected = 200) => {
    const response = await worker.fetch(new URL(path, origin).href, {
      method,
      redirect: 'manual',
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        Cookie: Array.from(cookies, ([name, value]) => name + '=' + value).join('; '),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const field = cookie.split(';')[0];
      const at = field.indexOf('=');
      cookies.set(field.slice(0, at), field.slice(at + 1));
    }
    const payload = await response.text();
    const result = payload && response.headers.get('content-type')?.includes('application/json')
      ? JSON.parse(payload) : {};
    assert.ok([expected].flat().includes(response.status),
      method + ' ' + new URL(path, origin).pathname + ': ' + response.status + ' ' + (result.message ?? ''));
    return result;
  };
}

async function mailbox(db, email) {
  const url = await db.prepare('SELECT url FROM local_mail WHERE recipient=? ORDER BY id DESC LIMIT 1')
    .bind(email).first('url');
  assert.ok(url, 'Expected a message in the local mailbox');
  return new URL(url);
}

async function register(worker, db, name) {
  const request = client(worker);
  const email = name.toLowerCase() + '@example.test';
  await request('/api/auth/sign-up/email', 'POST', {
    name, email, password: randomBytes(24).toString('base64url'), callbackURL: origin + '/',
  });
  await request((await mailbox(db, email)).href, 'GET', undefined, [200, 302, 303]);
  // These accounts are seeded while D1 still has the historical auth schema.
  const user = await db.prepare('SELECT id,emailVerified FROM user WHERE email=?').bind(email).first();
  assert.ok(user?.emailVerified);
  return { id: user.id, email, request };
}

async function apply(db, names) {
  for (const name of names) {
    const sql = await readFile(new URL(name, migrations), 'utf8');
    await db.batch(unstable_splitSqlQuery(sql).map(statement => db.prepare(statement)));
  }
}

async function localWorkspaceRuntime(t) {
  const harness = createTestHarness({ root, workers: [{ config: {
    name: 'forma-workspace-test', main: 'cloud/worker.ts',
    compatibility_date: '2026-11-01', compatibility_flags: ['nodejs_compat'],
    d1_databases: [{ binding: 'DB', database_name: 'workspace-test', database_id: randomUUID() }],
    r2_buckets: [{ binding: 'FILES', bucket_name: 'workspace-test-files' }],
    vars: { APP_ORIGIN: origin, LOCAL_MAIL: '1', VERCEL_TOKEN: '', BETTER_AUTH_SECRET: randomBytes(32).toString('hex') },
  } }] });
  t.after(() => harness.close());
  await harness.listen();
  const worker = harness.getWorker();
  const { DB: db } = await worker.getEnv();
  const files = (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort();
  return { worker, db, files };
}

test('workspace access, invitations and existing personal sites on local D1', async t => {
  const { worker, db, files } = await localWorkspaceRuntime(t);
  await apply(db, files.filter(name => Number(name.slice(0, 4)) <= 6));
  const owner = await register(worker, db, 'Owner');
  const guest = await register(worker, db, 'Guest');
  const editor = await register(worker, db, 'Editor');
  const now = Date.now();
  await db.batch([
    db.prepare('INSERT INTO workspaces VALUES(?,?,?)').bind(owner.id, 'Estudio anterior', now),
    db.prepare('INSERT INTO sites(id,owner,name,created,updated) VALUES(?,?,?,?,?)').bind('legacy', owner.id, 'Portafolio', now, now),
    db.prepare('INSERT INTO sites(id,owner,name,created,updated) VALUES(?,?,?,?,?)').bind('private', owner.id, 'Privado', now, now),
    db.prepare('INSERT INTO members VALUES(?,?,?)').bind('legacy', guest.id, 'design'),
    db.prepare("INSERT INTO mutations VALUES('legacy','first-edit',?,'hash',1,'admin')").bind(owner.id),
    db.prepare("INSERT INTO resources VALUES('legacy','design/styles','[]',1)"),
  ]);
  await apply(db, files.filter(name => Number(name.slice(0, 4)) > 6));

  const spaces = async user => (await user.request('/api/workspaces')).workspaces;
  assert.deepEqual((await spaces(owner)).map(w => [w.id, w.name, w.role]),
    [[owner.id, 'Estudio anterior', 'admin']]);
  assert.deepEqual((await spaces(guest)).map(w => w.id), [guest.id]);
  assert.deepEqual((await owner.request('/api/workspace')).sites.map(s => s.id).sort(), ['legacy', 'private']);
  const shared = (await guest.request('/api/workspaces/' + guest.id)).sites;
  assert.deepEqual(shared.map(s => [s.id, s.role, s.workspaceId, s.canDelete]),
    [['legacy', 'designer', guest.id, false]]);
  assert.equal((await guest.request('/api/sites/legacy/sync')).rows[0].value, '[]');
  await guest.request('/api/workspaces/' + owner.id, 'GET', undefined, 404);
  await guest.request('/api/sites/private/sync', 'GET', undefined, 404);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);

  const creation = { name: 'Equipo', requestId: randomUUID() };
  const studio = await owner.request('/api/workspaces', 'POST', creation, 201);
  assert.equal((await owner.request('/api/workspaces', 'POST', creation)).id, studio.id);
  const base = '/api/workspaces/' + studio.id;
  assert.deepEqual(studio.sites, []);
  assert.equal(studio.role, 'admin');
  assert.equal((await owner.request(base, 'PATCH', { name: 'Equipo de diseño' })).name, 'Equipo de diseño');
  await guest.request(base, 'PATCH', { name: 'Otro' }, 404);
  const create = (user, id, workspaceId, status = 201) =>
    user.request('/api/sites', 'POST', { id, name: id, workspaceId }, status);
  await create(owner, 'first', studio.id);
  await create(owner, 'personal', undefined);
  await create(owner, 'first', owner.id, 409);
  assert.equal((await owner.request('/api/sites/personal')).workspaceId, owner.id);
  assert.equal((await owner.request('/api/sites/first')).workspaceId, studio.id);
  assert.ok(!(await owner.request('/api/workspace')).sites.some(s => s.id === 'first'));
  await create(guest, 'intruder', studio.id, 404);
  await create(owner, 'invalid', '', 400);

  async function invite(path, user, role) {
    await owner.request(path + '/invites', 'POST', { email: user.email, role });
    const { hash } = await mailbox(db, user.email.toLowerCase());
    const token = new URLSearchParams(hash.slice(1)).get('invitacion');
    assert.ok(token);
    return token;
  }
  const accept = (user, token, status = 200) =>
    user.request('/api/invitations/accept', 'POST', { token }, status);
  const members = path => owner.request(path + '/members');
  const change = (id, role) => owner.request(base + '/members/' + id, 'PATCH', { role });
  await owner.request(base + '/members/' + owner.id, 'DELETE', undefined, 409);
  await owner.request(base + '/members/' + owner.id, 'PATCH', { role: 'designer' }, 409);

  const revoked = await invite(base, editor, 'designer');
  const pending = (await members(base)).invites[0];
  await owner.request(base + '/invites/' + pending.id, 'DELETE');
  await accept(editor, revoked, 404);
  const expired = await invite(base, editor, 'designer');
  await db.prepare('UPDATE workspace_invitations SET expires=0 WHERE workspace_id=?').bind(studio.id).run();
  await accept(editor, expired, 404);
  const replaced = await invite(base, editor, 'admin');
  const token = await invite(base, editor, 'designer');
  await accept(editor, replaced, 404);
  await accept(guest, token, 404);
  assert.deepEqual(await accept(editor, token), { workspaceId: studio.id });
  await accept(editor, token, [404, 410]);
  assert.ok((await spaces(editor)).some(w => w.id === studio.id));
  assert.deepEqual((await editor.request(base)).sites.map(s => [s.id, s.role, s.canDelete]),
    [['first', 'designer', false]]);
  await create(owner, 'second', studio.id);
  await editor.request('/api/sites/second/sync');
  await editor.request('/api/sites/private/sync', 'GET', undefined, 404);
  await create(editor, 'third', studio.id, 403);
  await editor.request(base + '/members', 'GET', undefined, 403);
  await editor.request(base + '/invites', 'POST', { email: guest.email, role: 'admin' }, 403);
  function write(user, key, value, status = 200) {
    return user.request('/api/sites/first/sync', 'POST', {
      id: randomUUID(), edits: [{ key, base: 0, value: JSON.stringify(value) }],
    }, status);
  }
  await write(editor, 'design/styles', []);
  await change(editor.id, 'reviewer');
  await write(editor, 'entry/blog/post', { id: 'post', slug: 'post', values: {} }, 403);
  await write(editor, 'settings', { name: 'Renombrado' }, 403);
  await change(editor.id, 'designer');
  await write(editor, 'entry/blog/post', { id: 'post', slug: 'post', values: {} });
  await change(editor.id, 'admin');
  await owner.request(base + '/members/' + editor.id, 'PATCH', { role: null }, 400);
  await create(editor, 'third', studio.id);
  assert.equal((await editor.request('/api/sites/third')).canDelete, true);
  await write(editor, 'settings', { name: 'Renombrado' });
  await change(editor.id, 'designer');
  await assert.rejects(db.prepare(`INSERT INTO mutations(site_id,id,actor,digest,revision,role)
    SELECT id,'stale-edit',?,'fingerprint',seq+1,'admin' FROM sites WHERE id='first'`)
    .bind(editor.id).run(), /permission_changed/);
  const siteToken = await invite('/api/sites/first', guest, 'admin');
  const accepted = await accept(guest, siteToken);
  assert.equal(accepted.siteId, 'first');
  assert.equal(accepted.workspaceId, guest.id);
  assert.equal((await guest.request('/api/sites/first')).canDelete, false);
  await guest.request('/api/sites/first', 'DELETE', undefined, 403);
  await create(guest, 'wrong-place', studio.id, 404);
  await guest.request('/api/sites/second/sync', 'GET', undefined, 404);
  await guest.request(base, 'GET', undefined, 404);
  assert.ok(!(await members(base)).members.some(m => m.id === guest.id));
  assert.ok((await members('/api/sites/first')).members.some(m => m.id === editor.id && m.inherited));
  await owner.request('/api/sites/first/members/' + editor.id, 'DELETE', undefined, 409);
  await owner.request(base + '/members/' + editor.id, 'DELETE');
  await editor.request('/api/sites/first/sync', 'GET', undefined, 404);
  await editor.request('/api/sites/third/sync', 'GET', undefined, 404);
  await editor.request(base, 'GET', undefined, 404);
  assert.equal((await owner.request(base + '/members')).members.length, 1);

  const bothScopes = await invite(base, guest, 'designer');
  const simultaneous = await Promise.all([
    accept(guest, bothScopes, [200, 404]), accept(guest, bothScopes, [200, 404]),
  ]);
  assert.equal(simultaneous.filter(result => result.workspaceId === studio.id).length, 1);
  assert.equal((await guest.request('/api/sites/first')).role, 'admin');
  assert.equal((await guest.request('/api/sites/second')).role, 'designer');
  assert.ok(!(await guest.request('/api/workspace')).sites.some(s => s.id === 'first'));
  await owner.request(base + '/members/' + guest.id, 'DELETE');
  assert.deepEqual((await guest.request('/api/workspace')).sites.map(s => s.id).sort(), ['first', 'legacy']);
  await guest.request('/api/sites/second/sync', 'GET', undefined, 404);

  await db.prepare('INSERT INTO deleted_sites(site_id,deleted,actor) VALUES(?,?,?)')
    .bind('second', Date.now(), owner.id).run();
  await owner.request('/api/sites/second/sync', 'GET', undefined, 404);
  assert.ok(!(await owner.request(base)).sites.some(s => s.id === 'second'));
  await create(owner, 'second', studio.id, 410);
  await db.prepare("DELETE FROM sites WHERE id='second'").run();
  await create(owner, 'second', studio.id, 410);
  await owner.request('/api/sites/third', 'DELETE', undefined, [200, 202]);
  await create(owner, 'third', studio.id, 410);
});

test('workspace directory counts and invitation defaults respect each workspace on local D1', async t => {
  const { worker, db, files } = await localWorkspaceRuntime(t);
  await apply(db, files.filter(name => Number(name.slice(0, 4)) <= 8));
  const owner = await register(worker, db, 'Owner');
  const member = await register(worker, db, 'Member');
  const guest = await register(worker, db, 'Guest');
  const team = '/api/workspaces/team';
  await db.batch([
    db.prepare("INSERT INTO workspaces(id,owner,name,created) VALUES('team',?,'Equipo anterior',1)").bind(owner.id),
    db.prepare("INSERT INTO workspace_members VALUES('team',?,'design-cms')").bind(member.id),
    db.prepare("INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('live','team','Sitio activo',1,1),('removed','team','Sitio eliminado',1,1)"),
    db.prepare("INSERT INTO members VALUES('live',?,'admin')").bind(guest.id),
    db.prepare("INSERT INTO deleted_sites(site_id,deleted,actor) VALUES('removed',1,?)").bind(owner.id),
    db.prepare("INSERT INTO workspace_invitations VALUES('pending','team','pending@example.test','admin','old-digest',?,?)")
      .bind(Date.now() + 86400000, owner.id),
  ]);
  await apply(db, files.filter(name => Number(name.slice(0, 4)) > 8));
  async function directory(user) {
    const { workspaces } = await user.request('/api/workspaces');
    return Object.fromEntries(workspaces.map(row => [row.id, row]));
  }
  function settings(row) {
    return [row.name, row.description, row.defaultInviteRole, row.siteCount, row.memberCount];
  }
  const initial = ['Equipo anterior', '', 'designer', 1, 2];
  assert.deepEqual(settings((await directory(owner)).team), initial);
  assert.deepEqual(settings((await directory(member)).team), initial);
  assert.deepEqual(settings(await member.request(team)), initial);
  assert.equal((await directory(member)).team.role, 'designer');
  const guestDirectory = await directory(guest);
  assert.deepEqual(Object.keys(guestDirectory), [guest.id]);
  assert.equal(guestDirectory[guest.id].siteCount, 0);
  assert.equal(guestDirectory[guest.id].memberCount, 1);
  assert.deepEqual((await guest.request('/api/workspace')).sites.map(site => site.id), ['live']);
  assert.equal((await directory(owner)).team.archivedAt, null);
  for (const value of ['true', null, 1]) await owner.request(team, 'PATCH', { archived: value }, 400);
  await member.request(team, 'PATCH', { archived: true }, 403);
  await guest.request(team, 'PATCH', { archived: true }, 404);
  await owner.request('/api/recent', 'PUT', { route: '#/espacios/team/sitios' });
  const archived = await owner.request(team, 'PATCH', { archived: true });
  assert.ok(Date.parse(archived.archivedAt));
  assert.equal((await owner.request(team, 'PATCH', { archived: true })).archivedAt, archived.archivedAt);
  assert.equal((await directory(member)).team.archivedAt, archived.archivedAt);
  assert.equal((await directory(guest)).team, undefined);
  assert.equal((await owner.request('/api/session')).lastRoute, null);
  await guest.request('/api/recent', 'PUT', { route: '#/sitios/live/diseno', site: 'live' });
  assert.deepEqual(archived.sites.map(s => s.id), ['live']);
  assert.deepEqual(settings(archived), initial);
  await member.request(team, 'PATCH', { archived: false }, 403);
  assert.equal((await owner.request(team, 'PATCH', { archived: false })).archivedAt, null);
  assert.equal((await directory(member)).team.archivedAt, null);
  assert.deepEqual(settings(await member.request(team)), initial);
  await guest.request(team, 'PATCH', { defaultInviteRole: 'admin' }, 404);
  await member.request(team, 'PATCH', { description: 'Otra', defaultInviteRole: 'admin' }, 403);
  await Promise.all([
    owner.request(team, 'PATCH', { description: 'Diseño editorial' }),
    owner.request(team, 'PATCH', { defaultInviteRole: 'content-editor' }),
  ]);
  const updated = ['Nuevo nombre', 'Diseño editorial', 'content-editor', 1, 2];
  assert.deepEqual(settings(await owner.request(team, 'PATCH', { name: 'Nuevo nombre' })), updated);
  assert.deepEqual(settings((await directory(owner)).team), updated);
  for (const patch of [
    {}, { name: null }, { description: null }, { description: 123 }, { description: 'x'.repeat(301) },
    { defaultInviteRole: null }, { defaultInviteRole: '' }, { name: 'Cambiar', defaultInviteRole: 'owner' },
  ]) await owner.request(team, 'PATCH', patch, 400);
  assert.deepEqual(settings(await owner.request(team)), updated);
  assert.equal((await owner.request(team + '/members')).invites[0].role, 'admin');
  assert.equal((await owner.request(team + '/members')).members.find(row => row.id === member.id).role, 'designer');

  async function invite(email, role, expected = 200, path = team) {
    return owner.request(path + '/invites', 'POST', { email, role }, expected);
  }
  await invite(guest.email);
  await invite('explicit@example.test', 'designer');
  for (const role of [null, '', 'owner', 1]) await invite('invalid@example.test', role, 400);
  await invite('site@example.test', undefined, 400, '/api/sites/live');
  await owner.request(team, 'PATCH', { defaultInviteRole: 'admin' });
  await invite('next@example.test');
  const { invites } = await owner.request(team + '/members');
  assert.deepEqual(Object.fromEntries(invites.map(row => [row.email, row.role])), {
    'pending@example.test': 'admin', [guest.email]: 'content-editor', 'explicit@example.test': 'designer', 'next@example.test': 'admin',
  });
  const token = new URLSearchParams((await mailbox(db, guest.email)).hash.slice(1)).get('invitacion');
  await guest.request('/api/invitations/accept', 'POST', { token });
  assert.equal((await directory(guest)).team.role, 'content-editor');
  assert.equal((await directory(owner)).team.memberCount, 3);
  await owner.request(team + '/members/' + guest.id, 'DELETE');
  assert.equal((await directory(owner)).team.memberCount, 2);
  assert.equal((await directory(guest)).team, undefined);
  const cleared = await owner.request(team, 'PATCH', { description: '' });
  assert.equal(cleared.description, '');
  assert.equal(cleared.defaultInviteRole, 'admin');

  const creation = { name: 'Nuevo', requestId: randomUUID() };
  const created = await owner.request('/api/workspaces', 'POST', creation, 201);
  assert.deepEqual(settings(created), ['Nuevo', '', 'reviewer', 0, 1]);
  const newWorkspace = '/api/workspaces/' + created.id;
  await owner.request(newWorkspace + '/invites', 'POST', { email: 'first@example.test' });
  assert.equal((await owner.request(newWorkspace + '/members')).invites[0].role, 'reviewer');
  await owner.request(newWorkspace, 'PATCH', { description: 'Encargos', defaultInviteRole: 'admin' });
  await owner.request('/api/sites', 'POST', { id: 'another', name: 'Otro', workspaceId: created.id }, 201);
  const replay = await owner.request('/api/workspaces', 'POST', creation);
  assert.deepEqual(settings(replay), ['Nuevo', 'Encargos', 'admin', 1, 1]);
  assert.deepEqual(replay.sites.map(site => site.id), ['another']);
  const description = '📐'.repeat(300);
  const custom = await owner.request('/api/workspaces', 'POST', { name: 'Colaboración', description, defaultInviteRole: 'content-editor' }, 201);
  assert.deepEqual(settings(custom), ['Colaboración', description, 'content-editor', 0, 1]);
  await owner.request('/api/workspaces', 'POST', { name: 'Incompleto', description: null }, 400);
});
