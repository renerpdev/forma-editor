import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { rawFiles } from './raw-files.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const { outputFiles } = await build({
  absWorkingDir: root, entryPoints: ['src/cmsCsv.ts'], bundle: true, write: false, format: 'cjs',
  platform: 'node', external: ['react', 'react-dom', 'lucide-react', 'grapesjs', 'animejs', 'postcss', 'jszip'],
  plugins: [rawFiles],
  jsx: 'automatic', loader: { '.css': 'empty' },
  define: { 'import.meta.url': '"file:///forma/editor.js"' },
});
const bundle = { exports: {} };
new Function('module', 'exports', 'require', outputFiles[0].text)(bundle, bundle.exports, createRequire(import.meta.url));
const { exportCmsCsv, previewCmsCsv, applyCmsCsv } = bundle.exports;

const field = (key, type = 'text', extra = {}) => ({ key, name: key, type, ...extra });
const row = (id, slug, values) => ({ id, slug, values });
const article = row('article-1', 'uno', { title: 'Original', notes: 'Conservar', legacy: 'Dato anterior' });
const columns = [
  field('title'), field('notes', 'longtext'), field('id'), field('revision'), field('gallery', 'images'),
  field('author', 'reference', { collectionId: 'people' }), field('authors', 'references', { collectionId: 'people' }),
  field('price', 'number'), field('featured', 'switch'), field('color', 'color'), field('date', 'datetime'),
  field('status', 'option', { options: ['Listo', 'Borrador'] }), field('contact', 'email'), field('url', 'link'),
];
function fixture(entries = [structuredClone(article)], fields = columns) {
  const collection = { id: 'posts', name: 'Artículos', fields: structuredClone(fields), entries };
  const project = {
    pages: [{ id: 'post', collectionId: 'posts', path: '/blog/' }, { id: 'fixed', path: '/blog/contacto/' }],
    collections: [collection, { id: 'people', name: 'Autores', fields: [field('name')], entries: [row('ana', 'ana', { name: 'Ana' })] }],
  };
  return { project, collection };
}
function preview(text, fixture) {
  return previewCmsCsv(text, fixture.project, fixture.collection);
}
function apply(plan, fixture, current = fixture.collection.entries) {
  return applyCmsCsv(plan, fixture.project, fixture.collection, current);
}

test('exported cells round-trip quotes, CRLF, commas, formula-looking text, lists, field name collisions and sparse values', () => {
  const values = {
    title: '=2+2', notes: 'Una coma, "comillas"\r\ny otra línea', id: "'literal", revision: "'=dato",
    gallery: '["/foto,uno.png","/foto-2.png"]', author: 'ana', authors: '["ana"]', price: '-12.50', featured: 'false',
    color: '#23aaFF', date: '2024-02-29T00:45', status: 'Listo', contact: 'ana@example.test', url: '/blog/',
  };
  const data = fixture([row('entry-a', 'articulo', values), article]);
  const csv = exportCmsCsv(data.collection, [data.collection.entries[0]]);
  assert.match(csv, /'=2\+2/);
  assert.match(csv, /'-12\.50/);
  assert.match(csv, /""comillas""/);
  assert.match(csv, /field\.id/);
  const plan = preview(csv, data);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(plan.rows.map(item => item.action), ['unchanged']);
  const original = structuredClone(data.collection.entries);
  apply(plan, data);
  assert.deepEqual(data.collection.entries, original);

  const blanks = preview(exportCmsCsv(data.collection, [article]), data);
  assert.deepEqual(blanks.rows.map(item => item.action), ['unchanged']);
  assert.equal(Object.hasOwn(blanks.rows[0].entry.values, 'featured'), false);
});

test('a single confirmed batch updates exact IDs, appends new entries, preserves omitted fields and keeps unrelated edits', () => {
  const data = fixture();
  const exported = exportCmsCsv(data.collection, data.collection.entries);
  const revision = exported.match(/[a-f\d]{64}/)[0];
  const plan = preview('\uFEFFid,revision,title,slug\r\narticle-1,' + revision + ',Editado,uno\r\n,,Nuevo,dos\r\n', data);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(plan.rows.map(item => item.action), ['update', 'create']);
  assert.equal(data.collection.entries.length, 1);
  const other = row('peer', 'tres', { title: 'Edición del equipo' });
  data.collection.entries.push(other);
  apply(plan, data);
  assert.deepEqual(data.collection.entries.map(entry => entry.slug), ['uno', 'tres', 'dos']);
  assert.deepEqual(data.collection.entries[0], { ...article, values: { ...article.values, title: 'Editado' } });
  assert.equal(data.collection.entries[1], other);
  assert.ok(data.collection.entries[2].id);
});

for (const [format, delimiter] of [['Semicolon CSV', ';'], ['TSV', '\t']]) {
  test(format + ' imports new entries with commas and quoted multiline fields', () => {
    const data = fixture([], [field('title'), field('notes', 'longtext')]);
    const title = 'Título, con coma';
    const notes = 'Una pausa; dos\tpalabras y "comillas"\r\nOtra línea';
    const input = '\uFEFF\r\n' + [
      ['"id"', 'slug', 'revision', 'title', 'notes'].join(delimiter),
      ['', 'nuevo', '', title, '"' + notes.replaceAll('"', '""') + '"'].join(delimiter),
    ].join('\r\n');
    const plan = preview(input, data);
    assert.deepEqual(plan.errors, []);
    assert.deepEqual(plan.rows.map(row => row.action), ['create']);
    apply(plan, data);
    assert.deepEqual(data.collection.entries[0].values, { title, notes });
  });
}

test('comma-separated files can still use legacy field keys that contain other delimiter characters', () => {
  const data = fixture([], [field('title;detail'), field('notes\tinternal', 'longtext')]);
  const plan = preview('title;detail,notes\tinternal,slug\nTítulo,Nota,nuevo', data);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(plan.rows[0].entry.values, { 'title;detail': 'Título', 'notes\tinternal': 'Nota' });
});

test('stale exports, foreign IDs and saving against a stale preview leave the entire batch untouched', () => {
  const data = fixture();
  const csv = exportCmsCsv(data.collection, data.collection.entries).replace('Original', 'Editado');
  const plan = preview(csv, data);
  assert.deepEqual(plan.errors, []);
  data.collection.entries[0].values.title = 'Cambio simultáneo';
  assert.ok(preview(csv, data).errors.length);
  assert.throws(() => apply(plan, data), /cambi|revisión/i);
  assert.equal(data.collection.entries[0].values.title, 'Cambio simultáneo');
  assert.ok(preview(csv.replace('article-1', 'ana'), data).errors.length);
  assert.ok(preview('id,slug,title\narticle-1,uno,Sin base', data).errors.length);

  const additions = preview('slug,title\ncuatro,Cuatro\nseis,Seis', data);
  data.collection.entries.push(row('peer', 'seis', { title: 'Otro registro' }));
  const before = structuredClone(data.collection.entries);
  assert.throws(() => apply(additions, data), /slug|ruta/i);
  assert.deepEqual(data.collection.entries, before);
});

test('validation reports duplicate slugs, routes, unknown and prototype columns, malformed CSV, missing fields and invalid typed values', () => {
  const data = fixture();
  const invalid = [
    'slug,title\nuno,Duplicado', 'slug,title\ndos,Dos\ndos,Otro', 'slug,title\ncontacto,Fija', 'slug,title\nA B,Título',
    'slug,title\nvacio,', 'slug,title,title\nx,A,B', 'slug,title,bad\nx,A,B', 'slug,title,__proto__\nx,A,B',
    'slug,title,constructor\nx,A,B', 'slug,title\nx,"abierto', 'slug,title\nx,"hola"extra', 'slug,title\nx,ex"tra',
    'slug,title\nx,Campo,Extra', 'slug,title,price\nx,X,NaN', 'slug,title,color\nx,X,red',
    'slug,title,featured\nx,X,yes', 'slug,title,status\nx,X,Otro', 'slug,title,date\nx,X,2025-02-29T12:00',
    'slug,title,contact\nx,X,correo', 'slug,title,contact\nx,X,<ana>@example.test', 'slug,title,author\nx,X,article-1', 'slug,title,authors\nx,X,[1]',
    'slug,title,gallery\nx,X,{}', 'slug,title,gallery\nx,X,"[""javascript:abc""]"', 'slug,title,url\nx,X,javascript:abc',
    'title\nSin slug', 'slug,title\n', 'slug\nx', 'slug;title\nx;"abierto', 'slug\ttitle\nx\t"hola"extra',
  ];
  for (const input of invalid) {
    const plan = preview(input, data);
    assert.ok(plan.errors.length, input);
    assert.throws(() => apply(plan, data));
  }
  const required = fixture([], [field('title'), field('body', 'richtext', { required: true })]);
  assert.ok(preview('slug,title\nx,X', required).errors.length);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
});

test('confirmation checks current collection fields, referenced records and routes again before mutating', () => {
  for (const change of [
    ({ collection }) => collection.fields.push(field('must', 'text', { required: true })),
    ({ project }) => { project.collections[1].entries = []; },
    ({ project }) => project.pages.push({ id: 'collision', path: '/blog/nuevo/' }),
  ]) {
    const data = fixture();
    const plan = preview('slug,title,author\nnuevo,Nuevo,ana', data);
    assert.deepEqual(plan.errors, []);
    change(data);
    const before = structuredClone(data.collection.entries);
    assert.throws(() => apply(plan, data));
    assert.deepEqual(data.collection.entries, before);
  }
});

test('CSV updates keep editorial settings and detect a concurrent change to those settings', () => {
  const data = fixture([{ ...structuredClone(article), archived: true, noIndex: true }]);
  const csv = exportCmsCsv(data.collection).replace('Original', 'Editado');
  const plan = preview(csv, data);
  apply(plan, data);
  assert.equal(data.collection.entries[0].archived, true);
  assert.equal(data.collection.entries[0].noIndex, true);
  const another = preview(exportCmsCsv(data.collection).replace('Editado', 'Actualizado'), data);
  data.collection.entries[0].archived = false;
  assert.throws(() => apply(another, data), /cambi|revisión/i);
  assert.equal(data.collection.entries[0].archived, false);
});

test('spreadsheets receive an escaped first character for whitespace, fullwidth operators and literal apostrophes', () => {
  for (const title of ['   @sum', '\ttexto', '\r\ntexto', '＋1', '＝1', ' -2', "'=1", "''legible"]) {
    const data = fixture([row('a', 'uno', { title })]);
    const csv = exportCmsCsv(data.collection, data.collection.entries);
    assert.ok(csv.includes("'" + title), JSON.stringify(title));
    assert.deepEqual(preview(csv, data).rows[0].entry.values, { title });
  }
});

test('bounded imports reject excessive bytes, rows and columns before saving', () => {
  const data = fixture();
  for (const file of ['slug,title\nuno,' + 'ñ'.repeat(4_200_000), 'slug,title\n' + 'a,b\n'.repeat(5_001), ','.repeat(100_000)])
    assert.ok(preview(file, data).errors.length);
  assert.deepEqual(data.collection.entries, [article]);
});
