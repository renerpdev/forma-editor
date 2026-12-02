import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const api = 'https://api.fontsource.org/v1/fonts';
const cdn = 'https://cdn.jsdelivr.net';
const base = cdn + '/fontsource/fonts/abeezee@5.3.0/';
const licenseUrl = cdn + '/npm/@fontsource/abeezee@5.3.0/LICENSE';
const license = 'Copyright 2011 The ABeeZee Project Authors.\nSIL OPEN FONT LICENSE Version 1.1';
const latin = 'U+0000-00FF,U+2000-206F';
const extended = 'U+0100-02BA,U+02BD-02C5';
// Original two-glyph WOFF2 fixture (.notdef and space).
const font = Buffer.from('d09GMgABAAAAAAEAAAoAAAAAAlgAAAC5AAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAANAoBLAE2AiQDBgsGAAQgBWAHJhvFAUAvBux2MnqmQrz4E2tqnCiEeSmer79n5+7uzJvk08fgCaVZgBTQ94RLLHXbEQSbtUk3FDEMEU3jg6UKD2T/49SHL5Y0NziOaOLNB0t5MIt0oCgYPGRVsT3LZt1FnSurhirAcwrbptug0Di14DQ2xgj2n41NABT06ZMIQt4fr95b9w++HpM0rUDoLXIBAu7JBYICUE1EDwGxEFCWpWVu4nBI1Lq/OkXcQ30Rw2VJCCY45NuogLsCAA==', 'base64');
const secondFont = Buffer.from(font);
secondFont[27] = 1;
const hash = data => createHash('sha256').update(data).digest('hex');
const hasStatus = code => error => error?.status === code;
const normal = { weight: 400, style: 'normal' };
const italic = { weight: 400, style: 'italic' };
const heavy = { weight: 700, style: 'normal' };
const selection = { fontId: 'abeezee', variants: [normal], subsets: ['latin'] };
const file = name => ({ url: { woff2: base + name + '.woff2' } });
const metadata = {
  id: 'abeezee', type: 'google', family: 'ABeeZee', category: 'sans-serif', license: 'OFL-1.1', npmVersion: '5.3.0',
  defSubset: 'latin', subsets: ['latin', 'latin-ext'], weights: [400, 700], styles: ['normal', 'italic'],
  unicodeRange: { latin, 'latin-ext': extended },
  // An intentionally asymmetric catalog catches invented weight/style or subset combinations.
  variants: {
    400: {
      normal: { latin: file('latin-400-normal'), 'latin-ext': file('latin-ext-400-normal') },
      italic: { latin: file('latin-400-italic') },
    },
    700: { normal: { latin: file('latin-700-normal') } },
  },
};
const asFont = data => new Response(data, { headers: { 'Content-Type': 'font/woff2' } });
const directory = fileURLToPath(new URL('../', import.meta.url));
const migrations = new URL('../migrations/', import.meta.url);
const migrationFiles = (await readdir(migrations)).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort();
const schema = await Promise.all(migrationFiles.map(name => readFile(new URL(name, migrations), 'utf8')));
let compiled;
async function handlers() {
  if (!compiled) {
    compiled = build({
      stdin: { resolveDir: directory, contents: "export * from './cloud/googleFonts'; export * from './shared/googleFonts';" },
      bundle: true, write: false, platform: 'node', format: 'esm', logLevel: 'silent',
    }).then(result => import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')));
  }
  return compiled;
}

async function fixture(t, { live = false } = {}) {
  const { googleFontsRoute } = await handlers();
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('PRAGMA foreign_keys=ON');
  for (const migration of schema) sql.exec('BEGIN;\n' + migration + '\nCOMMIT;');
  for (const id of ['admin', 'manager', 'designer'])
    sql.prepare('INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,1,1,1)').run(id, id, id + '@example.test');
  sql.exec(`INSERT INTO workspaces(id,owner,name,created) VALUES('ws','admin','Studio',1);
    INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('site','ws','First',1,1);
    INSERT INTO members VALUES('site','manager','site-manager'),('site','designer','designer');`);
  const objects = new Map();
  const env = {
    DB: {
      prepare(query) {
        const statement = sql.prepare(query);
        return { bind(...args) {
          const params = /\?[1-9]/.test(query) ? [Object.fromEntries(args.map((value, i) => [i + 1, value]))] : args;
          return { first: () => statement.get(...params), all: () => ({ results: statement.all(...params) }) };
        } };
      },
      batch(statements) {
        sql.exec('BEGIN');
        try {
          const results = statements.map(statement => statement.all());
          sql.exec('COMMIT');
          return results;
        } catch (error) {
          sql.exec('ROLLBACK');
          throw error;
        }
      },
    },
    FILES: {
      put(key, data, options) { objects.set(key, { bytes: Buffer.from(data), mime: options.httpMetadata.contentType }); },
      delete(key) { objects.delete(key); },
    },
  };
  const urls = [];
  const responses = new Map([
    [api + '?type=google', () => Response.json([
      { type: 'google', id: 'poppins', family: 'Poppins' }, { type: 'other', id: 'local-font', family: 'Local Font' },
      { type: 'google', id: 'abeezee', family: 'ABeeZee' },
    ])],
    [api + '/abeezee', () => Response.json(metadata)],
    [licenseUrl, () => new Response(license, { headers: { 'content-type': 'text/plain; charset=utf-8' } })],
    [base + 'latin-400-normal.woff2', () => asFont(font)],
    [base + 'latin-ext-400-normal.woff2', () => asFont(secondFont)],
    [base + 'latin-400-italic.woff2', () => asFont(secondFont)],
    [base + 'latin-700-normal.woff2', () => asFont(font)],
  ]);
  if (!live) t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = String(input);
    urls.push(url);
    assert.ok(['manual', 'error'].includes(options.redirect), 'redirects must stay inside the fixed provider origins');
    const respond = responses.get(url);
    assert.ok(respond, 'unexpected outgoing request to ' + url);
    return respond();
  });
  async function route(path, method = 'GET', data, id = 'admin') {
    const request = new Request('https://editor.example.test/api/sites/site/fonts/' + path.join('/'), {
      method, headers: { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data),
    });
    return (await googleFontsRoute(request, env, { id }, 'site', path)).json();
  }
  return { route, responses, urls, objects, sql };
}

test('catalog lists only Google families and falls back to the full local index if the API is unavailable', async t => {
  const f = await fixture(t);
  assert.deepEqual(await f.route(['catalog']), { families: [{ id: 'abeezee', family: 'ABeeZee' }, { id: 'poppins', family: 'Poppins' }] });
  f.responses.set(api + '?type=google', () => new Response(null, { status: 503 }));
  const { families } = await f.route(['catalog']);
  assert.ok(families.length > 1500);
  assert.ok(families.some(item => item.id === 'abeezee' && item.family === 'ABeeZee'));
  assert.ok(families.some(item => item.id === 'noto-sans-jp' && item.family === 'Noto Sans JP'));
  assert.equal(new Set(families.map(item => item.id)).size, families.length);
});

test('details advertise the available subsets for each asymmetric variant and retain the declared default', async t => {
  const f = await fixture(t);
  assert.deepEqual(await f.route(['catalog', 'abeezee'], 'GET', undefined, 'manager'), {
    id: 'abeezee', family: 'ABeeZee', category: 'sans-serif', defaultSubset: 'latin',
    variants: [normal, { ...italic, subsets: ['latin'] }, { ...heavy, subsets: ['latin'] }], subsets: ['latin', 'latin-ext'],
  });
  f.responses.set(api + '/abeezee', () => Response.json({ ...metadata, type: 'other' }));
  await assert.rejects(f.route(['catalog', 'abeezee']), hasStatus(404));
});

test('a uniform family uses its shared subset list and variant metadata cannot grant extra files', async t => {
  const f = await fixture(t);
  const uniform = { ...metadata, variants: { 400: structuredClone(metadata.variants['400']) } };
  uniform.variants['400'].italic['latin-ext'] = file('latin-ext-400-italic');
  f.responses.set(api + '/abeezee', () => Response.json(uniform));
  const detail = await f.route(['catalog', 'abeezee']);
  assert.deepEqual(detail.variants, [normal, italic]);
  assert.deepEqual(detail.subsets, ['latin', 'latin-ext']);
  const { googleFontImportBatches } = await handlers();
  assert.deepEqual(googleFontImportBatches({
    ...selection, variants: [{ ...normal, subsets: ['latin', 'latin-ext'] }],
  })[0].variants, [normal]);
  await assert.rejects(f.route(['google'], 'POST', {
    ...selection, variants: [{ ...normal, subsets: ['cyrillic'] }], subsets: ['cyrillic'],
  }), hasStatus(422));
  assert.equal(f.objects.size, 0);
});

test('site settings permission is required even for catalog reads and malformed ids never leave the worker', async t => {
  const f = await fixture(t);
  for (const path of [['catalog'], ['catalog', 'abeezee'], ['google']]) {
    for (const [user, code] of [['designer', 403], ['outsider', 404]])
      await assert.rejects(f.route(path, path[0] === 'google' ? 'POST' : 'GET', path[0] === 'google' ? selection : undefined, user), hasStatus(code));
  }
  await assert.rejects(f.route(['catalog', '../secret']), hasStatus(404));
  await assert.rejects(f.route(['google'], 'POST', { ...selection, fontId: 'https://elsewhere.test' }), hasStatus(400));
  assert.deepEqual(f.urls, []);
});

test('import persists only selected WOFF2s with their exact ranges and version-matched license and is retryable', async t => {
  const f = await fixture(t);
  const request = { ...selection, subsets: ['latin', 'latin-ext'] };
  const { family } = await f.route(['google'], 'POST', request, 'manager');
  assert.equal(family.id, 'google-abeezee');
  assert.equal(family.name, 'ABeeZee');
  assert.equal(family.source, 'google');
  assert.deepEqual(family.license, { name: 'OFL-1.1', text: license });
  assert.ok(family.fallback.includes('sans-serif'));
  assert.equal(family.faces.length, 1);
  const [face] = family.faces;
  assert.deepEqual([face.weight, face.style, face.display], [400, 'normal', 'swap']);
  assert.deepEqual(face.files.map(({ subset, unicodeRange }) => [subset, unicodeRange]), [['latin', latin], ['latin-ext', extended]]);
  for (const [index, source] of [font, secondFont].entries()) {
    const asset = face.files[index];
    const sha = hash(source);
    assert.ok(asset.src.endsWith(sha));
    assert.deepEqual([asset.format, asset.size], ['woff2', source.length]);
    assert.deepEqual(f.objects.get('assets/site/' + sha), { bytes: source, mime: 'font/woff2' });
  }
  assert.deepEqual(f.urls.sort(), [api + '/abeezee', licenseUrl, base + 'latin-400-normal.woff2', base + 'latin-ext-400-normal.woff2'].sort());
  assert.deepEqual((await f.route(['google'], 'POST', request)).family, family);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM site_assets').get().n, 2);
});

test('invalid selections and unadvertised variant/subset combinations never store an asset', async t => {
  const f = await fixture(t);
  for (const fields of [{ variants: [] }, { subsets: [] }, { subsets: ['latin', 'latin'] }, { variants: [normal, normal] },
    { variants: [{ weight: '400', style: 'normal' }] }, { variants: [{ weight: 400, style: 'oblique' }] }])
    await assert.rejects(f.route(['google'], 'POST', { ...selection, ...fields }), hasStatus(400));
  for (const fields of [{ variants: [{ weight: 700, style: 'italic' }] }, { subsets: ['cyrillic'] }, { variants: [italic], subsets: ['latin-ext'] }])
    await assert.rejects(f.route(['google'], 'POST', { ...selection, ...fields }), hasStatus(422));
  assert.equal(f.objects.size, 0);
  assert.ok(f.urls.every(url => url === api + '/abeezee'));
});

test('damaged or wrong-type binaries, redirect responses and incomplete licenses leave no registered files', async t => {
  const f = await fixture(t);
  const target = base + 'latin-ext-400-normal.woff2';
  for (const response of [
    () => asFont('not a font'),
    () => new Response(font, { headers: { 'Content-Type': 'text/html' } }),
    () => new Response(null, { status: 302, headers: { Location: 'https://other.example/download' } }),
  ]) {
    f.responses.set(target, response);
    await assert.rejects(f.route(['google'], 'POST', { ...selection, subsets: ['latin', 'latin-ext'] }), hasStatus(502));
    assert.equal(f.objects.size, 0);
  }
  for (const response of [
    () => new Response(null, { status: 404 }),
    () => new Response('Copyright', { status: 206, headers: { 'Content-Type': 'text/plain', 'Content-Range': 'bytes 0-8/4554' } }),
    () => new Response(Uint8Array.of(0xff, 0xc0), { headers: { 'Content-Type': 'text/plain' } }),
  ]) {
    f.responses.set(licenseUrl, response);
    await assert.rejects(f.route(['google'], 'POST', selection), hasStatus(502));
    assert.equal(f.objects.size, 0);
  }
  assert.ok(f.urls.every(url => url.startsWith(api) || url.startsWith(cdn)));
});

test('untrusted file URLs are never followed even if the provider metadata is altered', async t => {
  const f = await fixture(t);
  const altered = structuredClone(metadata);
  altered.variants['400'].normal.latin.url.woff2 = 'https://malicious.example/font.woff2';
  f.responses.set(api + '/abeezee', () => Response.json(altered));
  await assert.rejects(f.route(['google'], 'POST', selection), hasStatus(422));
  assert.deepEqual(f.urls, [api + '/abeezee']);
  assert.equal(f.objects.size, 0);
});

test('full-script files without a provider range stay unbounded and unsafe ranges cannot enter site styles', async t => {
  const f = await fixture(t);
  const altered = structuredClone(metadata);
  delete altered.unicodeRange.latin;
  f.responses.set(api + '/abeezee', () => Response.json(altered));
  const { family } = await f.route(['google'], 'POST', selection);
  assert.equal(Object.hasOwn(family.faces[0].files[0], 'unicodeRange'), false);
  altered.unicodeRange.latin = 'U+0020; src:url(https://other.example/file)';
  await assert.rejects(f.route(['google'], 'POST', selection), hasStatus(502));
  assert.equal(f.objects.size, 1);
});

test('the route enforces both per-request file count and byte-stream limits before registering files', async t => {
  const f = await fixture(t);
  await assert.rejects(f.route(['google'], 'POST', {
    ...selection, subsets: Array.from({ length: 11 }, (_, i) => 'subset-' + i),
  }), hasStatus(413));
  assert.deepEqual(f.urls, []);
  f.responses.set(base + 'latin-400-normal.woff2', () => new Response(font, { headers: {
    'Content-Type': 'font/woff2', 'Content-Length': String(8 * 1024 * 1024 + 1),
  } }));
  await assert.rejects(f.route(['google'], 'POST', selection), hasStatus(413));
  assert.equal(f.objects.size, 0);
});

test('large selections split into bounded, nonoverlapping batches covering every chosen pair and subset', async () => {
  const { googleFontImportBatches, googleFontFamilyId, maxGoogleFontFilesPerImport } = await handlers();
  const variants = [100,200,300,400,500,600,700,800,900].flatMap(weight => ['normal', 'italic'].map(style => ({ weight, style })));
  assert.equal(googleFontFamilyId('noto-sans-jp'), 'google-noto-sans-jp');
  for (const subsets of [['latin', 'latin-ext', 'devanagari'], Array.from({length: 25}, (_, index) => 'subset-' + index)]) {
    const batches = googleFontImportBatches({ fontId: 'poppins', variants, subsets });
    const combinations = [];
    for (const batch of batches) {
      assert.equal(batch.fontId, 'poppins');
      assert.ok(batch.variants.length * batch.subsets.length <= maxGoogleFontFilesPerImport);
      for (const v of batch.variants) for (const subset of batch.subsets) combinations.push([v.weight,v.style,subset].join('/'));
    }
    assert.deepEqual(combinations.sort(), variants.flatMap(v => subsets.map(subset => [v.weight,v.style,subset].join('/'))).sort());
  }
});

if (process.env.FORMA_TEST_LIVE_FONTS === '1') {
  test('live Fontsource import stores ABeeZee and Poppins WOFF2s and matching licenses', async t => {
    const f = await fixture(t, { live: true });
    for (const [fontId, variant, subset] of [['abeezee', normal, 'latin'], ['poppins', { weight: 700, style: 'italic' }, 'devanagari']]) {
      const detail = await f.route(['catalog', fontId]);
      assert.ok(detail.variants.some(v => v.weight === variant.weight && v.style === variant.style));
      assert.ok(detail.subsets.includes(subset));
      const { family } = await f.route(['google'], 'POST', { fontId, variants: [variant], subsets: [subset] });
      const [asset] = family.faces[0].files;
      const stored = f.objects.get('assets/site/' + asset.src.split('/').at(-1));
      assert.deepEqual([family.id, asset.subset, stored.mime, stored.bytes.toString('ascii', 0, 4)],
        ['google-' + fontId, subset, 'font/woff2', 'wOF2']);
      assert.ok(asset.unicodeRange.startsWith('U+'));
      assert.equal(stored.bytes.length, asset.size);
      assert.match(family.license.text, /SIL OPEN FONT LICENSE/i);
      t.diagnostic(family.name + ' ' + variant.weight + ' ' + variant.style + ' ' + subset + ': ' + asset.size + ' bytes, ' + family.license.name);
    }
  });
}
