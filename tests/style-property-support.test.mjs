import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { launchPublishedBrowser } from './published-app-checks.mjs';

test('the same inspector policy checks the active box, HTML profile and individual CSS value', async t => {
  const { outputFiles } = await build({
    stdin: { contents: "export * from './stylePropertySupport'; export * from './elementStyleCapabilities'; export * from './styleBoxContext';",
      resolveDir: fileURLToPath(new URL('../src', import.meta.url)) },
    bundle: true, write: false, format: 'iife', globalName: 'inspector',
  });
  const browser = await launchPublishedBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`
    <main id="block"><article>Block item</article></main>
    <div id="flex" style="display:inline-flex"><img id="photo" src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="></div>
    <div id="wrapped" style="display:flex;flex-wrap:wrap"></div>
    <div id="grid" style="position:relative;display:grid;grid-template-columns:80px 80px">
      <div style="display:contents"><h2 id="heading">Heading</h2></div>
      <div><span id="absolute" style="position:absolute;left:0;grid-column:2">Absolute</span></div>
      <div style="position:relative"><span id="otherBlock" style="position:absolute">Absolute</span></div>
    </div>
    <div style="display:grid"><div id="viewport" style="position:fixed;top:0"></div></div>
    <div style="transform:translateX(0);display:grid"><div id="fixedGrid" style="position:fixed"></div></div>
    <p id="columns" style="columns:2">Columns</p><span id="inline">Inline</span>
    <span id="inlineWrapper"><span style="display:block">Block child</span></span>
    <style>#generated::after {content:"Generated text";display:block}</style><span id="generated">Inline</span>
    <span id="vertical" style="writing-mode:vertical-rl">Orthogonal inline</span>
    <div style="writing-mode:vertical-rl"><span id="verticalInline">Inline</span></div>
    <div id="contents" style="display:contents"><p>Inherited text</p></div>
    <input id="entry"><input id="action" type="button" value="Words wrap"><textarea id="area"></textarea>
    <select id="dropdown" style="width:64px;white-space:nowrap"><option>Several long words for a narrow select</option></select>
    <select size="3"><optgroup id="optionGroup" label="Group" style="display:grid;grid-template-columns:40px 40px">
      <option id="nativeOption" style="display:grid">First</option><option>Second</option></optgroup></select>
    <select size="3" style="appearance:base-select"><option id="richOption" style="display:grid;grid-template-columns:25px 25px"><span>First</span><span>Second</span></option></select>
    <input id="check" type="checkbox"><input id="hidden" type="hidden">
    <img id="fallback" alt="Visible alternative"><video id="video"></video><iframe id="frame"></iframe>
    <div id="map" data-widget="google-map">Placeholder</div><template id="template"></template>
    <table id="table" style="border-collapse:collapse"><colgroup><col id="col"></colgroup>
      <tbody><tr id="row"><td id="cell">Text</td></tr></tbody></table>
    <table style="border-collapse:separate"><tr id="separateRow"><td id="separateCell">Text</td></tr></table>
    <svg width="60" height="60"><path id="path" d="M0 0L10 10"/><rect id="rect" width="10" height="10"/>
      <svg id="nestedSvg" width="10" height="10"><use id="use" href="#rect"/></svg></svg>
  `);
  await page.addScriptTag({ content: outputFiles[0].text });

  // Each rejected edit may still be removed. Custom properties are editable on every profile.
  async function check(rows) {
    const errors = await page.evaluate(rows => {
      const failures = [];
      for (const [id, allowed, restricted] of rows) {
        const el = document.getElementById(id);
        const type = el.localName.toLowerCase();
        const node = { kind: type, attrs: Object.fromEntries([...el.attributes].map(attribute => [attribute.name, attribute.value])) };
        const profile = inspector.elementStyleCapabilities(node, el);
        const computed = getComputedStyle(el);
        const display = el.style.display || computed.display, position = computed.position;
        const box = inspector.styleBoxContext(profile, el, display, position);
        const context = { profile, box, display, position, computed };
        const why = (property, value) => inspector.stylePropertyRestriction(property, value, context);
        for (const [shouldAllow, cases] of [[true, [...allowed, '--layout']], [false, restricted]]) {
          for (const entry of cases) {
            const [property, value] = Array.isArray(entry) ? entry : [entry, undefined];
            const reason = why(property, value);
            if (shouldAllow ? reason !== undefined : typeof reason !== 'string' || !reason.trim()) {
              failures.push({ id, property, value, shouldAllow, reason });
            }
            if (!shouldAllow && why(property, '') !== undefined) failures.push({ id, property, reset: false });
          }
        }
      }
      return failures;
    }, rows);
    assert.deepEqual(errors, []);
  }

  await t.test('containers, items, disjoint layout modes and out-of-flow grid areas', async () => {
    await check([
      ['block', ['align-content', 'justify-items', 'place-content', 'justify-self'],
        ['grid-template', 'flex-flow', 'flex-grow', 'gap', 'justify-content', 'align-items', 'align-self', 'order', 'grid-column']],
      ['flex', ['flex-flow', 'gap', 'justify-content', 'align-items', 'place-items', 'place-content'],
        ['grid-template-areas', 'align-content', ['justify-items', 'center']]],
      ['wrapped', ['align-content', 'row-gap', 'flex-wrap'], ['grid-auto-rows']],
      ['grid', ['grid', 'grid-auto-flow', 'grid-template-areas', 'grid-row-gap', 'place-content', 'justify-items'], ['flex-direction', 'flex-basis']],
      ['photo', ['flex', 'flex-grow', 'flex-shrink', 'flex-basis', 'order', 'align-self', 'place-self', 'width', 'height',
        'object-fit', 'object-position', 'font-size', 'line-height', 'color', 'border-left-color', 'transform', 'clip-path', ['display', 'block']],
        ['grid-row', 'justify-self', 'grid-template-columns', 'gap', 'perspective-origin', 'letter-spacing', ['display', 'inline-grid']]],
      ['heading', ['grid-row', 'grid-area', 'grid-column-end', 'justify-self', 'align-self', 'order', 'z-index', ['display', 'inline flex']],
        ['flex-shrink', 'grid-auto-flow', ['display', 'inline grid']]],
      ['absolute', ['grid-column', 'align-self', 'justify-self', 'top', 'z-index'], ['order', 'flex-grow', 'float', 'clear']],
      ['otherBlock', ['inset-inline-start'], ['grid-column', 'order']],
      ['viewport', ['align-self', 'left'], ['grid-area']],
      ['fixedGrid', ['grid-area', 'inset'], ['order']],
      ['columns', ['column-gap', 'gap', 'align-content', 'justify-content'], ['grid-template-columns', 'flex-wrap']],
    ]);
    const offset = await page.locator('#absolute').evaluate(el => el.getBoundingClientRect().left - el.offsetParent.getBoundingClientRect().left);
    assert.equal(offset, 80);
    await page.locator('#flex').evaluate(el => { el.style.display = 'grid'; });
    await check([['photo', ['grid-row', 'justify-self', 'order'], ['flex-basis', 'grid-auto-columns']]]);
  });

  await t.test('inherited styles, writing modes, field subtypes and visual media', async () => {
    await check([
      ['contents', ['color', 'font-family', 'letter-spacing', 'white-space', 'cursor', 'pointer-events', 'transition', 'text-align'],
        ['background', 'border', 'box-shadow', 'mix-blend-mode', 'opacity', 'filter', 'outline', 'transform', 'width', 'margin', 'z-index', 'text-decoration-line']],
      ['inline', ['vertical-align', 'padding-top', 'margin-inline', 'margin-right', 'background-clip', 'font-style', 'float'],
        ['width', 'max-height', 'overflow', 'aspect-ratio', 'box-sizing', 'transform', 'margin-top', 'margin-block', 'clear', 'top', 'z-index', 'text-align', 'text-indent']],
      ['inlineWrapper', ['text-align', 'text-indent'], ['width']],
      ['generated', ['text-align', 'text-indent'], ['width']],
      ['verticalInline', ['margin-inline-start', 'margin-top'], ['margin-left', 'margin-block-end']],
      ['vertical', ['inline-size', 'block-size'], []],
      ['check', ['width', 'color', 'font-size', 'background-image', 'accent-color'], ['text-align', 'text-decoration-color', 'white-space', 'object-fit', ['background-clip', 'text']]],
      ['entry', ['text-align', 'text-transform', 'text-decoration-color'], ['overflow-wrap', 'white-space', 'object-fit']],
      ['dropdown', ['white-space', 'overflow-wrap'], ['flex-flow']],
      ['optionGroup', ['grid-auto-flow', 'grid-template-columns'], []],
      ['nativeOption', ['grid-column'], ['grid-template-columns']],
      ['area', ['overflow-wrap', 'white-space', 'font-weight', 'align-content'], ['object-position', 'flex-wrap']],
      ['action', ['white-space', 'overflow-wrap'], ['flex-wrap']],
      ['fallback', ['letter-spacing', 'text-transform', 'white-space'], ['grid-template-columns']],
      ['video', ['object-fit', 'object-position', 'padding-left', 'opacity', 'outline-offset'], ['align-items', 'text-indent', ['display', 'inline-flex']]],
      ['frame', ['width', 'height', 'border-radius', 'box-sizing'], ['object-fit', 'object-position', 'flex-flow']],
      ['map', ['position', 'cursor'], ['text-align', 'justify-content', 'grid-auto-flow']],
      ['hidden', [], ['display', 'width', 'font', 'transition', 'cursor', 'clip-path']],
      ['template', [], ['display', 'margin-left', 'opacity', 'color', 'visibility']],
    ]);
    if (await page.evaluate(() => CSS.supports('appearance', 'base-select'))) {
      await check([['richOption', ['grid-template-columns', 'gap'], ['flex-wrap']]]);
    }
    const labelWraps = await page.locator('#dropdown').evaluate(select => {
      const before = select.scrollHeight;
      select.style.whiteSpace = 'normal';
      return select.scrollHeight > before;
    });
    assert.equal(labelWraps, true, 'the closed native select can wrap its displayed label');
  });

  await t.test('table tracks, border models and SVG geometry use the rendered box', async () => {
    await check([
      ['table', ['border-color'], ['border-radius', 'padding', 'grid-template-columns']],
      ['col', ['width', 'border-right', 'background-color', ['position', 'absolute']], ['height', 'margin', 'padding', 'transform', 'border-radius', ['position', 'sticky'], 'z-index']],
      ['row', ['height', 'border-left-color', 'transform'], ['width', 'padding-top', 'margin-inline', 'aspect-ratio', 'border-radius']],
      ['cell', ['width', 'height', 'padding', ['vertical-align', 'middle']], ['margin-right', ['vertical-align', 'super'], ['vertical-align', '12px']]],
      ['separateRow', ['background-image'], ['border-color', 'border-radius']],
      ['separateCell', ['border-color', 'border-top-left-radius', 'padding'], ['margin']],
      ['path', ['filter', 'backdrop-filter', 'opacity', 'outline', 'transform', 'color'], ['width', 'height', 'margin', 'background', 'border', 'box-shadow']],
      ['rect', ['width', 'height', 'outline'], ['max-width', 'padding']],
      ['nestedSvg', ['width', 'height', 'overflow'], ['margin']],
      ['use', ['width', 'height', 'transform'], ['padding-right']],
    ]);
  });

  await t.test('CMS input types and audio controls track the current record', async () => {
    const result = await page.evaluate(() => {
      const input = document.getElementById('entry');
      const node = { kind: 'input', attrs: { type: 'text' }, bindings: { type: 'field-type' } };
      const profile = el => inspector.elementStyleCapabilities(node, el);
      input.type = 'checkbox';
      const checkbox = profile(input).typography;
      input.type = 'image';
      const image = profile(input).objectFit;
      input.type = 'hidden';
      const hidden = profile(input).rendered;
      const stored = profile(undefined).typography;
      const foreignView = profile(document.getElementById('grid')).typography;
      const customTypes = [{ name: 'type', value: 'text', valueField: 'field-type' }, { name: '', value: 'text', nameField: 'attribute' }].map(row =>
        inspector.elementStyleCapabilities({ kind: 'custom-element', customTag: 'input', attrs: { type: 'text' }, customAttributes: [row] }, input).rendered);
      const audio = document.createElement('audio');
      const audioNode = { kind: 'audio', attrs: { controls: '' }, bindings: { controls: 'show-player' } };
      const withoutControls = inspector.elementStyleCapabilities(audioNode, audio).rendered;
      audio.controls = true;
      const withControls = inspector.elementStyleCapabilities(audioNode, audio).rendered;
      return { checkbox, image, hidden, stored, foreignView, customTypes, withoutControls, withControls };
    });
    assert.deepEqual(result, { checkbox: 'none', image: true, hidden: false, stored: 'field', foreignView: 'field', customTypes: [false, false], withoutControls: false, withControls: true });
  });
});
