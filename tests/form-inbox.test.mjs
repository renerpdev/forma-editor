import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const migrations = new URL('../migrations/', import.meta.url);
const { outputFiles } = await build({ absWorkingDir: root, entryPoints: ['cloud/siteForms.ts'],
  bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external' });
const bundle = { exports: {} };
new Function('module', 'exports', 'require', outputFiles[0].text)(bundle, bundle.exports, createRequire(import.meta.url));
const { siteFormSubmissionsRoute } = bundle.exports;

async function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('PRAGMA foreign_keys=ON');
  for (const file of (await readdir(migrations)).filter(file => file.endsWith('.sql')).sort())
    sql.exec(await readFile(new URL(file, migrations), 'utf8'));
  sql.exec(`INSERT INTO user VALUES('owner','Owner','owner@example.test',1,NULL,1,1),('manager','Manager','manager@example.test',1,NULL,1,1);
    INSERT INTO workspaces(id,owner,name,created) VALUES('studio','owner','Studio',1);
    INSERT INTO workspace_members VALUES('studio','manager','site-manager');
    INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('one','studio','One',1,1),('two','studio','Two',1,1);`);
  const db = {
    prepare(query) {
      const statement = sql.prepare(query);
      return { bind: (...values) => ({
        first: () => statement.get(...values),
        all: () => ({ results: statement.all(...values) }),
      }) };
    },
    batch(statements) {
      sql.exec('BEGIN');
      try {
        const result = statements.map(statement => statement.all());
        sql.exec('COMMIT');
        return result;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const insert = sql.prepare(`INSERT INTO form_submissions(id,site_id,request_id,request_hash,form_name,page_path,
    created_at,fields,source_host,source_project,source_account,source_team,delivery_status)
    VALUES(?,?,?,'hash',?,'/consulta/',?,?,'published.example.test','project','account','','stored')`);
  function add(n, form, site = 'one', createdAt = 1000) {
    const id = '12345678-0000-4000-8000-' + String(n).padStart(12, '0');
    insert.run(id, site, id, form, createdAt, JSON.stringify({ Mensaje: 'Respuesta ' + n }));
    return id;
  }
  async function read(params = {}, site = 'one', actor = 'manager') {
    const query = new URLSearchParams(params);
    const request = new Request('https://forma.example.test/api/sites/' + site + '/forms/submissions?' + query);
    return (await siteFormSubmissionsRoute(request, { DB: db }, { id: actor }, site)).json();
  }
  return { sql, db, add, read };
}

test('form choices and totals span the whole site, including forms outside the visible page', async t => {
  const f = await fixture(t);
  assert.deepEqual(await f.read(), { submissions: [], nextCursor: null, total: 0, forms: [] });
  const olderForm = 'Eventos & diseño';
  const oldId = f.add(1, olderForm);
  for (let i = 2; i <= 52; i++) f.add(i, 'Contacto');
  f.add(53, 'Solo del otro sitio', 'two');
  const page = await f.read();
  assert.equal(page.submissions.length, 25);
  assert.equal(page.total, 52);
  assert.deepEqual(page.forms, [{ name: 'Contacto', count: 51 }, { name: olderForm, count: 1 }]);
  assert(page.submissions.every(row => row.formName === 'Contacto'));
  const filtered = await f.read({ form: olderForm });
  assert.deepEqual(filtered, { total: 52, forms: page.forms, nextCursor: null, submissions: [{
    id: oldId, formName: olderForm, pagePath: '/consulta/', sourceHost: 'published.example.test', createdAt: 1000,
    fields: { Mensaje: 'Respuesta 1' }, deliveryStatus: 'stored',
  }] });
  assert.deepEqual(await f.read({ form: 'Sin coincidencias' }), { submissions: [], nextCursor: null, total: 52, forms: page.forms });
  for (const form of ['', ' ', 'x'.repeat(121), 'bad\nname'])
    await assert.rejects(f.read({ form }), error => error.status === 400);
});

test('filtered keyset pages remain ordered across ties and concurrent arrivals', async t => {
  const f = await fixture(t);
  const older = f.add(1, 'Contacto');
  f.add(2, 'Otro');
  const middle = f.add(3, 'Contacto'), newest = f.add(4, 'Contacto');
  const first = await f.read({ form: 'Contacto', limit: '2' });
  assert.deepEqual(first.submissions.map(row => row.id), [newest, middle]);
  const incoming = f.add(5, 'Contacto', 'one', 1001);
  const second = await f.read({ form: 'Contacto', limit: '2', cursor: first.nextCursor });
  assert.deepEqual(second.submissions.map(row => row.id), [older]);
  assert.equal(second.total, 5);
  assert.equal(second.nextCursor, null);
  assert.deepEqual((await f.read({ limit: '1' })).submissions.map(row => row.id), [incoming]);
});

test('revocation before the read transaction protects form names, counts and private fields together', async t => {
  const f = await fixture(t);
  f.add(1, 'Privado');
  const runBatch = f.db.batch;
  let downgraded = false;
  f.db.batch = statements => {
    if (!downgraded) {
      f.sql.exec("UPDATE workspace_members SET role='reviewer' WHERE user_id='manager'");
      downgraded = true;
    }
    const results = runBatch(statements);
    assert(results.every(result => result.results.length === 0));
    return results;
  };
  await assert.rejects(f.read(), error => error.status === 403);
  await assert.rejects(f.read({ form: 'Privado' }), error => error.status === 403);
  f.sql.exec("DELETE FROM workspace_members WHERE user_id='manager'");
  await assert.rejects(f.read(), error => error.status === 404);
});
