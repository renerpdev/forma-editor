import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const launch = page => button(page, 'Abrir asistente de Forma');
const panel = page => page.getByRole('dialog', { name: 'Asistente de Forma', exact: true });
const question = dialog => dialog.getByRole('textbox', { name: 'Tu pregunta sobre Forma' });
const gridQuestion = '¿Cómo hago un diseño de tres columnas?';
const data = (surface, text = gridQuestion) => ({ question: text, context: { surface }, history: [] });
const refImage = { name: 'referencia.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1HsAAAAASUVORK5CYII=', 'base64') };

async function checkLauncherCorner(page, inset) {
  const distances = await page.locator('.forma-assistant .help-launcher').evaluate(launcher => {
    const { right, bottom } = launcher.getBoundingClientRect();
    return [innerWidth - right, innerHeight - bottom];
  });
  assert.deepEqual(distances, [inset, inset]);
}

async function checkLauncherDrag(page, workspaceId) {
  const designUrl = page.url();
  const bubble = page.locator('.help-launcher'), chat = panel(page);
  async function move(left, top) {
    const { x, y, width, height } = await bubble.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(left + width / 2, top + height / 2, { steps: 12 });
    const reached = await bubble.boundingBox();
    await page.mouse.up();
    assert(Math.abs(reached.x - left) < 1 && Math.abs(reached.y - top) < 1, 'Launcher follows the mouse while dragging.');
    return reached;
  }

  const first = await move(26, 30);
  assert.equal(await chat.isVisible(), false, 'Releasing a drag does not open the assistant.');
  await page.reload();
  await launch(page).waitFor();
  assert.deepEqual(await bubble.boundingBox(), first, 'The launcher position survives reload.');

  const center = { x: first.x + first.width / 2, y: first.y + first.height / 2 };
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 2, center.y + 1);
  await page.mouse.up();
  await chat.waitFor();
  assert.deepEqual(await bubble.boundingBox(), first, 'Small pointer movement still counts as a click.');
  assert((await chat.boundingBox()).y >= first.y + first.height, 'The chat opens below a launcher near the top.');

  const second = await move(1220, 730);
  assert(await chat.isVisible(), 'Dragging an open assistant keeps it open.');
  assert((await chat.boundingBox()).y + (await chat.boundingBox()).height <= second.y, 'The chat follows the launcher and fits above it.');
  await page.setViewportSize({ width: 390, height: 460 });
  for (const locator of [bubble, chat]) {
    const { x, y, width, height } = await locator.boundingBox();
    assert(x >= 0 && y >= 0 && x + width <= 390 && y + height <= 460, 'Launcher and chat stay within the resized window.');
  }
  await page.setViewportSize({ width: 1360, height: 900 });
  assert.deepEqual(await bubble.boundingBox(), second, 'Resizing does not overwrite the saved placement.');
  await button(chat, 'Cerrar asistente').click();
  await button(page, 'CMS').click();
  await page.locator('.forma-assistant[data-surface="cms"]').waitFor();
  assert.deepEqual(await bubble.boundingBox(), second, 'The launcher keeps its position across surfaces.');
  await page.goto(origin + '/#/espacios/' + workspaceId + '/sitios');
  await launch(page).waitFor();
  assert.deepEqual(await bubble.boundingBox(), second, 'The dashboard uses the same saved position.');
  await page.goto(designUrl);
  await page.locator('.forma-assistant[data-surface="design"]').waitFor();
  const canvas = page.locator('iframe.gjs-frame:visible').first();
  await canvas.waitFor();
  const frame = await canvas.boundingBox();
  async function dropOverCanvas(x, y, loseCapture = false) {
    const start = await bubble.boundingBox();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    if (loseCapture) await bubble.evaluate(button => button.addEventListener('pointermove', event => {
      button.releasePointerCapture(event.pointerId);
    }, { once: true }));
    await page.mouse.move(x, y, { steps: 4 });
    await page.mouse.up();
    await page.mouse.move(x + 30, y + 20);
    const drop = await bubble.boundingBox();
    assert(Math.abs(drop.x + drop.width / 2 - x) < 1 && Math.abs(drop.y + drop.height / 2 - y) < 1,
      loseCapture ? 'A drop over the canvas survives loss of pointer capture.' : 'The launcher stays where the mouse was released.');
    assert.equal(await chat.isVisible(), false);
    return drop;
  }
  await dropOverCanvas(frame.x + frame.width / 2, frame.y + frame.height / 3);
  const dropped = await dropOverCanvas(frame.x + frame.width / 3, frame.y + frame.height / 2, true);
  await page.reload();
  await launch(page).waitFor();
  assert.deepEqual(await bubble.boundingBox(), dropped, 'A quick drop over the canvas is saved.');
  await launch(page).focus();
  await launch(page).press('Enter');
  await chat.waitFor();
  await button(chat, 'Cerrar asistente').click();
}

async function browserPage(browser, actor) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  await context.addCookies([...actor.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
  const page = await context.newPage();
  page.setDefaultTimeout(14_000);
  return page;
}

export async function runSmoke({ config } = {}) {
  assert(config && process.env.FORMA_SMOKE_ORIGIN, 'The assistant smoke requires an isolated local worker.');
  await requireLocalSmoke();
  const owner = new Browser(), member = new Browser(), site = randomUUID();
  const email = 'assistant-member-' + runId + '@example.test';
  await register(owner, 'assistant-owner-' + runId + '@example.test', randomBytes(24).toString('base64url'));
  await register(member, email, randomBytes(24).toString('base64url'));
  const session = await owner.json('/api/session'), expected = session.user.aiAvailable ? 'ai' : 'guide';
  const workspace = '/api/workspaces/' + owner.id, base = '/api/sites/' + site;
  const siteHelp = base + '/ai/help', spaceHelp = workspace + '/ai/help';
  const design = base + '/ai/design';
  await owner.request('/api/sites', { method: 'POST', status: 201, data: { id: site, workspaceId: owner.id, name: 'Sitio de ayuda' } });
  const pageData = { id: 'home', name: 'Inicio', frames: [{ component: { type: 'wrapper',
    formaPage: { id: 'home', name: 'Inicio', path: '/', seoTitle: '', description: '' }, components: [
      { type: 'text', tagName: 'h2', name: 'private-assistant-fixture', attributes: { id: 'help-heading' },
        components: [{ type: 'textnode', content: 'private-assistant-fixture' }] },
    ] } }] };
  const resources = { pages: ['home'], 'page/home': pageData, settings: { name: 'Sitio de ayuda', domain: '', hosting: 'static' },
    'design/styles': [], collections: [] };
  await owner.request(base + '/sync', { method: 'POST', data: {
    id: randomUUID(), edits: Object.entries(resources).map(([key, value]) => edit(key, 0, value)),
  } });
  await new Browser().request(spaceHelp, { method: 'POST', status: 401, data: data('sites') });
  await member.request(siteHelp, { method: 'POST', status: 404, data: data('design') });
  await member.request(design, { status: 404 });
  await member.request(design, { method: 'POST', status: 404, data: {} });
  await member.request(spaceHelp, { method: 'POST', status: 404, data: data('sites') });
  await owner.request(siteHelp, { status: 405 });
  await owner.request(siteHelp, { method: 'POST', status: 400, data: data('design', 'x'.repeat(1601)) });
  await owner.request(siteHelp, { method: 'POST', status: 400, data: { ...data('design'), history: [{ role: 'system', content: 'unknown' }] } });
  assert.equal((await owner.json(spaceHelp, { method: 'POST', data: data('sites') })).source, expected);
  await owner.request(workspace + '/invites', { method: 'POST', data: { email, role: 'reviewer' } });
  const invite = await member.mailbox(email, 'Invitación');
  await member.request('/api/invitations/accept', { method: 'POST', data: { token: new URLSearchParams(invite.hash.slice(1)).get('invitacion') } });
  for (const role of ['admin', 'site-manager', 'designer', 'marketer', 'content-editor', 'reviewer']) {
    await owner.request(workspace + '/members/' + member.id, { method: 'PATCH', data: { role } });
    const status = ['admin', 'site-manager', 'designer'].includes(role) ? 200 : 403;
    await member.request(siteHelp, { method: 'POST', status, data: data('cms') });
    await member.request(spaceHelp, { method: 'POST', status, data: data('sites') });
    await member.request(design, { method: 'POST', status: status === 200 ? 400 : 403, data: {} });
    await member.request(design, { status });
  }
  const designRows = async () => (await owner.json(base + '/sync?since=0')).rows.filter(row => row.key === 'page/home' || row.key === 'settings');

  const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true });
  try {
    const page = await browserPage(browser, owner);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const limited = await browserPage(browser, member);
    await limited.goto(origin + '/#/espacios/' + owner.id + '/sitios');
    await limited.getByRole('heading', { name: 'Sitios', exact: true }).waitFor();
    assert.equal(await launch(limited).count(), 0);
    await limited.goto(origin + '/#/sitios/' + site + '/revision');
    await button(limited, 'Nuevo comentario').waitFor();
    assert.equal(await launch(limited).count(), 0);
    await owner.request(base + '/invites', { method: 'POST', data: { email, role: 'designer' } });
    const direct = await member.mailbox(email, 'Invitación');
    await member.request('/api/invitations/accept', { method: 'POST', data: { token: new URLSearchParams(direct.hash.slice(1)).get('invitacion') } });
    await member.request(siteHelp, { method: 'POST', data: data('design') });
    await member.request(spaceHelp, { method: 'POST', status: 403, data: data('sites') });
    await page.goto(origin + '/#/espacios/' + owner.id + '/sitios');
    await checkLauncherCorner(page, 14);
    await launch(page).click();
    await panel(page).getByText('¿En qué te ayudo?', { exact: true }).waitFor();
    await button(panel(page), '¿Cómo organizo mis sitios en carpetas?').click();
    await panel(page).locator('.help-answer-text').filter({ hasText: 'Mover a carpeta' }).waitFor();

    await page.goto(origin + '/#/sitios/' + site + '/diseno');
    const canvas = page.frameLocator('iframe.gjs-frame:visible').first();
    await canvas.locator('#help-heading').click();
    await checkLauncherCorner(page, 14);
    const before = await designRows();
    await launch(page).click();
    const chat = panel(page), input = question(chat);
    assert.equal(await button(chat, 'Editar diseño').count(), expected === 'ai' ? 1 : 0);
    const suggestions = chat.getByRole('group', { name: 'Preguntas sugeridas' });
    await chat.getByText('Diseño · Título', { exact: true }).waitFor();
    assert(await input.evaluate(field => field === document.activeElement));
    const screenshots = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(), 'forma-help-')) : '';
    if (screenshots) await chat.screenshot({ path: join(screenshots, 'sugerencias.png') });
    await button(chat, '¿Cómo uso este elemento?').click();
    await chat.locator('.help-answer-text').filter({ hasText: 'H1 a H6' }).waitFor();
    await suggestions.waitFor({ timeout: 3000 });
    await button(suggestions, gridQuestion).click();
    await chat.locator('.help-answer-text').filter({ hasText: 'repeat(3, minmax(0, 1fr))' }).waitFor();
    await suggestions.waitFor();
    await input.fill(expected === 'ai' ? '¿Qué pregunté antes?' : '¿Y dónde?');
    await input.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.help-answer-text').length === 3);
    assert((await chat.locator('.help-answer-text').last().innerText()).includes(expected === 'ai' ? gridQuestion : 'repeat(3, minmax(0, 1fr))'));
    await input.press('Escape');
    await chat.waitFor({ state: 'hidden' });
    assert(await launch(page).evaluate(node => node === document.activeElement));
    await launch(page).click();
    assert.equal(await chat.locator('.help-turn').count(), 3);
    await button(chat, 'Ampliar panel').click();
    assert((await chat.boundingBox()).width > 440);
    await checkLauncherCorner(page, 14);
    if (expected === 'ai') {
      await chat.locator('input[type=file]').setInputFiles(refImage);
      await input.fill('¿Cómo ajusto el elemento de esta captura?');
      await button(chat, 'Enviar consulta').click();
      await chat.getByText('Recibí la captura.', { exact: false }).waitFor();
    } else {
      assert.equal(await chat.locator('input[type=file]').count(), 0);
      await chat.getByText('Guía integrada', { exact: true }).waitFor();
    }
    await button(chat, 'Nueva conversación').click();
    await chat.getByRole('group', { name: 'Preguntas sugeridas' }).waitFor();
    assert.equal(await chat.locator('.help-turn').count(), 0);
    const released = Promise.withResolvers();
    await page.route('**/ai/help', async route => {
      await released.promise;
      await route.fulfill({ contentType: 'application/json', body: '{"answer":"Canceled response","source":"guide"}' }).catch(() => {});
    }, { times: 1 });
    const held = page.waitForRequest(request => request.url().endsWith('/ai/help'));
    await input.fill('¿Cómo edito una imagen?');
    await input.press('Enter');
    await held;
    assert.equal(await suggestions.count(), 0);
    await button(chat, 'Detener respuesta').click();
    released.resolve();
    assert.equal(await input.inputValue(), '¿Cómo edito una imagen?');
    assert.equal(await chat.locator('.help-answer-text').count(), 0);
    await page.route('**/ai/help', route => route.fulfill({ status: 503, contentType: 'application/json',
      body: JSON.stringify({ message: 'Error temporal de prueba' }) }), { times: 1 });
    await input.fill(gridQuestion);
    await input.press('Enter');
    await chat.getByRole('alert').waitFor();
    assert.equal(await input.inputValue(), gridQuestion);
    await button(chat, 'Reintentar consulta').click();
    await chat.locator('.help-answer-text').filter({ hasText: 'repeat(3, minmax(0, 1fr))' }).waitFor();
    assert.equal(await chat.locator('.help-turn').count(), 1);
    await page.setViewportSize({ width: 390, height: 720 });
    const bounds = await chat.boundingBox();
    assert(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 390 && bounds.y + bounds.height <= 720);
    await checkLauncherCorner(page, 8);
    assert(await button(suggestions, '¿Cómo agrego una sección?').isVisible());
    if (screenshots) await chat.screenshot({ path: join(screenshots, 'consulta-movil.png') });
    await page.setViewportSize({ width: 1360, height: 900 });
    await button(chat, 'Cerrar asistente').click();
    await button(page, 'CMS').click();
    await page.locator('.forma-assistant[data-surface="cms"]').waitFor();
    await checkLauncherCorner(page, 14);
    await page.setViewportSize({ width: 390, height: 720 });
    await checkLauncherCorner(page, 8);
    await page.setViewportSize({ width: 1360, height: 900 });
    await launch(page).click();
    await chat.getByText('CMS', { exact: true }).waitFor();
    await button(chat, 'Nueva conversación').click();
    await button(chat, '¿Cómo importo registros desde un CSV?').click();
    await chat.locator('.help-answer-text').filter({ hasText: 'TSV' }).waitFor();
    await button(chat, 'Cerrar asistente').click();
    await button(page, 'Diseño').click();
    await checkLauncherDrag(page, owner.id);
    await button(page, 'Menú de Forma').click();
    await page.getByRole('menuitem', { name: 'Vista previa por rol', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Revisor', exact: true }).click();
    await button(page, 'Nuevo comentario').waitFor();
    assert.equal(await launch(page).count(), 0);
    assert.deepEqual(await designRows(), before);
    assert.deepEqual(errors, []);
    if (screenshots) console.log('Assistant screenshots at ' + screenshots);
    console.log('Verified floating assistant, mouse drag and persistence, follow-ups, scoped roles, keyboard, retry, mobile and documentation in ' + expected + ' mode.');
  } finally { await browser.close(); }
}
