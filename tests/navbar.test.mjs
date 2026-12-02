import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { launchPublishedBrowser } from './published-app-checks.mjs';
import { rawFiles } from './raw-files.mjs';

test('native navbar in the library, inspector, design canvas and exported site', async t => {
  const { outputFiles } = await build({
    stdin: { resolveDir: fileURLToPath(new URL('..', import.meta.url)), contents: `
      export { createElement } from 'react';
      export { createRoot } from 'react-dom/client';
      export { LeftPanel } from './src/LeftPanel';
      export { Inspector } from './src/Inspector';
      export { createCore, readNode, changeNode, migrateLegacy, makeCoreBlock, makeCoreLayout, readProject } from './src/core';
      export { appendWidgetItem } from './src/elementBlocks';
      export { buildSiteArchive } from './src/render';
      export { bindSiteNavbars } from './src/siteNavbarRuntime';
    ` }, bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'Fixture', jsx: 'automatic',
    define: { 'import.meta.url': '"https://editor.forma.test/editor.js"' },
    loader: { '.css': 'empty', '.svg': 'text' }, plugins: [rawFiles],
  });
  const browser = await launchPublishedBrowser();
  t.after(() => browser.close());
  const editorPage = await browser.newPage();
  await editorPage.route('https://editor.forma.test/**', route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><div id="controls"></div><div id="editor" style="width:960px;height:480px"></div>' }));
  await editorPage.goto('https://editor.forma.test');
  await editorPage.addScriptTag({ content: outputFiles[0].text });
  await editorPage.evaluate(async () => {
    const api = window.Fixture;
    const editor = api.createCore(document.querySelector('#editor'));
    await new Promise(resolve => editor.onReady(resolve));
    const page = { id: 'home', name: 'Inicio', path: '/', seoTitle: '', description: '', nodes: [] };
    const project = { version: 2, name: 'Test', domain: '', hosting: 'static', classes: {}, components: [], collections: [], pages: [page] };
    api.migrateLegacy(editor, project);
    const controls = api.createRoot(document.querySelector('#controls'));
    const body = editor.getWrapper();
    let primary;
    function inspect() {
      const node = api.readNode(editor, primary, true);
      controls.render(api.createElement(api.Inspector, {
        project, page, node, tab: 'settings', assets: [],
        onNode: change => { api.changeNode(editor, primary, node, change); inspect(); },
        onAddWidgetItem: () => { api.appendWidgetItem(primary); inspect(); },
      }));
    }
    controls.render(api.createElement(api.LeftPanel, { view: 'blocks', pinned: true, project, editor, pageId: page.id, nodes: [],
      pageActions: {}, utilities: [], onInsert: item => {
        primary = body.append(api.makeCoreBlock(editor, item.block))[0];
        primary.addAttributes({ id: 'primary' });
        inspect();
      },
    }));
    window.exportNavbars = async () => {
      primary.find('[data-navigation] a')[0].addAttributes({ href: '#destination' });
      editor.Css.addRules('@media (max-width:767px){#primary [data-navbar-inner]{display:grid;flex-direction:column;overflow:hidden}' +
        '#primary [data-navigation]{display:grid;position:static;flex-direction:row;overflow:hidden;min-width:900px}}');
      const [fixed] = body.append(api.makeCoreBlock(editor, 'navbar'));
      fixed.addAttributes({ id: 'fixed', 'data-navbar-behavior': 'fixed' });
      const [flow] = body.append(api.makeCoreLayout(editor, 'nav-center'));
      flow.addAttributes({ id: 'flow', 'data-navbar-behavior': 'flow' });
      body.append([{ tagName: 'button', attributes: { type: 'button', id: 'outside' }, components: 'Fuera' },
        { tagName: 'main', style: { height: '2200px' } }, { tagName: 'section', attributes: { id: 'destination', tabindex: '-1' }, components: 'Destino' }]);
      const { zip } = await api.buildSiteArchive(editor, api.readProject(editor));
      return Object.fromEntries(await Promise.all(['index.html','assets/interacciones.js','assets/estilos.css'].map(async path =>
        [path, await zip.file(path).async('string')])));
    };
  });

  await t.test('insert from Advanced, change behavior and edit the navigation in a mobile canvas', async () => {
    const group = editorPage.locator('section').filter({ has: editorPage.getByRole('heading', { name: 'Avanzados', exact: true }) });
    await group.getByRole('button', { name: 'Navbar', exact: true }).click();
    const behavior = editorPage.getByLabel('Al desplazarse');
    assert.equal(await behavior.inputValue(), 'auto');
    const canvas = editorPage.frameLocator('iframe.gjs-frame');
    for (const mode of ['fixed', 'flow', 'auto']) {
      await behavior.selectOption(mode);
      await canvas.locator('#primary[data-navbar-behavior="' + mode + '"]').waitFor();
    }
    await editorPage.getByRole('button', { name: 'Añadir enlace' }).click();
    assert.equal(await canvas.locator('[data-navigation] a').count(), 4);
    await editorPage.locator('iframe.gjs-frame').evaluate(frame => { frame.style.width = '390px'; });
    await canvas.getByRole('button', { name: 'Menú de navegación' }).click();
    await canvas.getByRole('link', { name: 'Nuevo enlace' }).waitFor();
    await canvas.getByRole('link', { name: 'Nuevo enlace' }).click();
    assert.equal(await canvas.locator('[data-navigation] .gjs-selected').textContent(), 'Nuevo enlace');
  });

  await t.test('bind older saved navbars in a script-disabled frame and restore them on unmount', async () => {
    const result = await editorPage.evaluate(async () => {
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-same-origin');
      frame.width = '390';
      const ready = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
      frame.srcdoc = '<!doctype html><div id="forma-navbar-menu-1"></div>' +
        '<header data-widget="navbar"><a href="#">Marca</a><button data-menu>Menú</button><nav data-navigation><a href="#end">Fin</a></nav></header>' +
        '<header data-widget="navbar"><button data-menu>Menú</button><nav data-navigation></nav></header>';
      document.body.append(frame);
      await ready;
      const doc = frame.contentDocument, menu = doc.querySelector('button'), panel = doc.querySelector('nav');
      const release = Fixture.bindSiteNavbars(doc);
      const empty = doc.querySelector('header:last-of-type').hasAttribute('data-navbar-empty');
      menu.click();
      const target = menu.getAttribute('aria-controls');
      const focused = doc.activeElement === panel.querySelector('a');
      const validId = target !== 'forma-navbar-menu-1' && doc.getElementById(target) === panel;
      release();
      const restored = !panel.id && !panel.hasAttribute('popover') && !menu.hasAttribute('aria-controls') &&
        !doc.querySelector('[data-navbar-bound], [data-navbar-spacer], [data-open]');
      const releaseAgain = Fixture.bindSiteNavbars(doc);
      menu.click();
      const reopened = menu.getAttribute('aria-expanded') === 'true';
      releaseAgain(); frame.remove();
      return { empty, focused, validId, restored, reopened };
    });
    assert.deepEqual(result, { empty: true, focused: true, validId: true, restored: true, reopened: true });
  });

  const files = await editorPage.evaluate(() => window.exportNavbars());
  const url = 'https://published.forma.test/';
  const visit = async (width, fallback = false) => {
    const site = await browser.newPage({ viewport: { width, height: 700 }, reducedMotion: 'reduce' });
    if (fallback) await site.addInitScript(() => Object.defineProperty(HTMLElement.prototype, 'showPopover', { value: undefined }));
    await site.route(url + '**', route => {
      const file = new URL(route.request().url()).pathname.slice(1) || 'index.html';
      return route.fulfill({ status: file in files ? 200 : 404,
        contentType: file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html', body: files[file] ?? '' });
    });
    await site.goto(url);
    await site.locator('#primary[data-navbar-bound]').waitFor({ state: 'attached' });
    return site;
  };

  await t.test('desktop links, the centered layout, directional scroll, fixed stacking and document flow', async () => {
    const site = await visit(1100);
    const main = site.locator('#primary'), fixed = site.locator('#fixed'), flow = site.locator('#flow');
    assert.equal(await main.locator('[data-menu]').isVisible(), false);
    assert.equal(await main.getByRole('link', { name: 'Servicios' }).isVisible(), true);
    const centered = await flow.locator('[data-navbar-brand]').boundingBox();
    const left = await flow.getByRole('link', { name: 'Servicios' }).boundingBox();
    const right = await flow.getByRole('link', { name: 'Artículos' }).boundingBox();
    assert(left.x + left.width < centered.x && centered.x + centered.width < right.x);
    assert.equal(Math.round((await fixed.boundingBox()).y), Math.round((await main.boundingBox()).height));
    await site.evaluate(() => scrollTo(0, 650));
    await site.waitForFunction(() => document.querySelector('#primary').getBoundingClientRect().bottom <= 1);
    assert.equal(Math.round((await fixed.boundingBox()).y), 0);
    assert((await flow.boundingBox()).y < -100);
    await site.evaluate(() => scrollTo(0, 540));
    await site.waitForFunction(() => Math.abs(document.querySelector('#primary').getBoundingClientRect().top) < 1);
    assert.equal(Math.round((await fixed.boundingBox()).y), Math.round((await main.boundingBox()).height));
    await site.close();
  });

  for (const fallback of [false, true]) {
    await t.test('mobile focus, dismissal, link selection and breakpoint changes with ' + (fallback ? 'the fallback' : 'native Popover'), async () => {
      const site = await visit(390, fallback);
      const button = site.locator('#primary [data-menu]'), panel = site.locator('#primary [data-navigation]');
      const second = site.locator('#fixed [data-menu]');
      assert.equal(await panel.isVisible(), false);
      assert.notEqual(await button.getAttribute('aria-controls'), await second.getAttribute('aria-controls'));
      assert.equal(await button.getAttribute('aria-controls'), await panel.getAttribute('id'));
      await button.focus(); await site.keyboard.press('Enter');
      assert.equal(await button.getAttribute('aria-expanded'), 'true');
      const layout = await panel.evaluate(el => [getComputedStyle(el.parentElement).display, getComputedStyle(el).position,
        getComputedStyle(el).flexDirection, getComputedStyle(el).overflowY]);
      assert.deepEqual(layout, ['flex', 'fixed', 'column', 'auto']);
      assert.equal(await panel.evaluate(el => el.querySelector('a') === el.ownerDocument.activeElement), true);
      if (!fallback) assert.equal(await panel.evaluate(el => el.matches(':popover-open')), true);
      const rect = await panel.boundingBox(), anchor = await button.boundingBox();
      assert(rect.x >= 0 && rect.x + rect.width <= 390 && rect.y >= anchor.y + anchor.height);
      await site.keyboard.press('Escape');
      assert.equal(await panel.isVisible(), false);
      assert.equal(await button.evaluate(el => el === document.activeElement), true);
      await button.click(); await site.mouse.click(15, 430);
      assert.equal(await button.getAttribute('aria-expanded'), 'false');
      await button.click(); await second.focus(); await second.press('Enter');
      assert.equal(await button.getAttribute('aria-expanded'), 'false');
      assert.equal(await second.getAttribute('aria-expanded'), 'true');
      await site.setViewportSize({ width: 980, height: 700 });
      await site.waitForFunction(() => !document.querySelector('#fixed [data-navigation]').hasAttribute('data-navbar-popup'));
      assert.equal(await panel.isVisible(), true);
      await site.setViewportSize({ width: 390, height: 700 });
      await button.click(); await panel.getByRole('link', { name: 'Inicio' }).click();
      await site.waitForURL('**/#destination');
      assert.equal(await panel.isVisible(), false);
      await site.close();
    });
  }
});
