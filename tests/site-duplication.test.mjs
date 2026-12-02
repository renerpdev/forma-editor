import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const migrations = new URL('../migrations/', import.meta.url);
const owner = { id: 'owner', name: 'Owner', email: 'owner@example.test', emailVerified: true };
let handlers;
async function runtime() {
  if (handlers) return handlers;
  const { outputFiles } = await build({
    stdin: {
      contents: "export * from './cloud/duplicateSite'; export * from './cloud/siteHosting';",
      resolveDir: root,
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', outputFiles[0].text)(
    module,
    module.exports,
    createRequire(import.meta.url),
  );
  return handlers = module.exports;
}

function sqliteBinding(sql) {
  return {
    prepare(query) {
      const statement = sql.prepare(query);
      const binding = (values = []) => {
        const params = /\?[1-9]/.test(query)
          ? [Object.fromEntries(values.map((value, i) => [String(i + 1), value]))]
          : values;
        return {
          bind: (...args) => binding(args),
          all: () => ({ results: statement.all(...params) }),
          first: (key) => {
            const row = statement.get(...params);
            return key ? row?.[key] ?? null : row ?? null;
          },
          run: () => ({ meta: { changes: statement.run(...params).changes } }),
          batch: () => ({
            results: statement.all(...params),
            meta: { changes: sql.prepare('SELECT changes() AS n').get().n },
          }),
        };
      };
      return binding();
    },
    async batch(items) {
      sql.exec('BEGIN');
      try {
        const result = items.map((item) => item.batch());
        sql.exec('COMMIT');
        return result;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

async function fixture(t, count = 1) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('PRAGMA foreign_keys=ON');
  for (const migration of (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort()) {
    sql.exec('BEGIN;\n' + await readFile(new URL(migration, migrations), 'utf8') + '\nCOMMIT;');
  }
  for (const id of ['owner', 'collaborator', 'other']) {
    sql.prepare('INSERT INTO user VALUES(?,?,?,1,NULL,1,1)').run(id, id, id + '@example.test');
  }
  sql.exec(
    `INSERT INTO workspaces(id,owner,name,created) VALUES('work','owner','Studio',1),('away','other','Other',1);
    INSERT INTO site_folders(id,workspace_id,name,created,updated) VALUES('folder','work','Portfolio',1,1);
    INSERT INTO sites(id,workspace_id,folder_id,name,pages,seq,created,updated)
      VALUES('source','work','folder','Original',1,8,1,1),('occupied','away',NULL,'Occupied',1,0,1,1);
    INSERT INTO members VALUES('source','collaborator','admin');
    INSERT INTO invitations VALUES('invite','source','invited@example.test','admin','invite-hash',9999999999999,'owner');`,
  );
  const DB = sqliteBinding(sql);
  const files = new Map();
  const reads = [];
  const FILES = {
    async get(key) {
      reads.push(key);
      const data = files.get(key);
      return data === undefined
        ? null
        : { body: data, size: data.length, httpMetadata: { contentType: 'image/png' } };
    },
    async put(key, body) {
      files.set(key, Buffer.from(body));
    },
    async delete(keys) {
      for (const key of [keys].flat()) files.delete(key);
    },
    async list({ prefix, limit }) {
      const keys = [...files.keys()].filter((key) => key.startsWith(prefix));
      return { objects: keys.slice(0, limit).map((key) => ({ key })), truncated: keys.length > limit };
    },
  };
  const images = [];
  for (let i = 0; i < count; i++) {
    const bytes = Buffer.from('fixture-image-' + i);
    const sha = createHash('sha256').update(bytes).digest('hex');
    sql.prepare("INSERT INTO site_assets VALUES('source',?,'image/png')").run(sha);
    files.set('assets/source/' + sha, bytes);
    images.push({ sha, url: '/api/sites/source/assets/' + sha, bytes });
  }
  const image = images[0];
  const documents = {
    settings: {
      name: 'Original',
      domain: 'https://source.example',
      hosting: 'vercel',
      language: 'es',
      favicon: image.url,
      oldConnection: 'private',
    },
    pages: ['home'],
    'page/home': { id: 'home', frames: [{ component: { type: 'wrapper', src: image.url } }] },
    'design/styles': [{ rules: 'background:url(' + image.url + ')' }],
    'design/assets': images.map((image) => ({ src: image.url })),
    'design/symbols': [{ id: 'button' }],
    collections: ['items'],
    'schema/items': { id: 'items', fields: [] },
    'entries/items': ['entry'],
    'entry/items/entry': { id: 'entry', slug: 'entry', values: { photo: JSON.stringify([image.url]) } },
    'thread/home/t': { id: 't', authorId: 'collaborator' },
    'message/home/t/m': { id: 'm', text: 'Private note', author: 'Collaborator' },
  };
  for (const [key, value] of Object.entries(documents)) {
    sql.prepare("INSERT INTO resources VALUES('source',?,?,8)").run(key, JSON.stringify(value));
  }
  const env = { DB, FILES, APP_ORIGIN: 'https://forma.example.test' };
  const { duplicateSite, processSiteDuplications, deleteManagedSite } = await runtime();
  function copy(actor = owner.id, extra = {}) {
    const request = new Request('https://forma.example.test/api/sites/source/duplicate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'copy', name: 'Independent copy', workspaceId: 'work', ...extra }),
    });
    return duplicateSite(request, env, { ...owner, id: actor }, 'source');
  }
  return {
    env,
    sql,
    files,
    reads,
    images,
    copy,
    work: (workspace) => processSiteDuplications(env, workspace),
    remove: (site) => deleteManagedSite(env, site, owner.id),
  };
}

test('a duplicate owns its Google and uploaded font files and keeps their licenses and variants', async t => {
  const { sql, files, reads, copy, remove } = await fixture(t);
  const fonts = [], binaries = [];
  const license = { name: 'Fixture license', text: 'Keep verbatim /api/sites/other/assets/' + '0'.repeat(64) };
  for (const [source, format] of [['google', 'woff2'], ['custom', 'otf']]) {
    const bytes = await readFile(new URL('./fixtures/forma-test.' + format, import.meta.url));
    const sha = createHash('sha256').update(bytes).digest('hex');
    const file = { src: '/api/sites/source/assets/' + sha, format, size: bytes.length };
    if (source === 'google') Object.assign(file, { subset: 'latin', unicodeRange: 'U+0-FF' });
    fonts.push({ id: source, name: 'Forma ' + source, source, fallback: ['Arial', 'sans-serif'],
      faces: [{ weight: 700, style: 'italic', display: 'optional', files: [file] }], ...(source === 'google' && { license }) });
    files.set('assets/source/' + sha, bytes);
    sql.prepare("INSERT INTO site_assets VALUES('source',?,?)").run(sha, 'font/' + format);
    sql.prepare("INSERT INTO site_font_files VALUES('source',?,?)").run(sha, bytes.length);
    binaries.push({ sha, bytes, format });
  }
  sql.prepare("UPDATE resources SET value=json_set(value,'$.fonts',json(?)) WHERE site_id='source' AND key='settings'")
    .run(JSON.stringify(fonts));
  sql.prepare("INSERT INTO resources VALUES('source','design/site',?,8)")
    .run(JSON.stringify({ fonts: 'ignored legacy value', other: true }));
  assert.equal((await copy()).status, 201);
  const target = key => JSON.parse(sql.prepare("SELECT value FROM resources WHERE site_id='copy' AND key=?").get(key).value);
  assert.deepEqual(target('design/site'), { other: true });
  const expected = structuredClone(fonts);
  for (const family of expected) {
    const file = family.faces[0].files[0];
    file.src = file.src.replace('/source/', '/copy/');
  }
  assert.deepEqual(target('settings').fonts, expected);
  assert.equal((await remove('source')).status, 200);
  for (const { sha, bytes, format } of binaries) {
    assert(reads.includes('assets/source/' + sha));
    assert.deepEqual(files.get('assets/copy/' + sha), bytes);
    assert.equal(sql.prepare("SELECT mime FROM site_assets WHERE site_id='copy' AND sha=?").get(sha).mime, 'font/' + format);
    assert.equal(sql.prepare("SELECT byte_size FROM site_font_files WHERE site_id='copy' AND sha=?").get(sha).byte_size, bytes.length);
  }
});

test('duplicate preserves the synced design, library and CMS with independent images, new hosting and no private history', async (t) => {
  const { sql, files, images, copy, remove } = await fixture(t);
  const result = await copy();
  assert.equal(result.status, 201);
  assert.deepEqual(await result.json(), { id: 'copy' });
  assert.equal((await copy()).status, 200);
  const site = sql.prepare("SELECT * FROM sites WHERE id='copy'").get();
  assert.equal(site.name, 'Independent copy');
  assert.equal(site.folder_id, 'folder');
  assert.equal(site.workspace_id, 'work');
  assert.equal(site.archived_at, null);
  assert.equal(site.seq, 1);
  const rows = sql.prepare("SELECT key,value,rev FROM resources WHERE site_id='copy'").all();
  const content = Object.fromEntries(rows.map((row) => [row.key, JSON.parse(row.value)]));
  assert.deepEqual(content.settings, {
    name: 'Independent copy',
    domain: '',
    hosting: 'static',
    language: 'es',
    favicon: '/api/sites/copy/assets/' + images[0].sha,
  });
  assert.deepEqual(content['design/symbols'], [{ id: 'button' }]);
  assert.equal(
    content['entry/items/entry'].values.photo,
    JSON.stringify(['/api/sites/copy/assets/' + images[0].sha]),
  );
  assert(!JSON.stringify(rows).includes('/sites/source/'));
  assert(rows.every((row) => row.rev === 1 && !/^(thread|message)\//.test(row.key)));
  for (const table of ['members', 'invitations', 'mutations', 'releases', 'live_releases', 'preferences']) {
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM ' + table + ' WHERE site_id=?').get('copy').n, 0);
  }
  const sourceHosting = sql.prepare('SELECT project_name FROM managed_hosting WHERE site_id=?').get('source');
  const copyHosting = sql.prepare('SELECT project_name,state,project_id FROM managed_hosting WHERE site_id=?').get(
    'copy',
  );
  assert.notEqual(copyHosting.project_name, sourceHosting.project_name);
  assert.equal(copyHosting.state, 'pending');
  assert.equal(copyHosting.project_id, null);
  assert.equal((await remove('source')).status, 200);
  assert.equal((await copy()).status, 200);
  assert.deepEqual(files.get('assets/copy/' + images[0].sha), images[0].bytes);
  assert(!files.has('assets/source/' + images[0].sha));
  assert.equal((await remove('copy')).status, 200);
  await assert.rejects(copy(), (err) => err.status === 410);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM sites WHERE id='copy'").get().n, 0);
});

test('site-only admins, cross-workspace requests and occupied IDs cannot duplicate into another namespace', async (t) => {
  const { copy, sql, files, reads } = await fixture(t);
  await assert.rejects(copy('collaborator'), (e) => [403, 404].includes(e.status));
  await assert.rejects(copy('other', { workspaceId: 'away' }), (e) => [403, 404].includes(e.status));
  await assert.rejects(copy('owner', { workspaceId: 'away' }), (e) => [403, 404, 409].includes(e.status));
  await assert.rejects(copy('owner', { id: 'occupied' }), (e) => e.status === 409);
  assert.deepEqual(reads, []);
  assert(![...files.keys()].some((key) => key.startsWith('assets/occupied/')));
  assert.equal(sql.prepare("SELECT name FROM sites WHERE id='occupied'").get().name, 'Occupied');
});

test('a foreign private image is rejected without reading from the other site or exposing a partial copy', async (t) => {
  const { copy, sql, files, reads, images } = await fixture(t);
  const foreign = '/api/sites/occupied/assets/' + images[0].sha;
  sql.prepare("UPDATE resources SET value=? WHERE site_id='source' AND key='design/assets'")
    .run(JSON.stringify([{ src: foreign }]));
  files.set('assets/occupied/' + images[0].sha, Buffer.from('someone else'));
  await assert.rejects(copy(), (e) => e.status === 409);
  assert(!reads.some((key) => key.startsWith('assets/occupied/')));
  assert(![...files.keys()].some((key) => key.startsWith('assets/copy/')));
  assert.equal(sql.prepare("SELECT count(*) AS n FROM sites WHERE id='copy'").get().n, 0);
});

test('a large copy resumes from its captured revision and an ordinary site creation cannot steal the reserved ID', async (t) => {
  const { sql, files, images, copy, env, work } = await fixture(t, 15);
  const first = await copy();
  assert.equal(first.status, 202);
  assert.deepEqual(await first.json(), { id: 'copy', pending: true });
  assert(!sql.prepare("SELECT id FROM sites WHERE id='copy'").get());
  const staged = () => [...files.keys()].filter((key) => key.startsWith('assets/copy/')).length;
  const firstPage = staged();
  await work('away');
  assert.equal(staged(), firstPage);
  sql.exec(
    "INSERT OR IGNORE INTO sites(id,workspace_id,name,created,updated) VALUES('copy','away','Intruder',1,1)",
  );
  assert(!sql.prepare("SELECT id FROM sites WHERE id='copy'").get());
  sql.exec(`UPDATE resources SET value='[{"id":"newer"}]',rev=9 WHERE site_id='source' AND key='design/symbols';
    UPDATE sites SET seq=9,folder_id=NULL WHERE id='source';`);
  let fail = true;
  const put = env.FILES.put.bind(env.FILES);
  env.FILES.put = async (...args) => {
    if (fail) {
      fail = false;
      throw new Error('Temporary R2 error');
    }
    return put(...args);
  };
  assert.equal((await copy()).status, 202);
  assert(!sql.prepare("SELECT id FROM sites WHERE id='copy'").get());
  sql.exec("UPDATE site_duplications SET next_attempt=0 WHERE site_id='copy'");
  await work('work');
  await work('work');
  assert.equal((await copy()).status, 200);
  const site = sql.prepare("SELECT folder_id FROM sites WHERE id='copy'").get();
  assert.equal(site.folder_id, null);
  assert.equal(
    sql.prepare("SELECT value FROM resources WHERE site_id='copy' AND key='design/symbols'").get().value,
    '[{"id":"button"}]',
  );
  assert.equal(
    sql.prepare("SELECT count(*) AS n FROM site_duplication_resources WHERE site_id='copy'").get().n,
    0,
  );
  for (const image of images) assert.deepEqual(files.get('assets/copy/' + image.sha), image.bytes);
});

test('permission revocation during a media copy removes staged objects and never creates a visible site', async (t) => {
  const { sql, files, copy, env, work } = await fixture(t, 10);
  sql.exec("INSERT INTO workspace_members VALUES('work','collaborator','admin')");
  const put = env.FILES.put.bind(env.FILES);
  let intercepted = false;
  env.FILES.put = async (...args) => {
    if (!intercepted) {
      intercepted = true;
      sql.exec("DELETE FROM workspace_members WHERE workspace_id='work' AND user_id='collaborator'");
    }
    return put(...args);
  };
  await assert.rejects(copy('collaborator'), (err) => err.status === 403);
  await work();
  assert(![...files.keys()].some((key) => key.startsWith('assets/copy/')));
  assert.equal(sql.prepare("SELECT count(*) AS n FROM sites WHERE id='copy'").get().n, 0);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM managed_hosting WHERE site_id='copy'").get().n, 0);
});

test('an interrupted clone is cleaned when its source is removed', async (t) => {
  const { sql, files, images, copy, remove, work } = await fixture(t, 10);
  assert.equal((await copy()).status, 202);
  assert([...files.keys()].some((key) => key.startsWith('assets/copy/')));
  assert.equal((await remove('source')).status, 200);
  await work();
  await assert.rejects(copy(), (e) => [403, 404, 410].includes(e.status));
  assert(![...files.keys()].some((key) => key.startsWith('assets/copy/')));
  assert(!sql.prepare("SELECT id FROM sites WHERE id='copy'").get());
  assert(!sql.prepare('SELECT * FROM site_duplication_assets WHERE sha=?').get(images[0].sha));
});

test('only files owned by Forma are remapped, and third-party URLs with similar paths remain external', async (t) => {
  const { sql, images, copy, reads } = await fixture(t);
  const external = 'https://cdn.example.test/api/sites/foreign/assets/' + images[0].sha;
  const original = 'https://forma.example.test/media/published/source/' + images[0].sha;
  const otherPublic = '/media/published/occupied/' + images[0].sha;
  sql.prepare("UPDATE resources SET value=? WHERE key='design/assets' AND site_id='source'")
    .run(JSON.stringify([{ src: original }, { src: external }, { src: otherPublic }]));
  assert.equal((await copy()).status, 201);
  const values = JSON.parse(
    sql.prepare("SELECT value FROM resources WHERE site_id='copy' AND key='design/assets'").get().value,
  );
  assert.deepEqual(values, [{ src: '/api/sites/copy/assets/' + images[0].sha }, { src: external }, {
    src: otherPublic,
  }]);
  assert.deepEqual(reads, ['assets/source/' + images[0].sha]);
});

test('the Worker copies an R2 object stream and commits database triggers on native local bindings', async (t) => {
  const { createTestHarness, unstable_splitSqlQuery } = await import('wrangler');
  const { outputFiles } = await build({
    stdin: {
      contents: `import { duplicateSite } from './cloud/duplicateSite';
        export default { fetch(request, env) {
          return duplicateSite(request, env, {id:'owner',name:'Fixture',email:'owner@example.test',emailVerified:true}, 'source');
        } };`,
      resolveDir: root,
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    conditions: ['workerd', 'worker'],
    external: ['cloudflare:*', 'node:*'],
  });
  const temporary = await mkdtemp(join(tmpdir(), 'forma-site-duplication-'));
  await writeFile(join(temporary, 'worker.mjs'), outputFiles[0].text);
  const local = createTestHarness({
    root: temporary,
    workers: [{
      config: {
        name: 'forma-duplication-test',
        main: 'worker.mjs',
        compatibility_date: '2026-11-01',
        compatibility_flags: ['nodejs_compat'],
        d1_databases: [{ binding: 'DB', database_name: 'test', database_id: randomUUID() }],
        r2_buckets: [{ binding: 'FILES', bucket_name: 'test' }],
        vars: { APP_ORIGIN: 'http://localhost', VERCEL_TOKEN: '' },
      },
    }],
  });
  t.after(async () => {
    try {
      await local.close();
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });
  await local.listen();
  const worker = local.getWorker();
  const { DB: db, FILES: files } = await worker.getEnv();
  for (const name of (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort()) {
    const sql = await readFile(new URL(name, migrations), 'utf8');
    await db.batch(unstable_splitSqlQuery(sql).map((statement) => db.prepare(statement)));
  }
  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1HsAAAAASUVORK5CYII=',
    'base64',
  );
  const sha = createHash('sha256').update(image).digest('hex');
  await db.batch([
    db.prepare("INSERT INTO user VALUES('owner','Fixture','owner@example.test',1,NULL,1,1)"),
    db.prepare("INSERT INTO workspaces(id,owner,name,created) VALUES('work','owner','Studio',1)"),
    db.prepare(
      "INSERT INTO sites(id,workspace_id,name,seq,created,updated) VALUES('source','work','Original',1,1,1)",
    ),
    db.prepare(
      "INSERT INTO resources VALUES('source','pages','[\"home\"]',1),('source','page/home','{}',1),('source','settings',?,1)",
    )
      .bind(JSON.stringify({ name: 'Original', favicon: '/api/sites/source/assets/' + sha })),
    db.prepare("INSERT INTO site_assets VALUES('source',?,'image/png')").bind(sha),
  ]);
  await files.put('assets/source/' + sha, image, { httpMetadata: { contentType: 'image/png' } });
  const response = await worker.fetch('http://localhost/api/sites/source/duplicate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'copy', workspaceId: 'work', name: 'My copy' }),
  });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { id: 'copy' });
  await files.delete('assets/source/' + sha);
  const clone = await files.get('assets/copy/' + sha);
  assert.equal(clone.httpMetadata.contentType, 'image/png');
  assert.deepEqual(Buffer.from(await clone.arrayBuffer()), image);
  const settings = await db.prepare("SELECT value FROM resources WHERE site_id='copy' AND key='settings'").first(
    'value',
  );
  assert.equal(JSON.parse(settings).favicon, '/api/sites/copy/assets/' + sha);
  assert.equal(await db.prepare('SELECT count(*) AS n FROM site_duplication_resources').first('n'), 0);
});
