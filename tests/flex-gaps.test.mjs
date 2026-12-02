import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), entryPoints: ['src/flexGaps.ts'],
  bundle: true, write: false, format: 'esm', platform: 'browser',
});
const { authoredFlexGaps, flexGapChanges, gapAxisValue } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

test('gap shorthands preserve CSS functions and respect declaration and breakpoint order', () => {
  const row = 'var(--forma-v-spacing, 1.25rem)';
  const column = 'clamp(1%, calc(8vw - 2px), 4rem)';
  const rules = {
    desktop: { 'column-gap': '999px', gap: row + ' /* column */ ' + column },
    tablet: { 'row-gap': '0.5em' },
    mobile: { gap: row, 'column-gap': '5%' },
    wide1440: { 'row-gap': column },
  };
  assert.deepEqual(authoredFlexGaps(rules, 'desktop'), { gap: row + ' ' + column, 'row-gap': row, 'column-gap': column });
  assert.deepEqual(authoredFlexGaps(rules, 'landscape'), { gap: '0.5em ' + column, 'row-gap': '0.5em', 'column-gap': column });
  assert.deepEqual(authoredFlexGaps(rules, 'mobile'), { gap: row + ' 5%', 'row-gap': row, 'column-gap': '5%' });
  assert.deepEqual(authoredFlexGaps(rules, 'wide1920'), { gap: column, 'row-gap': column, 'column-gap': column });
});

test('an external custom property can provide a pair of lengths or a scalar design reference', () => {
  const tokens = { '--pair': '1.5em 4%', '--scalar': '6px', 'row-gap': '24px', 'column-gap': '4%' };
  const computed = { getPropertyValue: key => tokens[key] || '' };
  assert.equal(gapAxisValue('row-gap', 'var(--pair)', computed), '1.5em');
  assert.equal(gapAxisValue('column-gap', 'var(--pair)', computed), '4%');
  assert.equal(gapAxisValue('row-gap', 'var(--scalar)', computed), 'var(--scalar)');
  assert.equal(gapAxisValue('column-gap', 'var(--absent, 2em 8%)', computed), '8%');
});

test('unwritten axes remain available from the canvas and equal variable longhands form a single binding', () => {
  assert.deepEqual(authoredFlexGaps({ tablet: { 'column-gap': '8vw' } }, 'mobile'), { gap: '', 'row-gap': '', 'column-gap': '8vw' });
  const token = 'var(--forma-v-space, 4px)';
  const both = authoredFlexGaps({ desktop: { 'row-gap': token, 'column-gap': token } }, 'desktop');
  assert.deepEqual(both, { gap: token, 'row-gap': token, 'column-gap': token });
  assert.equal(authoredFlexGaps({ desktop: { 'row-gap': 'inherit', 'column-gap': '8px' } }, 'desktop').gap, '');
});

test('editing or resetting a gap changes only the active scope and preserves the raw sibling value', () => {
  const original = { gap: '2rem var(--space, 8%)' };
  const axes = authoredFlexGaps({ desktop: original }, 'desktop');
  assert.deepEqual(flexGapChanges(original, 'row-gap', '3rem', axes), { 'row-gap': '3rem' });
  assert.deepEqual(flexGapChanges(original, 'row-gap', '', axes), { gap: '', 'row-gap': '', 'column-gap': 'var(--space, 8%)' });
  assert.deepEqual(flexGapChanges({}, 'column-gap', '', axes), { 'column-gap': '' });
  assert.deepEqual(flexGapChanges(original, 'gap', '', axes), { 'row-gap': '', 'column-gap': '', gap: '' });
  assert.deepEqual(flexGapChanges(original, 'gap', axes['row-gap'], axes), { 'row-gap': '', 'column-gap': '', gap: '2rem' });
});

test('a reset also removes local gap aliases from older CSS', () => {
  const own = { 'grid-gap': '6px 10em', 'grid-row-gap': '2vw' };
  const axes = authoredFlexGaps({ desktop: own }, 'desktop');
  assert.deepEqual(axes, { gap: '2vw 10em', 'row-gap': '2vw', 'column-gap': '10em' });
  assert.deepEqual(flexGapChanges(own, 'row-gap', '', axes), { gap: '', 'row-gap': '', 'column-gap': '10em', 'grid-gap': '', 'grid-row-gap': '' });
});
