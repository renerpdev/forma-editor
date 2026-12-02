import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const heading = (scope, name) => scope.getByRole('heading', { name, exact: true });

async function holdRead(page, path) {
  const gate = Promise.withResolvers();
  const match = url => url.pathname === path;
  const entered = page.waitForRequest(request => request.method() === 'GET' && match(new URL(request.url())));
  void entered.catch(() => {});
  const pending = [];
  const handle = route => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = gate.promise.then(() => route.continue());
    pending.push(response);
    return response;
  };
  await page.route(match, handle);
  let released = false;
  return { entered, release: async () => {
    if (released) return;
    released = true;
    gate.resolve();
    await Promise.allSettled(pending);
    await page.unroute(match, handle);
  } };
}

async function disabled(locator) {
  await locator.waitFor();
  assert(await locator.isDisabled(), 'Expected a visible disabled control while its value was unknown');
}

export async function runSmoke() {
  await requireLocalSmoke();
  const screenshots = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(), 'forma-settings-loading-')) : undefined;
  const owner = new Browser();
  await register(owner, 'settings-load-' + runId + '@example.test', randomBytes(24).toString('base64url'));
  await owner.json('/api/workspaces');
  const siteId = randomUUID(), name = 'Sitio de carga diferida';
  const spaceEndpoint = '/api/workspaces/' + owner.id, siteEndpoint = '/api/sites/' + siteId;
  await owner.request('/api/sites', { method: 'POST', status: 201, data: { id: siteId, workspaceId: owner.id, name } });
  const home = { id: 'home', name: 'Inicio', path: '/', seoTitle: '', description: '' };
  await owner.request(siteEndpoint + '/sync', { method: 'POST', data: { id: randomUUID(), edits: [
    edit('settings', 0, { name, domain: '', hosting: 'static', language: 'es-UY' }),
    edit('pages', 0, ['home']),
    edit('page/home', 0, { id: 'home', name: 'Inicio', frames: [{ component: { type: 'wrapper', formaPage: home, components: [] } }] }),
  ] } });
  const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await context.addCookies([...owner.cookies].filter(([, value]) => value).map(([key, value]) => ({ name: key, value, url: origin })));
    const page = await context.newPage();
    const errors = [], requests = [];
    page.setDefaultTimeout(15_000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (request.method() === 'GET') requests.push(new URL(request.url()).pathname);
    });
    const siteActions = button(page, 'Acciones de ' + name);
    await page.goto(origin + '/#/espacios/' + owner.id + '/sitios');
    await siteActions.waitFor();
    const sidebar = page.getByRole('navigation', { name: 'Espacio de trabajo' });
    const sidebarNode = await sidebar.elementHandle();
    const teamTable = page.getByRole('table', { name: 'Miembros e invitaciones del espacio' });
    const teamRead = await holdRead(page, spaceEndpoint);
    const membersRead = await holdRead(page, spaceEndpoint + '/members');
    try {
      await button(sidebar, 'Mi equipo').click();
      await heading(page, 'Mi equipo').waitFor();
      await teamRead.entered;
      assert(await sidebarNode.evaluate(node => node.isConnected));
      assert(await page.getByRole('searchbox', { name: 'Buscar miembros' }).isVisible());
      assert(await teamTable.getByRole('columnheader', { name: 'Nombre' }).isVisible());
      assert(await teamTable.locator('tbody .settings-skeleton').count() > 0);
      await disabled(button(page, 'Invitar miembro'));
      assert(!requests.includes(spaceEndpoint + '/members'));
      if (screenshots) await page.screenshot({ path: join(screenshots, 'team-loading.png') });
      await teamRead.release();
      await membersRead.entered;
      assert(await teamTable.locator('tbody .settings-skeleton').count() > 0);
    } finally { await teamRead.release(); await membersRead.release(); }
    await teamTable.getByText('Smoke Forma').first().waitFor();
    assert(await button(page, 'Invitar miembro').isEnabled());
    await sidebarNode.dispose();

    const workspaceRead = await holdRead(page, spaceEndpoint);
    const role = page.getByRole('combobox', { name: 'Rol inicial de las invitaciones' });
    try {
      await button(sidebar, 'Ajustes del espacio').click();
      await heading(page, 'Ajustes del espacio').waitFor();
      await workspaceRead.entered;
      await disabled(page.getByRole('textbox', { name: 'Nombre del espacio de trabajo' }));
      await disabled(role);
      assert.equal(await role.locator('option:checked').textContent(), 'Cargando…');
      assert(await page.locator('.account-summary dd .settings-skeleton').count() >= 3);
      if (screenshots) await page.screenshot({ path: join(screenshots, 'workspace-loading.png') });
    } finally { await workspaceRead.release(); }
    await role.locator('option:checked:not([value=""])').waitFor({ state: 'attached' });
    await button(sidebar, 'Mi equipo').click();
    await teamTable.getByText('Smoke Forma').first().waitFor();
    assert.equal(requests.filter(path => path === spaceEndpoint + '/members').length, 1);
    await button(sidebar, 'Sitios').click();
    await siteActions.waitFor();

    const siteRead = await holdRead(page, spaceEndpoint);
    const sections = page.getByRole('navigation', { name: 'Ajustes del sitio' });
    const language = page.getByRole('textbox', { name: 'Idioma del sitio' });
    try {
      await siteActions.click();
      await page.getByRole('menuitem', { name: 'Ajustes', exact: true }).click();
      await disabled(language);
      await siteRead.entered;
      await disabled(button(page, 'Guardar cambios'));
      await button(sections, 'SEO').click();
      await heading(page, 'Optimización para buscadores').waitFor();
      await disabled(page.getByRole('textbox', { name: 'URL base canónica' }));
      await button(sections, 'Publicación').click();
      await disabled(page.getByRole('combobox', { name: 'Dominio de producción' }));
      await button(sections, 'Acceso al sitio').click();
      await page.getByRole('table', { name: 'Miembros e invitaciones del sitio' }).getByRole('columnheader', { name: 'Rol' }).waitFor();
      await button(sections, 'Formularios').click();
      await disabled(page.getByRole('combobox', { name: 'Filtrar por formulario' }));
      await page.getByRole('link', { name: 'Configuración', exact: true }).click();
      await disabled(page.getByRole('combobox', { name: 'Protección CAPTCHA' }));
      await heading(page, 'Notificaciones por correo').waitFor();
      if (screenshots) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.screenshot({ path: join(screenshots, 'forms-loading-mobile.png') });
        await page.setViewportSize({ width: 1280, height: 900 });
      }
      await button(sections, 'Fuentes').click();
      await heading(page, 'Fuentes instaladas').waitFor();
      await disabled(button(page, 'Subir archivo'));
      await button(sections, 'Integraciones').click();
      await heading(page, 'Apps conectadas').waitFor();
      await disabled(button(page, 'Buscar apps'));
      await button(sections, 'Respaldos').click();
      await disabled(button(page, 'Nuevo respaldo'));
      await disabled(button(page, 'Descargar respaldo editable'));
      await button(sections, 'General').click();
      await disabled(language);
      const sectionReads = ['/members', '/integrations', '/forms/submissions', '/fonts', '/publication-domains', '/backups', '/sync'];
      assert.deepEqual(requests.filter(path => sectionReads.some(endpoint =>
        path === siteEndpoint + endpoint || path.startsWith(siteEndpoint + endpoint + '/'))), []);
      assert.equal(await page.locator('.forma-loading').count(), 0);
    } finally { await siteRead.release(); }
    await page.waitForFunction(() => [...document.querySelectorAll('input')].some(input => input.value === 'es-UY' && !input.disabled));
    assert(await language.isEnabled());
    assert.deepEqual(errors, []);
    if (screenshots) console.log('Loading screenshots: ' + screenshots);
    console.log('Workspace, team and site settings preserve their controls during permission and data loads and reuse member reads.');
  } finally { await browser.close(); }
}
