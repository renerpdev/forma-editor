import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { Browser, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';
import {
  accountItem, accountMenu, activeWorkspace, assertReachable, checkCreateDialog, checkInviteLayout, closeWorkspacePopup,
  createDialog, openAccountMenu, openWorkspacePopup, selectAppearance, selectInvitationRole, selectWorkspace,
  workspaceChoices, workspacePopup, workspaceSearch, workspaceTrigger,
} from './workspace-controls.mjs';

const roles = { admin: 'Administrador', 'site-manager': 'Gestor de sitios', designer: 'Diseñador', marketer: 'Especialista en marketing', 'content-editor': 'Editor de contenido', reviewer: 'Revisor' };
const errors = [];
const button = (page, name) => page.getByRole('button', { name, exact: true });
const nav = (page, name) => button(page.getByRole('navigation'), name);
const table = (page) => page.getByRole('table', { name: 'Espacios', exact: true });
const nameField = (page) => page.getByRole('textbox', { name: 'Nombre del espacio de trabajo', exact: true });
const descriptionField = (page) => page.getByRole('textbox', { name: 'Descripción del espacio', exact: true });
const initialRole = (page) => page.getByRole('combobox', { name: 'Rol inicial de las invitaciones', exact: true });
const memberLine = (page, email) => page.locator('.member-line').filter({ hasText: email });
const roomPath = (room) => '/api/workspaces/' + room.id;
const sitesHash = (room) => '#/espacios/' + room.id + '/sitios';
const settingsHash = (room) => '#/espacios/' + room.id + '/ajustes';
const teamHash = (room) => '#/espacios/' + room.id + '/equipo';
const row = (page, room) => table(page).getByRole('row').filter({ has: button(page, 'Abrir sitios de ' + room.name) });
const rowActions = (page, room) => button(table(page), 'Acciones de ' + room.name);
const rowMenu = (page, room) => page.getByRole('menu', { name: 'Acciones de ' + room.name, exact: true });
const action = (page, room, name) => rowMenu(page, room).getByRole('menuitem', { name, exact: true });
const focused = (page, control) => control.and(page.locator(':focus')).waitFor({ timeout: 3000 });

class LocalAccount extends Browser {
  async request(path, options) {
    if (path !== '/api/auth/sign-up/email') return super.request(path, options);
    // All five disposable browser profiles share one loopback registration quota.
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await super.request(path, { ...options, status: [200, 429] });
      if (response.ok) return response;
      const seconds = Number(response.headers.get('Retry-After') || response.headers.get('X-Retry-After') || 10);
      await new Promise((resolve) => setTimeout(resolve, Math.max(1, seconds) * 1000 + 100));
    }
    throw new Error('The local registration quota did not reopen.');
  }
}

async function profile(browser, label) {
  const client = new LocalAccount();
  const email = label + '-' + runId.slice(0, 8) + '@example.test';
  await register(client, email, randomBytes(24).toString('base64url'));
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 }, locale: 'es-UY' });
  await context.addCookies([...client.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => errors.push(error.message.slice(0, 180)));
  return { client, page, email, personal: { id: client.id, name: 'Mi espacio de trabajo', role: 'admin' } };
}

async function eventually(check, message) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(message);
}

async function mutation(page, pathname, method, act) {
  const [response] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === pathname && r.request().method() === method),
    act(),
  ]);
  assert(response.ok(), method + ' ' + pathname + ' returned ' + response.status());
  return response;
}

async function directory(person) {
  if (await workspaceTrigger(person.page).isVisible()) {
    const popup = await openWorkspacePopup(person.page);
    await button(popup, 'Espacios').click();
  } else {
    await person.page.goto(origin + '/#/espacios');
  }
  await person.page.getByRole('heading', { name: 'Espacios', level: 1, exact: true }).waitFor();
  await table(person.page).waitFor();
  assert.equal(new URL(person.page.url()).hash, '#/espacios');
}

async function verifyDirectory(person, access) {
  const expected = [person.personal, ...access];
  const expectedIds = expected.map((s) => s.id).sort();
  const response = await person.client.json('/api/workspaces');
  assert.deepEqual(response.workspaces.map((s) => s.id).sort(), expectedIds);
  for (const item of expected) {
    assert.equal(response.workspaces.find((s) => s.id === item.id).role, item.role);
  }
  await directory(person);
  const page = person.page;
  await table(page).getByRole('columnheader', { name: 'Tu rol', exact: true }).waitFor();
  const headings = await table(page).getByRole('columnheader').allTextContents();
  const siteColumn = headings.indexOf('Sitios');
  const memberColumn = headings.indexOf('Miembros');
  assert(siteColumn >= 0 && memberColumn >= 0);
  await openWorkspacePopup(page);
  await eventually(async () => {
    const options = await workspaceChoices(page).getByRole('button').evaluateAll((items) => items.map((o) => o.value).sort());
    return JSON.stringify(options) === JSON.stringify(expectedIds) &&
      (await table(page).getByRole('button', { name: /^Abrir sitios de / }).count()) === expected.length;
  }, 'The table or selector included the wrong workspaces for ' + person.email);
  assert.equal(await workspaceChoices(page).locator('button[aria-current=true]').count(), 1);
  await closeWorkspacePopup(page);
  for (const room of expected) {
    const entry = row(page, room);
    const summary = response.workspaces.find((w) => w.id === room.id);
    await button(entry.getByRole('rowheader'), 'Abrir sitios de ' + room.name).waitFor();
    await entry.getByText(roles[room.role], { exact: true }).filter({ visible: true }).waitFor();
    const cells = entry.locator(':scope > th, :scope > td');
    await eventually(async () => (await cells.nth(siteColumn).innerText()) === String(summary.siteCount) &&
      (await cells.nth(memberColumn).innerText()) === String(summary.memberCount), 'Workspace table counts diverged from the API.');
    await rowActions(page, room).click();
    assert.deepEqual(await rowMenu(page, room).getByRole('menuitem').allTextContents(), ['Ver ajustes', 'Archivar espacio']);
    assert.equal(await action(page, room, 'Archivar espacio').isEnabled(), room.role === 'admin');
    await page.keyboard.press('Escape');
    await focused(page, rowActions(page, room));
  }
}

async function settings(person, room) {
  await directory(person);
  await rowActions(person.page, room).click();
  await action(person.page, room, 'Ver ajustes').click();
  await person.page.waitForURL((u) => u.hash === settingsHash(room));
  await person.page.getByRole('main').getByRole('heading', { level: 1 }).waitFor();
  await person.page.locator('.account-summary:not([aria-busy=true])').waitFor();
  assert.equal(await activeWorkspace(person.page), room.id);
}

async function checkArchiving(manager, member, room, site, screenshotDir) {
  const page = manager.page;
  const filter = page.getByRole('combobox', { name: 'Estado de los espacios' });
  const confirm = page.getByRole('dialog', { name: 'Archivar espacio', exact: true });
  await directory(manager);
  await rowActions(page, room).click();
  const archive = action(page, room, 'Archivar espacio');
  await assertReachable(archive);
  assert(await archive.evaluate(item => {
    const color = getComputedStyle(item).color;
    const [red, green, blue] = color.match(/\d+/g).map(Number);
    return red > green && red > blue && getComputedStyle(item.querySelector('svg')).color === color;
  }));
  if (screenshotDir) await page.screenshot({ path: join(screenshotDir, 'workspace-actions.png'), animations: 'disabled' });
  await archive.click();
  await focused(page, button(confirm, 'Cancelar'));
  await button(confirm, 'Cancelar').click();
  await focused(page, rowActions(page, room));
  assert.equal((await manager.client.json(roomPath(room))).archivedAt, null);
  await rowActions(page, room).click();
  await archive.click();
  await mutation(page, roomPath(room), 'PATCH', () => button(confirm, 'Archivar espacio').click());
  await confirm.waitFor({ state: 'hidden' });
  await row(page, room).waitFor({ state: 'hidden' });
  assert.equal(await activeWorkspace(page), manager.personal.id);
  await openWorkspacePopup(page);
  assert.equal(await button(workspaceChoices(page), room.name).count(), 0);
  await closeWorkspacePopup(page);

  await member.page.goto(origin + '/' + sitesHash(room));
  await member.page.waitForURL(url => url.hash === '#/espacios');
  await member.page.getByRole('combobox', { name: 'Estado de los espacios' }).selectOption('archived');
  await rowActions(member.page, room).click();
  assert(await action(member.page, room, 'Restaurar espacio').isDisabled());
  await action(member.page, room, 'Ver ajustes').click();
  await member.page.waitForURL(url => url.hash === settingsHash(room));
  await member.page.getByRole('main').getByText(roles['content-editor'], { exact: true }).waitFor();

  await page.reload();
  await filter.selectOption('archived');
  await rowActions(page, room).click();
  await mutation(page, roomPath(room), 'PATCH', () => action(page, room, 'Restaurar espacio').click());
  await row(page, room).waitFor();
  await button(row(page, room), 'Abrir sitios de ' + room.name).click();
  await button(page, 'Abrir sitio en Forma · ' + site.name).waitFor();
}

async function readOnlySettings(person, room, role) {
  await settings(person, room, role);
  const main = person.page.getByRole('main');
  await main.getByText(roles[role], { exact: true }).first().waitFor();
  if (await nameField(person.page).count()) assert.equal(await nameField(person.page).isEditable(), false);
  assert.equal(await descriptionField(person.page).count(), 0);
  assert.equal(await initialRole(person.page).count(), 0);
  for (const action of ['Guardar cambios', 'Invitar', 'Retirar acceso', 'Revocar'])
    assert.equal(await button(main, action).count(), 0, 'Read-only settings exposed ' + action);
  assert.equal(await main.getByRole('combobox', { name: /^Rol de / }).count(), 0);
  assert.equal(await nav(person.page, 'Mi equipo').count(), 0);

  const base = roomPath(room);
  const before = await person.client.json(base);
  await person.client.request(base, {
    method: 'PATCH', data: { name: 'Cambio sin permiso', description: 'Cambios', defaultInviteRole: 'admin' }, status: 403,
  });
  await person.client.request(base + '/invites', { method: 'POST', data: { email: 'pending-' + runId + '@example.test', role: 'admin' }, status: 403 });
  await person.client.request(base + '/members/' + person.client.id, { method: 'PATCH', data: { role: 'admin' }, status: 403 });
  const after = await person.client.json(base);
  assert.deepEqual([after.name, after.description, after.defaultInviteRole], [room.name, before.description, before.defaultInviteRole]);
  await blockedTeam(person, room, true);
}

async function inviteFromSettings(person, room, recipient, role, useDefault = false) {
  const page = person.page;
  const emailField = page.getByRole('textbox', { name: 'Correo electrónico', exact: true });
  if (!(await emailField.isVisible())) await button(page, 'Invitar miembro').click();
  await emailField.fill(recipient.email);
  const invitationRole = page.getByRole('combobox', { name: 'Rol', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Invitar miembro a ' + room.name, exact: true });
  if (await dialog.isVisible()) {
    if (useDefault) assert.equal(await invitationRole.innerText(), roles[role]);
    else await selectInvitationRole(dialog, roles[role]);
  } else if (useDefault) assert.equal(await invitationRole.inputValue(), role);
  else await invitationRole.selectOption(role);
  await mutation(page, roomPath(room) + '/invites', 'POST', () => button(page, 'Invitar').click());
  await memberLine(page, recipient.email).getByText('Invitación pendiente · ' + roles[role], { exact: true }).waitFor();
  return recipient.client.mailbox(recipient.email, room.name);
}

async function joinInBrowser(person, room, link) {
  await person.page.goto(link.href);
  await person.page.waitForURL((u) => u.hash === sitesHash(room));
  await person.page.getByRole('heading', { name: 'Sitios', exact: true }).waitFor();
  assert.equal(await activeWorkspace(person.page), room.id);
}

async function team(person, room) {
  await nav(person.page, 'Mi equipo').click();
  await person.page.waitForURL((u) => u.hash === teamHash(room));
  await person.page.getByRole('heading', { name: 'Mi equipo', exact: true, level: 1 }).waitFor();
  await button(person.page, 'Invitar miembro').and(person.page.locator('button:enabled')).waitFor();
}

async function blockedTeam(person, room, isMember) {
  const endpoint = roomPath(room) + '/members';
  const requests = [];
  const track = (req) => { if (req.method() === 'GET' && new URL(req.url()).pathname === endpoint) requests.push(req); };
  person.page.on('request', track);
  try {
    await person.page.goto(origin + '/' + teamHash(room));
    const text = isMember ? /Necesitas el rol de administrador para gestionar el equipo/ : /acceso|disponible|permiso/i;
    await person.page.getByRole('alert').filter({ hasText: text }).first().waitFor();
    assert.equal(await button(person.page, 'Invitar miembro').count(), 0);
    assert.equal(await person.page.getByRole('main').getByRole('table').count(), 0);
    await person.page.waitForLoadState('networkidle');
    assert.equal(requests.length, 0, 'A blocked team route fetched a private roster.');
  } finally { person.page.off('request', track); }
  await person.client.request(endpoint, { status: isMember ? 403 : 404 });
}

async function blockedWorkspace(person, room) {
  const base = roomPath(room);
  await person.client.request(base, { status: 404 });
  await person.client.request(base, { method: 'PATCH', data: { name: 'Cambio sin acceso' }, status: 404 });
  await person.client.request(base + '/members', { status: 404 });
  await person.client.request(base + '/invites', { method: 'POST', data: { email: person.email, role: 'designer' }, status: 404 });
  await person.page.goto(origin + '/' + settingsHash(room));
  await person.page.getByRole('alert').filter({ hasText: /acceso|disponible|permiso/i }).first().waitFor();
  assert.equal(await nameField(person.page).count(), 0);
  assert.equal(await button(person.page, 'Invitar').count(), 0);
  await blockedTeam(person, room, false);
}

async function checkWorkspaceNavigation(owner, second, screenshotDir) {
  const page = owner.page;
  await page.goto(origin + '/#/sitios');
  await nav(page, 'Sitios').waitFor();
  assert.deepEqual(await page.getByRole('navigation').getByRole('button').allInnerTexts(), ['Sitios', 'Mi equipo', 'Ajustes del espacio']);
  await workspaceTrigger(page).focus();
  await page.keyboard.press('ArrowDown');
  const search = workspaceSearch(page);
  await search.waitFor();
  await focused(page, search);
  await search.fill('  EDICION  ');
  const result = button(workspaceChoices(page), second.name);
  await result.waitFor();
  assert.equal(await workspaceChoices(page).getByRole('button').count(), 1);
  await search.press('ArrowDown');
  await focused(page, result);
  await result.press('Enter');
  await page.waitForURL((u) => u.hash === sitesHash(second));
  await openWorkspacePopup(page);
  await search.fill('ausente-XYZ');
  assert.equal(await workspaceChoices(page).getByRole('button').count(), 0);
  await workspacePopup(page).getByRole('status').waitFor();
  await closeWorkspacePopup(page);
  await focused(page, workspaceTrigger(page));
  await openWorkspacePopup(page);
  assert.equal(await search.inputValue(), '');
  await page.getByRole('heading', { name: 'Sitios', exact: true }).click();
  await workspacePopup(page).waitFor({ state: 'hidden' });

  await openAccountMenu(page);
  assert.deepEqual(await accountMenu(page).getByRole('menuitem').allInnerTexts(), ['Ajustes de la cuenta', 'Espacios', 'Tema', 'Cerrar sesión']);
  await page.keyboard.press('Escape');
  await accountMenu(page).waitFor({ state: 'hidden' });
  await focused(page, button(page, 'Menú de cuenta'));
  await openAccountMenu(page);
  await accountItem(page, 'Ajustes de la cuenta').click();
  await page.getByRole('heading', { name: 'Ajustes de la cuenta', exact: true }).waitFor();
  await openAccountMenu(page);
  await accountItem(page, 'Espacios').click();
  await table(page).waitFor();
  assert.equal(new URL(page.url()).hash, '#/espacios');

  for (const [width, height] of [[320, 700], [390, 844], [1280, 850]]) {
    await page.setViewportSize({ width, height });
    await page.reload();
    await table(page).waitFor();
    if (width < 600) {
      const popup = await openWorkspacePopup(page);
      assert(await popup.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1;
      }), 'The mobile popup should fit within the visible viewport.');
      await assertReachable(workspaceSearch(page));
      await assertReachable(button(popup, 'Espacios'));
      const create = button(popup, 'Crear espacio');
      await assertReachable(create);
      if (screenshotDir && width === 390)
        await page.screenshot({ path: join(screenshotDir, 'switcher-mobile.png'), animations: 'disabled' });
      await create.click();
    } else {
      const create = button(page.getByRole('main'), 'Crear espacio');
      assert.equal(await create.count(), 1);
      await create.click();
    }
    await checkCreateDialog(page, width);
    if (screenshotDir)
      await page.screenshot({ path: join(screenshotDir, 'create-' + width + '.png'), animations: 'disabled' });
    await button(createDialog(page), 'Cerrar diálogo').click();
    await createDialog(page).waitFor({ state: 'hidden' });
  }
  console.log('Passed accent-insensitive workspace search, keyboard selection, account navigation and create dialog geometry at all three widths.');
}

async function main() {
  await requireLocalSmoke();
  const browser = await chromium.launch({
    executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true, args: ['--disable-dev-shm-usage'],
  });
  try {
    const [owner, admin, designer, cms, outsider] = await Promise.all(
      ['renata', 'bruno', 'ines', 'mateo', 'paula'].map((label) => profile(browser, label)),
    );
    const screenshotDir = process.env.FORMA_SMOKE_SCREENSHOTS === '1'
      ? await mkdtemp(join(tmpdir(), 'forma-workspace-directory-')) : undefined;
    const second = await owner.client.json('/api/workspaces', { method: 'POST', data: { name: 'Archivo de edición' }, status: 201 });
    const privateRoom = await outsider.client.json('/api/workspaces', { method: 'POST', data: { name: 'Proyectos personales' }, status: 201 });
    await checkWorkspaceNavigation(owner, second, screenshotDir);
    await button(owner.page.getByRole('main'), 'Crear espacio').click();
    const modal = createDialog(owner.page);
    await modal.getByLabel('Nombre del espacio').fill('Estudio del Norte');
    const creation = await mutation(owner.page, '/api/workspaces', 'POST', () => button(modal, 'Crear espacio').click());
    const room = await creation.json();
    await modal.waitFor({ state: 'detached' });
    const site = { id: randomUUID(), workspaceId: room.id, name: 'Sitio compartido' };
    const archiveSite = { id: randomUUID(), workspaceId: second.id, name: 'Catálogo editorial' };
    for (const project of [site, archiveSite])
      await owner.client.request('/api/sites', { method: 'POST', data: project, status: 201 });
    await verifyDirectory(owner, [{ ...room, role: 'admin' }, { ...second, role: 'admin' }]);
    await settings(owner, room, 'admin');
    const canonical = await selectAppearance(initialRole(owner.page));
    await checkInviteLayout(owner.page, canonical);
    assert.equal(await owner.page.locator('dialog:modal').count(), 0);
    await team(owner, room);
    await button(owner.page, 'Invitar miembro').click();
    const inviteDialog = owner.page.getByRole('dialog', { name: 'Invitar miembro a ' + room.name, exact: true });
    const inviteEmail = inviteDialog.getByRole('textbox', { name: 'Correo electrónico', exact: true });
    const inviteRole = inviteDialog.getByRole('combobox', { name: 'Rol', exact: true });
    const permission = inviteDialog.getByRole('switch', { name: 'Puede publicar', exact: true });
    const roleList = inviteDialog.getByRole('listbox', { name: 'Rol', exact: true });
    await inviteEmail.waitFor();
    await focused(owner.page, inviteEmail);
    assert.deepEqual(await selectAppearance(inviteRole), canonical);
    assert.equal(await inviteRole.innerText(), roles.reviewer);
    assert.equal(await permission.getAttribute('aria-readonly'), 'true');
    const groups = [
      ['Acceso completo', ['admin', 'site-manager', 'designer']],
      ['Acceso limitado', ['marketer', 'content-editor']],
      ['Acceso gratuito', ['reviewer']],
    ];
    for (const [name, ids] of groups) {
      for (const id of ids) {
        await inviteRole.click();
        const group = roleList.getByRole('group', { name, exact: true });
        assert.equal(await group.getByRole('option').count(), ids.length);
        const item = group.getByRole('option', { name: roles[id], exact: true });
        assert(await item.evaluate(node => !!document.getElementById(node.getAttribute('aria-describedby'))?.textContent.trim()));
        await item.click();
        assert.equal(await inviteRole.innerText(), roles[id]);
        assert.equal(await permission.isChecked(), name === 'Acceso completo');
      }
    }
    await inviteRole.press('ArrowDown');
    await inviteRole.press('Home');
    await inviteRole.press('Escape');
    await roleList.waitFor({ state: 'hidden' });
    assert.equal(await inviteRole.innerText(), roles.reviewer);
    await focused(owner.page, inviteRole);
    await inviteRole.press('ArrowUp');
    await inviteRole.press('Home');
    await inviteRole.press('ArrowDown');
    await inviteRole.press('Enter');
    assert.equal(await inviteRole.innerText(), roles['site-manager']);
    assert(await permission.isChecked());
    const wide = owner.page.viewportSize();
    for (const width of [wide.width, 320]) {
      await owner.page.setViewportSize({ width, height: wide.height });
      const [emailBox, roleBox, cancelBox, sendBox] = await Promise.all([
        inviteEmail.boundingBox(), inviteRole.boundingBox(),
        button(inviteDialog, 'Cancelar').boundingBox(), button(inviteDialog, 'Invitar').boundingBox(),
      ]);
      assert(roleBox.y > emailBox.y + emailBox.height && Math.abs(roleBox.x - emailBox.x) <= 1);
      assert(cancelBox.y > roleBox.y + roleBox.height && Math.abs(sendBox.y - cancelBox.y) <= 1);
      assert(cancelBox.x + cancelBox.width <= sendBox.x && sendBox.x + sendBox.width <= width);
      if (screenshotDir) await owner.page.screenshot({ path: join(screenshotDir, 'invite-' + width + '.png'), animations: 'disabled' });
      await inviteRole.click();
      await roleList.waitFor();
      const popupBox = await roleList.boundingBox();
      assert(popupBox && Math.abs(popupBox.width - roleBox.width) <= 1 && popupBox.x >= 0 && popupBox.x + popupBox.width <= width + 1);
      if (screenshotDir) await owner.page.screenshot({ path: join(screenshotDir, 'roles-' + width + '.png'), animations: 'disabled' });
      if (width === 320) {
        await inviteRole.press('End');
        await inviteRole.press('Enter');
        await inviteRole.click();
        await eventually(() => roleList.evaluate(list => {
          const option = list.querySelector('[aria-selected=true]').getBoundingClientRect();
          const bounds = list.getBoundingClientRect();
          return option.top >= bounds.top - 1 && option.bottom <= bounds.bottom + 1;
        }), 'The selected role must be visible when the narrow picker opens.');
      }
      await inviteRole.press('Escape');
    }
    await owner.page.setViewportSize(wide);
    await button(inviteDialog, 'Cancelar').click();
    await inviteDialog.waitFor({ state: 'detached' });
    await focused(owner.page, button(owner.page, 'Invitar miembro'));

    const adminLink = await inviteFromSettings(owner, room, admin, 'admin');
    const filters = owner.page.getByRole('group', { name: 'Filtrar el equipo' });
    await filters.getByRole('combobox', { name: 'Filtrar por estado' }).selectOption('pending');
    await memberLine(owner.page, admin.email).waitFor();
    await memberLine(owner.page, owner.email).waitFor({ state: 'hidden' });
    await filters.getByRole('combobox', { name: 'Filtrar por rol' }).selectOption('designer');
    await button(owner.page, 'Limpiar filtros').click();
    await memberLine(owner.page, owner.email).waitFor();
    await joinInBrowser(admin, room, adminLink);
    const designerLink = await inviteFromSettings(owner, room, designer, 'designer');
    await joinInBrowser(designer, room, designerLink);
    await settings(owner, second, 'admin');
    const secondLink = await inviteFromSettings(owner, second, admin, 'designer');
    await joinInBrowser(admin, second, secondLink);
    await verifyDirectory(admin, [{ ...room, role: 'admin' }, { ...second, role: 'designer' }]);

    await settings(admin, room, 'admin');
    const description = 'Diseño editorial y proyectos del estudio.';
    await nameField(admin.page).fill('Estudio Norte');
    await descriptionField(admin.page).fill(description);
    await initialRole(admin.page).selectOption('content-editor');
    await mutation(admin.page, roomPath(room), 'PATCH', () => button(admin.page, 'Guardar cambios').click());
    room.name = 'Estudio Norte';
    const persisted = await owner.client.json(roomPath(room));
    assert.deepEqual([persisted.name, persisted.description, persisted.defaultInviteRole], [room.name, description, 'content-editor']);
    await admin.page.reload();
    await descriptionField(admin.page).waitFor();
    assert.equal(await descriptionField(admin.page).inputValue(), description);
    assert.equal(await initialRole(admin.page).inputValue(), 'content-editor');
    await settings(admin, second, 'designer');
    assert.equal(await initialRole(admin.page).count(), 0);
    assert.equal((await admin.client.json(roomPath(second))).defaultInviteRole, 'reviewer');
    await settings(admin, room, 'admin');
    assert.equal(await descriptionField(admin.page).inputValue(), description);
    const cmsLink = await inviteFromSettings(admin, room, cms, 'content-editor', true);
    await joinInBrowser(cms, room, cmsLink);
    const revokedLink = await inviteFromSettings(admin, room, outsider, 'designer');
    const pending = (await admin.client.json(roomPath(room) + '/members')).invites.find((i) => i.email === outsider.email);
    assert(pending);
    await mutation(admin.page, roomPath(room) + '/invites/' + pending.id, 'DELETE', () => button(memberLine(admin.page, outsider.email), 'Revocar').click());
    await outsider.client.request('/api/invitations/accept', {
      method: 'POST', data: { token: revokedLink.hash.slice('#invitacion='.length) }, status: 404,
    });
    console.log('Passed owner and delegated administration, invitation acceptance and pending invitation revocation.');

    await Promise.all([
      verifyDirectory(owner, [{ ...room, role: 'admin' }, { ...second, role: 'admin' }]),
      verifyDirectory(designer, [{ ...room, role: 'designer' }]),
      verifyDirectory(cms, [{ ...room, role: 'content-editor' }]),
      verifyDirectory(outsider, [{ ...privateRoom, role: 'admin' }]),
    ]);
    await Promise.all([
      readOnlySettings(designer, room, 'designer'),
      readOnlySettings(cms, room, 'content-editor'),
      readOnlySettings(admin, second, 'designer'),
    ]);
    await blockedWorkspace(outsider, room);
    console.log('Passed membership filtering and read-only settings for both editor roles across independent sessions.');

    await directory(admin);
    await selectWorkspace(admin.page, room.id);
    await admin.page.waitForURL((u) => u.hash === sitesHash(room));
    await button(admin.page, 'Abrir sitio en Forma · ' + site.name).waitFor();
    assert.equal(await button(admin.page, 'Abrir sitio en Forma · ' + archiveSite.name).count(), 0);
    await directory(admin);
    await button(row(admin.page, second), 'Abrir sitios de ' + second.name).click();
    await admin.page.waitForURL((u) => u.hash === sitesHash(second));
    await button(admin.page, 'Abrir sitio en Forma · ' + archiveSite.name).waitFor();
    assert.equal(await button(admin.page, 'Abrir sitio en Forma · ' + site.name).count(), 0);
    assert.equal(await activeWorkspace(admin.page), second.id);
    await directory(admin);
    if (screenshotDir) await admin.page.screenshot({ path: join(screenshotDir, 'desktop.png'), animations: 'disabled' });
    await admin.page.setViewportSize({ width: 390, height: 844 });
    await admin.page.reload();
    await table(admin.page).waitFor();
    assert(await admin.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await admin.page.locator('.account-topbar').count(), 1);
    assert(await admin.page.evaluate(() => !document.elementFromPoint(innerWidth / 2, innerHeight - 60)?.closest('.account-topbar')));
    if (screenshotDir) {
      await admin.page.evaluate(() => document.fonts.ready.then(() => true));
      await admin.page.screenshot({ path: join(screenshotDir, 'mobile.png'), animations: 'disabled' });
    }
    const roomName = button(row(admin.page, room), 'Abrir sitios de ' + room.name);
    const roomActions = rowActions(admin.page, room);
    await roomName.focus();
    await admin.page.keyboard.press('Tab');
    await focused(admin.page, roomActions);
    await admin.page.keyboard.press('Enter');
    await focused(admin.page, action(admin.page, room, 'Ver ajustes'));
    await admin.page.keyboard.press('Enter');
    await admin.page.waitForURL((u) => u.hash === settingsHash(room));
    await nameField(admin.page).waitFor();
    if (screenshotDir) console.log('Directory screenshots: ' + screenshotDir);
    console.log('Passed row navigation, workspace selection, mobile layout and keyboard access to row settings.');
    await checkArchiving(admin, cms, room, site, screenshotDir);
    console.log('Passed archive cancellation, shared visibility, permission checks and restoration with the original site.');

    await team(admin, room);
    const teamSearch = admin.page.getByRole('main').getByRole('searchbox');
    await teamSearch.fill(designer.email);
    const designLine = memberLine(admin.page, designer.email);
    await designLine.waitFor();
    await memberLine(admin.page, cms.email).waitFor({ state: 'hidden' });
    assert.deepEqual(await selectAppearance(designLine.getByRole('combobox', { name: /^Rol de / })), canonical);
    await mutation(admin.page, roomPath(room) + '/members/' + designer.client.id, 'PATCH', () =>
      designLine.getByRole('combobox', { name: /^Rol de / }).selectOption('content-editor'));
    await verifyDirectory(designer, [{ ...room, role: 'content-editor' }]);
    await admin.client.request(roomPath(room) + '/members/' + owner.client.id, {
      method: 'PATCH', data: { role: 'designer' }, status: 409,
    });
    await mutation(admin.page, roomPath(room) + '/members/' + designer.client.id, 'DELETE', () => button(designLine, 'Retirar acceso').click());
    await blockedWorkspace(designer, room);
    await verifyDirectory(designer, []);

    await owner.client.request('/api/sites/' + site.id + '/invites', { method: 'POST', data: { email: outsider.email, role: 'admin' } });
    const siteLink = await outsider.client.mailbox(outsider.email, 'Invitación a un sitio');
    await outsider.client.request('/api/invitations/accept', { method: 'POST', data: { token: siteLink.hash.slice('#invitacion='.length) } });
    assert.equal((await outsider.client.json('/api/sites/' + site.id)).role, 'admin');
    await outsider.page.goto(origin + '/' + sitesHash(outsider.personal));
    await button(outsider.page, 'Abrir sitio en Forma · Sitio compartido').waitFor();
    await team(outsider, outsider.personal);
    await memberLine(outsider.page, outsider.email).waitFor();
    assert.equal(await memberLine(outsider.page, owner.email).count(), 0);
    await verifyDirectory(outsider, [{ ...privateRoom, role: 'admin' }]);
    await blockedWorkspace(outsider, room);
    await designer.client.request('/api/sites/' + site.id, { status: 404 });
    await teamSearch.fill(admin.email);
    await mutation(admin.page, roomPath(room) + '/members/' + admin.client.id, 'PATCH', () =>
      memberLine(admin.page, admin.email).getByRole('combobox', { name: /^Rol de / }).selectOption('designer'));
    await admin.page.getByRole('alert').filter({ hasText: /Necesitas el rol de administrador para gestionar el equipo/ }).waitFor();
    assert.equal(await nav(admin.page, 'Mi equipo').count(), 0);
    await settings(admin, room, 'designer');
    assert.equal(await nameField(admin.page).count(), 0);
    assert.equal(await button(admin.page, 'Invitar').count(), 0);
    await admin.client.request(roomPath(room), { method: 'PATCH', data: { name: 'Editar' }, status: 403 });
    const personal = designer.personal;
    await directory(designer);
    await rowActions(designer.page, personal).click();
    await action(designer.page, personal, 'Archivar espacio').click();
    const confirm = designer.page.getByRole('dialog', { name: 'Archivar espacio', exact: true });
    await mutation(designer.page, roomPath(personal), 'PATCH', () => button(confirm, 'Archivar espacio').click());
    await confirm.waitFor({ state: 'hidden' });
    await designer.page.goto(origin + '/#/sitios');
    await designer.page.waitForURL(url => url.hash === '#/espacios');
    await button(designer.page, 'Seleccionar espacio').waitFor();
    assert.equal(await designer.page.getByRole('combobox', { name: 'Estado de los espacios' }).inputValue(), 'archived');
    await rowActions(designer.page, personal).click();
    await mutation(designer.page, roomPath(personal), 'PATCH', () => action(designer.page, personal, 'Restaurar espacio').click());
    await row(designer.page, personal).waitFor();
    assert.equal(await activeWorkspace(designer.page), personal.id);
    assert.deepEqual(errors, []);
    console.log('Passed member role changes, ownership protection, revocation and individual site access without workspace access.');
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  const message = String(error.stack || error).replace(/(#invitacion=|[?&]token=)[^\s"'&]+/gi, '$1[redacted]');
  console.error(message);
  process.exitCode = 1;
});
