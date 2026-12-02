import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register } from './cloud-client.mjs';
import { checkInlineDisplays } from './display-layout-checks.mjs';
import { checkStyleLabels, longCollection, longProperty } from './style-label-checks.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const group = (scope, name) => scope.getByRole('group', { name, exact: true });
const field = (scope, name) => scope.getByLabel(name, { exact: true });
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true });
const legacyShared = { display: 'flex', 'flex-direction': 'row-reverse', 'justify-content': 'space-between', gap: '7px' };
const legacyImage = { 'grid-template-rows': '31px', 'letter-spacing': '3px' };
const flexItem = { order: '-1', 'align-self': 'center', 'flex-grow': '1', 'flex-shrink': '0', 'flex-basis': '96px' };
const gridItem = { 'grid-column-start': '2', 'grid-column-end': '4', 'grid-row-start': '2', 'grid-row-end': '3' };
const mediaStyle = { height: '42px', 'object-fit': 'cover', 'object-position': '23% 76%' };

async function seed(owner, site) {
  await owner.request('/api/sites', { method: 'POST', status: 201, data: { id: site, workspaceId: owner.id, name: 'Style capabilities' } });
  const element = (tagName, id, extra = {}) => ({ tagName, name: 'Sample ' + id, attributes: { id }, ...extra });
  const text = (tag, id) => element(tag, id, { type: tag === 'a' ? 'link' : 'text', components: [{ type: 'textnode', content: id }] });
  const picture = '/layouts/geometria.svg';
  const photo = element('img', 'photo', { type: 'image', src: picture, classes: ['shared'], attributes: { id: 'photo', src: picture, width: '80', height: '54', alt: 'Geometry' } });
  const components = [
    element('section', 'stage', { classes: ['stage'], components: [
      text('span', 'sibling'), element('div', 'wrapper', { classes: ['transparent-wrapper'], components: [photo] }),
    ] }),
    element('div', 'box', { classes: ['shared'], components: [text('span', 'first'), text('span', 'last')] }),
    text('h2', 'heading'), text('a', 'link'), text('button', 'action'), text('span', 'inline-text'), element('video', 'video'),
    element('select', 'dropdown', { components: [text('option', 'option')] }), element('input', 'field'), element('textarea', 'multiline'),
    element('div', 'map', { attributes: { id: 'map', 'data-widget': 'google-map', 'data-map-lat': '0', 'data-map-lng': '0' } }),
    element('div', 'custom', { type: 'forma-custom-element' }),
    element('section', 'typesetting', { components: [element('span', 'line-ref'), text('span', 'line-target')] }),
    element('div', 'line-card', { components: [text('span', 'card-label')] }),
  ];
  const resources = { settings: { name: 'Style capabilities', hosting: 'static', domain: '' }, pages: ['home'], collections: [],
    'page/home': { id: 'home', name: 'Inicio', frames: [{ component: { type: 'wrapper', components,
      formaPage: { id: 'home', name: 'Inicio', path: '/', seoTitle: '', description: '' } } }] },
    'design/site': { variableCollections: [{ id: 'base', name: longCollection, variables: [],
      modes: [{ id: 'alternate', name: 'Alternativo', condition: 'manual' }] }] },
    'design/styles': [
      { selectors: [{ name: 'line-ref', type: 2 }], style: { display: 'inline-block', width: '12px', height: '64px', 'vertical-align': 'top' } },
      { selectors: [{ name: 'line-target', type: 2 }], style: { display: 'inline flow', height: '18px' } },
      { selectors: ['shared'], style: { ...legacyShared, [longProperty]: '12px' } }, { selectors: [{ name: 'photo', type: 2 }], style: legacyImage },
      { selectors: ['transparent-wrapper'], style: { display: 'contents' } },
      { selectors: [{ name: 'inline-text', type: 2 }], style: { 'margin-top': '19px', 'margin-bottom': '23px' } },
      { selectors: ['stage'], style: { display: 'flex', width: '384px', height: '160px', 'align-items': 'flex-start' } },
      { selectors: ['stage'], atRuleType: 'media', mediaText: '(max-width: 991px)', style: {
        display: 'grid', 'grid-template-columns': 'repeat(3, 96px)', 'grid-template-rows': 'repeat(2, 80px)' } },
    ] };
  await owner.request('/api/sites/' + site + '/sync', { method: 'POST', data: {
    id: randomUUID(), edits: Object.entries(resources).map(([key, value]) => edit(key, 0, value)) } });
}

async function eventually(check) {
  const deadline = Date.now() + 10000;
  for (;;) {
    try { return await check(); }
    catch (error) {
      if (!(error instanceof assert.AssertionError) || Date.now() >= deadline) throw error;
      await delay(70);
    }
  }
}

async function css(node, expected) {
  await eventually(async () => {
    const actual = await node.evaluate((element, keys) => {
      const style = getComputedStyle(element);
      return Object.fromEntries(keys.map(key => [key, style.getPropertyValue(key)]));
    }, Object.keys(expected));
    assert.deepEqual(actual, expected, 'Computed CSS on ' + node);
  });
}

async function change(control, value) {
  await control.fill(value);
  await control.press('Enter');
}

async function checkDisplay(inspector, allowed, sample, grid = allowed) {
  const display = group(inspector, 'Display');
  for (const name of ['Flex', 'Grid']) assert.equal(await button(display, name).isEnabled(), name === 'Grid' ? grid : allowed, sample + ' / ' + name);
  const trigger = button(inspector, 'Más valores de display');
  await trigger.click();
  const menu = inspector.getByRole('menu', { name: 'Más valores de display' });
  for (const label of ['Inline-flex', 'Inline-grid']) {
    const option = menu.getByRole('menuitemradio', { name: label, exact: true });
    assert.equal(await option.isEnabled(), label === 'Inline-grid' ? grid : allowed, sample + ' / ' + label);
  }
  await menu.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  if (!allowed) {
    assert.equal(await group(inspector, 'Dirección flex').count(), 0, sample + ' has no inner flex controls');
  }
  if (!grid) assert.equal(await group(inspector, 'Dirección de grid').count(), 0, sample + ' has no inner grid controls');
}

async function checkExport(browser, editor) {
  await button(editor, 'Menú de Forma').click();
  const downloaded = editor.waitForEvent('download');
  await editor.getByRole('menuitem', { name: 'Exportar ZIP', exact: true }).click();
  const zip = await JSZip.loadAsync(await readFile(await (await downloaded).path()));
  const output = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1200, height: 800 } });
  try {
    await output.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://127.0.0.1') return route.abort();
      const path = url.pathname.slice(1) || 'index.html', file = zip.file(path);
      if (!file) return route.fulfill({ status: 404, body: '' });
      const mime = { css: 'text/css', js: 'text/javascript', html: 'text/html', svg: 'image/svg+xml' };
      await route.fulfill({ body: await file.async('nodebuffer'), contentType: mime[path.split('.').pop()] });
    });
    const page = await output.newPage();
    await page.goto('http://127.0.0.1');
    const photo = page.locator('#photo');
    await css(page.locator('#box'), legacyShared);
    await css(page.locator('#line-target'), { display: 'inline-block', 'vertical-align': 'bottom' });
    await css(page.locator('#line-card'), { display: 'inline-grid' });
    await css(photo, { ...legacyImage, ...flexItem, ...mediaStyle });
    const imageBox = await photo.boundingBox(), sibling = await page.locator('#sibling').boundingBox();
    assert(imageBox.x < sibling.x && imageBox.y > sibling.y, 'Order and align-self position the image in the flex container');
    await page.setViewportSize({ width: 820, height: 800 });
    await css(page.locator('#line-target'), { display: 'inline-block', 'vertical-align': 'top' });
    await css(page.locator('#line-card'), { display: 'none' });
    await css(page.locator('#stage'), { display: 'grid' });
    await css(photo, gridItem);
  } finally { await output.close(); }
}

export async function runSmoke() {
  const owner = new Browser(), site = randomUUID();
  await register(owner, 'style-support-' + site + '@example.test', randomBytes(24).toString('base64url'));
  await seed(owner, site);
  const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: 'block' });
    await context.addCookies([...owner.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(8500);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/#/sitios/' + site + '/diseno');
    const inspector = page.getByRole('complementary', { name: 'Inspector de propiedades' });
    const frame = page.frameLocator('iframe.gjs-frame:visible').first();
    const tree = group(page, 'Estructura de la página');
    const photo = frame.locator('#photo'), peer = frame.locator('#box');
    const captures = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(), 'forma-style-capabilities-')) : '';
    async function captureLayout(filename) {
      if (captures) await inspector.locator('.layout-section').screenshot({ path: join(captures, filename), animations: 'disabled' });
    }
    const select = async id => {
      if (!await tree.isVisible()) await button(page, 'Navegador').click();
      await button(tree, 'Sample ' + id).click();
      await inspector.locator('.element-heading').getByText('Sample ' + id, { exact: true }).waitFor();
    };
    const itemPanel = name => inspector.getByText(name, { exact: true });
    async function editMedia() {
      const fit = combo(inspector, 'Ajuste');
      if (!await fit.isVisible()) await inspector.getByText('Más opciones de tamaño', { exact: true }).click();
      await fit.selectOption('cover');
      await change(field(inspector, 'Encuadre'), mediaStyle['object-position']);
      await change(field(inspector, 'Alto'), mediaStyle.height);
    }

    await select('photo');
    await button(inspector, 'Estilos').click();
    await checkStyleLabels(page, inspector, select, captures);
    const target = group(inspector, 'Destino de los estilos');
    await button(target, '.shared').click();
    await checkDisplay(inspector, false, 'image with the shared flex rule');
    await captureLayout('image-display.png');
    assert.equal(await field(inspector, 'Fuente').count(), 0);
    const customProperties = inspector.getByText('Propiedades personalizadas', { exact: true });
    await customProperties.click();
    for (const [property, value] of [['display', 'inline-grid'], ['gap', '48px']]) {
      await field(inspector, 'Propiedad CSS').fill(property);
      await field(inspector, 'Valor CSS').fill(value);
      assert(await button(inspector, 'Añadir propiedad').isDisabled(), property);
      await inspector.locator('.custom-rule').getByRole('status').waitFor();
      await field(inspector, 'Valor CSS').press('Enter');
    }
    await css(peer, legacyShared);
    await customProperties.click();
    await button(target, 'Elemento').click();
    await editMedia();
    await itemPanel('Elemento flex').waitFor();
    if (!await field(inspector, 'Orden').isVisible()) await itemPanel('Elemento flex').click();
    await combo(inspector, 'Alineación propia').selectOption('center');
    for (const [label, value] of [['Orden', '-1'], ['Crecimiento', '1'], ['Contracción', '0'], ['Base flexible', '96px']]) {
      await change(field(inspector, label), value);
    }
    await css(photo, { ...legacyImage, ...mediaStyle, ...flexItem });
    await css(peer, legacyShared);
    await button(page, 'Tableta').click();
    await css(frame.locator('#stage'), { display: 'grid' });
    await itemPanel('Elemento de grid').waitFor();
    assert.equal(await itemPanel('Elemento flex').count(), 0);
    if (!await field(inspector, 'Columna de grid').isVisible()) await itemPanel('Elemento de grid').click();
    await change(field(inspector, 'Columna de grid'), '2 / 4');
    await change(field(inspector, 'Fila de grid'), '2 / 3');
    await css(photo, gridItem);
    await button(page, 'Escritorio').click();
    await itemPanel('Elemento flex').waitFor();
    await css(photo, { 'grid-column-start': 'auto' });

    await select('box');
    await checkDisplay(inspector, true, 'div with the same class');
    await group(inspector, 'Dirección flex').waitFor();
    await captureLayout('container-flex.png');
    await button(target, '.shared').click();
    await button(group(inspector, 'Display'), 'Grid').click();
    await group(inspector, 'Dirección de grid').waitFor();
    await css(peer, { display: 'grid' });
    await css(photo, { display: 'grid' });
    await select('photo');
    await checkDisplay(inspector, false, 'image after editing the div');
    await select('box');
    await button(target, '.shared').click();
    await button(group(inspector, 'Display'), 'Flex').click();
    for (const id of ['heading', 'link', 'action', 'custom']) {
      await select(id);
      await checkDisplay(inspector, true, id, !['heading', 'link'].includes(id));
    }
    await select('inline-text');
    await checkDisplay(inspector, true, 'inline text', false);
    const inlineWidth = field(inspector, 'Ancho');
    assert(await inlineWidth.isDisabled());
    assert(await inlineWidth.getAttribute('aria-description'));
    assert(await button(inspector, 'Vincular variable a ancho').isDisabled());
    for (const side of ['superior', 'inferior', 'izquierdo', 'derecho']) {
      assert.equal(await button(inspector, 'Margen ' + side).isEnabled(), ['izquierdo', 'derecho'].includes(side));
      assert(await button(inspector, 'Relleno ' + side).isEnabled());
    }
    await button(inspector, 'Margen derecho').press('Shift+ArrowRight');
    await css(frame.locator('#inline-text'), { 'margin-top': '19px', 'margin-bottom': '23px', 'margin-left': '1px', 'margin-right': '1px' });
    for (const id of ['dropdown', 'multiline', 'field', 'map', 'video']) {
      await select(id);
      await checkDisplay(inspector, false, id);
      assert.equal(await field(inspector, 'Fuente').count(), ['dropdown', 'multiline', 'field'].includes(id) ? 1 : 0, id);
      if (['multiline', 'field', 'dropdown'].includes(id)) {
        await inspector.getByText('Más opciones de texto', { exact: true }).click();
        assert.equal(await combo(inspector, 'Corte').isEnabled(), id !== 'field', id);
      } else assert.equal(await inspector.getByText('Corte', { exact: true }).count(), 0, id);
    }
    await editMedia();
    await css(frame.locator('#video'), mediaStyle);
    await select('field');
    await button(inspector, 'Ajustes').click();
    await combo(inspector, 'Tipo de campo').selectOption('checkbox');
    await button(inspector, 'Estilos').click();
    await checkDisplay(inspector, false, 'checkbox');
    assert.equal(await field(inspector, 'Fuente').count(), 0);
    await select('custom');
    await button(inspector, 'Ajustes').click();
    await change(field(inspector, 'Etiqueta HTML'), 'img');
    await frame.locator('img#custom').waitFor({ state: 'attached' });
    await button(inspector, 'Estilos').click();
    await checkDisplay(inspector, false, 'custom image');
    assert.equal(await inspector.getByText('Ajuste', { exact: true }).count(), 1);

    await checkInlineDisplays(page, inspector, frame, select, captures);
    await eventually(async () => {
      const { rows } = await owner.json('/api/sites/' + site + '/sync?since=0');
      const rules = JSON.parse(rows.find(row => row.key === 'design/styles').value);
      assert(rules.some(rule => rule.style['grid-column'] === '2 / 4' && rule.style['grid-row'] === '2 / 3'));
      assert(rules.some(rule => Object.entries({ ...legacyImage, ...flexItem, ...mediaStyle }).every(([key, value]) => rule.style[key] === value)));
      assert(rules.some(rule => Object.entries(legacyShared).every(([key, value]) => rule.style[key] === value)));
      assert(rules.some(rule => rule.style.display === 'inline-block' && rule.style['vertical-align'] === 'bottom'));
      assert(rules.some(rule => rule.mediaText && rule.style.display === 'none'));
    });
    await page.reload();
    await css(photo, { ...legacyImage, ...mediaStyle, ...flexItem });
    await css(peer, legacyShared);
    await css(frame.locator('#line-target'), { display: 'inline-block', 'vertical-align': 'bottom' });
    await checkExport(browser, page);
    assert.deepEqual(errors, []);
    console.log('Verified display modes, physical inline alignment, media edits and responsive flex/grid items in Chromium, D1 and the exported ZIP.');
    if (captures) console.log('Local screenshots: ' + captures);
  } finally { await browser.close(); }
}
