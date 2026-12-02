import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import JSZip from 'jszip';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

const names = { outer: 'Tarjeta compartida', inner: 'Rótulo compartido', orphan: 'Ficha sin instancias', variant: 'Destacada' };
const site = randomUUID(), endpoint = '/api/sites/' + site;
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const inspector = page => page.getByRole('complementary', { name: 'Inspector de propiedades' });
const tree = (page, component = false) => page.getByRole('group', { name: component ? 'Estructura del componente' : 'Estructura de la página', exact: true });
const trail = page => page.getByRole('navigation', { name: 'Ruta del componente', exact: true });
const frame = page => page.locator('.canvas-live-frame iframe.gjs-frame:visible').first().contentFrame();
const marker = (scope, key) => scope.locator('[data-component-test="' + key + '"]');
const menu = (page, label) => page.getByRole('menuitem', { name: label, exact: true });
const board = page => page.locator('.canvas-board[data-component-canvas=true]');
const variants = page => page.getByRole('region', { name: 'Variantes', exact: true });
const variantName = scope => scope.getByRole('textbox', { name: 'Nombre de la variante', exact: true });
const timeout = 20000;

async function capture(page, folder, file) {
  if (!folder) return;
  await page.locator('.app-shell .toast').first().waitFor({ state: 'hidden' });
  await page.screenshot({ path: join(folder, file), animations: 'disabled' });
}

async function until(read, description) {
  const end = Date.now() + timeout;
  do {
    const result = await read();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 100));
  } while (Date.now() < end);
  assert.fail(description);
}

async function fixtures() {
  const owner = new Browser();
  await register(owner, 'component-ui-' + runId + '@example.test', randomBytes(24).toString('base64url'));
  const workspace = await owner.json('/api/workspaces', { method: 'POST', status: 201, data: { name: 'Estudio de componentes' } });
  await owner.request('/api/sites', { method: 'POST', status: 201, data: { workspaceId: workspace.id, id: site, name: 'Catálogo de componentes' } });
  const tag = (key, tagName, name, components) => ({
    tagName, name, attributes: { id: 'fixture-' + key, 'data-component-test': key }, classes: ['fixture-' + key], components,
  });
  const text = (key, name, content) => ({ ...tag(key, 'h2', name, [{ type: 'textnode', content }]), type: 'text' });
  const wrapper = { type: 'wrapper', formaPage: { id: 'home', name: 'Inicio', path: '/', seoTitle: '', description: '' }, components: [
    tag('outer', 'section', 'Tarjeta original', [
      text('title', 'Titular editorial', 'Arquitectura de estudio'),
      tag('inner', 'div', 'Franja original', [text('inner-title', 'Título interior', 'Oficina abierta')]),
    ]),
    tag('orphan', 'aside', 'Ficha original', [text('orphan-title', 'Título de ficha', 'Sólo en biblioteca')]),
    text('outside', 'Título de otra sección', 'Más trabajos'),
  ] };
  const resources = {
    settings: { name: 'Catálogo de componentes', hosting: 'static', domain: '' }, pages: ['home'],
    'page/home': { id: 'home', name: 'Inicio', frames: [{ id: 'publication-frame', component: wrapper }] },
    'design/site': {}, 'design/assets': [], 'design/symbols': [], collections: [],
    'design/styles': [
      { selectors: ['fixture-outer'], style: { padding: '16px', background: '#e4e8e5', color: '#1d3328' } },
      { selectors: ['fixture-title'], style: { 'padding-left': '6px', margin: '4px', 'font-size': '23px' } },
      { selectors: ['fixture-inner'], style: { padding: '12px', background: '#c5d5cc' } },
      { selectors: ['fixture-orphan'], style: { padding: '12px' } },
    ],
  };
  await owner.request(endpoint + '/sync', { method: 'POST', data: { id: randomUUID(), edits: Object.entries(resources).map(([key, value]) => edit(key, 0, value)) } });
  return owner;
}

async function documents(owner) {
  const rows = new Map(), query = new URLSearchParams({ since: '0' });
  for (;;) {
    const result = await owner.json(endpoint + '/sync?' + query);
    for (const row of result.rows) if (row.value !== null) rows.set(row.key, JSON.parse(row.value));
    if (!result.after) return rows;
    query.set('until', String(result.until)); query.set('after', result.after);
  }
}

async function point(page, element, action) {
  await element.scrollIntoViewIfNeeded();
  const box = await element.boundingBox();
  assert(box?.width && box.height, 'The user target must have rendered geometry.');
  const x = box.x + Math.min(box.width / 2, 25), y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  if (action === 'double') await page.mouse.dblclick(x, y);
  else if (action === 'right') await page.mouse.click(x, y, { button: 'right' });
  else if (action === 'click') await page.mouse.click(x, y);
}

async function createComponent(page, node, name) {
  await button(tree(page), node).click();
  await button(inspector(page), 'Crear componente').click();
  const modal = page.getByRole('dialog', { name: 'Crear componente compartido' });
  await modal.getByRole('textbox', { name: 'Nombre del componente' }).fill(name);
  await button(modal, 'Crear componente').click();
  await modal.waitFor({ state: 'hidden' });
  await button(tree(page), name).waitFor();
}

async function leavePageContext(page) {
  await button(trail(page), 'Volver a la página Inicio').click();
  await trail(page).waitFor({ state: 'hidden' });
  await board(page).waitFor({ state: 'hidden' });
  if (!(await tree(page).isVisible())) await button(page.getByRole('complementary', { name: 'Herramientas' }), 'Navegador').click();
  await tree(page).waitFor();
}

async function lockedSelectionAndNesting(page) {
  const pageTree = tree(page);
  await point(page,marker(frame(page),'outside'),'click');
  const outer = marker(frame(page), 'outer').first();
  await point(page, marker(frame(page), 'title').first(), 'hover');
  const hover = page.locator('.canvas-box-overlay[data-box=hover]');
  await until(async () => {
    const [box, outline] = await Promise.all([outer.boundingBox(), hover.boundingBox()]);
    return box && outline && Math.abs(box.width - outline.width) < 3 && Math.abs(box.height - outline.height) < 3;
  }, 'Hovering a locked child did not outline the component boundary.');
  await point(page, marker(frame(page), 'title').first(), 'click');
  const root = button(pageTree, names.outer).first();
  await until(() => root.getAttribute('aria-current').then(v => v === 'true'), 'Clicking the visual child did not select the whole page instance.');
  await hover.waitFor({state:'detached'});
  assert(await outer.evaluate(el => el.classList.contains('gjs-selected')));
  assert.equal(await button(pageTree, 'Titular editorial').count(), 0);
  assert.equal(await button(pageTree, names.inner).count(), 0);
  assert.equal(await frame(page).locator('[contenteditable="true"]').count(), 0);

  await point(page, marker(frame(page), 'title').first(), 'double');
  await button(tree(page, true), 'Titular editorial').waitFor();
  assert.equal(await button(tree(page, true), 'Título interior').count(), 0);
  await button(tree(page, true), names.inner).dblclick();
  await button(tree(page, true), 'Título interior').waitFor();
  await button(trail(page), 'Volver al componente ' + names.outer).click();
  await button(tree(page, true), 'Titular editorial').waitFor();
  await point(page, marker(frame(page), 'outside'), 'click');
  await tree(page).waitFor();

  await button(tree(page), names.outer).first().dblclick();
  await button(tree(page, true), 'Titular editorial').waitFor();
  await leavePageContext(page);
}

async function openDedicated(page) {
  await point(page, marker(frame(page), 'title').first(), 'right');
  await menu(page, 'Editar componente').click();
  await board(page).waitFor();
  assert.equal(await marker(frame(page), 'outside').count(), 0);
  assert.equal(await page.locator('.grapes-mount').count(), 1);
  await button(variants(page), 'Base').waitFor();
}

async function focusedName(scope, expected) {
  const input = variantName(scope);
  await input.waitFor();
  assert.deepEqual(await input.evaluate(el => [document.activeElement === el, el.value, el.selectionStart, el.selectionEnd]),
    [true, expected, 0, expected.length]);
  return input;
}

async function removeVariant(page, name) {
  await button(variants(page), 'Opciones de la variante ' + name).click();
  await menu(page, 'Eliminar variante').click();
  await button(page.getByRole('dialog', { name: 'Eliminar variante' }), 'Eliminar variante').click();
  await button(variants(page), name).waitFor({ state: 'detached' });
}

async function inlineNaming(page, owner, screenshots) {
  const canvas = board(page), sidebar = variants(page);
  await button(sidebar, 'Base').dblclick();
  assert.equal(await variantName(page).count(), 0);
  await button(canvas, 'Añadir variante en el lienzo').click();
  let input = await focusedName(canvas, 'Variante 1');
  assert.equal(await page.getByRole('dialog', { name: 'Crear variante' }).count(), 0);
  assert.equal(await button(sidebar, 'Variante 1').getAttribute('aria-pressed'), 'true');
  await until(async () => JSON.stringify((await documents(owner)).get('design/symbols')).includes('Variante 1'),
    'The provisional variant must be saved even while its name is still focused.');
  await capture(page, screenshots, 'nombre-de-variante.png');
  await input.press('Escape');
  await button(sidebar, 'Añadir variante').click();
  input = await focusedName(sidebar, 'Variante 2');
  await input.fill('Base'); await input.press('Enter');
  assert.equal(await input.getAttribute('aria-invalid'), 'true');
  await input.fill('Campaña'); await input.press('Tab');
  await button(sidebar, 'Campaña').waitFor();
  await button(sidebar, 'Campaña').dblclick();
  input = await focusedName(sidebar, 'Campaña');
  await input.fill('Descartar este cambio'); await input.press('Escape');
  assert.equal(await button(sidebar, 'Campaña').evaluate(el => document.activeElement === el), true);
  await button(sidebar, 'Opciones de la variante Campaña').click();
  await menu(page, 'Renombrar variante').click();
  input = await focusedName(sidebar, 'Campaña');
  await input.fill(''); await input.press('Enter');
  await button(sidebar, 'Campaña').waitFor();

  const inactive = canvas.locator('.canvas-variant-reference .component-frame-caption');
  await button(inactive, 'Variante 1').dblclick();
  input = await focusedName(inactive, 'Variante 1');
  await input.fill(names.variant); await input.press('Enter');
  await button(inactive, names.variant).click();
  await until(() => button(sidebar, names.variant).getAttribute('aria-pressed').then(v => v === 'true'),
    'Clicking a reference caption should still activate its frame.');
  const live = canvas.locator('.canvas-live-frame .component-frame-caption');
  await button(live, names.variant).dblclick();
  input = await focusedName(live, names.variant);
  await input.fill('Temporal'); await input.press('Enter');
  const toolbar = page.locator('button.component-active-variant');
  await toolbar.focus(); await toolbar.press('F2');
  input = await focusedName(page, 'Temporal');
  await input.fill(names.variant); await input.press('Enter');
  await removeVariant(page, 'Campaña');
  return button(sidebar, names.variant);
}

async function mobileControls(page, screenshots) {
  const rail = page.getByRole('complementary', { name: 'Herramientas' });
  const layers = button(rail, 'Navegador');
  await page.setViewportSize({ width: 320, height: 700 });
  if ((await layers.getAttribute('aria-expanded')) === 'true') await layers.click();
  await page.locator('.left-panel').waitFor({ state: 'hidden' });
  const controlsTrigger = button(page, 'Ajustes del lienzo del componente');
  const controls = page.getByRole('dialog', { name: 'Ajustes del lienzo', exact: true });
  for (const [orientation, label] of [['vertical','Vertical'], ['horizontal','Horizontal']]) {
    await controlsTrigger.click();
    await button(controls, label).click();
    const bounds = await controls.boundingBox();
    assert(bounds.x >= 0 && bounds.x + bounds.width <= 321, 'Canvas settings must fit a 320px viewport.');
    await button(controls, 'Cerrar ajustes del lienzo').click();
    await page.locator('.canvas-board[data-orientation="' + orientation + '"]').waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const zoom = page.getByRole('button', { name: /^Zoom del componente,/ });
    await zoom.click();
    await button(page.getByRole('dialog', { name: 'Zoom del componente' }), 'Ajustar a la vista').click();
    const reference = page.locator('.canvas-variant-activate');
    await reference.scrollIntoViewIfNeeded();
    const hit = await reference.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return rect.width >= 20 && rect.height >= 26 && el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    });
    assert(hit, 'The inactive variant must remain reachable on mobile.');
    await reference.click();
    await button(page, 'Añadir variante en el lienzo').click();
    const input = await focusedName(board(page), 'Variante 1');
    await input.press('Escape');
    await layers.click();
    await removeVariant(page, 'Variante 1');
    await layers.click();
    await capture(page, screenshots, 'variantes-movil-' + orientation + '.png');
  }
  await page.setViewportSize({ width: 1500, height: 890 });
  if ((await layers.getAttribute('aria-expanded')) !== 'true') await layers.click();
  await button(variants(page), 'Base').click();
}

async function configureVariant(page, owner, screenshots) {
  const choice = await inlineNaming(page, owner, screenshots);
  await choice.click();
  assert.equal(await choice.getAttribute('aria-pressed'), 'true');
  await button(tree(page, true), 'Titular editorial').click();
  const spacing = button(inspector(page),'Relleno izquierdo');
  await spacing.hover();
  const grip = await spacing.boundingBox(), x = grip.x + grip.width/2, y = grip.y + grip.height/2;
  await page.mouse.move(x,y); await page.mouse.down(); await page.mouse.move(x-28,y,{steps:4});
  await until(() => marker(frame(page),'title').evaluate(el => getComputedStyle(el).paddingLeft === '34px'), 'A new variant must preview its first spacing adjustment.');
  const base = page.locator('.canvas-variant-reference iframe').contentFrame();
  assert.equal(await marker(base,'title').evaluate(el => getComputedStyle(el).paddingLeft), '6px');
  await page.keyboard.press('Escape'); await page.mouse.up();
  await until(() => marker(frame(page),'title').evaluate(el => getComputedStyle(el).paddingLeft === '6px'), 'Cancelling a variant drag must restore its inherited style.');
  await spacing.dblclick();
  const pad = page.getByRole('dialog',{name:'Ajustar relleno izquierdo'}).getByRole('textbox', { name: 'Relleno izquierdo', exact: true });
  await pad.fill('34px'); await pad.press('Enter');
  await until(() => marker(frame(page), 'title').evaluate(el => getComputedStyle(el).paddingLeft === '34px'), 'The chosen variant did not style its own child.');

  await button(page, 'Activar variante Base').click();
  await until(() => marker(frame(page), 'title').evaluate(el => getComputedStyle(el).paddingLeft === '6px'), 'The variant changed the Base frame.');
  const reference = page.locator('.canvas-variant-reference iframe');
  assert.equal(await reference.count(), 1);
  assert(!(await reference.getAttribute('sandbox')).includes('allow-scripts'));
  await until(() => marker(reference.contentFrame(), 'title').evaluate(el => getComputedStyle(el).paddingLeft === '34px'),
    'The inert reference should render the scoped style of its own variant.');
  await until(async () => {
    const component = await marker(frame(page), 'outer').boundingBox(), area = await page.locator('.canvas-live-area').boundingBox();
    return component && area && Math.abs(component.height - area.height) <= 2;
  }, 'The editable frame should fit the rendered component height.');
  const geometry = async orientation => {
    await page.locator('.canvas-board[data-orientation="' + orientation + '"]').waitFor();
    const live = await page.locator('.canvas-variant-frame[data-active=true]').boundingBox();
    const peer = await page.locator('.canvas-variant-reference').boundingBox();
    assert(live && peer);
    if (orientation === 'vertical') {
      assert(peer.y >= live.y + live.height);
      const room = await board(page).boundingBox();
      assert(live.width > room.width / 2,'Short variants should fit to the available board width.');
    }
    else assert(peer.x >= live.x + live.width);
  };
  await geometry('vertical');
  await capture(page, screenshots, 'variantes-verticales.png');
  await button(page, 'Ajustes del lienzo del componente').click();
  const controls = page.getByRole('dialog', { name: 'Ajustes del lienzo', exact: true });
  await capture(page, screenshots, 'ajustes-del-componente.png');
  await button(controls, 'Horizontal').click();
  await button(controls, 'Cerrar ajustes del lienzo').click();
  await geometry('horizontal');
  await capture(page, screenshots, 'variantes-horizontales.png');

  const trigger = page.getByRole('button', { name: /^Zoom del componente,/ });
  await trigger.click();
  const zoom = page.getByRole('dialog', { name: 'Zoom del componente', exact: true });
  await capture(page, screenshots, 'zoom-del-componente.png');
  const percent = zoom.getByRole('spinbutton', { name: 'Porcentaje de zoom' });
  await percent.fill('83'); await percent.press('Enter');
  await button(page, 'Zoom del componente, 83%').waitFor();
  await trigger.click(); await button(zoom, 'Alejar').click();
  await button(page, 'Zoom del componente, 75%').waitFor();
  await trigger.click(); await button(zoom, 'Acercar').click();
  await button(page, 'Zoom del componente, 100%').waitFor();
  await trigger.click(); await button(zoom, 'Zoom al 200%').click();
  await button(page, 'Zoom del componente, 200%').waitFor();
  await page.keyboard.press('Shift+3');
  await until(async () => (await trigger.getAttribute('aria-label')) !== 'Zoom del componente, 200%', 'Fit shortcut did not change the component zoom.');
  await page.keyboard.press('Control+0'); await button(page, 'Zoom del componente, 100%').waitFor();
  await trigger.click(); await button(zoom, 'Ajustar a la vista').click();
  await mobileControls(page, screenshots);

  await point(page, marker(frame(page), 'inner-title'), 'double');
  await page.getByRole('region', { name: 'Lienzo del componente ' + names.inner, exact: true }).waitFor();
  await button(trail(page), 'Volver al componente ' + names.outer).click();
  await page.getByRole('region', { name: 'Lienzo del componente ' + names.outer, exact: true }).waitFor();
}

async function assertInstanceStyles(scope) {
  const titles = marker(scope, 'title');
  await until(async () => {
    const paddings = await titles.evaluateAll(items => items.map(el => getComputedStyle(el).paddingLeft));
    return JSON.stringify(paddings) === JSON.stringify(['34px', '6px']);
  }, 'Only the first page instance should inherit the selected variant style.');
}

async function orphanLibrary(page, owner) {
  await button(tree(page), names.orphan).click();
  await button(inspector(page), 'Eliminar elemento').click();
  await marker(frame(page), 'orphan').waitFor({ state: 'detached' });
  await button(page.getByRole('complementary', { name: 'Herramientas' }), 'Componentes').click();
  await button(page, 'Editar ' + names.orphan).click();
  await page.getByRole('region', { name: 'Lienzo del componente ' + names.orphan, exact: true }).waitFor();
  await marker(frame(page), 'orphan-title').waitFor();
  const rows = await until(async () => {
    const result = await documents(owner);
    return !JSON.stringify(result.get('page/home')).includes('Sólo en biblioteca') && result;
  }, 'Removing the sole instance was not synchronized.');
  assert.deepEqual(rows.get('pages'), ['home']);
  assert(JSON.stringify(rows.get('design/symbols')).includes('Sólo en biblioteca'));
}

async function archive(page, browser) {
  await button(page, 'Menú de Forma').click();
  const downloading = page.waitForEvent('download');
  await menu(page, 'Exportar ZIP').click();
  const item = await downloading, zip = await JSZip.loadAsync(await readFile(await item.path()));
  assert.deepEqual(Object.keys(zip.files).filter(name => name.endsWith('.html')), ['index.html']);
  const html = await zip.file('index.html').async('string'), css = await zip.file('assets/estilos.css').async('string');
  assert(!html.includes('Sólo en biblioteca'));
  for (const key of ['canvas-variant-frame', 'data-forma-editor-atomic', 'data-forma-component-preview-root', 'data-forma-style-preview-', 'spacing-feedback']) assert(!html.includes(key));
  assert(css.includes('34px'));
  const result = await browser.newContext({ viewport: { width: 1200, height: 700 }, serviceWorkers: 'block' });
  try {
    await result.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://component-export.example.test') return route.abort();
      const path = url.pathname === '/' ? 'index.html' : url.pathname.slice(1), file = zip.file(path);
      if (!file) return route.fulfill({ status: 404, body: '' });
      await route.fulfill({ contentType: path.endsWith('.css') ? 'text/css' : path.endsWith('.js') ? 'application/javascript' : 'text/html', body: await file.async('nodebuffer') });
    });
    const external = await result.newPage(); await external.goto('http://component-export.example.test/');
    await assertInstanceStyles(external);
  } finally { await result.close(); }
}

async function main() {
  await requireLocalSmoke();
  const owner = await fixtures();
  const browser = await chromium.launch({ headless: true, executablePath: process.env.FORMA_CHROME_PATH || undefined, args: ['--disable-dev-shm-usage'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1500, height: 890 }, acceptDownloads: true, locale: 'es-UY' });
    await context.addCookies([...owner.cookies].filter(([,value]) => value).map(([name,value]) => ({name,value,url:origin})));
    const screenshots = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(),'forma-components-')) : undefined;
    const page = await context.newPage(); const errors = [];
    page.setDefaultTimeout(timeout); page.on('pageerror', error => errors.push(error.message.slice(0,150)));
    await page.goto(origin + '/#/sitios/' + site + '/diseno');
    await marker(frame(page),'outer').waitFor();
    await button(page.getByRole('complementary', { name:'Herramientas' }), 'Navegador').click();
    await createComponent(page,'Ficha original',names.orphan);
    await createComponent(page,'Franja original',names.inner);
    await createComponent(page,'Tarjeta original',names.outer);
    await lockedSelectionAndNesting(page);
    console.log('Passed component creation, atomic canvas and Navigator selection, nested breadcrumbs and in-context exit.');

    await button(tree(page), 'Cuerpo').click();
    await button(page.getByRole('complementary', { name:'Herramientas' }), 'Componentes').click();
    await button(page.locator('.left-panel'), names.outer).click();
    await until(() => marker(frame(page),'outer').count().then(n=>n===2), 'The second library instance was not inserted.');
    await openDedicated(page); await configureVariant(page,owner,screenshots); await leavePageContext(page);
    await point(page, marker(frame(page),'title').first(), 'click');
    const instance = inspector(page).getByRole('combobox', {name:'Variante de la instancia'});
    await instance.selectOption({label:names.variant}); await assertInstanceStyles(frame(page));
    await until(async () => {
      const rows = await documents(owner);
      return JSON.stringify(rows.get('design/symbols')).includes(names.variant) && JSON.stringify(rows.get('design/styles')).includes('34px') && JSON.stringify(rows.get('page/home')).includes('formaVariant');
    },'Variant declaration, page instance selection and scoped CSS did not reach D1.');
    await page.reload(); await marker(frame(page),'title').first().waitFor(); await assertInstanceStyles(frame(page));
    await point(page,marker(frame(page),'title').first(),'click'); await instance.waitFor();
    assert.equal(await instance.locator('option:checked').innerText(), names.variant);
    if (!(await tree(page).isVisible())) await button(page.getByRole('complementary',{name:'Herramientas'}),'Navegador').click();
    await orphanLibrary(page,owner);
    await page.locator('.canvas-board[data-component-canvas=true][data-orientation=horizontal]').waitFor();
    await archive(page,browser);
    await leavePageContext(page);
    await point(page, marker(frame(page), 'title').first(), 'click');
    const panel = inspector(page);
    await button(panel, 'Estilos').click();
    const editMain = button(panel, 'Editar componente principal');
    const resize = panel.getByRole('separator', { name: 'Cambiar ancho del panel derecho' });
    for (const key of [null, 'Home', 'End']) {
      if (key) await resize.press(key);
      const size = await editMain.evaluate(el => {
        const label = el.ownerDocument.createRange();
        label.selectNodeContents(el);
        return { lines: label.getClientRects().length, width: el.offsetWidth, fits: el.scrollWidth <= el.clientWidth };
      });
      assert(size.lines === 1 && size.fits && size.width <= 273, 'Main component button layout: ' + JSON.stringify(size));
    }
    await editMain.click();
    await board(page).waitFor();
    assert.deepEqual((await documents(owner)).get('pages'), ['home']);
    assert.deepEqual(errors,[]);
    if (screenshots) console.log('Component screenshots: ' + screenshots);
    console.log('Passed canonical and zero-instance editing, variant-only styles, orientation and zoom, instance persistence and end-to-end ZIP verification.');
  } finally { await browser.close(); }
}
await main().catch(error => {
  console.error(String(error.stack || error).replace(/(#invitacion=|[?&]token=)[^\s"'&]+/gi, '$1[redacted]'));
  process.exitCode = 1;
});
