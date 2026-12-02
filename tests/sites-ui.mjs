import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { Browser, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';
import { selectInvitationRole, selectWorkspace } from './workspace-controls.mjs';
import { inspectCardDesigns, seedCardDesigns } from './site-preview-checks.mjs';

const owner = new Browser(), designer = new Browser();
const guestEmail = 'sites-designer-' + runId.slice(0, 8) + '@example.test';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const menuitem = (menu, name) => menu.getByRole('menuitem', { name, exact: true });
const openSite = (page, name) => button(page, 'Abrir sitio en Forma · ' + name);
const search = (page) => page.getByRole('searchbox', { name: 'Buscar sitios' });
const rootRoute = (room) => '#/espacios/' + room.id + '/sitios';
const errors = [];

async function profile(browser, client, origins = [], options = {}) {
  const context = await browser.newContext({ viewport: { width: 1340, height: 860 }, locale: 'es-UY', ...options, storageState: { cookies: [], origins } });
  await context.addCookies([...client.cookies].filter(([, v]) => v).map(([name, value]) => ({ name, value, url: origin })));
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  page.on('pageerror', error => errors.push((error.stack || error.message).split('\n').slice(0, 6).join('\n')));
  return { context, page };
}

async function wait(check, message) {
  const end = Date.now() + 30000;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((done) => setTimeout(done, 160));
  }
  assert.fail(message);
}

async function actions(page, name, folder = false) {
  const label = (folder ? 'Acciones de carpeta ' : 'Acciones de ') + name;
  await button(page, label).click();
  return page.getByRole('menu', { name: label, exact: true });
}

async function newSite(page, name) {
  await button(page, 'Nuevo sitio').click();
  const modal = dialog(page, 'Crear sitio');
  await modal.getByLabel('Nombre del sitio').fill(name);
  await button(modal, 'Crear sitio').click();
  await page.locator('.app-shell iframe').first().waitFor();
  return new URL(page.url()).hash.split('/')[2];
}

async function back(page) {
  await button(page, 'Menú de Forma').click();
  await page.getByRole('menuitem', { name: 'Dashboard', exact: true }).click();
}

async function createFolder(page, name) {
  await button(page, 'Crear carpeta').click();
  const modal = dialog(page, 'Crear carpeta');
  await modal.getByLabel('Nombre de la carpeta').fill(name);
  await button(modal, 'Crear carpeta').click();
  await button(page, 'Abrir carpeta ' + name).waitFor();
}

async function chooseView(page, label) {
  await button(page, 'Mostrar sitios').click();
  await page.getByRole('menu', { name: 'Mostrar sitios' }).getByRole('menuitemradio', { name: label, exact: true }).click();
}

async function sort(page, label) {
  await page.getByRole('button', { name: /^Ordenar sitios, / }).click();
  await page.getByRole('menu', { name: 'Ordenar sitios' }).getByRole('menuitemradio', { name: label, exact: true }).click();
}

async function checkCardCover(page, room, siteId, name, screenshots) {
  const card = page.getByRole('article', { name, exact: true });
  const cover = openSite(card, name);
  const gear = button(card, 'Ajustes de ' + name);
  const details = card.locator('.project-details');
  const overlay = card.getByText('Abrir sitio en Forma', { exact: true });
  const opacity = () => overlay.evaluate(el => getComputedStyle(el).opacity);
  const directory = origin + '/' + rootRoute(room);
  const viewport = page.viewportSize();
  if (screenshots) await page.setViewportSize({ width: 1234, height: viewport.height });
  await page.mouse.move(0, 0);
  assert.equal(await opacity(), '0');
  assert.deepEqual(await gear.evaluate(el => [getComputedStyle(el).opacity, getComputedStyle(el).pointerEvents]), ['0','none']);
  const before = await details.boundingBox();
  if (screenshots) await card.screenshot({ path: join(screenshots, 'site-rest.png'), animations: 'disabled' });
  await details.hover();
  await wait(async () => await opacity() === '1', 'The card must reveal the primary action on hover');
  assert.deepEqual(await details.boundingBox(), before, 'The footer must stay in place');
  assert.deepEqual(await gear.evaluate(el => [getComputedStyle(el).opacity, getComputedStyle(el).pointerEvents]), ['1','auto']);
  if (screenshots) await card.screenshot({ path: join(screenshots, 'site-hover.png'), animations: 'disabled' });
  if (screenshots) await page.setViewportSize(viewport);
  await page.mouse.move(0, 0);
  await wait(async () => await opacity() === '0', 'The cover must return when the pointer leaves');
  await cover.hover();
  await gear.click();
  await page.waitForURL(url => url.hash === '#/sitios/' + siteId + '/ajustes');
  await page.goto(directory);
  await cover.waitFor();
  await page.mouse.move(0, 0);
  await page.keyboard.press('Tab');
  await cover.focus();
  await wait(async () => await opacity() === '1', 'Keyboard focus must reveal the same primary action');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Ajustes de ' + name);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await page.waitForURL(url => url.hash === '#/sitios/' + siteId + '/diseno');
  await page.goto(directory);
  await cover.waitFor();
}

async function checkTouchCover(browser, room, siteId, name) {
  const { context, page } = await profile(browser, owner, [], { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const directory = origin + '/' + rootRoute(room);
  try {
    await page.goto(directory);
    const card = page.getByRole('article', { name, exact: true });
    await card.waitFor();
    assert.ok(await page.evaluate(() => matchMedia('(hover: none)').matches));
    assert.equal(await card.locator('.site-cover-action').evaluate(el => getComputedStyle(el).opacity), '0');
    await button(card, 'Ajustes de ' + name).tap();
    await page.waitForURL(url => url.hash === '#/sitios/' + siteId + '/ajustes');
    await page.goto(directory);
    await openSite(card, name).tap();
    await page.waitForURL(url => url.hash === '#/sitios/' + siteId + '/diseno');
  } finally { await context.close(); }
}

async function main() {
  await requireLocalSmoke();
  const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true, args: ['--disable-dev-shm-usage'] });
  try {
    const screenshots = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(), 'forma-sites-')) : undefined;
    await Promise.all([
      register(owner, 'sites-owner-' + runId.slice(0, 8) + '@example.test', randomBytes(24).toString('base64url')),
      register(designer, guestEmail, randomBytes(24).toString('base64url')),
    ]);
    const newSpace = (name) => owner.json('/api/workspaces', { method: 'POST', data: { name }, status: 201 });
    const source = await newSpace('Estudio Norte'), destination = await newSpace('Archivo editorial');
    const detail = (room) => owner.json('/api/workspaces/' + room.id);
    await owner.request('/api/workspaces/' + source.id + '/invites', { method: 'POST', data: { email: guestEmail, role: 'marketer' } });
    const invitation = await designer.mailbox(guestEmail, source.name);
    await designer.request('/api/invitations/accept', { method: 'POST', data: { token: invitation.hash.slice('#invitacion='.length) } });

    const oldStorage = { version: 3, records: { account: { sites: [{ id: 'principal', name: 'Sitio anterior' }] } } };
    const { page, context } = await profile(browser, owner, [
      { origin, localStorage: [{ name: 'forma-editor.project.v2', value: JSON.stringify(oldStorage) }] },
    ]);
    await page.goto(origin + '/' + rootRoute(source));
    const inviteTrigger = button(page, 'Invitar');
    const originalUrl = page.url();
    await inviteTrigger.click();
    const invitationDialog = dialog(page, 'Invitar miembro a ' + source.name);
    const recipient = invitationDialog.getByRole('textbox', { name: 'Correo electrónico', exact: true });
    await recipient.waitFor();
    assert.equal(page.url(), originalUrl);
    assert(await recipient.evaluate(input => input === document.activeElement));
    await recipient.fill(guestEmail);
    await button(invitationDialog, 'Invitar').click();
    await invitationDialog.getByRole('alert').waitFor();
    assert.equal(await recipient.inputValue(), guestEmail);
    await page.keyboard.press('Escape');
    await invitationDialog.waitFor({ state: 'detached' });
    assert(await inviteTrigger.evaluate(control => control === document.activeElement));
    await inviteTrigger.click();
    assert.equal(await recipient.inputValue(), '');
    const publishPermission = invitationDialog.getByRole('switch', { name: 'Puede publicar', exact: true });
    assert.equal(await publishPermission.getAttribute('aria-readonly'), 'true');
    assert.equal(await publishPermission.isChecked(), false);
    await selectInvitationRole(invitationDialog, 'Administrador');
    assert(await publishPermission.isChecked());
    await publishPermission.click();
    await publishPermission.press('Space');
    assert(await publishPermission.isChecked());
    await selectInvitationRole(invitationDialog, 'Editor de contenido');
    assert.equal(await publishPermission.isChecked(), false);
    const newEmail = 'invited-from-sites-' + runId + '@example.test';
    await recipient.fill(newEmail);
    await button(invitationDialog, 'Invitar').click();
    await invitationDialog.waitFor({ state: 'detached' });
    await page.getByRole('status').filter({ hasText: 'Invitación enviada.' }).waitFor();
    assert.equal(page.url(), originalUrl);
    assert.equal((await owner.json('/api/workspaces/' + source.id + '/members')).invites.find(i => i.email === newEmail)?.role, 'content-editor');
    await button(page, 'Más opciones de nuevo sitio').click();
    const importMenu = page.getByRole('menu', { name: 'Opciones de nuevo sitio' });
    await menuitem(importMenu, 'Importar respaldo de Forma').waitFor();
    assert.deepEqual(await importMenu.getByRole('menuitem', { name: /^Importar/ }).allTextContents(), ['Importar respaldo de Forma']);
    await page.keyboard.press('Escape');

    const secondName = 'Zeta catálogo', firstName = 'Ñandú azul';
    const second = await newSite(page, secondName);
    await wait(async () => (await detail(source)).sites.some((s) => s.id === second && s.seq > 0), 'The root site did not synchronize.');
    await back(page);
    await createFolder(page, 'Portafolios');
    await createFolder(page, 'Bandeja');
    await menuitem(await actions(page, 'Bandeja', true), 'Renombrar carpeta').click();
    const rename = dialog(page, 'Renombrar carpeta');
    await rename.getByLabel('Nombre de la carpeta').fill('Entregas');
    await button(rename, 'Renombrar carpeta').click();
    await button(page, 'Abrir carpeta Entregas').waitFor();
    const { folders } = await detail(source);
    const portfolios = folders.find((f) => f.name === 'Portafolios'), delivery = folders.find((f) => f.name === 'Entregas');
    await button(page, 'Abrir carpeta Portafolios').click();
    await page.waitForURL((u) => u.hash === rootRoute(source) + '/carpeta/' + portfolios.id);
    await page.reload();
    await page.getByRole('heading', { name: 'Portafolios' }).waitFor();
    const folderUrl = page.url();
    await inviteTrigger.click();
    await button(invitationDialog, 'Cerrar diálogo').click();
    await invitationDialog.waitFor({ state: 'detached' });
    assert.equal(page.url(), folderUrl);
    await page.getByRole('heading', { name: 'Portafolios' }).waitFor();
    await context.setOffline(true);
    const first = await newSite(page, firstName);
    await context.setOffline(false);
    await page.evaluate(() => dispatchEvent(new Event('online')));
    await wait(async () => (await detail(source)).sites.some((s) => s.id === first && s.folderId === portfolios.id && s.seq > 0), 'The offline site was not created in its original folder.');
    await back(page);
    await page.getByRole('heading', { name: 'Portafolios' }).waitFor();
    await button(page, 'Todos los sitios').click();
    await openSite(page, secondName).waitFor();
    assert.equal(await openSite(page, firstName).count(), 0);
    await search(page).fill('nandu');
    await openSite(page, firstName).waitFor();
    assert.match(await page.getByRole('article', { name: firstName, exact: true }).innerText(), /Portafolios/);
    await menuitem(await actions(page, firstName), 'Mover a carpeta').click();
    const move = dialog(page, 'Mover a carpeta');
    await move.getByRole('combobox').selectOption(delivery.id);
    await button(move, 'Mover sitio').click();
    await move.waitFor({ state: 'hidden' });
    assert.equal((await detail(source)).sites.find((s) => s.id === first).folderId, delivery.id);
    await search(page).fill('');
    await button(page, 'Abrir carpeta Entregas').click();
    await openSite(page, firstName).waitFor();
    console.log('Passed folder creation, renaming, deep links, accent-insensitive workspace search and offline creation in a folder.');

    const copyRequests = [];
    const duplicatePath = '**/api/sites/' + first + '/duplicate';
    await page.route(duplicatePath, async (route) => {
      copyRequests.push(route.request().postDataJSON().id);
      if (copyRequests.length > 4) return route.continue();
      if (copyRequests.length === 1) {
        const real = await route.fetch();
        assert(real.ok(), 'The real duplication request failed.');
      }
      await route.fulfill({ status: 202, json: { id: copyRequests[0], pending: true } });
    });
    await menuitem(await actions(page, firstName), 'Duplicar').click();
    const copyModal = dialog(page, 'Duplicar sitio');
    const copyName = 'Copia editorial';
    await copyModal.getByLabel('Nombre de la copia').fill(copyName);
    await button(copyModal, 'Duplicar sitio').click();
    await openSite(page, copyName).waitFor();
    await page.unroute(duplicatePath);
    assert(copyRequests.length >= 5 && new Set(copyRequests).size === 1);
    const copies = (await detail(source)).sites.filter((s) => s.name === copyName);
    assert.equal(copies.length, 1); assert.equal(copies[0].folderId, delivery.id);

    await menuitem(await actions(page, firstName), 'Mover a carpeta').click();
    await move.getByRole('combobox').selectOption('');
    await button(move, 'Mover sitio').click();
    await openSite(page, firstName).waitFor({ state: 'hidden' });
    await menuitem(await actions(page, 'Entregas', true), 'Eliminar carpeta').click();
    const removeFolder = dialog(page, 'Eliminar carpeta');
    await button(removeFolder, 'Eliminar carpeta').click();
    await page.waitForURL((u) => u.hash === rootRoute(source));
    await openSite(page, copyName).waitFor();
    assert.equal((await detail(source)).sites.find((s) => s.id === copies[0].id).folderId, null);
    await page.goto(origin + '/' + rootRoute(source) + '/carpeta/' + delivery.id);
    await page.getByRole('heading', { name: 'Carpeta no disponible' }).waitFor();
    assert.equal(await page.getByRole('article').count(), 0);
    await button(page, 'Todos los sitios').click();

    await sort(page, 'Alfabético'); await sort(page, 'A–Z');
    const visibleNames = () => page.locator('.project-tile:not(.folder-tile) .project-name').allTextContents();
    assert.deepEqual(await visibleNames(), [copyName, firstName, secondName]);
    await sort(page, 'Z–A');
    assert.deepEqual(await visibleNames(), [secondName, firstName, copyName]);
    await button(page, 'Ver lista').click();
    assert.equal(await button(page, 'Ver lista').getAttribute('aria-pressed'), 'true');
    await page.reload();
    await button(page, 'Ordenar sitios, Alfabético').waitFor();
    assert.equal(await button(page, 'Ver lista').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await visibleNames(), [secondName, firstName, copyName]);
    await openSite(page, secondName).hover();
    assert.equal(await button(page, 'Ajustes de ' + secondName).isVisible(), false);
    await openSite(page, secondName).click();
    await page.locator('.app-shell iframe').first().waitFor();
    await back(page);
    await button(page, 'Ordenar sitios, Alfabético').waitFor();
    assert.deepEqual(await visibleNames(), [secondName, firstName, copyName]);
    await sort(page, 'Tipo'); await sort(page, 'Última modificación'); await sort(page, 'Última publicación');
    await sort(page, 'Fecha de creación');
    await button(page, 'Ver tarjetas').click();
    await checkCardCover(page, source, first, firstName, screenshots);
    await checkTouchCover(browser, source, first, firstName);
    if (screenshots) {
      await page.screenshot({ path: join(screenshots, 'sites-desktop.png'), animations: 'disabled' });
      await page.getByRole('button', { name: /^Ordenar sitios, / }).click();
      await page.screenshot({ path: join(screenshots, 'sites-sort.png'), animations: 'disabled' });
      await page.keyboard.press('Escape');
      await actions(page, firstName);
      await page.screenshot({ path: join(screenshots, 'sites-actions.png'), animations: 'disabled' });
      await page.keyboard.press('Escape');
    }
    await menuitem(await actions(page, firstName), 'Archivar').click();
    await button(dialog(page, 'Archivar sitio'), 'Archivar sitio').click();
    await openSite(page, firstName).waitFor({ state: 'hidden' });
    await chooseView(page, 'Archivados');
    await openSite(page, firstName).waitFor();
    await menuitem(await actions(page, firstName), 'Restaurar').click();
    await button(dialog(page, 'Restaurar sitio'), 'Restaurar sitio').click();
    await openSite(page, firstName).waitFor({ state: 'hidden' });
    await button(page, 'Todos los sitios').click();
    await openSite(page, firstName).waitFor();
    console.log('Passed real duplication with a replayed operation ID after a simulated 202, moving to root, folder deletion, sorting, archiving and restoring.');

    await menuitem(await actions(page, firstName), 'Compartir').click();
    await dialog(page, 'Compartir ' + firstName).waitFor();
    await button(dialog(page, 'Compartir ' + firstName), 'Cerrar diálogo').click();
    await menuitem(await actions(page, firstName), 'Ajustes').click();
    await page.waitForURL((u) => u.hash === '#/sitios/' + first + '/ajustes');
    await page.goto(origin + '/' + rootRoute(source));
    await menuitem(await actions(page, firstName), 'Abrir CMS').click();
    await page.waitForURL((u) => u.hash === '#/sitios/' + first + '/cms');
    await page.locator('.app-shell').waitFor();
    await back(page);

    await sort(page, 'Última modificación'); await sort(page, 'Más antiguos primero'); await button(page, 'Ver lista').click();
    const { origins } = await context.storageState();
    const preferenceStorage = origins.map((entry) => ({ ...entry, localStorage: entry.localStorage.filter((item) => item.name.startsWith('forma-sites-view:')) }));
    const guest = await profile(browser, designer, preferenceStorage);
    await guest.page.goto(origin + '/' + rootRoute(source));
    await openSite(guest.page, firstName).waitFor();
    assert.equal(await openSite(guest.page, firstName).getAttribute('aria-description'), 'Editor de páginas');
    await openSite(guest.page, firstName).hover();
    assert.equal(await button(guest.page, 'Ajustes de ' + firstName).count(), 0);
    await button(guest.page, 'Ordenar sitios, Fecha de creación').waitFor();
    assert.equal(await button(guest.page, 'Ver tarjetas').getAttribute('aria-pressed'), 'true');
    const limited = await actions(guest.page, firstName);
    await menuitem(limited, 'Compartir').waitFor();
    for (const label of ['Ajustes', 'Abrir CMS', 'Mover a carpeta', 'Duplicar', 'Archivar', 'Transferir sitio', 'Eliminar'])
      assert.equal(await menuitem(limited, label).count(), 0);
    await guest.page.keyboard.press('Escape');
    assert.equal(await button(guest.page, 'Crear carpeta').count(), 0);
    await owner.request('/api/workspaces/' + source.id + '/members/' + designer.id, { method: 'PATCH', data: { role: 'designer' } });
    await guest.page.reload();
    await menuitem(await actions(guest.page, firstName), 'Abrir CMS').waitFor();
    await guest.page.keyboard.press('Escape');
    await menuitem(await actions(page, firstName), 'Transferir sitio').click();
    const transfer = dialog(page, 'Transferir sitio');
    await transfer.getByLabel('Espacio de destino').selectOption(destination.id);
    await button(transfer, 'Cancelar').click();
    assert((await detail(source)).sites.some((s) => s.id === first));
    await menuitem(await actions(page, firstName), 'Transferir sitio').click();
    await transfer.getByLabel('Espacio de destino').selectOption(destination.id);
    const transferPath = '**/api/workspaces/' + source.id + '/sites/' + first + '/transfer';
    const transfers = [];
    await page.route(transferPath, async (route) => {
      transfers.push(route.request().postDataJSON());
      if (transfers.length > 1) return route.continue();
      const committed = await route.fetch();
      assert(committed.ok(), 'The real transfer failed.');
      await route.fulfill({ status: 503, json: { message: 'Respuesta de transferencia interrumpida.' } });
    });
    await button(transfer, 'Transferir sitio').click();
    await transfer.getByRole('alert').filter({ hasText: 'Respuesta de transferencia interrumpida.' }).waitFor();
    await button(transfer, 'Transferir sitio').click();
    await openSite(page, firstName).waitFor({ state: 'hidden' });
    await page.unroute(transferPath);
    assert.equal(transfers.length, 2);
    assert.match(transfers[0].requestId, /^[a-f\d-]{36}$/i);
    assert.deepEqual(transfers[0], transfers[1]);
    await selectWorkspace(page, destination.id);
    await openSite(page, firstName).waitFor();
    await button(page, 'Ordenar sitios, Fecha de creación').waitFor();
    assert.equal(await button(page, 'Ver tarjetas').getAttribute('aria-pressed'), 'true');
    assert.equal((await detail(destination)).sites.find((s) => s.id === first).folderId, null);
    await designer.request('/api/sites/' + first, { status: 404 });
    await designer.request('/api/sites/' + first + '/card-preview?known=1', { status: 404 });
    await selectWorkspace(page, source.id);
    await button(page, 'Ordenar sitios, Última modificación').waitFor();
    assert.equal(await button(page, 'Ver lista').getAttribute('aria-pressed'), 'true');
    await sort(page, 'Fecha de creación'); await sort(page, 'Más recientes primero'); await button(page, 'Ver tarjetas').click();
    await page.setViewportSize({ width: 320, height: 700 });
    await page.reload();
    await openSite(page, copyName).waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.project-toolbar').getBoundingClientRect().right <= innerWidth));
    if (screenshots) {
      await page.screenshot({ path: join(screenshots, 'sites-mobile.png'), animations: 'disabled' });
      console.log('Sites screenshots: ' + screenshots);
    }
    assert.deepEqual(errors, []);
    console.log('Passed sharing, settings, CMS by role, transfer confirmation, destination access and the 320px toolbar.');

    const draftName = 'Borrador de lectura';
    const draftId = randomUUID();
    await owner.request('/api/sites', { method: 'POST', data: { id: draftId, name: draftName, workspaceId: source.id }, status: 201 });
    await seedCardDesigns(owner, second, draftId);
    const preview = await profile(browser, owner);
    // Only publication metadata is simulated. Both card designs come from saved site edits.
    await preview.page.route('**/api/workspaces/' + source.id, async (route) => {
      const response = await route.fetch(), data = await response.json();
      data.sites = data.sites.map((s) => s.id === second ? { ...s, lastPublishedAt: '2024-02-10T18:00:00Z', publishedHost: 'forma-smoke.example.test' } :
        s.id === copies[0].id ? { ...s, lastPublishedAt: '2025-11-01T18:00:00Z', publishedHost: null } : s);
      await route.fulfill({ response, json: data });
    });
    await preview.page.goto(origin + '/' + rootRoute(source));
    await sort(preview.page, 'Última publicación');
    const publicationNames = () => preview.page.locator('.project-tile:not(.folder-tile) .project-name').allTextContents();
    assert.deepEqual(await publicationNames(), [copyName, secondName, draftName]);
    await sort(preview.page, 'Más antiguos primero');
    assert.deepEqual(await publicationNames(), [secondName, copyName, draftName]);
    const link = preview.page.getByRole('article', { name: secondName, exact: true }).getByRole('link', { name: 'Ver sitio' });
    assert.equal(await link.getAttribute('href'), 'https://forma-smoke.example.test/');
    const publishedCard = preview.page.getByRole('article', { name: secondName, exact: true });
    await inspectCardDesigns({ ...preview, owner, draft:draftId, draftName, illustratedName:secondName, emptyName:copyName, screenshots });
    await openSite(publishedCard, secondName).hover();
    await wait(async () => await publishedCard.locator('.site-cover-action').evaluate(el => getComputedStyle(el).opacity === '1'),
      'The hover must also cover an actual image');
    assert.ok(await link.isVisible());
    if (screenshots) await publishedCard.screenshot({ path: join(screenshots, 'site-hover-image.png'), animations: 'disabled' });
    assert.equal(await preview.page.getByRole('article', { name: copyName, exact: true }).getByRole('link').count(), 0);
    await preview.page.getByRole('article', { name: draftName, exact: true }).getByText('Sin publicar', { exact: true }).waitFor();
    if (screenshots) await preview.page.screenshot({ path: join(screenshots, 'sites-publication-example.png'), animations: 'disabled' });
    console.log('Passed per-account/workspace view persistence, published ordering with unknown dates last, and confirmed alias links with read-only fixtures.');
    // Another administrator may remove a folder while this browser is creating a draft offline.
    await page.goto(origin + '/' + rootRoute(source));
    await createFolder(page, 'Carpeta temporal');
    const temporary = (await detail(source)).folders.find(f => f.name === 'Carpeta temporal');
    await button(page, 'Abrir carpeta Carpeta temporal').click();
    await page.getByRole('heading', { name: 'Carpeta temporal' }).waitFor();
    await context.setOffline(true);
    const recovered = await newSite(page, 'Sitio recuperado');
    await button(page,'Agregar elementos').click();
    await page.getByText('Título',{exact:true}).first().click();
    await page.locator('.gjs-frame').first().contentFrame().getByText('Nuevo título',{exact:true}).waitFor();
    await back(page);
    const offlineCard = page.getByRole('article',{name:'Sitio recuperado',exact:true});
    await offlineCard.locator('.site-design-preview[data-state=ready] iframe').contentFrame().getByText('Nuevo título',{exact:true}).waitFor();
    await owner.request('/api/workspaces/' + source.id + '/folders/' + temporary.id, { method: 'DELETE' });
    await context.setOffline(false);
    await page.evaluate(() => dispatchEvent(new Event('online')));
    await wait(async () => (await detail(source)).sites.some(s => s.id === recovered && s.folderId === null && s.seq > 0),
      'A draft lost its content when its folder was deleted during offline creation.');
    assert.deepEqual(errors, []);
    console.log('A newly edited offline draft rendered its thumbnail before syncing and survived deletion of its folder.');
  } finally { await browser.close(); }
}
main().catch((error) => {
  console.error(String(error.stack || error).replace(/(#invitacion=|[?&]token=)[^\s"'&]+/gi, '$1[redacted]'));
  process.exitCode = 1;
});
