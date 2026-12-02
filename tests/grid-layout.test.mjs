import assert from 'node:assert/strict';
import test from 'node:test';
import { gridTrackSize, parseGridTracks, replaceGridTrack, resizeGridTracks } from '../src/gridTracks.ts';
import { alignmentChoice, alignmentCss, physicalGridAxis } from '../src/flexLayout.ts';
import { launchPublishedBrowser } from './published-app-checks.mjs';

test('track counters retain CSS sizing functions, patterns and units on changes to either end of a repeat', () => {
  const source = '4rem repeat(3, minmax(0, 1fr) 25%) fit-content(12em)';
  const tracks = parseGridTracks(source);
  assert.equal(tracks.count, 8);
  assert.equal(gridTrackSize(tracks, 5), 'minmax(0, 1fr)');
  assert.equal(resizeGridTracks(tracks, 4, 'auto'), '4rem minmax(0, 1fr) 25% minmax(0, 1fr)');
  assert.equal(resizeGridTracks(tracks, 10, 'auto'), source + ' repeat(2, fit-content(12em))');
  assert.equal(replaceGridTrack(tracks, 4, '3fr'), '4rem minmax(0, 1fr) 25% minmax(0, 1fr) 3fr minmax(0, 1fr) 25% fit-content(12em)');
  assert.equal(replaceGridTrack(tracks, 4, '1fr 2fr'), undefined);
  assert.equal(replaceGridTrack(tracks, 8, '40px'), undefined);
  assert.equal(resizeGridTracks(parseGridTracks('1fr 1fr'), 20, 'auto'), 'repeat(20, 1fr)');
  assert.equal(resizeGridTracks(parseGridTracks('none'), 0, 'auto'), 'none');
  assert.equal(resizeGridTracks(parseGridTracks('none'), 2, 'auto'), 'repeat(2, auto)');
  const veryLarge = parseGridTracks('repeat(1000000, 2fr 28px)');
  assert.equal(gridTrackSize(veryLarge, 1999999), '28px');
  assert.equal(replaceGridTrack(veryLarge, 1999999, '1rem'), 'repeat(999999, 2fr 28px) 2fr 1rem');
});

test('dynamic track templates and named lines are preserved for explicit editing', () => {
  for (const css of ['repeat(auto-fit, minmax(5rem, 1fr))', 'repeat(auto-fill, 4em)', '[first line] 50% [last]',
    'var(--columns, 1fr 1fr)', 'subgrid [content]', 'repeat(2, var(--tracks))', 'revert-layer', 'repeat(9007199254740991, 1fr 1fr)'])
    assert.equal(parseGridTracks(css), undefined, css);
  assert.equal(parseGridTracks('minmax(var(--minimum, 10rem), 1fr) fit-content(30%)').count, 2);
  assert.equal(resizeGridTracks(parseGridTracks('1fr'), -1, 'auto'), undefined);
});

test('the grid alignment pad uses physical X and Y while writing logical cell alignment', async t => {
  const browser = await launchPublishedBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent('<main style="display:grid;width:90px;height:90px;grid-template:1fr/1fr"><div style="width:10px;height:10px"></div></main>');
  const cases = [];
  for (const writing of ['horizontal-tb', 'vertical-lr', 'vertical-rl', 'sideways-lr', 'sideways-rl']) for (const reading of ['ltr', 'rtl']) {
    const x = physicalGridAxis('x', writing, reading), y = physicalGridAxis('y', writing, reading);
    for (const axis of [x, y]) assert.equal(alignmentChoice(axis, 'normal'), 'stretch');
    for (const [across, down] of [['min', 'max'], ['center', 'center'], ['max', 'min']])
      cases.push({ writing, reading, across, down, rules: { [x.property]: alignmentCss(x, across), [y.property]: alignmentCss(y, down) } });
  }
  const wrong = await page.evaluate(cases => {
    const grid = document.querySelector('main'), child = grid.firstElementChild;
    const offsets = { min: 0, center: 40, max: 80 };
    for (const sample of cases) {
      if (!CSS.supports('writing-mode', sample.writing)) continue;
      grid.style.writingMode = sample.writing; grid.style.direction = sample.reading;
      for (const [key, value] of Object.entries(sample.rules)) grid.style.setProperty(key, value);
      const box = grid.getBoundingClientRect(), item = child.getBoundingClientRect();
      if (Math.abs(item.x - box.x - offsets[sample.across]) > .5 || Math.abs(item.y - box.y - offsets[sample.down]) > .5) return sample;
    }
  }, cases);
  assert.equal(wrong, undefined, JSON.stringify(wrong));
});
