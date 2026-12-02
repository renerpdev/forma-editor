import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { validCustomTag } from '../src/customElements.ts';
import { launchPublishedBrowser } from './published-app-checks.mjs';
import { rawFiles } from './raw-files.mjs';

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../src/elementStyleCapabilities.ts', import.meta.url))],
  bundle: true, write: false, format: 'esm',
});
const { elementStyleCapabilities, supportsDisplay } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const profile = (kind, attrs = {}, customTag) => elementStyleCapabilities({ kind, attrs, customTag });

test('standard tags in the custom element chooser preserve their layout roles', () => {
  const groups = [
    { flex: true, grid: true, tags: 'address article aside button caption colgroup dd details dialog div dl dt fieldset figure footer form header hgroup legend li main menu nav ol picture ruby search section summary table tbody td tfoot th thead tr ul' },
    { flex: true, grid: false, tags: 'a abbr b bdi bdo blockquote cite code data del dfn em figcaption h1 h2 h3 h4 h5 h6 i ins kbd label mark output p pre q rp rt s samp small span strong sub sup time u var' },
    { flex: false, grid: false, tags: 'audio br col datalist hr img input meter optgroup option progress select source textarea track video wbr' },
  ];
  for (const { tags, flex, grid } of groups) for (const tag of tags.split(' ')) {
    assert.equal(validCustomTag(tag), true, tag);
    const node = { kind: 'custom-element', customTag: tag, text: 'Sample', attrs: tag === 'audio' ? { controls: '' } : {} };
    const result = elementStyleCapabilities(node);
    assert.equal(supportsDisplay(result, 'flex'), flex, tag);
    assert.equal(supportsDisplay(result, 'grid'), grid, tag);
    assert.equal(result.objectFit, tag === 'img' || tag === 'video', tag);
  }
});

test('all catalog blocks report the capabilities of their actual editor elements', async t => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const { outputFiles } = await build({
    stdin: { resolveDir: root, contents: `
      export { createCore, makeCoreBlock, readNode } from './src/core';
      export { elementCatalog } from './shared/elementCatalog';
      export { elementStyleCapabilities } from './src/elementStyleCapabilities';
    ` },
    bundle: true, write: false, format: 'iife', globalName: 'FormaStyleFixture', platform: 'browser',
    define: { 'import.meta.url': '"http://forma.test/editor.js"' },
    loader: { '.css': 'empty', '.svg': 'text' }, plugins: [rawFiles],
  });
  const browser = await launchPublishedBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('http://forma.test/**', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><div id="editor" style="width:900px;height:600px"></div>',
  }));
  await page.goto('http://forma.test');
  await page.addScriptTag({ content: outputFiles[0].text });
  const { profiles, imports, gridPreset, mobileColumns } = await page.evaluate(async () => {
    const { createCore, elementCatalog, elementStyleCapabilities, makeCoreBlock, readNode } = window.FormaStyleFixture;
    const editor = createCore(document.getElementById('editor'));
    await new Promise(resolve => editor.onReady(resolve));
    try {
      const profiles = {};
      let gridElement;
      for (const { options } of elementCatalog) for (const { id } of options) {
        const [component] = editor.getWrapper().append(makeCoreBlock(editor, id));
        const node = readNode(editor, component, true);
        const el = component.getEl();
        profiles[id] = { ...elementStyleCapabilities(node, el), actualTag: el.localName };
        if (id === 'grid') gridElement = el;
      }
      const imports = ['iframe', 'video'].map(type => {
        const [component] = editor.getWrapper().append({ type });
        const el = component.getEl();
        const target = () => elementStyleCapabilities(readNode(editor, component, true), el);
        const imported = target();
        editor.Components.addSymbol(component);
        return { type, canvasTag: el.localName, imported, instance: target() };
      });
      const frame = gridElement.ownerDocument.defaultView.frameElement;
      frame.style.width = '900px';
      await new Promise(resolve => requestAnimationFrame(resolve));
      const css = gridElement.computedStyleMap();
      const gridPreset = ['display', 'grid-template-columns', 'grid-template-rows', 'row-gap', 'column-gap'].map(key => String(css.get(key)));
      frame.style.width = '400px';
      await new Promise(resolve => requestAnimationFrame(resolve));
      return { profiles, imports, gridPreset, mobileColumns: String(css.get('grid-template-columns')) };
    } finally {
      editor.destroy();
    }
  });

  const contentBlocks = [
    'div', 'grid', 'section', 'navbar', 'heading', 'text', 'paragraph', 'quote', 'code-block', 'link', 'button',
    'dropdown', 'collection', 'list', 'list-item', 'table', 'background-video', 'youtube', 'lightbox', 'form',
    'label', 'submit', 'dialog', 'popover', 'tabs', 'slider', 'code-embed', 'custom-element',
  ];
  const fieldBlocks = ['input', 'textarea', 'select'];
  const graphicBlocks = ['image', 'video'];
  const otherLeaves = ['checkbox', 'radio', 'google-map', 'divider'];
  assert.deepEqual(Object.keys(profiles).sort(), [...contentBlocks, ...fieldBlocks, ...graphicBlocks, ...otherLeaves].sort());
  assert.deepEqual(gridPreset, ['grid', 'repeat(2, minmax(0px, 1fr))', 'repeat(2, auto)', '16px', '16px']);
  assert.equal(mobileColumns, '1fr');
  for (const [id, result] of Object.entries(profiles)) {
    assert.equal(result.tag, result.actualTag, id);
    assert.equal(result.rendered, true, id);
    assert.equal(result.childLayout, contentBlocks.includes(id), id);
    const textBlock = ['heading', 'text', 'paragraph', 'quote', 'code-block', 'link', 'label'].includes(id);
    assert.equal(result.gridContainer, contentBlocks.includes(id) && !textBlock, id);
    assert.equal(result.typography, contentBlocks.includes(id) ? 'content' : fieldBlocks.includes(id) ? 'field' : 'none', id);
    assert.equal(result.objectFit, graphicBlocks.includes(id), id);
  }
  for (const { type, canvasTag, imported, instance } of imports) {
    assert.equal(canvasTag, 'div', type);
    assert.equal(imported.tag, type);
    assert.equal(imported.childLayout, false, type);
    assert.equal(imported.objectFit, type === 'video', type);
    assert.deepEqual(instance, imported);
  }
  await t.test('a customizable listbox can lay out its options', async t => {
    const result = await page.evaluate(() => {
      if (!CSS.supports('appearance', 'base-select')) return null;
      const select = document.createElement('select');
      select.append(new Option('A'), new Option('B'));
      select.size = 2;
      select.style.cssText = 'display:grid;grid-template-columns:40px 40px;';
      document.body.append(select);
      const layout = () => window.FormaStyleFixture.elementStyleCapabilities({ kind: 'select', attrs: {} }, select).childLayout;
      const native = layout();
      select.style.appearance = 'base-select';
      const listbox = layout();
      const [first, second] = [...select.options].map(option => option.getBoundingClientRect());
      select.removeAttribute('size');
      const dropdown = layout();
      select.multiple = true;
      const multiple = layout();
      select.remove();
      return { native, listbox, dropdown, multiple, columnDistance: second.x - first.x };
    });
    if (!result) return t.skip('The browser does not implement base-select appearance.');
    assert.deepEqual(result, { native: false, listbox: true, dropdown: false, multiple: true, columnDistance: 40 });
  });
});

test('text elements can be grid items but cannot be made grid containers in the inspector', () => {
  for (const tag of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'blockquote', 'pre', 'code', 'strong', 'em']) {
    const text = profile('custom-element', {}, tag);
    for (const display of ['grid', 'inline-grid', 'block grid', 'grid inline', 'inline /*mode*/ grid'])
      assert.equal(supportsDisplay(text, display), false, tag + ' ' + display);
    for (const display of ['block', 'inline', 'inline-block', 'flex', 'inline-flex', 'none']) assert.equal(supportsDisplay(text, display), true, tag);
  }
  for (const tag of ['a', 'label']) {
    assert.equal(elementStyleCapabilities({ kind: tag, text: 'Text only', attrs: {} }).gridContainer, false);
    const wrapper = { localName: tag, getAttribute: () => null, querySelectorAll: () => [{ localName: 'img' }] };
    assert.equal(elementStyleCapabilities({ kind: tag, attrs: {} }, wrapper).gridContainer, true);
  }
  const richText = { localName: 'div', getAttribute: name => name === 'data-gjs-type' ? 'text' : null, querySelectorAll: () => [{ localName: 'strong' }] };
  assert.equal(elementStyleCapabilities({ kind: 'div', attrs: {} }, richText).gridContainer, false);
  assert.equal(elementStyleCapabilities({ kind: 'div', attrs: {} }, { ...richText, getAttribute: () => 'default' }).gridContainer, true);
});

test('input subtypes distinguish text, native controls, image buttons and hidden values', () => {
  for (const type of ['text', 'email', 'number', 'date', 'password', 'tel', 'search', 'file', 'submit', 'button', 'reset', 'unknown', '']) {
    const field = profile('input', { type });
    assert.equal(field.childLayout, false, type);
    assert.equal(field.typography, 'field', type);
    assert.equal(field.inlineSizing, true, type);
    assert.equal(field.objectFit, false, type);
  }
  for (const type of ['checkbox', 'RADIO', 'range', 'color']) {
    const control = profile('custom-element', { type }, 'input');
    assert.equal(control.typography, 'none', type);
    assert.equal(control.childLayout, false, type);
    assert.equal(control.objectFit, false, type);
  }
  assert.equal(profile('input', { type: 'IMAGE' }).objectFit, true);
  assert.equal(profile('input', { type: 'hidden' }).rendered, false);
  assert.equal(profile('button', { type: 'submit' }).childLayout, true);
});

test('HTML custom tags, imported tags and component roots use the same semantics', () => {
  for (const tag of ['img', 'video', 'canvas', 'iframe', 'embed', 'hr', 'textarea', 'source', 'track', 'td', 'figure', 'my-card']) {
    const ordinary = profile(tag);
    assert.deepEqual(profile('custom-element', {}, tag.toUpperCase()), ordinary, tag);
    const instance = elementStyleCapabilities({ kind: 'instance', attrs: {} }, { localName: tag, getAttribute: () => null });
    assert.deepEqual(instance, ordinary, tag);
  }
  for (const tag of ['img', 'video', 'canvas']) assert.equal(profile(tag).objectFit, true, tag);
  for (const tag of ['iframe', 'embed', 'audio', 'svg']) assert.equal(profile(tag).objectFit, false, tag);
  for (const tag of ['iframe', 'embed', 'canvas', 'meter', 'progress', 'br', 'wbr', 'hr', 'svg']) {
    assert.equal(profile(tag).childLayout, false, tag);
  }
  for (const tag of ['base', 'meta', 'link', 'script', 'style', 'template', 'datalist', 'source', 'track', 'area', 'param']) {
    assert.equal(profile(tag).rendered, false, tag);
    assert.equal(supportsDisplay(profile(tag), 'block'), false, tag);
  }
  assert.equal(profile('audio').rendered, false);
  assert.equal(profile('audio', { controls: '' }).rendered, true);
  for (const tag of ['p', 'h1', 'h6', 'a', 'label', 'summary', 'button', 'code', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'my-card']) {
    assert.equal(profile(tag).childLayout, true, tag);
    assert.equal(profile(tag).typography, 'content', tag);
  }
  for (const tag of ['collection', 'collection-item', 'instance', 'youtube', 'code-embed']) {
    assert.equal(profile(tag).childLayout, true, tag);
    assert.equal(profile(tag).objectFit, false, tag);
  }
  assert.equal(profile('picture').childLayout, true);
  assert.equal(profile('picture').objectFit, false);
  assert.equal(profile('picture').typography, 'none');
  assert.equal(profile('div', { 'data-widget': 'google-map' }).childLayout, false);
  for (const tag of ['span', 'p', 'hr', 'div']) assert.equal(profile(tag).inlineSizing, false, tag);
  for (const tag of ['button', 'fieldset', 'img', 'video', 'iframe', 'select', 'textarea']) assert.equal(profile(tag).inlineSizing, true, tag);
});

test('embedded raster images support framing while embedded documents retain their own viewport', () => {
  for (const [tag, attribute] of [['embed', 'src'], ['object', 'data']]) {
    for (const source of ['/foto.WEBP?v=2', 'data:image/png;base64,AA==']) {
      assert.equal(profile(tag, { [attribute]: source }).objectFit, true, tag);
    }
    assert.equal(profile(tag, { [attribute]: '/imagen', type: 'image/avif' }).objectFit, true, tag);
    for (const [source, type] of [['/plano.svg', ''], ['/archivo.pdf?miniatura=.jpg', ''], ['/foto.png', 'text/html'],
      ['data:image/svg+xml,%3Csvg%3E', 'image/svg+xml']]) {
      const embedded = profile(tag, { [attribute]: source, type });
      assert.equal(embedded.objectFit, false, source);
      assert.equal(embedded.childLayout, false, source);
    }
  }
  assert.equal(profile('object').childLayout, true);
  assert.equal(profile('object').inlineSizing, false);
});

test('formatting-context display values are filtered independently of stored declarations and of other class users', () => {
  const node = Object.freeze({ kind: 'img', attrs: Object.freeze({}), styles: Object.freeze({ desktop: { display: 'flex', gap: '12px' } }) });
  const image = elementStyleCapabilities(node);
  const cell = profile('td');
  for (const value of ['flex', 'grid', 'INLINE-FLEX', 'inline-grid', 'inline flex', 'grid block', 'inline table', 'inline-table',
    'contents', 'table', 'table-row', 'table-cell', 'table-header-group', 'flow-root', 'block flow-root', 'list-item', 'ruby', '-webkit-box']) {
    assert.equal(supportsDisplay(image, value), false, value);
    assert.equal(supportsDisplay(cell, value), true, value);
  }
  for (const value of ['none', 'block', 'inline', 'inline-block', 'block flow', 'flow inline', 'inline flow-root',
    'inherit', 'initial', 'revert-layer', 'var(--layout)', '']) assert.equal(supportsDisplay(image, value), true, value);
  assert.equal(supportsDisplay(profile('col'), 'table-column'), true);
  assert.equal(supportsDisplay(profile('colgroup'), 'table-column-group'), true);
  assert.deepEqual(node.styles, { desktop: { display: 'flex', gap: '12px' } });
});
