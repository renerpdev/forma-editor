import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const { outputFiles } = await build({ absWorkingDir: root, entryPoints: ['./src/cmsBulkEdits.ts'],
  bundle: true, write: false, format: 'esm', platform: 'node' });
const { prepareIndexingChange } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const original = [
  { id: 'a', slug: 'uno', values: { title: 'Uno' }, noIndex: true },
  { id: 'b', slug: 'dos', values: { title: 'Dos' } },
  { id: 'c', slug: 'tres', values: { title: 'Tres' }, archived: true },
];

test('bulk indexing preserves sparse records, unrelated fields and existing order', () => {
  const collection = { id: 'stories', entries: structuredClone(original) };
  for (const noIndex of [true, false]) {
    const change = prepareIndexingChange(collection, new Set(['a', 'b']), noIndex);
    const current = structuredClone(collection.entries);
    change(current);
    assert.deepEqual(current.map(row => row.values), original.map(row => row.values));
    assert.deepEqual(current.map(row => row.id), ['a', 'b', 'c']);
    assert.ok(current.slice(0, 2).every(row => noIndex ? row.noIndex === true : !Object.hasOwn(row, 'noIndex')));
    assert.deepEqual(current[2], original[2]);
    collection.entries = current;
  }
});

test('missing or modified rows prevent a partial indexing update', () => {
  const collection = { id: 'stories', entries: structuredClone(original) };
  const change = prepareIndexingChange(collection, new Set(['a', 'b']), false);
  collection.entries[1].values.title = 'Modificado en el equipo';
  const before = structuredClone(collection.entries);
  assert.throws(() => change(collection.entries));
  assert.deepEqual(collection.entries, before);
  assert.throws(() => prepareIndexingChange(collection, new Set(['a', 'missing']), true));
});
