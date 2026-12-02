import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { createTestHarness, unstable_splitSqlQuery } from 'wrangler';

const root = fileURLToPath(new URL('..', import.meta.url));
const migrations = new URL('../migrations/', import.meta.url);
const waitTime = 48 * 60 * 60 * 1000;
const choices = [
  { workspaceId: 'personal', successorId: null },
  { workspaceId: 'remove', successorId: null },
  { workspaceId: 'transfer', successorId: 'successor' },
];

async function fixture(t) {
  const harness = createTestHarness({
    root,
    workers: [{
      config: {
        name: 'forma-deletion-test',
        main: 'cloud/worker.ts',
        compatibility_date: '2026-11-01',
        compatibility_flags: ['nodejs_compat'],
        d1_databases: [{ binding: 'DB', database_name: 'deletion-test', database_id: randomUUID() }],
        r2_buckets: [{ binding: 'FILES', bucket_name: 'deletion-fixture' }],
        vars: {
          APP_ORIGIN: 'http://localhost',
          LOCAL_MAIL: '1',
          VERCEL_TOKEN: '',
          BETTER_AUTH_SECRET: randomBytes(40).toString('hex'),
        },
      },
    }],
  });
  t.after(() => harness.close());
  await harness.listen();
  const env = await harness.getWorker().getEnv();
  const db = env.DB, files = env.FILES;
  for (const file of (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort()) {
    await db.batch(
      unstable_splitSqlQuery(await readFile(new URL(file, migrations), 'utf8')).map((sql) => db.prepare(sql)),
    );
  }
  const { outputFiles } = await build({
    stdin: {
      contents: "export * from './cloud/accountDeletion'; export * from './cloud/sessionStore';",
      resolveDir: root,
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    write: false,
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', outputFiles[0].text)(
    module,
    module.exports,
    createRequire(import.meta.url),
  );
  const api = module.exports;
  const user = (id) => ({ id, name: id, email: id + '@example.test', emailVerified: true });
  for (const id of ['owner', 'successor', 'peer', 'foreign-owner']) {
    const actor = user(id);
    await db.prepare('INSERT INTO user VALUES(?,?,?,1,NULL,1,1)').bind(id, id, actor.email).run();
  }
  await db.batch([
    db.prepare(`INSERT INTO workspaces(id,owner,name,created) VALUES
      ('personal','owner','Private',1),('transfer','owner','Transfer me',1),('remove','owner','Remove me',1),('foreign','foreign-owner','Other owner',1)`),
    db.prepare(`INSERT INTO sites(id,workspace_id,name,created,updated) VALUES
      ('own-site','personal','Private site',1,1),('remove-site','remove','Removed site',1,1),
      ('keep-site','transfer','Preserved site',1,1),('foreign-site','foreign','Foreign site',1,1)`),
    db.prepare("INSERT INTO members VALUES('keep-site','successor','reviewer'),('remove-site','peer','designer')"),
    db.prepare("INSERT INTO workspace_members VALUES('foreign','owner','designer')"),
    db.prepare(
      "INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated) VALUES('live','foreign-site','owner','production','prj_foreign',1,'ready',1,1),('kept','keep-site','owner','production','prj_kept',1,'ready',1,1)",
    ),
    db.prepare(
      "INSERT INTO live_releases(site_id,env,release_id) VALUES('foreign-site','production','live'),('keep-site','production','kept')",
    ),
    db.prepare("INSERT INTO preferences VALUES('owner','','route','#/sitios')"),
    db.prepare(
      'INSERT INTO resources VALUES(\'foreign-site\',\'message/home/thread/peer\',\'{"authorId":"peer","author":"Other","text":"Keep this"}\',1)',
    ),
    db.prepare(
      "INSERT INTO account(id,providerId,accountId,userId,createdAt,updatedAt) VALUES('acc','credential','owner','owner',1,1)",
    ),
    db.prepare(
      "INSERT INTO session(id,expiresAt,token,createdAt,updatedAt,userId) VALUES('s',9999999999999,'fixture-only',1,1,'owner')",
    ),
    db.prepare(
      "INSERT INTO invitations VALUES('foreign-invite','foreign-site','unrelated@example.test','reviewer','fixture-invitation',9999999999999,'owner')",
    ),
    db.prepare(
      "INSERT INTO workspace_invitations VALUES('foreign-space-invite','foreign','unrelated@example.test','reviewer','fixture-team-invitation',9999999999999,'owner')",
    ),
  ]);
  await files.put('assets/own-site/image', 'private');
  await files.put('assets/remove-site/image', 'remove');
  await files.put('assets/keep-site/image', 'shared');
  await files.put('assets/foreign-site/image', 'foreign');
  const request = async (method, actor = 'owner', data) => {
    const req = new Request('http://localhost/api/account/deletion', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    return (await api.accountDeletionRoute(req, env, user(actor), ['deletion'])).json();
  };
  const payload = async (requestId, decisions = choices, actor = 'owner') => ({
    requestId,
    decisions,
    scopeVersion: (await request('GET', actor)).scopeVersion,
  });
  return {
    env,
    db,
    files,
    request,
    payload,
    process: (now) => api.processAccountDeletions(env, now),
    sessions: api.sessionStore(env),
  };
}

test('deletion notices use stable delivery keys and completion follows identity and file cleanup', async (t) => {
  const { env, db, files, request, payload, process } = await fixture(t);
  env.LOCAL_MAIL = '0';
  env.MAIL_FROM = 'Forma <notices@example.test>';
  env.RESEND_API_KEY = 'fixture-mail-provider';
  const calls = [];
  let failCompletion = true;
  const original = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url) !== 'https://api.resend.com/emails') return original(url, init);
    const body = JSON.parse(init.body);
    calls.push({ key: new Headers(init.headers).get('Idempotency-Key'), body });
    if (body.subject === 'Tu cuenta de Forma se eliminó' && failCompletion) {
      failCompletion = false;
      return new Response(null, { status: 503 });
    }
    return Response.json({ id: 'fixture-message' });
  });

  const cancelled = await request('POST', 'owner', await payload('cancel-before-delivery'));
  await request('DELETE', 'owner', { requestId: cancelled.requestId });
  await process(Date.parse(cancelled.requestedAt));
  assert.equal(calls.length, 0);

  const plan = await payload('notify');
  const scheduled = await request('POST', 'owner', plan);
  await request('POST', 'owner', plan);
  const requested = Date.parse(scheduled.requestedAt);
  const due = Date.parse(scheduled.scheduledFor);
  await Promise.all([process(requested), process(requested)]);
  assert.equal(calls.length, 1);
  assert(calls[0].key);
  assert.deepEqual(calls[0].body.to, ['owner@example.test']);
  assert.equal(calls[0].body.subject, 'Programamos la eliminación de tu cuenta de Forma');
  assert(calls[0].body.text.includes(new Intl.DateTimeFormat('es-UY', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(due))));
  assert.match(calls[0].body.text, /UTC/);
  assert.match(calls[0].body.text, /Cancelar solicitud/);
  assert.match(calls[0].body.html, /href="http:\/\/localhost\/#\/cuenta\/ajustes"/);

  await process(due);
  assert.equal(await db.prepare("SELECT id FROM user WHERE id='owner'").first(), null);
  assert.equal(await files.head('assets/own-site/image'), null);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.subject, 'Tu cuenta de Forma se eliminó');
  assert.deepEqual(calls[1].body.to, ['owner@example.test']);
  assert.doesNotMatch(calls[1].body.html, /<a\b/);
  assert.notEqual(calls[1].key, calls[0].key);
  await process(due + 120_000);
  assert.deepEqual(calls[2], calls[1]);
  await process(due + 240_000);
  assert.equal(calls.length, 3);
  assert.equal(await db.prepare('SELECT count(*) AS n FROM account_deletion_notices').first('n'), 0);
});

test('scheduling captures an explicit decision for each shared workspace and cancellation cannot replay into another request', async (t) => {
  const { db, request, payload, process } = await fixture(t);
  const initial = await request('GET');
  assert.equal(initial.status, 'none');
  assert.deepEqual(initial.workspaces.map((w) => [w.id, w.shared, w.siteCount]), [['personal', false, 1], [
    'remove',
    true,
    1,
  ], ['transfer', true, 1]]);
  assert.deepEqual(initial.workspaces.find((w) => w.id === 'transfer').successors.map((s) => s.id), ['successor']);
  await assert.rejects(
    request('POST', 'owner', await payload('missing', [])),
    (e) => [400, 409].includes(e.status),
  );
  await assert.rejects(
    request(
      'POST',
      'owner',
      await payload('wrong', [...choices.slice(0, -1), { workspaceId: 'transfer', successorId: 'foreign-owner' }]),
    ),
    (e) => [400, 409].includes(e.status),
  );
  const first = await payload('first');
  const scheduled = await request('POST', 'owner', first);
  assert.equal(scheduled.status, 'pending');
  assert.equal(Date.parse(scheduled.scheduledFor) - Date.parse(scheduled.requestedAt), waitTime);
  assert.equal((await request('POST', 'owner', first)).scheduledFor, scheduled.scheduledFor);
  await process(Date.parse(scheduled.scheduledFor) - 1);
  assert.equal(await db.prepare("SELECT owner FROM workspaces WHERE id='transfer'").first('owner'), 'owner');
  assert.equal((await request('DELETE', 'owner', { requestId: 'first' })).status, 'none');
  assert.equal((await request('POST', 'owner', first)).status, 'none');
  const rescheduled = await request('POST', 'owner', await payload('second'));
  assert.equal(rescheduled.requestId, 'second');
  await request('DELETE', 'owner', { requestId: 'first' });
  assert.equal((await request('GET')).requestId, 'second');
});

test('the deadline transfers a workspace to a direct collaborator, purges only selected sites, and preserves foreign publication history', async (t) => {
  const { db, files, request, payload, process, sessions } = await fixture(t);
  await db.batch([
    db.prepare(
      "INSERT INTO workspaces(id,owner,name,created) VALUES('owner','owner','Original personal workspace',1)",
    ),
    db.prepare(
      "INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('personal-portfolio','owner','Portfolio',1,1)",
    ),
    db.prepare("INSERT INTO members VALUES('personal-portfolio','peer','reviewer')"),
  ]);
  const personal = (await request('GET')).workspaces.find((w) => w.id === 'owner');
  assert(personal.shared && personal.personal);
  assert.deepEqual(personal.successors.map((u) => u.id), ['peer']);
  const references = Array.from(
    { length: 48 },
    (_, i) => ({ token: 'fixture-session-owner-' + i, expiresAt: Date.now() + 1000000 }),
  );
  await sessions.set('active-sessions-owner', JSON.stringify(references), 1000);
  for (const reference of [references[0], references.at(-1)]) {
    await sessions.set(
      reference.token,
      JSON.stringify({ user: { id: 'owner' }, session: { userId: 'owner' } }),
      1000,
    );
  }
  await sessions.set('fixture-session-peer', 'kept', 1000);
  const pending = await request(
    'POST',
    'owner',
    await payload('delete-account', [...choices, { workspaceId: 'owner', successorId: 'peer' }]),
  );
  const due = Date.parse(pending.scheduledFor);
  await Promise.all([process(due), process(due)]);
  for (let i = 0; i < 4 && await db.prepare("SELECT id FROM user WHERE id='owner'").first(); i++) {
    await process(due + 60000 * (i + 1));
  }
  assert.equal(await db.prepare("SELECT id FROM user WHERE id='owner'").first(), null);
  assert.deepEqual(
    (await db.prepare('SELECT id,owner FROM workspaces ORDER BY id').all()).results.map(Object.values),
    [['foreign', 'foreign-owner'], ['owner', 'peer'], ['transfer', 'successor']],
  );
  assert.equal(
    await db.prepare("SELECT role FROM workspace_members WHERE workspace_id='transfer' AND user_id='successor'")
      .first('role'),
    'admin',
  );
  assert.deepEqual(
    (await db.prepare('SELECT site_id FROM live_releases ORDER BY site_id').all()).results.map((r) => r.site_id),
    ['foreign-site', 'keep-site'],
  );
  assert.deepEqual((await db.prepare('SELECT actor FROM releases').all()).results.map((r) => r.actor), [
    null,
    null,
  ]);
  assert.equal(
    await db.prepare("SELECT value FROM resources WHERE site_id='foreign-site'").first('value'),
    '{"authorId":"peer","author":"Other","text":"Keep this"}',
  );
  assert.equal(await sessions.get(references[0].token), null);
  assert.equal(await sessions.get(references.at(-1).token), null);
  assert.equal(await sessions.get('fixture-session-peer'), 'kept');
  assert.equal(
    await db.prepare("SELECT count(*) AS n FROM invitations WHERE id='foreign-invite' AND inviter IS NULL").first(
      'n',
    ),
    1,
  );
  assert.equal(
    await db.prepare(
      "SELECT count(*) AS n FROM workspace_invitations WHERE id='foreign-space-invite' AND inviter IS NULL",
    ).first('n'),
    1,
  );
  assert.deepEqual((await files.list()).objects.map((o) => o.key), [
    'assets/foreign-site/image',
    'assets/keep-site/image',
  ]);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
});

test('a newly added private site invalidates the displayed confirmation without replacing an existing request', async (t) => {
  const { db, request, payload, process } = await fixture(t);
  const old = await payload('old');
  const insert = (id) =>
    db.prepare("INSERT INTO sites(id,workspace_id,name,created,updated) VALUES(?,'personal','New site',1,1)").bind(
      id,
    ).run();
  await insert('added-before-post');
  await assert.rejects(request('POST', 'owner', old), (e) => e.status === 409);
  assert.equal((await request('GET')).status, 'none');
  const fresh = await payload('fresh');
  const pending = await request('POST', 'owner', fresh);
  await insert('added-after-post');
  const replay = await request('POST', 'owner', fresh);
  assert.equal(replay.scheduledFor, pending.scheduledFor);
  const due = Date.parse(pending.scheduledFor);
  await process(due);
  const review = await request('GET');
  assert.equal(review.status, 'needs-review');
  await assert.rejects(request('POST', 'owner', { ...fresh, requestId: 'unreviewed' }), (e) => e.status === 409);
  assert.equal((await request('GET')).requestId, 'fresh');
  assert.equal(await db.prepare('SELECT count(*) AS n FROM deleted_sites').first('n'), 0);
  assert.equal((await request('DELETE', 'owner', { requestId: 'fresh' })).status, 'none');
});

test('new ownership, a newly shared private workspace, a departing successor or their own deletion requires fresh review', async (t) => {
  const { db, request, payload, process } = await fixture(t);
  const at = (sql, ...values) => db.prepare(sql).bind(...values).run();
  const scenarios = [
    [
      () => at("INSERT INTO workspaces(id,owner,name,created) VALUES('new','owner','New workspace',1)"),
      () => at("DELETE FROM workspaces WHERE id='new'"),
    ],
    [
      () => at("INSERT INTO members VALUES('own-site','peer','reviewer')"),
      () => at("DELETE FROM members WHERE site_id='own-site' AND user_id='peer'"),
    ],
    [
      () => at("DELETE FROM members WHERE site_id='keep-site' AND user_id='successor'"),
      () => at("INSERT INTO members VALUES('keep-site','successor','reviewer')"),
    ],
    [
      async () => request('POST', 'successor', await payload('successor-deletion', [], 'successor')),
      () => request('DELETE', 'successor', { requestId: 'successor-deletion' }),
    ],
  ];
  for (const [index, [change, restore]] of scenarios.entries()) {
    const id = 'case-' + index;
    const plan = await request('POST', 'owner', await payload(id));
    await change();
    await process(Date.parse(plan.scheduledFor));
    assert.equal((await request('GET')).status, 'needs-review');
    assert.equal(await db.prepare('SELECT count(*) AS n FROM deleted_sites').first('n'), 0);
    assert.equal(await db.prepare("SELECT owner FROM workspaces WHERE id='transfer'").first('owner'), 'owner');
    assert.equal(await db.prepare("SELECT count(*) AS n FROM account WHERE userId='owner'").first('n'), 1);
    await restore();
    if (index === scenarios.length - 1) {
      const revised = await request('POST', 'owner', await payload('revised-plan'));
      assert.equal(revised.status, 'pending');
      assert.equal(Date.parse(revised.scheduledFor) - Date.parse(revised.requestedAt), waitTime);
    } else await request('DELETE', 'owner', { requestId: id });
  }
});

test('cancellation stops at the exact deadline and a provider outage leaves only the consented projects pending', async (t) => {
  const { env, db, files, request, payload, process } = await fixture(t);
  env.VERCEL_TOKEN = 'fake-account-service';
  env.VERCEL_TEAM_ID = 'team_fixture';
  const projectBySite = { 'remove-site': 'prj_remove', 'foreign-site': 'prj_foreign', 'keep-site': 'prj_keep' };
  for (const [site, id] of Object.entries(projectBySite)) {
    await db.prepare(`UPDATE managed_hosting SET state='ready',
    account_id='team_fixture',team_id='team_fixture',attempted_at=1,project_id=? WHERE site_id=?`).bind(id, site)
      .run();
  }
  let available = false;
  const deleted = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.origin, 'https://api.vercel.com');
    assert.equal(url.searchParams.get('teamId'), 'team_fixture');
    if (url.pathname === '/v2/teams/team_fixture') return Response.json({ id: 'team_fixture' });
    assert.equal(url.pathname, '/v9/projects/prj_remove', 'the provider must never receive another project ID');
    if (options.method === 'DELETE') {
      if (!available) return new Response(null, { status: 503 });
      deleted.push('prj_remove');
      return new Response(null, { status: 204 });
    }
    return Response.json({ id: 'prj_remove', name: 'fixture', accountId: 'team_fixture' });
  });
  const pending = await request('POST', 'owner', await payload('remote'));
  let now = Date.parse(pending.scheduledFor);
  t.mock.method(Date, 'now', () => now);
  assert.equal((await request('GET')).canCancel, false);
  await assert.rejects(request('DELETE', 'owner', { requestId: 'remote' }), (e) => e.status === 409);
  await Promise.all([
    process(now),
    assert.rejects(request('DELETE', 'owner', { requestId: 'remote' }), (e) => e.status === 409),
  ]);
  assert.equal((await request('GET')).status, 'processing');
  assert.equal(await db.prepare("SELECT count(*) AS n FROM account WHERE userId='owner'").first('n'), 0);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM site_access WHERE user_id='owner'").first('n'), 0);
  await assert.rejects(
    db.prepare("INSERT INTO workspaces(id,owner,name,created) VALUES('late','owner','Late',1)").run(),
    /account_deleting/,
  );
  await assert.rejects(
    db.prepare("UPDATE workspaces SET owner='owner' WHERE id='foreign'").run(),
    /account_deleting/,
  );
  await assert.rejects(
    db.prepare("INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('late','remove','Late',1,1)").run(),
    /account_deleting/,
  );
  await assert.rejects(
    db.prepare("UPDATE sites SET workspace_id='remove' WHERE id='foreign-site'").run(),
    /account_deleting/,
  );
  assert.deepEqual(deleted, []);
  assert(await files.head('assets/remove-site/image'));
  assert.equal(await db.prepare('SELECT 1 FROM local_mail WHERE subject=?').bind('Tu cuenta de Forma se eliminó').first(), null);
  available = true;
  now += 60000;
  await process(now);
  assert.deepEqual(deleted, ['prj_remove']);
  assert.equal(await db.prepare("SELECT 1 AS ok FROM user WHERE id='owner'").first(), null);
  assert.equal(await db.prepare('SELECT recipient FROM local_mail WHERE subject=?').bind('Tu cuenta de Forma se eliminó').first('recipient'), 'owner@example.test');
  assert(await files.head('assets/keep-site/image'));
  assert(await files.head('assets/foreign-site/image'));
});
