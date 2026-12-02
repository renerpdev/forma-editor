import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

await requireLocalSmoke();
const owner = new Browser(), viewer = new Browser();
const email = 'backup-viewer-' + runId + '@example.test';
await register(owner, 'backup-owner-' + runId + '@example.test', randomBytes(24).toString('base64url'));
await register(viewer, email, randomBytes(24).toString('base64url'));
const site = randomUUID(), siteName = 'Estudio de respaldos', endpoint = '/api/sites/' + site;
const history = endpoint + '/backups';
await owner.request('/api/sites', { method: 'POST', status: 201, data: { id: site, workspaceId: owner.id, name: siteName } });

const text = (tagName, content, attributes = {}) => ({
  tagName, type: tagName === 'a' ? 'link' : 'text', attributes, components: [{ type: 'textnode', content }],
});
const documentPage = (id, name, path, components) => ({
  id, name, frames: [{ component: { type: 'wrapper', formaPage: { id, name, path, seoTitle: '', description: '' }, components } }],
});
const firstHeading = 'Edición de la mañana', latestHeading = 'Edición de la tarde';
const home = heading => documentPage('home', 'Inicio', '/', [text('h1', heading), text('a', 'Ir al archivo', { href: '/archivo/' })]);
const initial = {
  settings: { name: siteName, domain: '', hosting: 'static', language: 'es' },
  pages: ['home', 'archivo'], 'page/home': home(firstHeading),
  'page/archivo': documentPage('archivo', 'Archivo', '/archivo/', [text('h1', 'Archivo del estudio')]),
  'design/styles': [{ selectors: ['titulo'], style: { color: '#202020' } }],
};
await owner.request(endpoint + '/sync', { method: 'POST', data: {
  id: randomUUID(), edits: Object.entries(initial).map(([key, value]) => edit(key, 0, value)),
} });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true });
const errors = [];
async function session(client, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'es-UY', ...options });
  context.on('weberror', problem => errors.push(problem.error().stack || problem.error().message));
  await context.addCookies([...client.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
  return context;
}

try {
  const context = await session(owner);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const sections = page.getByRole('navigation', { name: 'Ajustes del sitio' });
  const backups = page.getByRole('region', { name: 'Respaldos', exact: true });
  const list = backups.getByRole('list', { name: 'Historial de respaldos' });
  const nameInput = page.getByRole('textbox', { name: 'Nombre del sitio' });
  const published = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === endpoint + '/releases') published.push(request.url());
  });
  let firstList = true;
  await page.route(url => url.pathname === history, route => {
    if (route.request().method() !== 'GET') return route.continue();
    if (firstList) {
      firstList = false;
      return route.fulfill({ status: 503, json: { message: 'No se pudo cargar el historial.' } });
    }
    const url = new URL(route.request().url());
    url.searchParams.set('limit', '1');
    return route.continue({ url: url.href });
  });
  await page.goto(origin + '/#/sitios/' + site + '/ajustes');
  await nameInput.fill('Ajuste pendiente');
  await button(sections, 'Respaldos').click();
  const unsaved = page.getByRole('dialog', { name: 'Hay cambios sin guardar' });
  await button(unsaved, 'Seguir editando').click();
  assert.equal(await nameInput.inputValue(), 'Ajuste pendiente');
  await button(sections, 'Respaldos').click();
  await button(unsaved, 'Salir del borrador').click();
  await page.waitForURL(url => url.hash === '#/sitios/' + site + '/ajustes/respaldos');
  await button(backups, 'Reintentar').click();
  await button(backups, 'Nuevo respaldo').waitFor();
  await page.reload();
  await button(backups, 'Nuevo respaldo').click();
  await backups.getByRole('status').filter({ hasText: 'Se creó el respaldo manual.' }).waitFor();
  const manual = list.getByRole('listitem').filter({ hasText: 'Respaldo manual' }).first();
  await manual.getByText(/2 páginas · 1 estilo · \d+ elementos/).waitFor();
  const previewLink = manual.getByRole('link', { name: 'Vista previa', exact: true });
  const url = await previewLink.getAttribute('href'), backupId = new URL(url).hash.split('/').at(-2);
  assert.equal(await previewLink.getAttribute('target'), '_blank');
  assert(await manual.locator('time').getAttribute('datetime'));
  const { snapshot } = await owner.json(history + '/' + backupId + '/preview');
  await page.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: 'sitio.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(snapshot)),
  });
  await backups.getByText(/Guarda o descarta los cambios pendientes/).waitFor();
  assert(await button(backups, 'Nuevo respaldo').isDisabled());
  assert(await button(manual, 'Restaurar').isDisabled());
  await button(page.locator('.site-restore-confirm'), 'Cancelar').click();
  await button(manual, 'Copiar enlace privado').click();
  await backups.getByRole('status').filter({ hasText: 'Enlace privado copiado.' }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), url);

  const sync = await owner.json(endpoint + '/sync?since=0');
  const homeRev = sync.rows.find(row => row.key === 'page/home').rev;
  await owner.request(endpoint + '/sync', { method: 'POST', data: { id: randomUUID(), edits: [edit('page/home', homeRev, home(latestHeading))] } });
  await owner.request(history, { method: 'POST', status: [200, 201], data: { requestId: randomUUID() } });
  const [preview] = await Promise.all([context.waitForEvent('page'), previewLink.click()]);
  await preview.waitForURL(url);
  const frame = preview.frameLocator('iframe[title="Vista previa de la página"]');
  await frame.getByRole('heading', { name: firstHeading }).waitFor();
  await frame.getByRole('link', { name: 'Ir al archivo' }).click();
  await frame.getByRole('heading', { name: 'Archivo del estudio' }).waitFor();
  await preview.close();

  await viewer.request(history + '/' + backupId + '/preview', { status: [403, 404] });
  await owner.request(endpoint + '/invites', { method: 'POST', data: { email, role: 'reviewer' } });
  const invitation = await viewer.mailbox(email, 'Invitación');
  await viewer.request('/api/invitations/accept', { method: 'POST', data: { token: new URLSearchParams(invitation.hash.slice(1)).get('invitacion') } });
  const shared = await session(viewer), sharedPage = await shared.newPage();
  await sharedPage.goto(url);
  await sharedPage.frameLocator('iframe[title="Vista previa de la página"]').getByRole('heading', { name: firstHeading }).waitFor();
  await shared.close();

  const firstRow = list.getByRole('listitem').filter({ has: page.locator('a[href="' + url + '"]') });
  const restore = button(firstRow, 'Restaurar'), modal = page.getByRole('dialog', { name: 'Restaurar respaldo' });
  await restore.click();
  assert(await button(modal, 'Cancelar').evaluate(control => control === document.activeElement));
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'detached' });
  assert(await restore.evaluate(control => control === document.activeElement));
  await restore.click();
  await button(modal, 'Restaurar borrador').click();
  await backups.getByRole('alert').filter({ hasText: 'El borrador cambió.' }).waitFor();
  while (!(await firstRow.count())) {
    const count = await list.getByRole('listitem').count();
    await button(backups, 'Mostrar más').click();
    await list.getByRole('listitem').nth(count).waitFor();
  }
  await firstRow.waitFor();
  await restore.click();
  await button(modal, 'Cancelar').click();
  const captures = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(), 'forma-backups-')) : undefined;
  if (captures) await page.screenshot({ path: join(captures, 'respaldos-escritorio.png'), animations: 'disabled' });
  const touch = await session(owner, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const mobile = await touch.newPage();
    await mobile.goto(origin + '/#/sitios/' + site + '/ajustes/respaldos');
    const history = mobile.getByRole('region', { name: 'Respaldos', exact: true });
    const row = history.getByRole('listitem').filter({ has: mobile.locator('a[href="' + url + '"]') });
    await row.waitFor();
    assert(await mobile.evaluate(() => matchMedia('(pointer: coarse)').matches));
    assert(await history.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    for (const control of await row.locator('a,button').all()) {
      const box = await control.boundingBox();
      assert(box && box.x >= 0 && box.x + box.width <= 391 && box.height >= 40);
    }
    if (captures) await mobile.screenshot({ path: join(captures, 'respaldos-movil.png'), animations: 'disabled' });
    await button(row, 'Restaurar').tap();
    await button(mobile.getByRole('dialog', { name: 'Restaurar respaldo' }), 'Cancelar').tap();
  } finally { await touch.close(); }
  await restore.click();
  await button(modal, 'Restaurar borrador').click();
  await backups.getByRole('status').filter({ hasText: 'Respaldo restaurado en el borrador.' }).waitFor();
  assert.deepEqual(published, []);
  const after = await owner.json(endpoint + '/sync?since=0');
  assert.equal(JSON.parse(after.rows.find(row => row.key === 'page/home').value).frames[0].component.components[0].components[0].content, firstHeading);
  const safety = (await owner.json(history)).backups.find(backup => backup.kind === 'before-restore');
  assert(safety);
  const before = await owner.json(history + '/' + safety.id + '/preview');
  assert.equal(before.snapshot.data.pages[0].frames[0].component.components[0].components[0].content, latestHeading);
  assert.deepEqual(errors, []);
  console.log('Site backups UI passed.' + (captures ? ' Screenshots: ' + captures : ''));
} finally { await browser.close(); }
