import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Browser, edit, origin, register, requireLocalSmoke } from './cloud-client.mjs';
import { launchPublishedBrowser } from './published-app-checks.mjs';
import { button, group, eventually, expectStyles, setValue, capture, withExportedPage } from './layout-inspector.mjs';

const spin = (scope, name) => scope.getByRole('spinbutton', { name, exact: true });
const input = (scope, name) => scope.getByRole('textbox', { name, exact: true });
const responsive = 'repeat(auto-fit, minmax(60px, 1fr))';
const desktop = { display: 'grid', gridTemplateColumns: '64px 96px', gridTemplateRows: '48px 52px', gridAutoFlow: 'dense',
  justifyItems: 'stretch', alignItems: 'center', justifyContent: 'center', alignContent: 'stretch', rowGap: '13px', columnGap: '7px' };
const textNode = (tagName, id) => ({ tagName, type: 'text', name: id, attributes: { id }, components: [{ type: 'textnode', content: id }] });

async function seed(owner, site) {
  await owner.request('/api/sites', { method: 'POST', status: 201, data: { id: site, workspaceId: owner.id, name: 'Grid editorial' } });
  const components = [{ tagName: 'section', name: 'Tarjetas', classes: ['board'], attributes: { id: 'board' },
    components: [textNode('h2', 'Titular'), textNode('p', 'Artículo'), textNode('span', 'Categoría')] },
    { tagName: 'div', name: 'Grilla fluida', classes: ['fluid'], components: [textNode('p', 'Fluido')] },
    { ...textNode('p', 'Texto guardado'), classes: ['old-grid'], attributes: { id: 'legacy' } }];
  const resources = { settings: { name: 'Grid editorial', domain: '', hosting: 'static' }, pages: ['home'], collections: [],
    'page/home': { id: 'home', name: 'Inicio', frames: [{ component: { type: 'wrapper', components,
      formaPage: { id: 'home', name: 'Inicio', path: '/', seoTitle: '', description: '' } } }] },
    'design/styles': [
      { selectors: ['board'], style: { display: 'block', width: '330px', height: '200px', margin: '36px', padding: '6px' } },
      { selectors: ['fluid'], style: { display: 'grid', '--tracks': '60px 2fr', 'grid-template-columns': 'var(--tracks)' } },
      { selectors: ['old-grid'], style: { display: 'inline-grid', 'grid-template-columns': '42px' } },
    ] };
  await owner.request('/api/sites/' + site + '/sync', { method: 'POST', data: {
    id: randomUUID(), edits: Object.entries(resources).map(([key, value]) => edit(key, 0, value)) } });
}

export async function runSmoke() {
  await requireLocalSmoke();
  const site = randomUUID(), owner = new Browser();
  await register(owner, 'grid-' + site + '@example.test', randomBytes(24).toString('base64url'));
  await seed(owner, site);
  const browser = await launchPublishedBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 1380, height: 940 }, deviceScaleFactor: 1, acceptDownloads: true, serviceWorkers: 'block' });
    await context.addCookies([...owner.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(8500);
    await page.goto(origin + '/#/sitios/' + site + '/diseno');
    const inspector = page.getByRole('complementary', { name: 'Inspector de propiedades' });
    const frame = page.frameLocator('iframe.gjs-frame:visible').first(), board = frame.locator('#board');
    const tree = group(page, 'Estructura de la página'), targets = group(inspector, 'Destino de los estilos');
    async function select(name) {
      if (!await tree.isVisible()) await button(page, 'Navegador').click();
      await button(tree, name).click();
      await inspector.locator('.element-heading').getByText(name, { exact: true }).waitFor();
    }
    await select('Tarjetas');
    await button(inspector, 'Estilos').click();
    await button(targets, '.board').click();
    await button(group(inspector, 'Display'), 'Grid').click();
    const columns = spin(inspector, 'Número de columnas'), rows = spin(inspector, 'Número de filas');
    await eventually(() => columns.inputValue(), '2', 'New explicit columns');
    await eventually(() => rows.inputValue(), '2', 'New explicit rows');
    await expectStyles(board, { display: 'grid', rowGap: '16px', columnGap: '16px' });
    await button(inspector, 'Añadir columna').click();
    await eventually(() => columns.inputValue(), '3', 'Column increment');
    await rows.press('ArrowUp');
    await eventually(() => rows.inputValue(), '3', 'Row increment');
    await setValue(rows, '2');
    await button(inspector, 'Quitar columna').click();
    await eventually(() => columns.inputValue(), '2', 'Column decrement');
    const settings = page.getByRole('dialog', { name: 'Editar cuadrícula' });
    await button(inspector, 'Editar cuadrícula').click();
    await setValue(input(settings, 'Plantilla de columnas'), '64px minmax(0, 1fr)');
    await spin(settings, 'Elegir columna').fill('2');
    await setValue(input(settings, 'Ancho de columna'), '96px');
    await setValue(input(settings, 'Plantilla de filas'), '48px 52px');
    await button(settings, 'Cerrar ajustes de cuadrícula').click();
    await expectStyles(board, { gridTemplateColumns: desktop.gridTemplateColumns, gridTemplateRows: desktop.gridTemplateRows });

    const flow = group(inspector, 'Dirección de grid');
    await button(flow, 'Por columnas').click();
    await button(inspector, 'Rellenar huecos').click();
    await expectStyles(board, { gridAutoFlow: 'column dense' });
    await button(flow, 'Por filas').click();
    const pad = group(inspector, 'Alineación visual');
    await button(pad, 'Centro').click();
    await expectStyles(board, { justifyItems: 'center', alignItems: 'center' });
    await button(pad, 'Abajo a la derecha').dblclick();
    await expectStyles(board, { justifyItems: 'stretch', alignItems: 'center' });
    await button(page, 'Deshacer').click();
    await expectStyles(board, { justifyItems: 'center', alignItems: 'center' });
    await button(page, 'Rehacer').click();
    await button(pad, 'Centro').click({ modifiers: ['Alt'] });
    await expectStyles(board, { justifyItems: 'stretch', alignItems: 'stretch' });
    const vertical = 'Alineación vertical (Y)';
    await button(inspector, vertical).click();
    await page.getByRole('menu', { name: vertical }).getByRole('menuitemradio', { name: 'Centro', exact: true }).click();
    await inspector.getByText('Más opciones de alineación', { exact: true }).click();
    await button(group(inspector, 'Distribución de columnas'), 'Centrar').click();
    await button(group(inspector, 'Distribución de filas'), 'Estirar').click();
    await expectStyles(board, { justifyContent: 'center', alignContent: 'stretch', alignItems: 'center' });
    const images = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(), 'forma-grid-layout-')) : '';
    await inspector.getByRole('separator', { name: 'Cambiar ancho del panel derecho' }).press('Home');
    const layout = inspector.locator('.layout-section');
    await layout.scrollIntoViewIfNeeded();
    assert.equal(await inspector.evaluate(el => el.offsetWidth), 240);
    assert(await layout.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Grid controls fit the narrow inspector');
    for (const label of await layout.locator('.grid-track-alignment .control-row > span').all()) {
      const metrics = await label.evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return { name: el.textContent, lines: new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size,
          available: el.clientWidth, required: el.scrollWidth };
      });
      assert.equal(metrics.lines, 1, metrics.name + ' must stay on one line.');
      assert(metrics.required <= metrics.available + 1, 'Short grid labels should fit: ' + JSON.stringify(metrics));
    }
    await button(inspector, 'Rellenar huecos').click();
    await page.mouse.move(1, 1);
    await capture(page, images, 'grid-panel', layout);
    await button(page, 'Menú de Forma').click();
    await page.getByRole('menuitem', { name: 'Tema', exact: true }).click();
    const theme = page.getByRole('dialog', { name: 'Personalizar tema' });
    await group(theme, 'Tema general').getByRole('radio', { name: 'Claro', exact: true }).check();
    await button(theme, 'Cerrar diálogo').click();
    await page.locator('html[data-forma-theme="light"]').waitFor();
    await button(inspector, 'Editar cuadrícula').click();
    assert(await settings.evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
    }), 'The track editor fits the viewport in the light theme.');
    const contrast = await settings.locator('.is-set > .field-label').first().evaluate(label => {
      const luminance = color => {
        const channels = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => value / 255)
          .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
        return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
      };
      const fg = luminance(getComputedStyle(label).color);
      const bg = luminance(getComputedStyle(label.closest('[popover]')).backgroundColor);
      return (Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05);
    });
    assert(contrast >= 4.5, 'Authored track labels remain readable in the light theme: ' + contrast);
    await capture(page, images, 'grid-tracks-light', layout, settings);
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'hidden' });
    await button(inspector, 'Rellenar huecos').click();
    const gaps = group(inspector, 'Separación grid');
    await button(gaps, 'Separar filas y columnas').click();
    await setValue(input(gaps, 'Separación entre filas'), '13px');
    await setValue(input(gaps, 'Separación entre columnas'), '7px');
    await expectStyles(board, desktop);
    await select('Titular');
    assert(await button(group(inspector, 'Display'), 'Grid').isDisabled());
    assert(await button(group(inspector, 'Display'), 'Flex').isEnabled());
    await group(inspector, 'Elemento de grid').getByText('Elemento de grid', { exact: true }).click();
    await setValue(input(inspector, 'Columna de grid'), '2');
    await expectStyles(frame.locator('#Titular'), { gridColumnStart: '2' });
    await select('Texto guardado');
    await expectStyles(frame.locator('#legacy'), { display: 'inline-grid', gridTemplateColumns: '42px' });
    assert(await button(group(inspector, 'Display'), 'Grid').isDisabled());
    assert.equal(await flow.count(), 0);
    await inspector.getByText('Propiedades personalizadas', { exact: true }).click();
    await input(inspector, 'Propiedad CSS').fill('grid-template-columns');
    await input(inspector, 'Valor CSS').fill('72px');
    assert(await button(inspector, 'Añadir propiedad').isDisabled());
    await inspector.locator('.custom-rule').getByRole('status').waitFor();
    await input(inspector, 'Valor CSS').press('Enter');
    await expectStyles(frame.locator('#legacy'), { gridTemplateColumns: '42px' });
    await select('Grilla fluida');
    await button(targets, 'Elemento').click();
    assert(await columns.isDisabled(), 'Inherited variable template must be edited explicitly');
    await select('Tarjetas');
    await button(targets, '.board').click();
    await button(page, 'Tableta').click();
    await button(inspector, 'Editar cuadrícula').click();
    await setValue(input(settings, 'Plantilla de columnas'), responsive);
    await button(settings, 'Cerrar ajustes de cuadrícula').click();
    assert(await columns.isDisabled(), 'Auto-fit must not be flattened into measured pixels');
    await setValue(input(gaps, 'Separación entre columnas'), '11px');
    const rules = async () => (await owner.json('/api/sites/' + site + '/sync?since=0')).rows.find(row => row.key === 'design/styles')?.value ?? '';
    await eventually(async () => (await rules()).includes(responsive) && (await rules()).includes('11px'), true, 'Grid settings saved to D1');
    await page.reload();
    await button(page, 'Escritorio').click();
    await expectStyles(board, desktop);
    await withExportedPage(browser, page, async exported => {
      await exported.setViewportSize({ width: 1200, height: 700 });
      await expectStyles(exported.locator('#board'), desktop);
      await expectStyles(exported.locator('#Titular'), { gridColumnStart: '2' });
      await expectStyles(exported.locator('#legacy'), { display: 'inline-grid', gridTemplateColumns: '42px' });
      await exported.setViewportSize({ width: 820, height: 700 });
      await expectStyles(exported.locator('#board'), { columnGap: '11px', rowGap: '13px' });
      assert.match(await exported.locator('#board').evaluate(el => String(el.computedStyleMap().get('grid-template-columns'))), /repeat\(auto-fit/);
    });
    assert.deepEqual(errors, []);
    console.log('Verified Grid track editing, direction, alignment gestures, gaps, responsive export and text item controls.');
    if (images) console.log('Local screenshots: ' + images);
  } finally { await browser.close(); }
}
