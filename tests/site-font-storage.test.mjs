import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { resolveDir: fileURLToPath(new URL('..', import.meta.url)), contents:
    "export * from './shared/siteFonts'; export {split, assemble, syncEditByteLimit} from './shared/documents';" },
  bundle: true, format: 'esm', write: false,
});
const { assemble, split, syncEditByteLimit, fontFileLimit, fontMime, matchesFontFormat, siteFontsError, validUnicodeRange } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const sha = 'a'.repeat(64);
const file = { src: '/api/sites/sample/assets/' + sha, size: 316, format: 'woff2' };
const face = { weight: 400, style: 'normal', display: 'swap', files: [file] };
const family = { id: 'forma-test', name: 'Forma® Sans 2', source: 'custom', fallback: ['Arial', 'sans-serif'], faces: [face] };

test('the font library syncs in protected site settings and legacy design shadows stay inert', () => {
  const map = split({ format: 'forma-project', version: 2, savedAt: new Date().toISOString(), data: {
    pages: [{ id: 'home', frames: [{ component: { type: 'wrapper', formaSite: { name: 'Test', fonts: [family], collections: [] } } }] }],
  } });
  assert.deepEqual(JSON.parse(map.settings).fonts, [family]);
  assert.deepEqual(JSON.parse(map['design/site']), {});
  map['design/site'] = JSON.stringify({ fonts: [{ name: 'Shadow' }], other: true });
  const site = () => assemble(map).data.pages[0].frames[0].component.formaSite;
  assert.deepEqual(site().fonts, [family]);
  map.settings = JSON.stringify({ name: 'Before fonts' });
  assert.equal(site().fonts, undefined);
  assert.equal(site().other, true);
});

test('cloud catalogs fit the sync edit budget after JSON escaping and UTF-8 encoding', () => {
  const fonts = Array.from({ length: 26 }, (_, index) => ({ ...family, id: 'font-' + index, name: 'Font ' + index,
    license: { name: 'License', text: '\\'.repeat(16_000) } }));
  assert(Buffer.byteLength(JSON.stringify(fonts)) < syncEditByteLimit);
  assert.notEqual(siteFontsError(fonts, 'sample'), '');
  assert.equal(siteFontsError(fonts), '');
  assert.equal(siteFontsError(fonts.slice(0, 20), 'sample'), '');
});

test('the font signature and table directories must match the advertised format and file bounds', async () => {
  // The four fixtures are original, single-glyph fonts with equivalent TrueType and CFF outlines.
  for (const format of Object.keys(fontMime)) {
    const bytes = await readFile(new URL('./fixtures/forma-test.' + format, import.meta.url));
    for (const claimed of Object.keys(fontMime))
      assert.equal(matchesFontFormat(bytes, claimed), claimed === format, format + ' as ' + claimed);
    assert.equal(matchesFontFormat(bytes.subarray(0, 20), format), false);
    const broken = Buffer.from(bytes);
    if (format === 'woff2') broken.writeUInt32BE(broken.length, 20);
    else if (format === 'woff') broken.writeUInt32BE(broken.length, 48);
    else broken.writeUInt32BE(broken.length, 20);
    assert.equal(matchesFontFormat(broken, format), false);
  }
  assert.equal(matchesFontFormat(Buffer.from('A plain text file with a font extension'), 'woff2'), false);
  assert.equal(matchesFontFormat(new Uint8Array(fontFileLimit + 1), 'ttf'), false);
});

test('font settings support old projects, private site files and bounded portable data URLs', async () => {
  const bytes = await readFile(new URL('./fixtures/forma-test.woff2', import.meta.url));
  const portable = { ...file, src: 'data:font/woff2;base64,' + bytes.toString('base64'), size: bytes.length };
  const withFile = item => [{ ...family, faces: [{ ...face, files: [item] }] }];
  assert.equal(siteFontsError(undefined, 'sample'), '');
  assert.equal(siteFontsError([], 'sample'), '');
  assert.equal(siteFontsError([family], 'sample'), '');
  assert.notEqual(siteFontsError([family], 'foreign'), '');
  assert.equal(siteFontsError(withFile(portable)), '');
  for (const item of [
    { ...file, src: 'data:font/woff2;base64,bm90IGEgZm9udA==', size: 10 },
    { ...portable, size: portable.size - 1 }, { ...portable, format: 'woff' },
    { ...portable, src: portable.src.replace(/=+$/, '??') },
    { ...file, src: 'https://example.test' + file.src }, { ...file, src: '/media/published/sample/' + sha },
    { ...file, src: file.src + '?v=1' }, { ...file, size: 0 }, { ...file, size: fontFileLimit + 1 },
  ]) assert.notEqual(siteFontsError(withFile(item)), '');
  assert.notEqual(siteFontsError(withFile(portable), 'sample'), '');
});

test('font families, fallbacks, variants and subsets keep unique identities and safe CSS descriptors', () => {
  const withFiles = files => [{ ...family, faces: [{ ...face, files }] }];
  const withFace = change => [{ ...family, faces: [{ ...face, ...change }] }];
  const latin = { ...file, subset: 'latin', unicodeRange: 'U+0-FF, U+0131' };
  const cyrillic = { ...file, subset: 'cyrillic', unicodeRange: 'U+04??' };
  assert.equal(siteFontsError(withFiles([latin, cyrillic]), 'sample'), '');
  assert.equal(siteFontsError([{ ...family, name: "Founder's M+ Sans™ (Español) 1", license: { name: 'OFL 1.1', text: 'Original\nlicense text.' },
    faces: [{ ...face, weight: 1 }, { ...face, weight: 1000, style: 'italic', display: 'optional' }] }]), '');
  for (const changed of [
    null, {}, [family, { ...family, id: 'second', name: 'forma® Sans 2' }], [family, { ...family, name: 'Other' }],
    [{ ...family, name: 'A";}body{color:red}' }], [{ ...family, id: '../font' }], [{ ...family, source: 'external' }],
    [{ ...family, fallback: ['Arial', 'arial'] }], [{ ...family, fallback: [family.name] }],
    [{ ...family, fallback: ['url(https://remote.test)'] }], [{ ...family, license: { name: 'OFL', text: 'x'.repeat(65_537) } }],
    [{ ...family, faces: [] }], [{ ...family, faces: [face, face] }], withFace({ weight: 0 }),
    withFace({ weight: 400.5 }), withFace({ style: 'oblique' }), withFace({ display: 'none' }),
    withFiles([latin, { ...latin, unicodeRange: 'u+0-ff,u+0131' }]), withFiles([{ ...file, subset: 'latin/*' }]),
  ]) assert.notEqual(siteFontsError(changed, 'sample'), '');
  for (const valid of ['U+0', 'U+aBcD', 'U+10FFFF', 'u+00??', 'U+0-FF, U+0131, U+1F600-1F64F'])
    assert.equal(validUnicodeRange(valid), true);
  for (const invalid of ['U+10FFFF-U+FFFF', 'U+110000', 'U+FFF-FF', 'U+0,', 'U+?A', 'U+0123456', 'U+0; color:red'])
    assert.equal(validUnicodeRange(invalid), false);
});
