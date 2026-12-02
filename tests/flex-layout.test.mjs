import assert from 'node:assert/strict';
import test from 'node:test';
import { alignmentChoice, alignmentCss, flexDirections, flexWraps, physicalFlexAxis } from '../src/flexLayout.ts';
import { launchPublishedBrowser } from './published-app-checks.mjs';

test('the physical alignment controls agree with browser layout for reversed flows and writing modes', async t => {
  const browser = await launchPublishedBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent('<main style="display:flex;width:90px;height:90px"><div style="width:10px;height:10px"></div></main>');
  const cases = [];
  for (const writingMode of ['horizontal-tb', 'vertical-lr', 'vertical-rl', 'sideways-lr', 'sideways-rl']) {
    for (const reading of ['ltr', 'rtl']) for (const direction of flexDirections) for (const wrap of flexWraps) {
      const flow = { direction, wrap };
      const x = physicalFlexAxis('x', flow, writingMode, reading), y = physicalFlexAxis('y', flow, writingMode, reading);
      const layout = { writingMode, direction: reading, flexDirection: direction, flexWrap: wrap };
      for (const [across, down] of [['min', 'max'], ['center', 'center'], ['max', 'min']]) {
        cases.push({ layout, properties: { [x.property]: alignmentCss(x, across), [y.property]: alignmentCss(y, down) }, across, down });
      }
      for (const value of ['start', 'end', 'flex-start', 'flex-end']) {
        cases.push({ layout, properties: { 'justify-content': value, 'align-items': value }, across: alignmentChoice(x, value), down: alignmentChoice(y, value) });
      }
      for (const axis of [x, y]) {
        assert.equal(alignmentChoice(axis, 'flow-start'), alignmentChoice(axis, 'flex-start'));
        assert.equal(alignmentChoice(axis, 'flow-end'), alignmentChoice(axis, 'flex-end'));
        const initial = axis.property === 'align-items' ? 'stretch' : alignmentChoice(axis, 'flex-start');
        assert.equal(alignmentChoice(axis, 'normal'), initial);
      }
    }
  }
  const failure = await page.evaluate(cases => {
    const parent = document.querySelector('main'), item = parent.firstElementChild;
    const offsets = { min: 0, center: 40, max: 80 };
    for (const sample of cases) {
      if (!CSS.supports('writing-mode', sample.layout.writingMode)) continue;
      Object.assign(parent.style, sample.layout);
      for (const [name, value] of Object.entries(sample.properties)) parent.style.setProperty(name, value);
      const outer = parent.getBoundingClientRect(), inner = item.getBoundingClientRect();
      if (Math.abs(inner.x - outer.x - offsets[sample.across]) > .5 || Math.abs(inner.y - outer.y - offsets[sample.down]) > .5)
        return { ...sample, offset: [inner.x - outer.x, inner.y - outer.y] };
    }
    return null;
  }, cases);
  assert.equal(failure, null, JSON.stringify(failure));
});
