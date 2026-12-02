import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { button, group, eventually, styles, expectStyles, setValue, chooseDisplay, capture, withExportedPage } from './layout-inspector.mjs';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

const radioItem = (menu, name) => menu.getByRole('menuitemradio', { name, exact: true });
const sample = (scope, id) => scope.locator('[data-flex-sample="' + id + '"]');
const directions = ['De izquierda a derecha', 'De derecha a izquierda', 'De arriba abajo', 'De abajo arriba'];
const horizontal = 'Alineación horizontal (X)', vertical = 'Alineación vertical (Y)';
const menuName = 'Dirección y salto de línea';
const positions = [
  ['Arriba a la izquierda', 'left', 'top'], ['Arriba al centro', 'center', 'top'], ['Arriba a la derecha', 'right', 'top'],
  ['Centro a la izquierda', 'left', 'center'], ['Centro', 'center', 'center'], ['Centro a la derecha', 'right', 'center'],
  ['Abajo a la izquierda', 'left', 'bottom'], ['Abajo al centro', 'center', 'bottom'], ['Abajo a la derecha', 'right', 'bottom'],
];

async function seed(owner, site) {
  await owner.request('/api/sites', { method: 'POST', status: 201,
    data: { id: site, name: 'Estudio de composición', workspaceId: owner.id } });
  function board(id, name) {
    return { tagName: 'section', name, classes: ['flex-sample'], attributes: { id, 'data-flex-sample': id },
      components: ['A', 'B', 'C'].map(content => ({ tagName: 'div', type: 'text', classes: ['flex-piece'],
        components: [{ type: 'textnode', content }] })) };
  }
  const homepage = { id: 'home', name: 'Inicio', frames: [{ component: { type: 'wrapper',
    formaPage: { id: 'home', name: 'Inicio', path: '/', seoTitle: '', description: '' },
    components: [board('primary', 'Composición principal'), board('peer', 'Segunda composición')] } }] };
  const resources = { settings: { name: 'Estudio de composición', domain: '', hosting: 'static' },
    pages: ['home'], 'page/home': homepage, collections: [],
    'design/site': { variableCollections: [{ id: 'base', name: 'Base', modes: [], variables: [
      { id: 'rhythm', name: 'Ritmo', type: 'size', group: '', value: '12px', overrides: {} },
    ] }] }, 'design/styles': [
      { selectors: ['flex-sample'], style: { display: 'block', width: '254px', height: '152px', padding: '12px', margin: '56px 24px 24px auto',
        'box-sizing': 'border-box', 'background-color': '#edf0e9', 'border-radius': '10px', gap: '8px',
        'justify-content': 'flex-start', 'align-items': 'flex-start' } },
      { selectors: ['flex-piece'], style: { display: 'grid', 'place-items': 'center', flex: '0 0 auto', 'min-width': '56px',
        'min-height': '26px', 'background-color': '#35584e', color: 'white', 'border-radius': '4px' } },
    ] };
  await owner.request('/api/sites/' + site + '/sync', { method: 'POST', data: {
    id: randomUUID(), edits: Object.entries(resources).map(([key, value]) => edit(key, 0, value)) } });
}

function textLines(label) {
  return label.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getClientRects().length;
  });
}

async function bounds(node) {
  return node.evaluate(el => {
    const box = el.getBoundingClientRect(), css = getComputedStyle(el);
    const inner = { left: box.left + parseFloat(css.paddingLeft), right: box.right - parseFloat(css.paddingRight),
      top: box.top + parseFloat(css.paddingTop), bottom: box.bottom - parseFloat(css.paddingBottom) };
    const children = [...el.children].map(child => {
      const { left, right, top, bottom } = child.getBoundingClientRect();
      return { left, right, top, bottom };
    });
    return { inner, children };
  });
}

async function expectPosition(node, x, y) {
  const { inner, children } = await bounds(node);
  assert.equal(children.length, 3);
  for (const [target, start, end] of [[x, 'left', 'right'], [y, 'top', 'bottom']]) {
    const before = Math.min(...children.map(box => box[start])) - inner[start];
    const after = inner[end] - Math.max(...children.map(box => box[end]));
    const offset = target === start ? before : target === end ? after : before - after;
    assert(Math.abs(offset) < 1, target + ' position in the rendered page: ' + JSON.stringify({ inner, children }));
  }
}

async function choose(page, trigger, menuLabel, value) {
  await trigger.click();
  const menu = page.getByRole('menu', { name: menuLabel, exact: true });
  const option = radioItem(menu, value);
  const description = await option.getAttribute('aria-label') ?? (await option.innerText()).trim();
  await option.click();
  await menu.waitFor({ state: 'hidden' });
  await eventually(() => trigger.getAttribute('aria-description'), description, 'Selected option on ' + menuLabel);
}

async function pickPoint(pad, label) {
  const point = button(pad, label);
  await point.click();
  await eventually(() => point.getAttribute('aria-pressed'), 'true', 'Single click on ' + label);
}

async function distributionGesture(page, inspector, main, axis, images, savedRule) {
  const row = axis === 'x';
  const primary = row ? horizontal : vertical, cross = row ? vertical : horizontal;
  const primaryTrigger = button(inspector, primary);
  const pad = group(inspector, 'Alineación visual');
  const corner = button(pad, row ? 'Abajo a la derecha' : 'Abajo a la izquierda');
  const { flexDirection } = await styles(main, ['flexDirection']);
  const reversed = flexDirection.endsWith('-reverse');
  await eventually(() => button(inspector, row ? 'Fila' : 'Columna').getAttribute('aria-pressed'), 'true', flexDirection);
  await choose(page, primaryTrigger, primary, row ? 'Izquierda' : 'Arriba');
  await choose(page, button(inspector, cross), cross, 'Centro');
  const before = await styles(main, ['justifyContent', 'alignItems']);
  assert.equal(before.alignItems, 'center');
  await expectPosition(main, row ? 'left' : 'center', row ? 'center' : 'top');
  const spread = { justifyContent: 'space-between', alignItems: 'center' };
  // A slow double click recognized by the browser must retain the same undo boundary.
  await corner.dblclick({ delay: row && reversed ? 550 : 55 });
  await expectStyles(main, spread);
  await eventually(() => primaryTrigger.getAttribute('aria-description'), 'Espacio entre', 'Double click on ' + axis);
  const { inner, children } = await bounds(main);
  const [start, end] = row ? ['left', 'right'] : ['top', 'bottom'];
  const [first, middle, last] = children.toSorted((a, b) => a[start] - b[start]);
  assert(Math.abs(first[start] - inner[start]) < 1 && Math.abs(last[end] - inner[end]) < 1);
  assert(Math.abs((middle[start] - first[end]) - (last[start] - middle[end])) < 1, 'The rendered gaps must be equal.');
  await expectPosition(main, 'center', 'center');
  if (row && reversed) {
    await eventually(async () => (await savedRule()).some(rule => rule.style?.['flex-direction'] === 'row-reverse' &&
      rule.style['justify-content'] === 'space-between' && rule.style['align-items'] === 'center'), true,
    'The double click must persist the distribution with the original cross alignment.');
    if (images) {
      const layout = inspector.locator('details').filter({ has: group(page, 'Alineación visual') });
      await layout.evaluate(section => section.scrollIntoView({ block: 'start' }));
      await page.mouse.move(1, 1);
      await capture(page, images, 'flex-space-between', layout, main);
    }
  }
  await button(page, 'Deshacer').click();
  await expectStyles(main, before);
  await button(page, 'Rehacer').click();
  await expectStyles(main, spread);
  await eventually(() => primaryTrigger.getAttribute('aria-description'), 'Espacio entre', 'Redo double click.');

  // The drawing ignores pointer events. Hit the first real bar at its physical coordinates.
  const bar = await pad.locator('.flex-alignment-sample i').first().boundingBox();
  await page.mouse.dblclick(bar.x + bar.width / 2, bar.y + bar.height / 2, { delay: 55 });
  const firstEdge = reversed ? end : start;
  await eventually(() => primaryTrigger.getAttribute('aria-description'), row ? (reversed ? 'Derecha' : 'Izquierda') :
    (reversed ? 'Abajo' : 'Arriba'), 'Double click directly on a distributed bar.');
  await expectStyles(main, { alignItems: 'center' });
  await expectPosition(main, row ? firstEdge : 'center', row ? 'center' : firstEdge);
  await choose(page, primaryTrigger, primary, 'Espacio entre');
  await button(pad, row ? 'Arriba a la izquierda' : 'Arriba a la derecha').dblclick({ delay: 55 });
  await expectStyles(main, before);
  await expectPosition(main, row ? 'left' : 'center', row ? 'center' : 'top');
  await button(page, 'Deshacer').click();
  await expectStyles(main, spread);
  const middlePoint = button(pad, 'Centro');
  assert.equal(await middlePoint.getAttribute('aria-keyshortcuts'), 'Shift+Enter');
  await middlePoint.press('Shift+Enter');
  await expectStyles(main, { justifyContent: 'center', alignItems: 'center' });
  await middlePoint.press('Shift+Enter');
  await expectStyles(main, spread);
  await pickPoint(pad, 'Arriba a la izquierda');
  await expectPosition(main, 'left', 'top');
}

async function directionAndAlignment(page, inspector, main, images, savedRule) {
  const more = button(inspector, 'Más opciones de dirección flex');
  const menu = page.getByRole('menu', { name: menuName, exact: true });
  const chooseDirection = name => choose(page, more, menuName, name);
  const axis = (label, value) => choose(page, button(inspector, label), label, value);
  const pad = group(inspector, 'Alineación visual');
  const wrap = button(inspector, 'Ajustar en varias líneas');
  await button(inspector, 'Columna').press('Enter');
  await expectStyles(main, { flexDirection: 'column', flexWrap: 'nowrap' });
  await distributionGesture(page, inspector, main, 'y', images, savedRule);
  await button(inspector, 'Fila').click();
  await expectStyles(main, { flexDirection: 'row' });
  await distributionGesture(page, inspector, main, 'x', images, savedRule);
  await button(inspector, 'Columna').click();
  await wrap.click();
  await expectStyles(main, { flexDirection: 'column', flexWrap: 'wrap' });
  await eventually(() => wrap.getAttribute('aria-pressed'), 'true', 'The quick wrap control must reflect the canvas.');
  await more.press('Enter');
  for (const name of directions) assert.equal(await group(menu, name).getByRole('menuitemradio').count(), 3, name);
  const reversed = radioItem(menu, 'De arriba abajo · Salto a la izquierda');
  await reversed.hover();
  const help = menu.locator('.flex-menu-help');
  await help.filter({ hasText: 'flex-wrap: wrap-reverse' }).waitFor();
  assert.match(await help.innerText(), /flex-direction:\s*column/);
  const row = radioItem(menu, 'De izquierda a derecha · Una línea');
  await row.focus();
  await help.filter({ hasText: 'flex-direction: row' }).waitFor();
  await page.keyboard.press('Escape');
  await more.and(page.locator(':focus')).waitFor();
  await expectStyles(main, { flexDirection: 'column', flexWrap: 'wrap' });
  await more.click();
  await inspector.locator('.element-heading strong').click();
  await menu.waitFor({ state: 'hidden' });
  await more.click();
  await main.click({ position: { x: 6, y: 6 } });
  await menu.waitFor({ state: 'hidden' });
  await expectStyles(main, { flexDirection: 'column', flexWrap: 'wrap' });

  await chooseDirection('De derecha a izquierda · Una línea');
  await expectStyles(main, { flexDirection: 'row-reverse', flexWrap: 'nowrap' });
  await button(page, 'Deshacer').click();
  await expectStyles(main, { flexDirection: 'column', flexWrap: 'wrap' });
  await button(page, 'Rehacer').click();
  await expectStyles(main, { flexDirection: 'row-reverse', flexWrap: 'nowrap' });
  await eventually(() => more.getAttribute('aria-description'), 'De derecha a izquierda · Una línea', 'Redone direction.');
  const xTrigger = button(inspector, horizontal);
  await xTrigger.press('Enter');
  const xMenu = page.getByRole('menu', { name: horizontal, exact: true });
  const choices = xMenu.getByRole('menuitemradio');
  await eventually(() => xTrigger.getAttribute('aria-expanded'), 'true', 'Horizontal menu has opened.');
  await xMenu.locator('[aria-checked=true]').and(page.locator(':focus')).waitFor();
  await choices.first().focus();
  await page.keyboard.press('ArrowDown');
  await choices.nth(1).and(page.locator(':focus')).waitFor();
  assert((await xMenu.locator('.flex-menu-help').innerText()).trim());
  await page.keyboard.press('Escape');
  await axis(horizontal, 'Izquierda');
  await axis(vertical, 'Arriba');
  await expectPosition(main, 'left', 'top');
  let items = (await bounds(main)).children;
  assert(items[0].left > items[1].left && items[1].left > items[2].left, 'Row-reverse must reverse the item order.');
  await distributionGesture(page, inspector, main, 'x', images, savedRule);
  await axis(horizontal, 'Espacio entre');
  await expectStyles(main, { justifyContent: 'space-between' });
  await expectPosition(main, 'center', 'top');
  await axis(vertical, 'Estirar');
  await expectStyles(main, { alignItems: 'stretch' });
  const stretched = await bounds(main);
  assert(Math.abs(stretched.children[0].bottom - stretched.inner.bottom) < 1);
  await axis(vertical, 'Línea base');
  await expectStyles(main, { alignItems: 'baseline' });

  await chooseDirection(/^De derecha a izquierda · .*arriba$/i);
  await expectStyles(main, { flexDirection: 'row-reverse', flexWrap: 'wrap-reverse' });
  await axis(horizontal, 'Derecha');
  await axis(vertical, 'Arriba');
  await expectPosition(main, 'right', 'top');
  await axis(vertical, 'Abajo');
  await expectPosition(main, 'right', 'bottom');
  await chooseDirection('De abajo arriba · Una línea');
  await axis(horizontal, 'Derecha');
  await axis(vertical, 'Arriba');
  await expectPosition(main, 'right', 'top');
  items = (await bounds(main)).children;
  assert(items[0].top > items[1].top && items[1].top > items[2].top, 'Column-reverse must reverse the item order.');
  await distributionGesture(page, inspector, main, 'y', images, savedRule);
  await axis(vertical, 'Espacio alrededor');
  await expectStyles(main, { justifyContent: 'space-around' });
  await more.click();
  await radioItem(menu, 'De arriba abajo · Salto a la izquierda').click();
  await button(pad, positions[0][0]).press('Enter');
  await expectStyles(main, { flexDirection: 'column', flexWrap: 'wrap-reverse' });
  await expectPosition(main, 'left', 'top');
  assert.equal(await pad.getByRole('button').count(), positions.length);
  for (const [label, x, y] of positions) {
    const point = button(pad, label);
    await point.press('Enter');
    await eventually(() => point.getAttribute('aria-pressed'), 'true', label);
    await expectPosition(main, x, y);
  }
  await pickPoint(pad, positions[0][0]);
  await expectPosition(main, 'left', 'top');
  await button(page, 'Deshacer').click();
  await expectPosition(main, 'right', 'bottom');
  await button(page, 'Rehacer').click();
  await expectPosition(main, 'left', 'top');
}

async function gaps(page, inspector, main) {
  const controls = group(inspector, 'Separación flex');
  const exact = controls.getByRole('textbox', { name: 'Separación exacta', exact: true });
  const slider = controls.getByRole('slider', { name: 'Separación con deslizador', exact: true });
  const expectGap = (rowGap, columnGap = rowGap) => expectStyles(main, { rowGap, columnGap });
  assert.equal(await textLines(controls.locator('.property-slider > label')), 1, 'The linked gap label must fit on one line.');
  await exact.hover();
  await button(controls, 'Vincular variable a separación').click();
  const variables = page.getByRole('dialog', { name: 'Variable para separación', exact: true });
  await variables.getByRole('button', { name: /Ritmo/ }).click();
  await expectGap('12px');
  await button(controls, 'Separación · Ritmo (12px)').click();
  await button(variables, 'Usar valor base sin vínculo').click();
  await expectGap('12px');
  await setValue(exact, '10');
  await expectGap('10px');
  await eventually(() => slider.inputValue(), '10', 'The slider must track the exact field.');
  await slider.press('ArrowRight');
  await expectGap('11px');
  await button(page, 'Deshacer').click();
  await expectGap('10px');
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  const trackY = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 3, trackY);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .75, trackY, { steps: 5 });
  const live = await styles(main, ['rowGap', 'columnGap']);
  assert(parseFloat(live.rowGap) > 11 && live.rowGap === live.columnGap, 'A linked drag must preview both gaps.');
  await page.mouse.up();
  await expectGap(live.rowGap);
  await button(page, 'Deshacer').click();
  await expectGap('10px');
  await setValue(exact, '40px');
  const wrapped = await bounds(main);
  assert(wrapped.children[2].left < wrapped.children[0].left, 'The next column must wrap physically to the left.');
  await button(controls, 'Separar filas y columnas').click();
  const row = controls.getByRole('textbox', { name: 'Separación entre filas', exact: true });
  const col = controls.getByRole('textbox', { name: 'Separación entre columnas', exact: true });
  await setValue(row, '1.5rem');
  await setValue(col, '6');
  await expectGap('24px', '6px');
  const relink = button(controls, 'Vincular filas y columnas usando la separación entre filas');
  await relink.click();
  await expectGap('24px');
  await button(page, 'Deshacer').click();
  await expectGap('24px', '6px');
  await setValue(row, '18px');
  await expectGap('18px', '6px');
}

async function narrowInspector(page, inspector, images) {
  const divider = inspector.getByRole('separator', { name: 'Cambiar ancho del panel derecho' });
  await divider.press('Home');
  assert.equal(await inspector.evaluate(el => el.offsetWidth), 240);
  const display = group(inspector, 'Display');
  await display.scrollIntoViewIfNeeded();
  const clipped = await display.getByRole('button').evaluateAll(buttons => buttons.filter(button => {
    const range = document.createRange();
    range.selectNodeContents(button);
    const text = range.getBoundingClientRect(), cell = button.getBoundingClientRect();
    const rightEdge = document.elementFromPoint(text.right - 1, (text.top + text.bottom) / 2);
    return text.left < cell.left - .5 || text.right > cell.right + .5 || !button.contains(rightEdge);
  }).map(button => button.textContent));
  assert.deepEqual(clipped, [], 'All display labels must fit in their own cells at 240px.');
  assert.equal(await textLines(inspector.locator('.flex-direction-row > span')), 1, 'The direction label must fit at 240px.');
  for (const axis of [horizontal, vertical]) {
    assert(await button(inspector, axis).locator('span').evaluate(el => el.scrollWidth <= el.clientWidth + 1),
      'The physical edge label must fit at 240px: ' + axis);
  }
  const canvas = page.locator('iframe.gjs-frame:visible').first();
  await page.getByRole('button', { name: /^Ajustes del lienzo, / }).click();
  const settings = page.getByRole('dialog', { name: 'Ajustes del lienzo' });
  await setValue(settings.getByLabel('Escala del lienzo', { exact: true }), '50');
  await page.keyboard.press('Escape');
  await eventually(() => canvas.evaluate(el => Math.round(el.getBoundingClientRect().width / el.offsetWidth * 100)),
    50, 'The canvas must render at the chosen zoom.');
  const layout = inspector.locator('details').filter({ has: button(page, 'Más opciones de dirección flex') });
  for (const [theme, label] of [['dark', 'Oscuro'], ['light', 'Claro']]) {
    await button(page, 'Menú de Forma').click();
    await page.getByRole('menuitem', { name: 'Tema', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Personalizar tema' });
    await group(dialog, 'Tema general').getByRole('radio', { name: label, exact: true }).check();
    await button(dialog, 'Cerrar diálogo').click();
    await page.locator('html[data-forma-theme="' + theme + '"]').waitFor();
    await layout.scrollIntoViewIfNeeded();
    assert(await layout.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Layout overflows the 240px inspector.');
    if (theme === 'light') await capture(page, images, 'flex-240', layout);
    const menuLabel = theme === 'dark' ? menuName : horizontal;
    const trigger = button(inspector, theme === 'dark' ? 'Más opciones de dirección flex' : horizontal);
    await trigger.press('Enter');
    const menu = page.getByRole('menu', { name: menuLabel, exact: true });
    const item = theme === 'dark' ? radioItem(menu, 'De arriba abajo · Salto a la izquierda') : radioItem(menu, 'Derecha');
    await item.focus();
    assert(await menu.evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.left >= 0 && box.top >= 0 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1 &&
        el.scrollWidth <= el.clientWidth + 1;
    }), theme + ' popup must fit the viewport.');
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    if (images) {
      for (let step = 0; step < 8; step++) await divider.press('ArrowLeft');
      await layout.scrollIntoViewIfNeeded();
      await layout.getByText('Dirección', { exact: true }).click();
      if (theme === 'dark') await capture(page, images, 'flex-inspector', layout);
      await trigger.press('Enter');
      await eventually(() => trigger.getAttribute('aria-expanded'), 'true', 'The expanded menu must settle before capture.');
      await item.focus();
      await item.and(page.locator(':focus')).waitFor();
      await capture(page, images, 'flex-' + theme, layout, menu);
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden' });
      await divider.press('Home');
    }
  }
}

async function exportedStyles(browser, editor, desktop, tablet, tabletPrimary) {
  await withExportedPage(browser, editor, async page => {
    const main = sample(page, 'primary'), peer = sample(page, 'peer');
    for (const width of [1200, 991, 992, 820]) {
      await page.setViewportSize({ width, height: 700 });
      await expectStyles(peer, width >= 992 ? desktop : tablet);
      await expectStyles(main, width >= 992 ? desktop : tabletPrimary);
      await expectPosition(peer, width >= 992 ? 'left' : 'right', 'top');
      await expectPosition(main, 'left', width >= 992 ? 'top' : 'bottom');
    }
  });
}

export async function runSmoke() {
  await requireLocalSmoke();
  const site = randomUUID(), owner = new Browser();
  await register(owner, 'flex-' + runId + '@example.test', randomBytes(24).toString('base64url'));
  await seed(owner, site);
  const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 960 }, deviceScaleFactor: 2,
      acceptDownloads: true, serviceWorkers: 'block' });
    await context.addCookies([...owner.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/#/sitios/' + site + '/diseno');
    const frame = page.frameLocator('iframe.gjs-frame:visible').first();
    const inspector = page.getByRole('complementary', { name: 'Inspector de propiedades' });
    const main = sample(frame, 'primary'), peer = sample(frame, 'peer');
    await main.click({ position: { x: 6, y: 6 } });
    await button(inspector, 'Estilos').click();
    const targets = group(inspector, 'Destino de los estilos');
    await button(targets, '.flex-sample').click();
    const display = group(inspector, 'Display');
    const direction = button(inspector, 'Más opciones de dirección flex');
    assert.equal(await direction.count(), 0);
    await button(display, 'Grid').click();
    await expectStyles(main, { display: 'grid' });
    await button(inspector, 'Editar cuadrícula').click();
    const gridSettings = page.getByRole('dialog', { name: 'Editar cuadrícula' });
    await setValue(gridSettings.getByRole('textbox', { name: 'Plantilla de columnas', exact: true }), 'repeat(2, 60px)');
    await expectStyles(main, { gridTemplateColumns: '60px 60px' });
    await button(gridSettings, 'Cerrar ajustes de cuadrícula').click();
    await group(inspector, 'Dirección de grid').waitFor();
    assert.equal(await direction.count(), 0);
    await chooseDisplay(inspector, 'Inline-flex');
    await direction.waitFor();
    await expectStyles(main, { display: 'inline-flex' });
    await button(display, 'Flex').click();
    await expectStyles(peer, { display: 'flex' });
    const images = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(), 'forma-flex-layout-')) : '';
    const savedRules = async () => {
      const { rows } = await owner.json('/api/sites/' + site + '/sync?since=0');
      return JSON.parse(rows.find(entry => entry.key === 'design/styles')?.value ?? '[]');
    };
    await directionAndAlignment(page, inspector, main, images, savedRules);
    await gaps(page, inspector, main);
    await narrowInspector(page, inspector, images);

    const pad = group(inspector, 'Alineación visual');
    const controls = group(inspector, 'Separación flex');
    const row = controls.getByRole('textbox', { name: 'Separación entre filas', exact: true });
    const col = controls.getByRole('textbox', { name: 'Separación entre columnas', exact: true });
    await choose(page, direction, menuName, 'De izquierda a derecha · Una línea');
    await pickPoint(pad, 'Arriba a la izquierda');
    const desktop = { display: 'flex', flexDirection: 'row', flexWrap: 'nowrap', rowGap: '18px', columnGap: '6px' };
    await expectStyles(peer, desktop);
    await button(page, 'Tableta').click();
    await choose(page, direction, menuName, 'De abajo arriba · Una línea');
    await pickPoint(pad, 'Arriba a la derecha');
    await setValue(row, '14px');
    await setValue(col, '30px');
    const tablet = { ...desktop, flexDirection: 'column-reverse', rowGap: '14px', columnGap: '30px' };
    await expectStyles(peer, tablet);
    await expectPosition(peer, 'right', 'top');
    const elementTarget = button(targets, 'Elemento');
    await elementTarget.click();
    await eventually(() => elementTarget.getAttribute('aria-pressed'), 'true', 'Switch to the empty element rule.');
    await eventually(() => button(inspector, horizontal).getAttribute('aria-description'), 'Derecha', 'Inherited physical X edge.');
    await eventually(() => button(inspector, vertical).getAttribute('aria-description'), 'Arriba', 'Inherited physical Y edge.');
    await pickPoint(pad, 'Abajo a la izquierda');
    await setValue(row, '21px');
    const tabletPrimary = { ...tablet, rowGap: '21px' };
    await expectStyles(main, tabletPrimary);
    await expectPosition(main, 'left', 'bottom');
    await expectStyles(peer, tablet);
    await eventually(async () => (await savedRules()).some(rule => Object.values(rule.style).includes('21px')),
      true, 'The element override must reach local D1 before reloading.');
    await page.reload();
    await main.waitFor();
    await button(page, 'Escritorio').click();
    await expectStyles(main, desktop);
    await expectStyles(peer, desktop);
    await button(page, 'Tableta').click();
    await expectStyles(main, tabletPrimary);
    await expectStyles(peer, tablet);
    await expectPosition(peer, 'right', 'top');
    await expectPosition(main, 'left', 'bottom');
    await exportedStyles(browser, page, desktop, tablet, tabletPrimary);
    assert.deepEqual(errors, []);
    console.log('Verified Flex controls, double-click distribution, physical alignment, gaps and undo in the canvas, saved project and responsive ZIP.');
    if (images) console.log('Local screenshots: ' + images);
  } finally { await browser.close(); }
}
