import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

const roles = ['admin', 'site-manager', 'designer', 'marketer', 'content-editor', 'reviewer'];
const full = new Set(['admin', 'site-manager', 'designer']);
const segments = ['diseno', 'cms', 'revision'];
const site = randomUUID();
const path = '/api/sites/' + site;
const hash = segment => '#/sitios/' + site + '/' + segment;
const button = (page, name) => page.getByRole('button', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const name = 'Superficies de rol';
const draftHeading = 'Este título está en el borrador de Forma';
const component = 'Bloque editorial';
const record = 'Registro de demostración';
const timeout = 25_000;

class FixtureAccount extends Browser {
  async request(url, options) {
    if (url !== '/api/auth/sign-up/email') return super.request(url, options);
    for (let attempt = 0; attempt < 6; attempt++) {
      const response = await super.request(url, { ...options, status: [200, 429] });
      if (response.ok) return response;
      const seconds = Number(response.headers.get('Retry-After') || response.headers.get('X-Retry-After') || 10);
      await response.body?.cancel();
      await new Promise(resolve => setTimeout(resolve, Math.max(1, seconds) * 1000 + 100));
    }
    throw new Error('The local registration quota did not reopen.');
  }
}

async function fixture() {
  const clients = Object.fromEntries(roles.map(role => [role, new FixtureAccount()]));
  const email = role => 'role-ui-' + role + '-' + runId + '@example.test';
  for (const role of roles)
    await register(clients[role], email(role), randomBytes(24).toString('base64url'));
  const owner = clients.admin;
  const workspace = await owner.json('/api/workspaces', { method: 'POST', status: 201, data: { name } });
  await owner.request('/api/sites', { method: 'POST', status: 201, data: { id: site, workspaceId: workspace.id, name } });
  const page = { id: 'home', name: 'Inicio', frames: [{ component: {
    type: 'wrapper', formaPage: { id: 'home', name: 'Inicio', path: '/', seoTitle: '', description: '' },
    components: [{ tagName: 'h1', type: 'text', components: [{ type: 'textnode', content: draftHeading }] }],
  } }] };
  const values = {
    settings: { name, domain: '', hosting: 'static', language: 'es' },
    pages: ['home'], 'page/home': page, 'design/styles': [], 'design/assets': [],
    'design/symbols': [{ tagName: 'section', name: component, attributes: { id: 'role-banner' }, __symbols: [],
      components: [{ tagName: 'h2', type: 'text', attributes: { id: 'role-banner-title' }, __symbols: [],
        components: [{ type: 'textnode', content: 'Contenido reutilizable' }] }] }],
    collections: ['stories'], 'schema/stories': { id: 'stories', name: 'Historias', fields: [
      { key: 'title', name: 'Título', type: 'text' },
      { key: 'cover', name: 'Portada', type: 'image' },
    ] },
    'entries/stories': ['story'], 'entry/stories/story': { id: 'story', slug: 'nota', values: { title: record,
      cover: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1HsAAAAASUVORK5CYII=' } },
  };
  await owner.request(path + '/sync', { method: 'POST', data: {
    id: randomUUID(), edits: Object.entries(values).map(([key, value]) => edit(key, 0, value)),
  } });
  for (const role of roles.slice(1)) {
    // Exercise both inherited and direct grants without granting workspace membership to site-only reviewers/managers.
    const direct = role === 'reviewer' || role === 'site-manager';
    const base = direct ? path : '/api/workspaces/' + workspace.id;
    await owner.request(base + '/invites', { method: 'POST', data: { email: email(role), role } });
    const invite = await clients[role].mailbox(email(role), 'Invitación');
    const token = new URLSearchParams(invite.hash.slice(1)).get('invitacion');
    assert(token);
    await clients[role].request('/api/invitations/accept', { method: 'POST', data: { token } });
    assert.equal((await clients[role].json(path)).role, role);
  }
  return clients;
}

async function docs(owner) {
  const map = new Map();
  const query = new URLSearchParams({ since: '0' });
  for (;;) {
    const result = await owner.json(path + '/sync?' + query);
    for (const row of result.rows) if (row.value !== null) map.set(row.key, JSON.parse(row.value));
    if (!result.after) return map;
    query.set('until', String(result.until));
    query.set('after', result.after);
  }
}

const design = map => Object.fromEntries([...map].filter(([key]) =>
  key === 'pages' || key === 'settings' || key === 'collections' || /^(page|design|schema)\//.test(key)));

async function waitForData(read, message) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await read();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.fail(message);
}

async function visit(page, role, requested) {
  const expected = full.has(role) ? requested : {marketer:'diseno','content-editor':'cms',reviewer:'revision'}[role];
  await page.goto(origin + '/' + hash(requested), { waitUntil: 'domcontentloaded' });
  await page.waitForURL(url => url.hash === hash(expected));
  if (expected === 'revision') await heading(page, 'Revisión').waitFor();
  else if (expected === 'cms') await heading(page, 'Colecciones CMS').waitFor();
  else if (role === 'marketer') await button(page, 'Nueva página').waitFor();
  else await page.locator('iframe.gjs-frame:visible').first().waitFor();
  return expected;
}

async function roleSurfaces(page, role) {
  for (const segment of segments) {
    const effective = await visit(page, role, segment);
    if (full.has(role) && effective === 'diseno') {
      const publish = button(page, 'Publicar');
      await publish.click();
      const panel = page.getByRole('dialog', { name: 'Destinos de publicación' });
      await panel.waitFor();
      assert.equal(await button(panel, 'Publicar en destinos seleccionados').isEnabled(), false,
        'The provider-free fixture must not submit a deployment');
      await button(panel, 'Cerrar').click();
    } else if (!full.has(role)) {
      assert.equal(await button(page, 'Publicar').count(), 0, role + ' must not be offered publishing');
      assert.equal(await button(page, 'Deshacer').count(), 0, role + ' must not mount design history');
      assert.equal(await page.locator('iframe.gjs-frame:visible').count(), 0, role + ' must not mount the design canvas');
    }
  }
  await page.goto(origin + '/' + hash('ajustes'), { waitUntil: 'domcontentloaded' });
  if (role === 'admin' || role === 'site-manager') {
    await page.getByRole('navigation', { name: 'Ajustes del sitio' }).waitFor();
    const title = page.getByRole('textbox', { name: 'Nombre del sitio' }).and(page.locator('input:enabled'));
    assert.equal(await title.inputValue(), name);
  } else {
    await page.getByRole('alert').filter({ hasText: /administrador o gestor de sitios/ }).waitFor();
    assert.equal(await page.getByRole('textbox', { name: 'Nombre del sitio' }).count(), 0);
  }
}

async function editContent(page, owner) {
  await visit(page, 'content-editor', 'cms');
  const before = await docs(owner);
  assert.equal(await button(page, 'Nueva colección').count(), 0);
  assert.equal(await button(page, 'Ajustes de colección').count(), 0);
  await button(page, record).click();
  const updated = 'Título actualizado desde contenido';
  await page.getByRole('textbox', { name: 'Título', exact: true }).fill(updated);
  await button(page, 'Guardar registro').click();
  await button(page, updated).waitFor();
  await waitForData(async () => (await docs(owner)).get('entry/stories/story')?.values.title === updated,
    'The changed record did not reach D1');
  await page.reload();
  await button(page, updated).waitFor();
  const after = await docs(owner);
  assert.equal(after.get('entry/stories/story').values.cover, before.get('entry/stories/story').values.cover);
  assert.deepEqual(design(after), design(before), 'Saving the CMS entry changed the design or schema');
}

async function reviewDraft(page, owner, actor) {
  await visit(page, 'reviewer', 'diseno');
  const before = design(await docs(owner));
  await page.frameLocator('iframe[title="Borrador del sitio"]').getByRole('heading', { name: draftHeading }).waitFor();
  await button(page, 'Nuevo comentario').click();
  const comment = 'Revisé el título del borrador.';
  await page.getByRole('textbox', { name: 'Escribir un comentario' }).fill(comment);
  await button(page, 'Comentar').click();
  await page.getByText(comment, { exact: true }).first().waitFor();
  await waitForData(async () => [...(await docs(owner))].some(([key, message]) =>
    key.startsWith('message/home/') && message.text === comment && message.authorId === actor),
    'The authenticated reviewer comment did not reach D1');
  await page.reload();
  await page.getByText(comment, { exact: true }).first().waitFor();
  assert.deepEqual(design(await docs(owner)), before, 'Posting a review comment changed the design');
}

async function composePage(page, owner) {
  await visit(page, 'marketer', 'cms');
  const before = await docs(owner);
  await button(page, 'Nueva página').click();
  const dialog = page.getByRole('dialog', { name: 'Crear página' });
  const campaign = 'Campaña editorial';
  await dialog.getByRole('textbox', { name: 'Nombre de la página' }).fill(campaign);
  await dialog.getByRole('textbox', { name: 'Ruta de la página' }).fill('/campana-editorial/');
  await dialog.getByRole('checkbox', { name: component }).check();
  const [response] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === path + '/pages/compose' && response.request().method() === 'POST'),
    button(dialog, 'Crear página').click(),
  ]);
  assert(response.ok(), 'The page composition command returned HTTP ' + response.status());
  const { pageId } = await response.json();
  await dialog.waitFor({ state: 'hidden' });
  await page.reload();
  const chooser = page.getByRole('combobox', { name: 'Página del sitio' });
  await chooser.selectOption({ label: campaign });
  await page.frameLocator('iframe[title="Borrador del sitio"]')
    .getByRole('heading', { name: 'Contenido reutilizable' }).waitFor();
  const after = await docs(owner);
  assert(after.get('pages').includes(pageId));
  const wrapper = after.get('page/' + pageId).frames[0].component;
  assert.equal(wrapper.formaPage.path, '/campana-editorial/');
  assert.equal(wrapper.components[0].__symbol, 'role-banner');
  assert.deepEqual(after.get('page/home'), before.get('page/home'));
}

async function main() {
  await requireLocalSmoke();
  const clients = await fixture();
  const browser = await chromium.launch({
    executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true, args: ['--disable-dev-shm-usage'],
  });
  try {
    // Limited users must be able to save an older sparse snapshot before
    // a full editor has ever opened or reserialized the site.
    for (const role of ['content-editor', 'reviewer', 'marketer', ...full]) {
      const context = await browser.newContext({ locale: 'es-UY', viewport: { width: 1340, height: 850 } });
      try {
        await context.addCookies([...clients[role].cookies].filter(([, value]) => value).map(([name, value]) =>
          ({ name, value, url: origin })));
        const page = await context.newPage();
        page.setDefaultTimeout(timeout);
        const errors = [];
        page.on('pageerror', error => errors.push(error.name + ': ' + error.message.slice(0, 140)));
        await roleSurfaces(page, role);
        if (role === 'marketer') await composePage(page, clients.admin);
        if (role === 'content-editor') await editContent(page, clients.admin);
        if (role === 'reviewer') await reviewDraft(page, clients.admin, clients.reviewer.id);
        assert.deepEqual(errors, [], 'Unexpected browser error for ' + role);
        console.log('Passed role surfaces for ' + role + '.');
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}

await main().catch(error => { console.error(error.message); process.exitCode = 1; });
