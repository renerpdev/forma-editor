import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import JSZip from 'jszip';
import { origin, readSiteSnapshotRows } from './cloud-client.mjs';

export const fashionExample = {
  name: 'Hilván',
  category: 'Tienda de moda',
  photos: 43,
  titles: {
    '/': 'Tu invierno, en capas',
    '/tienda/': 'Prendas y accesorios',
    '/productos/sobrecamisa-sierra/': 'Sobrecamisa Sierra',
    '/productos/jean-rio/': 'Jean recto Río',
    '/productos/remera-base/': 'Remera Base',
    '/productos/pantalon-trazo/': 'Pantalón Trazo',
    '/productos/jersey-nube/': 'Jersey Nube',
    '/productos/camisa-orilla/': 'Camisa Oxford Orilla',
    '/productos/gabardina-sur/': 'Gabardina Sur',
    '/productos/bolso-patio/': 'Bolso Patio',
    '/productos/bufanda-bruma/': 'Bufanda Bruma',
    '/la-marca/': 'Creemos en vestir con intención.',
    '/diario/': 'El cuaderno',
    '/historias/vestir-el-invierno/': 'Cómo vestir el invierno en crudo',
    '/historias/del-hilo-a-la-prenda/': 'Del hilo a la prenda',
    '/historias/el-arte-de-las-capas/': 'El arte de las capas',
    '/historias/cuidar-el-punto/': 'El cuidado del punto',
    '/historias/la-mesa-de-corte/': 'Una mañana en la mesa de corte',
    '/historias/una-vuelta-por-el-sur/': 'Una vuelta por el sur',
    '/locales/': 'Nuestros locales',
  },
};

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const bag = (scope) => scope.getByRole('dialog', { name: 'Tu bolsa', exact: true });
const rowKey = 'entry/hilvan-products/sobrecamisa-sierra';

async function openFeatured(frame) {
  await frame.locator('[data-shop-ready]').waitFor({ state: 'attached' });
  await button(frame, 'Buscar productos').press('Enter');
  const search = frame.getByRole('dialog', { name: 'Buscar en la tienda' });
  await search.getByRole('searchbox').fill('sobrecamisa');
  assert.equal(await search.locator('[data-shop-record]:visible').count(), 1);
  await search.getByRole('link', { name: 'Sobrecamisa Sierra', exact: true }).click();
  await frame.getByRole('heading', { level: 1, name: 'Sobrecamisa Sierra' }).waitFor();
  await frame.locator('[data-shop-ready]').waitFor({ state: 'attached' });
}

export async function verifyStorefrontSample(frame, select) {
  await openFeatured(frame);
  const detail = frame.locator('[data-shop-detail]');
  await button(detail, 'Agregar a la bolsa').press('Enter');
  assert.match(await detail.getByRole('status').innerText(), /Elegí un talle/);
  await button(detail.getByRole('group', { name: 'Color' }), 'Azul marino').press('Enter');
  await button(detail.getByRole('group', { name: 'Talle' }), 'M').press('Enter');
  await button(detail, 'Agregar a la bolsa').press('Enter');
  await bag(frame).waitFor();
  assert.match(await bag(frame).innerText(), /M · Azul marino/);
  await button(bag(frame), 'Cerrar tu bolsa').press('Enter');
  await select.selectOption('/locales/');
  await frame.getByRole('heading', { level: 1, name: 'Nuestros locales' }).waitFor();
  await frame.locator('[data-shop-ready]').waitFor({ state: 'attached' });
  await button(frame, 'Abrir bolsa').press('Enter');
  await bag(frame).waitFor();
  assert.equal(await bag(frame).locator('.hv-cart-row').count(), 1);
  await button(bag(frame), 'Quitar Sobrecamisa Sierra · M · Azul marino').press('Enter');
  await bag(frame).getByText('Tu bolsa está vacía.').waitFor();
  await button(bag(frame), 'Cerrar tu bolsa').press('Enter');
  await select.selectOption('/');
  await frame.getByRole('heading', { level: 1, name: fashionExample.titles['/'] }).waitFor();
}

// The copied site is disposable. Edit the record through the same CMS UI used by a merchant,
// then duplicate a product in the CMS and verify the exported visitor experience.
export async function verifyStorefrontCopy(page, owner, site) {
  assert.equal(Object.keys(site.docs).filter((k) => k.startsWith('entry/hilvan-products/')).length, 9);
  assert.equal(Object.keys(site.docs).filter((k) => k.startsWith('entry/hilvan-stories/')).length, 6);
  assert.equal(Object.keys(site.docs).filter((k) => k.startsWith('entry/hilvan-stores/')).length, 9);
  assert.equal(Object.keys(site.docs).filter((k) => k.startsWith('entry/hilvan-reviews/')).length, 4);
  const design = origin + '/#/sitios/' + site.id + '/diseno';
  await page.goto(origin + '/#/sitios/' + site.id + '/cms');
  await page.getByRole('navigation', { name: 'Lista de colecciones' }).getByRole('button', { name: /^Productos/ }).click();
  await button(page.getByRole('table', { name: 'Productos' }), 'Sobrecamisa Sierra').click();
  await page.getByRole('spinbutton', { name: 'Precio (UYU)', exact: true }).fill('2875');
  await page.getByRole('spinbutton', { name: 'Unidades disponibles', exact: true }).fill('2');
  await button(page, 'Guardar registro').click();
  let saved;
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    const rows = await readSiteSnapshotRows(owner, site.id);
    const row = rows.find((r) => r.key === rowKey && r.value);
    if (row) {
      const entry = JSON.parse(row.value);
      if (entry.values.price === '2875' && entry.values.stock === '2') {
        saved = entry;
        break;
      }
    }
    await pause(150);
  }
  assert(saved, 'CMS edits did not reach the copied site.');
  const slug = 'pieza-de-prueba';
  const table = page.getByRole('table', { name: 'Productos' });
  await button(table, 'Sobrecamisa Sierra').click();
  await button(page, 'Duplicar').click();
  await page.getByRole('region', { name: 'Nuevo registro', exact: true }).waitFor();
  await page.getByRole('textbox', { name: 'Nombre del producto', exact: true }).fill('Pieza de prueba');
  await page.getByRole('textbox', { name: 'Slug', exact: true }).fill(slug);
  await page.getByRole('textbox', { name: 'Categoría', exact: true }).fill('Pruebas');
  await page.getByRole('spinbutton', { name: 'Precio (UYU)', exact: true }).fill('1500.50');
  await page.getByRole('spinbutton', { name: 'Unidades disponibles', exact: true }).fill('1');
  await page.getByRole('textbox', { name: 'Colores separados por coma', exact: true }).fill('Crudo');
  await page.getByRole('textbox', { name: 'Talles separados por coma', exact: true }).fill('Único');
  // The same photo can be referenced by its original URL and by its synchronized site asset.
  await page.getByRole('textbox', { name: 'Foto principal', exact: true }).fill(origin + '/media/plantillas/hilvan-sobrecamisa.webp');
  await button(page, 'Guardar registro').click();
  await button(table, 'Pieza de prueba').waitFor();
  await page.goto(design);
  await page.reload();
  await page.frameLocator('iframe.gjs-frame:visible').first().getByRole('heading', { level: 1 }).waitFor();
  await button(page, 'Vista previa').click();
  const iframe = page.locator('iframe[title="Vista previa de la página"]'), frame = iframe.contentFrame();
  await openFeatured(frame);
  await button(frame.locator('[data-shop-sizes]'), 'M').click();
  await button(frame, 'Agregar a la bolsa').click();
  assert.match(await bag(frame).locator('[data-shop-subtotal]').innerText(), /2[.\s]875/);
  await button(bag(frame), 'Cerrar tu bolsa').click();
  await frame.locator('footer').getByRole('link', { name: 'Locales', exact: true }).click();
  await frame.getByRole('heading', { name: 'Nuestros locales', level: 1 }).waitFor();
  await frame.locator('[data-shop-ready]').waitFor({ state: 'attached' });
  await button(frame, 'Abrir bolsa').click();
  await bag(frame).waitFor();
  assert.equal(
    await bag(frame).locator('.hv-cart-row').count(),
    1,
    'The editor preview carries its own session across routes.',
  );
  assert(!(await iframe.getAttribute('sandbox')).includes('allow-same-origin'));
  await button(page, 'Salir de vista previa').click();
  const download = page.waitForEvent('download');
  await button(page, 'Menú de Forma').click();
  await page.getByRole('menuitem', { name: 'Exportar ZIP' }).click();
  const zip = await JSZip.loadAsync(await readFile(await (await download).path()));
  assert(zip.file('productos/' + slug + '/index.html'));
  assert.equal(Object.keys(zip.files).filter(name => name.endsWith('.webp')).length, fashionExample.photos,
    'A photo shared by the CMS and design must occupy one file in the ZIP.');
  assert(zip.file('assets/lucide-LICENSE.txt'));
  const client = await page.context().browser().newContext({
    viewport: { width: 390, height: 844 },
    locale: 'es-UY',
    reducedMotion: 'reduce',
  });
  const host = 'https://tienda.example.test', requests = [], errors = [];
  try {
    await client.route('**/*', async (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== host || route.request().method() !== 'GET') {
        requests.push(u.href);
        return route.abort();
      }
      const name = decodeURIComponent(u.pathname.slice(1)) + (u.pathname.endsWith('/') ? 'index.html' : '');
      const resource = zip.file(name);
      if (!resource) return route.fulfill({ status: 404, body: '' });
      const types = {
        '.html': 'text/html',
        '.css': 'text/css',
        '.js': 'text/javascript',
        '.webp': 'image/webp',
        '.woff2': 'font/woff2',
      };
      return route.fulfill({ contentType: types[extname(name)] || 'text/plain', body: await resource.async('nodebuffer') });
    });
    const shop = await client.newPage();
    shop.setDefaultTimeout(10000);
    shop.on('pageerror', (e) => errors.push(e.message));
    await shop.goto(host + '/tienda/index.html#coleccion=Pruebas');
    assert.equal(await shop.locator('[data-shop-listing] > :visible').count(), 1);
    await shop.locator('[data-shop-listing]').getByRole('link', { name: 'Pieza de prueba' }).click();
    await button(shop, 'Agregar a la bolsa').click();
    assert(await button(bag(shop), 'Sumar una unidad de Pieza de prueba').isDisabled());
    await button(bag(shop), 'Quitar Pieza de prueba · Único · Crudo').click();
    await shop.goto(host + '/productos/sobrecamisa-sierra/index.html');
    const firstPhoto = await shop.locator('[data-shop-main-photo]').getAttribute('src');
    await button(shop.locator('[data-shop-colors]'), 'Azul marino').click();
    assert.notEqual(await shop.locator('[data-shop-main-photo]').getAttribute('src'), firstPhoto);
    await button(shop.locator('[data-shop-sizes]'), 'M').click();
    await button(shop, 'Agregar a la bolsa').click();
    await button(bag(shop), 'Sumar una unidad de Sobrecamisa Sierra').click();
    assert(await button(bag(shop), 'Sumar una unidad de Sobrecamisa Sierra').isDisabled());
    await button(bag(shop), 'Restar una unidad de Sobrecamisa Sierra').click();
    await shop.keyboard.press('Escape');
    await button(shop.locator('[data-shop-colors]'), 'Oliva').click();
    await button(shop.locator('[data-shop-sizes]'), 'S').click();
    await button(shop, 'Agregar a la bolsa').click();
    assert.equal(await bag(shop).locator('.hv-cart-row').count(), 2);
    await shop.goto(host + '/locales/');
    await shop.reload();
    await button(shop, 'Abrir bolsa').click();
    assert.equal(await bag(shop).locator('.hv-cart-row').count(), 2);
    assert.match(await bag(shop).locator('[data-shop-subtotal]').innerText(), /5[.\s]750/);
    await button(bag(shop), 'Revisar pedido').click();
    await button(bag(shop), 'Confirmar pedido de prueba').click();
    await bag(shop).getByText(/Pedido de prueba completado/).waitFor();
    await shop.reload();
    await button(shop, 'Abrir bolsa').click();
    await bag(shop).getByText('Tu bolsa está vacía.').waitFor();
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
  } finally {
    await client.close();
  }
}
