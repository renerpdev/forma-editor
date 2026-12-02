import assert from 'node:assert/strict';

export const workspaceTrigger = (page) => page.getByRole('button', { name: /^Cambiar de espacio, / });
export const workspacePopup = (page) => page.getByRole('dialog', { name: 'Selector de espacios', exact: true });
export const workspaceChoices = (page) => workspacePopup(page).getByRole('group', { name: 'Espacios disponibles', exact: true });
export const workspaceSearch = (page) => workspacePopup(page).getByRole('searchbox', { name: 'Buscar espacios', exact: true });
export const accountMenu = (page) => page.getByRole('menu', { name: 'Cuenta', exact: true });
export const accountItem = (page, name) => accountMenu(page).getByRole('menuitem', { name, exact: true });
export const createDialog = (page) => page.getByRole('dialog', { name: 'Crear espacio de trabajo', exact: true });

export async function openWorkspacePopup(page) {
  if (!(await workspacePopup(page).isVisible())) await workspaceTrigger(page).click();
  await workspaceSearch(page).waitFor();
  return workspacePopup(page);
}

export async function closeWorkspacePopup(page) {
  await page.keyboard.press('Escape');
  await workspacePopup(page).waitFor({ state: 'hidden' });
}

export async function activeWorkspace(page) {
  await openWorkspacePopup(page);
  const id = await workspaceChoices(page).locator('button[aria-current=true]').getAttribute('value');
  assert(id);
  await closeWorkspacePopup(page);
  return id;
}

export async function selectWorkspace(page, id) {
  await openWorkspacePopup(page);
  assert.match(id, /^[\w-]+$/);
  await workspaceChoices(page).locator('button[value="' + id + '"]').click();
  await page.waitForURL((u) => u.hash === '#/espacios/' + id + '/sitios');
  await workspacePopup(page).waitFor({ state: 'hidden' });
}

export async function openAccountMenu(page) {
  if (!(await accountMenu(page).isVisible())) await page.getByRole('button', { name: 'Menú de cuenta', exact: true }).click();
  await accountMenu(page).waitFor();
}

export async function assertReachable(control) {
  await control.waitFor();
  assert(await control.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const hit = document.elementFromPoint((bounds.left + bounds.right) / 2, (bounds.top + bounds.bottom) / 2);
    return bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth + 1 && bounds.bottom <= innerHeight + 1 &&
      !!hit && element.contains(hit);
  }), 'The control is clipped, outside the viewport or covered by another element.');
}

export async function checkCreateDialog(page, width) {
  const dialog = createDialog(page);
  await dialog.waitFor();
  assert.equal(await page.locator('dialog[aria-label="Crear espacio de trabajo"]').count(), 1);
  const geometry = await dialog.evaluate((element) => {
    const heading = element.querySelector('h2');
    const close = element.querySelector('button[aria-label="Cerrar diálogo"]');
    const range = document.createRange();
    range.selectNodeContents(heading);
    const title = range.getBoundingClientRect();
    const icon = close.getBoundingClientRect();
    const bounds = element.getBoundingClientRect();
    const textLines = [...range.getClientRects()].filter((rect) => rect.width > 0);
    return {
      lines: new Set(textLines.map((r) => Math.round(r.top))).size,
      gap: icon.left - title.right,
      closeWidth: icon.width,
      closeTop: icon.top - bounds.top,
      closeRight: bounds.right - icon.right,
      centerOffset: Math.abs((title.top + title.bottom - icon.top - icon.bottom) / 2),
      fits: bounds.left >= 0 && bounds.right <= innerWidth + 1,
    };
  });
  const info = 'Invalid dialog layout at ' + width + 'px: ' + JSON.stringify(geometry);
  assert.equal(geometry.lines, 1, info);
  assert(geometry.fits && geometry.gap >= 0 && geometry.closeWidth <= 52 && geometry.closeWidth > 0, info);
  assert(geometry.closeTop >= 0 && geometry.closeTop <= 32 && geometry.closeRight >= 0 && geometry.closeRight <= 32, info);
  assert(geometry.centerOffset <= 6, info);
  await assertReachable(dialog.getByRole('button', { name: 'Cerrar diálogo' }));
}

export function selectAppearance(select) {
  return select.evaluate((element) => {
    const style = getComputedStyle(element);
    return { appearance: style.appearance, image: style.backgroundImage, size: style.backgroundSize, repeat: style.backgroundRepeat };
  });
}

export async function selectInvitationRole(dialog, name) {
  await dialog.getByRole('combobox', { name: 'Rol', exact: true }).click();
  await dialog.getByRole('listbox', { name: 'Rol', exact: true }).getByRole('option', { name, exact: true }).click();
}

export async function checkInviteLayout(page, canonical) {
  const email = page.getByRole('textbox', { name: 'Correo electrónico', exact: true });
  const role = page.getByRole('combobox', { name: 'Rol', exact: true });
  const submit = page.getByRole('button', { name: 'Invitar', exact: true });
  const controls = await Promise.all([email.boundingBox(), role.boundingBox(), submit.boundingBox()]);
  assert(controls.every(Boolean), 'All invitation controls should be visible.');
  const heights = controls.map((r) => r.height);
  const bottoms = controls.map((r) => r.y + r.height);
  assert(Math.max(...heights) - Math.min(...heights) <= 1, 'Invitation control heights differ: ' + heights.join(', '));
  assert(Math.max(...bottoms) - Math.min(...bottoms) <= 1, 'Invitation controls are not bottom aligned: ' + bottoms.join(', '));
  assert.equal(canonical.appearance, 'none');
  assert.notEqual(canonical.image, 'none');
  assert.deepEqual(await selectAppearance(role), canonical, 'The invite role should use the settings select chevron.');
}
