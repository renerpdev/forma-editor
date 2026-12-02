import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { Browser, origin, register, runId } from './cloud-client.mjs';
import { accountItem, activeWorkspace, assertReachable, openAccountMenu, openWorkspacePopup, selectInvitationRole, selectWorkspace, workspaceTrigger } from './workspace-controls.mjs';

const owner = new Browser();
const editor = new Browser();
const editorEmail = 'workspace-editor-' + runId + '@example.test';
const workspaceName = 'Estudio compartido';
const firstName = 'Sitio del equipo';
const secondName = 'Borrador sin conexión';
const errors = [];

const browser = await chromium.launch({
  executablePath: process.env.FORMA_CHROME_PATH || undefined,
  headless: true,
  args: ['--disable-dev-shm-usage'],
});

async function profile(client) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addCookies([...client.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
  context.on('page', (page) => {
    page.setDefaultTimeout(18000);
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 140)));
  });
  return { context, page: await context.newPage() };
}

async function waitFor(check, text) {
  const until = Date.now() + 25000;
  while (Date.now() < until) {
    if (await check()) return;
    await new Promise((done) => setTimeout(done, 160));
  }
  throw new Error(text);
}

async function createSite(page, name) {
  await page.getByRole('button', { name: 'Nuevo sitio', exact: true }).first().click();
  await page.getByLabel('Nombre del sitio').fill(name);
  await page.getByRole('button', { name: 'Crear sitio', exact: true }).click();
  await page.locator('.app-shell iframe').first().waitFor();
  return new URL(page.url()).hash.split('/')[2];
}

function openSite(page, name) { return page.getByRole('button', { name: 'Abrir sitio en Forma · ' + name, exact: true }); }
async function cardMenu(page, name) {
  await page.getByRole('button', { name: 'Acciones de ' + name, exact: true }).click();
  return page.getByRole('menu', { name: 'Acciones de ' + name, exact: true });
}
async function backToSites(page) {
  await page.getByRole('button', { name: 'Menú de Forma' }).click();
  await page.getByRole('menuitem', { name: 'Dashboard' }).click();
  await page.getByRole('heading', { name: 'Sitios', exact: true }).waitFor();
}

async function localRecords(page, actor, read, write = {}) {
  return page.evaluate(async ({ actor, read, write }) => {
    const db = await new Promise((resolve, reject) => {
      const q = indexedDB.open('forma-account-' + actor);
      q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('projects', 'readwrite'), store = tx.objectStore('projects'), result = {};
        for (const [key, value] of Object.entries(write)) store.put(value, key);
        for (const key of read) {
          const q = store.get(key);
          q.onsuccess = () => { result[key] = q.result; };
        }
        tx.oncomplete = () => resolve(result); tx.onerror = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, { actor, read, write });
}

async function checkOfflineRoleChange(guest, room, site) {
  const { page, context } = guest;
  const docKey = 'site:' + site, baseKey = 'base:' + site, queue = 'queue:' + site, flight = 'flight:' + site;
  const editorPath = origin + '/#/sitios/' + site + '/diseno';
  await page.goto(editorPath);
  await page.locator('iframe.gjs-frame').first().waitFor();
  await waitFor(async () => (await localRecords(page, editor.id, [baseKey]))[baseKey]?.seq > 0, 'Expected a synchronized baseline');
  await backToSites(page);
  await context.setOffline(true);
  const stored = await localRecords(page, editor.id, [docKey, baseKey]);
  const doc = stored[docKey], baseStyles = stored[baseKey].rows['design/styles'];
  const styles = [...(doc.current.data.styles ?? []), { selectors: ['offline-role-draft'], style: { color: '#123456' } }];
  doc.current.data.styles = styles;
  await localRecords(page, editor.id, [], {
    [docKey]: { ...doc, revision: randomUUID() }, [queue]: { name: firstName, workspaceId: room },
    [flight]: { id: randomUUID(), edits: [{ key: 'design/styles', base: baseStyles?.rev ?? 0, value: JSON.stringify(styles) }] },
  });
  const member = '/api/workspaces/' + room + '/members/' + editor.id;
  await owner.request(member, { method: 'PATCH', data: { role: 'reviewer' } });
  await context.setOffline(false);
  await page.goto(editorPath);
  await page.waitForURL(url => url.hash === '#/sitios/' + site + '/revision');
  await page.getByRole('heading', { name: 'Revisión', exact: true }).waitFor();
  await waitFor(async () => {
    const state = await localRecords(page, editor.id, [docKey, queue, flight]);
    return !state[queue] && !state[flight] && JSON.stringify(state[docKey]?.recovery?.data.styles ?? []).includes('offline-role-draft')
      && !JSON.stringify(state[docKey]?.current?.data.styles ?? []).includes('offline-role-draft');
  }, 'The offline design must stay in recovery after a downgrade');
  const resources = (await owner.json('/api/sites/' + site + '/sync')).rows;
  assert(!resources.some(row => row.key === 'design/styles' && row.value.includes('offline-role-draft')));
  await owner.request(member, { method: 'PATCH', data: { role: 'designer' } });
  await page.goto(editorPath);
  await page.locator('iframe.gjs-frame').first().waitFor();
}

try {
  await Promise.all([
    register(owner, 'workspace-owner-' + runId + '@example.test', randomBytes(24).toString('base64url')),
    register(editor, editorEmail, randomBytes(24).toString('base64url')),
  ]);
  const { page, context } = await profile(owner);
  await page.goto(origin + '/#/sitios');
  assert.equal(await activeWorkspace(page), owner.id);
  await (await openWorkspacePopup(page)).getByRole('button', { name: 'Crear espacio', exact: true }).click();
  const create = page.getByRole('dialog', { name: 'Crear espacio de trabajo' });
  await create.getByLabel('Nombre del espacio').fill(workspaceName);
  await create.getByRole('button', { name: 'Crear espacio', exact: true }).click();
  await page.waitForURL(/#\/espacios\/[\w-]+\/sitios$/);
  await page.getByRole('heading', { name: 'Crea tu primer sitio' }).waitFor();
  const team = await activeWorkspace(page);
  assert.notEqual(team, owner.id);
  const first = await createSite(page, firstName);
  const registered = async (id) => (await owner.json('/api/workspaces/' + team)).sites.some((s) => s.id === id && s.seq > 0);
  await waitFor(() => registered(first), 'El sitio no se sincronizó con su espacio.');
  await backToSites(page);
  await page.getByRole('navigation').getByRole('button', { name: 'Mi equipo', exact: true }).click();
  await page.getByRole('heading', { name: 'Mi equipo', level: 1 }).waitFor();
  await page.getByRole('button', { name: 'Invitar miembro', exact: true }).click();
  const invitation = page.getByRole('dialog', { name: 'Invitar miembro a ' + workspaceName, exact: true });
  await invitation.getByRole('textbox', { name: 'Correo electrónico', exact: true }).fill(editorEmail);
  await selectInvitationRole(invitation, 'Diseñador');
  await invitation.getByRole('button', { name: 'Invitar', exact: true }).click();
  await page.getByText('Invitación enviada.', { exact: true }).waitFor();
  const invite = await editor.mailbox(editorEmail, 'Invitación');
  const guest = await profile(editor);
  await guest.page.goto(invite.href);
  await openSite(guest.page, firstName).waitFor();
  assert.equal(await activeWorkspace(guest.page), team);
  assert.equal(await guest.page.getByRole('button', { name: 'Nuevo sitio', exact: true }).count(), 0);
  const guestActions = await cardMenu(guest.page, firstName);
  assert.equal(await guestActions.getByRole('menuitem', { name: 'Eliminar', exact: true }).count(), 0);
  await guest.page.keyboard.press('Escape');
  console.log('✓ Creación de espacio, invitación por correo y rol de diseño en el sitio existente.');

  await page.getByRole('button', { name: 'Sitios', exact: true }).click();
  await openSite(page, firstName).waitFor();
  const personal = await context.newPage();
  await personal.goto(origin + '/#/espacios/' + owner.id + '/sitios');
  await workspaceTrigger(personal).waitFor();
  assert.equal(await openSite(personal, firstName).count(), 0);
  await page.bringToFront();
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  assert.equal(await activeWorkspace(page), team);
  await context.setOffline(true);
  const second = await createSite(page, secondName);
  await backToSites(page);
  await openSite(page, secondName).waitFor();
  await selectWorkspace(page, owner.id);
  assert.equal(await openSite(page, secondName).count(), 0);
  const dialog = page.waitForEvent('dialog').then(async (pending) => {
    assert.match(pending.message(), /cambios en este dispositivo/i);
    await pending.dismiss();
  });
  await openAccountMenu(page);
  await Promise.all([dialog, accountItem(page, 'Cerrar sesión').click()]);
  await context.setOffline(false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await waitFor(() => registered(second), 'El borrador no se sincronizó al reconectar desde el espacio personal.');
  assert(!(await owner.json('/api/workspaces/' + owner.id)).sites.some((s) => s.id === second));
  assert.equal((await owner.json('/api/workspaces/' + team)).sites.filter((s) => s.id === second).length, 1);
  await guest.page.reload();
  await openSite(guest.page, secondName).waitFor();
  await checkOfflineRoleChange(guest, team, first);
  console.log('✓ Dos pestañas independientes, acceso al sitio futuro y cola offline recuperada desde otro espacio.');

  await selectWorkspace(personal, team);
  await personal.reload();
  await openSite(personal, secondName).waitFor();
  await localRecords(personal, owner.id, [], { ['personal:' + second + ':panel']: 'design', ['asset:' + second + ':example']: true });
  const deleteAction = async () => (await cardMenu(personal, secondName)).getByRole('menuitem', { name: 'Eliminar', exact: true }).click();
  await deleteAction();
  await personal.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await openSite(personal, secondName).waitFor();
  await deleteAction();
  const remove = personal.getByRole('button', { name: 'Eliminar sitio y publicaciones' });
  const endpoint = '**/api/sites/' + second;
  await personal.route(endpoint, (route) => route.fulfill({ status: 503, json: { message: 'No se pudo eliminar el sitio de prueba.' } }));
  await remove.click();
  await personal.getByRole('alert').filter({ hasText: 'No se pudo eliminar el sitio de prueba.' }).waitFor();
  assert(await registered(second));
  await personal.unroute(endpoint);
  await remove.click();
  await personal.getByRole('status').filter({ hasText: /Se eliminaron el sitio|Eliminación en curso/ }).waitFor();
  assert.equal(await openSite(personal, secondName).count(), 0);
  const cleared = await localRecords(personal, owner.id, ['site:' + second, 'queue:' + second, 'base:' + second, 'personal:' + second + ':panel', 'asset:' + second + ':example']);
  assert(Object.values(cleared).every((value) => value === undefined));
  await personal.reload();
  await openSite(personal, firstName).waitFor();
  assert.equal(await openSite(personal, secondName).count(), 0);
  await guest.page.goto(origin + '/#/sitios/' + first + '/diseno');
  await guest.page.locator('.app-shell iframe').first().waitFor();
  await guest.context.close();
  console.log('✓ Confirmación, cancelación, recuperación de error, borrado permanente y enlace directo al editor.');

  const firstDoc = (await localRecords(page, owner.id, ['site:' + first]))['site:' + first];
  assert(firstDoc?.current);
  const backup = structuredClone(firstDoc.current);
  const importedName = 'Sitio importado';
  backup.data.pages[0].frames[0].component.formaSite.name = importedName;
  const file = { name: 'respaldo.forma.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) };
  async function importFile(targetPage) {
    await targetPage.getByRole('button', { name: 'Más opciones de nuevo sitio' }).click();
    const chooser = targetPage.waitForEvent('filechooser');
    await targetPage.getByRole('menuitem', { name: 'Importar respaldo de Forma', exact: true }).click();
    await (await chooser).setFiles(file);
    await targetPage.locator('.app-shell iframe').first().waitFor();
    return new URL(targetPage.url()).hash.split('/')[2];
  }
  const imported = await importFile(personal);
  await waitFor(() => registered(imported), 'El sitio importado no se sincronizó.');
  await backToSites(personal);
  assert.equal(await importFile(personal), imported);
  await backToSites(personal);
  const pendingDelete = '**/api/sites/' + imported;
  await personal.route(pendingDelete, async (route) => {
    const result = await route.fetch();
    assert(result.ok());
    await route.fulfill({ status: 202, json: { deleted: false, hosting: 'deleting' } });
  });
  await (await cardMenu(personal, importedName)).getByRole('menuitem', { name: 'Eliminar', exact: true }).click();
  await personal.getByRole('button', { name: 'Eliminar sitio y publicaciones' }).click();
  await personal.getByRole('status').filter({ hasText: 'Eliminación en curso.' }).waitFor();
  await personal.unroute(pendingDelete);
  const clean = await profile(owner);
  await clean.page.goto(origin + '/#/espacios/' + team + '/sitios');
  const replacement = await importFile(clean.page);
  assert.notEqual(replacement, imported);
  await waitFor(() => registered(replacement), 'La reimportación no creó un sitio nuevo.');
  assert(!(await owner.json('/api/workspaces/' + team)).sites.some((s) => s.id === imported));
  await clean.context.close();
  console.log('✓ Importación idempotente, respuesta 202 simulada y reimportación con un ID nuevo desde un perfil limpio.');

  const oldProfile = await profile(owner);
  await oldProfile.page.goto(origin + '/#/sitios');
  await workspaceTrigger(oldProfile.page).waitFor();
  await oldProfile.page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await oldProfile.page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await oldProfile.page.reload();
  await workspaceTrigger(oldProfile.page).waitFor();
  await oldProfile.page.waitForLoadState('networkidle');
  const legacyId = 'legacy-' + runId;
  const date = new Date().toISOString();
  await oldProfile.context.setOffline(true);
  await localRecords(oldProfile.page, owner.id, [], {
    account: { id: 'default', name: 'Mi espacio de trabajo', createdAt: date,
      sites: [{ id: legacyId, name: 'Borrador anterior', pages: 1, createdAt: date, updatedAt: date }] },
    ['site:' + legacyId]: firstDoc,
    ['queue:' + legacyId]: { create: true, name: 'Borrador anterior' },
  });
  await oldProfile.page.reload({ waitUntil: 'domcontentloaded' });
  await openSite(oldProfile.page, 'Borrador anterior').waitFor();
  const migrated = await localRecords(oldProfile.page, owner.id, ['account', 'queue:' + legacyId]);
  assert.equal(migrated.account.id, owner.id);
  assert.equal(migrated['queue:' + legacyId].workspaceId, owner.id);
  await oldProfile.context.setOffline(false);
  await oldProfile.page.evaluate(() => dispatchEvent(new Event('online')));
  await waitFor(async () => (await owner.json('/api/workspace')).sites.some((s) => s.id === legacyId && s.seq > 0), 'El borrador anterior no llegó al espacio personal.');
  await oldProfile.context.close();
  console.log('✓ La caché de la cuenta abrió sin red y sincronizó sus cambios pendientes en el espacio personal.');

  await personal.setViewportSize({ width: 320, height: 700 });
  await openAccountMenu(personal);
  const logout = accountItem(personal, 'Cerrar sesión');
  await assertReachable(logout);
  await logout.click();
  await personal.waitForURL(/\/login$/);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).waitFor();
  assert(!(await personal.evaluate(() => indexedDB.databases())).some((db) => db.name === 'forma-account-' + owner.id));
  assert.deepEqual(errors, []);
  console.log('✓ Cierre de sesión a 320 px, retirada de la caché y cierre en las demás pestañas.');
} finally {
  await browser.close();
}
