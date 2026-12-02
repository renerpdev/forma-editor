import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { affectedSides, spacingChanges } from '../src/spacing.ts';
import { launchPublishedBrowser } from './published-app-checks.mjs';

test('spacing gestures only preview and write the available sides', () => {
  const horizontal = ['left', 'right'];
  const all = { shiftKey: true, altKey: false };
  const opposite = { shiftKey: false, altKey: true };
  const right = { kind: 'margin', side: 'right' };
  assert.deepEqual(affectedSides('right', all, horizontal), ['right', 'left']);
  assert.deepEqual(spacingChanges(right, '12px', all, horizontal), { 'margin-left': '12px', 'margin-right': '12px' });
  assert.deepEqual(spacingChanges(right, '12px', opposite, ['right']), { 'margin-right': '12px' });
  assert.deepEqual(spacingChanges({ kind: 'margin', side: 'top' }, '', all, horizontal), {});
});

test('the box controls follow the selected element’s formatting context', async t => {
  const { outputFiles } = await build({
    stdin: { contents: "export * from './styleBoxContext'; export { dragLength } from './spacing';",
      resolveDir: fileURLToPath(new URL('../src', import.meta.url)) },
    bundle: true, write: false, format: 'iife', globalName: 'inspector',
  });
  const browser = await launchPublishedBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`
    <span id="inline" style="display:inline">text</span>
    <div style="writing-mode:vertical-rl"><span id="vertical">text</span></div>
    <span id="atomic" style="display:inline-block">text</span>
    <div id="inlineFlex" style="display:inline-flex"></div><div id="inlineGrid" style="display:inline-grid"></div>
    <div id="block">text</div>
    <span id="floated" style="display:inline;float:left">text</span>
    <img id="image" alt="example"><input id="input" style="display:inline">
    <div style="display:flex"><div id="contents" style="display:contents"><div style="display:contents">
      <span id="flexItem" style="display:inline">text</span>
      <span id="absolute" style="display:inline;position:absolute">text</span>
      <span id="anchored" style="display:inline;position:absolute;left:0;right:0;width:20px">text</span>
      <span id="fixed" style="display:inline;position:fixed">text</span>
      <span id="referencedPosition" style="--pin:absolute;position:var(--pin);display:inline">text</span>
      <span id="referencedContents" style="--box:contents;display:var(--box)">text</span>
      <div><span id="nested">text</span></div>
      <div id="hidden" style="display:none"></div><input id="nativeHidden" type="hidden">
    </div></div></div>
    <div style="display:inline-grid"><span id="gridItem" style="display:inline">text</span></div>
    <div style="display:grid;grid-template-columns:100px"><div style="display:contents">
      <div id="centeredGrid" style="width:20px;margin-inline:auto">item</div>
    </div></div>
    <fieldset style="display:flex"><legend hidden>unused</legend><legend id="legend">legend</legend>
      <legend id="secondLegend">second legend</legend></fieldset>
    <select size="3" style="display:flex"><option id="nativeOption">first</option><option>second</option></select>
    <select id="customSelect" size="3" style="appearance:base-select;display:flex"><option id="customOption">first</option><option>second</option></select>
    <style>.compact::details-content { display: contents } .columns::details-content { display: grid }</style>
    <details open style="display:flex"><summary id="summary">summary</summary><p id="detailsText">description</p></details>
    <details open class="compact" style="display:flex"><summary>summary</summary><p id="flattenedText">description</p></details>
    <details open class="columns"><summary>summary</summary><p id="gridText">description</p></details>
    <table id="table" style="border-collapse:collapse"><caption id="caption">caption</caption>
      <colgroup><col id="column"></colgroup><tbody id="rowGroup"><tr id="row"><td id="cell">text</td></tr></tbody>
    </table>
    <svg id="graphic" width="100" height="100">
      <g id="group"><rect id="rectangle" width="10" height="12"/><path id="path" d="M0,0 L5,5"/></g>
      <text id="svgText"><tspan id="tspan">text</tspan></text>
      <foreignObject id="foreign" width="40" height="40"><div id="htmlBox">text</div></foreignObject>
    </svg>
  `);
  await page.addScriptTag({content: outputFiles[0].text});
  const boxes = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[id]')].map(el => {
    const css = getComputedStyle(el);
    const profile = { rendered: el.type !== 'hidden', inlineSizing: el.matches('img, input, svg'), tag: el.localName.toLowerCase() };
    const context = inspector.styleBoxContext(profile, el, el.style.display || css.display, el.style.position || css.position);
    return [el.id, context];
  })));
  const allSides = ['top', 'right', 'bottom', 'left'];
  for (const id of ['inline', 'vertical', 'atomic', 'image', 'input', 'inlineFlex', 'inlineGrid'])
    assert.equal(boxes[id].verticalAlign, 'line', id);
  assert.equal(boxes.cell.verticalAlign, 'cell');
  for (const id of ['block', 'flexItem', 'gridItem', 'floated', 'absolute', 'fixed', 'contents', 'hidden', 'nativeHidden', 'rectangle', 'legend'])
    assert.equal(boxes[id].verticalAlign, undefined, id);
  for (const prop of ['width', 'height', 'overflow', 'aspectRatio', 'transform']) {
    assert.equal(boxes.inline[prop], false, 'inline text ' + prop);
    for (const id of ['atomic', 'floated', 'image', 'input', 'flexItem', 'gridItem', 'absolute', 'fixed'])
      assert.equal(boxes[id][prop], true, id + ' ' + prop);
  }
  assert.deepEqual(boxes.inline.margin.toSorted(), ['left', 'right']);
  assert.deepEqual(boxes.vertical.margin.toSorted(), ['bottom', 'top']);
  assert.deepEqual(boxes.inline.padding, allSides);
  assert.equal(boxes.flexItem.item, 'flex');
  assert.equal(boxes.gridItem.item, 'grid');
  const usedMargin = await page.evaluate(() => inspector.dragLength('auto', document.querySelector('#centeredGrid'), 'margin-left').amount);
  assert.equal(usedMargin, 40, 'scrubbing starts from the used auto margin in the flattened grid');
  for (const id of ['absolute', 'fixed', 'referencedPosition', 'referencedContents', 'contents', 'nested', 'hidden', 'nativeHidden'])
    assert.equal(boxes[id].item, undefined, id);
  for (const id of ['absolute', 'fixed', 'contents', 'flexItem', 'gridItem', 'nativeHidden'])
    assert.equal(boxes[id].floating, false, id);
  assert.equal(boxes.floated.floating, true);
  for (const id of ['contents', 'referencedContents', 'nativeHidden']) {
    assert.equal(boxes[id].box, false, id);
    assert.deepEqual(boxes[id].padding, [], id);
    assert.deepEqual(boxes[id].margin, [], id);
  }
  assert.equal(boxes.legend.item, undefined);
  assert.equal(boxes.secondLegend.item, 'flex');
  assert.equal(boxes.nativeOption.item, undefined);
  if (await page.evaluate(() => CSS.supports('appearance', 'base-select'))) {
    assert.equal(boxes.customOption.item, 'flex');
  }
  assert.equal(boxes.summary.item, 'flex');
  assert.equal(boxes.detailsText.item, undefined);
  assert.equal(boxes.flattenedText.item, 'flex');
  assert.equal(boxes.gridText.item, 'grid');
  assert.equal(boxes.hidden.box, true);
  assert.equal(boxes.hidden.width, true);
  assert.deepEqual(boxes.hidden.margin, allSides);
  for (const id of ['row', 'rowGroup', 'column', 'cell']) {
    assert.deepEqual(boxes[id].margin, [], id);
    assert.equal(boxes[id].aspectRatio, false, id);
  }
  for (const id of ['row', 'rowGroup', 'column', 'table']) assert.deepEqual(boxes[id].padding, [], id);
  for (const id of ['cell', 'caption']) assert.deepEqual(boxes[id].padding, allSides, id);
  assert.deepEqual(boxes.caption.margin, allSides);
  assert.equal(boxes.row.height, true);
  assert.equal(boxes.row.width, false);
  assert.equal(boxes.row.transform, true);
  assert.equal(boxes.column.height, false);
  assert.equal(boxes.column.width, true);
  assert.equal(boxes.column.transform, false);
  assert.equal(boxes.cell.overflow, true);
  assert.equal(boxes.row.overflow, false);
  for (const id of ['block', 'flexItem', 'gridItem', 'anchored', 'hidden']) assert.equal(boxes[id].autoMargins, true, id);
  for (const id of ['inline', 'vertical', 'atomic', 'image', 'floated', 'absolute', 'cell', 'nativeHidden'])
    assert.equal(boxes[id].autoMargins, false, id);
  assert.equal(boxes.graphic.box, true);
  assert.equal(boxes.htmlBox.box, true);
  for (const id of ['group', 'rectangle', 'path', 'svgText', 'tspan', 'foreign']) {
    assert.equal(boxes[id].box, false, id);
    assert.equal(boxes[id].svgGraphic, true, id);
    assert.deepEqual(boxes[id].margin, [], id);
    assert.deepEqual(boxes[id].padding, [], id);
    assert.equal(boxes[id].transform, id !== 'tspan', id);
    assert.equal(boxes[id].width, ['rectangle', 'foreign'].includes(id), id);
    assert.equal(boxes[id].height, ['rectangle', 'foreign'].includes(id), id);
  }
});
