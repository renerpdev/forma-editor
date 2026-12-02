import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeResource } from '../shared/mergeResource.ts';
const run = (before, local, remote) =>
  mergeResource(...[before, local, remote].map((x) => (x === undefined ? null : JSON.stringify(x))));

test('page settings merge with a concurrent layout edit across generated frame IDs', () => {
  const page = { id: 'guide', frames: [{ component: { type: 'wrapper', formaPage: { id: 'guide', name: 'Guía' }, components: [] } }] };
  const basis = structuredClone(page);
  basis.frames[0].id = 'editor-generated-frame';
  const edited = structuredClone(basis);
  edited.frames[0].component.formaPage.customCode = { head: '<style>body { color: navy }</style>' };
  const remote = structuredClone(page);
  remote.frames[0].component.components.push({ tagName: 'p', content: 'Team change' });
  const merged = run(basis, edited, remote);
  assert.equal(merged.conflict, false);
  const result = JSON.parse(merged.value).frames[0].component;
  assert.deepEqual(result.components, remote.frames[0].component.components);
  assert.deepEqual(result.formaPage.customCode, edited.frames[0].component.formaPage.customCode);
  remote.frames[0].component.formaPage.customCode = { head: '<style>body { color: teal }</style>' };
  assert.equal(run(basis, edited, remote).conflict, true);
});
test('combina campos CMS independientes y detecta dos versiones del mismo campo', () => {
  const base = { id: 'a', values: { title: 'base', intro: 'base' } },
    local = { id: 'a', values: { title: 'local', intro: 'base' } },
    remote = { id: 'a', values: { title: 'base', intro: 'remote' } };
  const result = run(base, local, remote);
  assert(!result.conflict);
  assert.deepEqual(JSON.parse(result.value).values, { title: 'local', intro: 'remote' });
  assert(run(base, local, { ...base, values: { title: 'remoto', intro: 'base' } }).conflict);
});
test('conserva dos adiciones, aplica ediciones a sus nodos y protege una eliminación concurrente', () => {
  const a = { formaKey: 'a', tagName: 'div' },
    b = { formaKey: 'b', tagName: 'div' };
  const result = run(
    [a, b],
    [{ ...a, content: 'uno' }, b, { formaKey: 'c' }],
    [a, { ...b, content: 'dos' }, { formaKey: 'd' }],
  );
  assert(!result.conflict);
  assert.deepEqual(JSON.parse(result.value), [
    { ...a, content: 'uno' },
    { ...b, content: 'dos' },
    { formaKey: 'd' },
    { formaKey: 'c' },
  ]);
  assert(run([a, b], [a], [a, { ...b, content: 'conservar' }]).conflict);
  assert(run(a, undefined, { ...a, content: 'conservar' }).conflict);
});
