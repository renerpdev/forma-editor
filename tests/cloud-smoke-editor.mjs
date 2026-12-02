import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { requireLocalSmoke } from './cloud-client.mjs';

const url = new URL('http://localhost:' + (process.env.FORMA_PORT || 8787));
if (!Number.isInteger(Number(url.port)) || url.hostname !== 'localhost')
  throw Error('Este smoke requiere localhost.');
const origin = url.origin,
  email = 'editor-' + randomUUID() + '@example.test',
  password = randomBytes(24).toString('base64url');
await requireLocalSmoke(origin);
const browser = await chromium.launch({
  executablePath: process.env.FORMA_CHROME_PATH || undefined,
  headless: true,
  args: ['--disable-dev-shm-usage'],
});
const errors = [];
async function checkSelect(page, name) {
  const control = page.getByRole('combobox', { name, exact: true });
  await control.waitFor();
  const style = await control.evaluate(element => {
    const css = getComputedStyle(element);
    return { appearance: css.appearance, arrow: css.backgroundImage, padding: parseFloat(css.paddingInlineEnd) };
  });
  assert.equal(style.appearance, 'none', name);
  assert.match(style.arrow, /linear-gradient/, name);
  assert(style.padding >= 20, name + ' needs space for the disclosure arrow');
}
async function profile(viewport) {
  const context = await browser.newContext({ viewport }),
    page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.name + ': ' + e.message.slice(0, 120)));
  return { context, page };
}
function hasHeading() {
  return Array.from(document.querySelectorAll('iframe')).some((frame) => {
    try {
      return !!frame.contentDocument?.querySelector('h1,h2,h3,h4,h5,h6');
    } catch {
      return false;
    }
  });
}
async function documentContent(page, site) {
  return page.evaluate(async (id) => {
    const response = await fetch('/api/sites/' + id + '/sync?since=0', { cache: 'no-store' });
    if (!response.ok) return '';
    const { rows } = await response.json();
    return rows
      .filter((r) => r.key.startsWith('page/'))
      .map((r) => r.value)
      .join('\n');
  }, site);
}
async function until(fn, message, timeout = 25000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw Error(message);
}
try {
  const { page, context } = await profile({ width: 1360, height: 850 }),
    mobile = await profile({ width: 320, height: 700 });
  await mobile.page.goto(origin + '/login');
  await mobile.page.getByRole('button', { name: 'Iniciar sesión', exact: true }).waitFor();
  assert.equal(
    await mobile.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
  );
  assert(
    !(await mobile.page.evaluate(() =>
      performance.getEntriesByType('resource').some((r) => r.name.endsWith('/login-forma.webp')),
    )),
  );
  await mobile.context.close();
  await page.goto(origin + '/registro');
  await page.getByLabel('Nombre', { exact: true }).fill('Smoke de Forma');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();
  await page.getByText('Revisa tu correo', { exact: false }).waitFor();
  const { messages } = await (
    await fetch(origin + '/api/local/mail?email=' + encodeURIComponent(email))
  ).json();
  const verification = new URL(messages[0].url);
  assert.equal(verification.origin, origin);
  await page.goto(verification.href);
  await page.getByRole('heading', { name: 'Sitios' }).waitFor();
  console.log('✓ Acceso móvil a 320 px y alta verificada por correo en Chromium.');
  await page.getByRole('button', { name: 'Nuevo sitio', exact: true }).first().click();
  await page.getByLabel('Nombre del sitio').fill('Proyecto de smoke');
  await page.getByRole('button', { name: 'Crear sitio', exact: true }).click();
  await page.locator('.app-shell iframe').first().waitFor();
  await page.getByRole('button', { name: 'Agregar layout', exact: true }).click();
  const layoutPicker = page.getByRole('dialog', { name: 'Agregar layout', exact: true });
  const sample = layoutPicker.getByRole('button', { name: 'Hero apilado', exact: true }).locator('img').first();
  const sampleUrl = await sample.evaluate(async img => { await img.decode(); return img.currentSrc; });
  assert.equal(new URL(sampleUrl).pathname, '/layouts/geometria.svg');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Ajustes del lienzo, / }).click();
  await checkSelect(page, 'Simulación de visión');
  await page.getByRole('button', { name: 'Cerrar ajustes del lienzo' }).click();
  const site = page.url().split('/sitios/')[1].split('/')[0];
  await until(
    async () => (await documentContent(page, site)).includes('formaPage'),
    'El sitio inicial no llegó a D1.',
  );
  const other = await profile({ width: 1380, height: 850 }),
    second = other.page;
  await second.goto(origin + '/login');
  await second.getByLabel('Correo electrónico').fill(email);
  await second.getByLabel('Contraseña', { exact: true }).fill(password);
  await second.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await second.waitForURL(url => url.origin === origin &&
    /^#\/(?:espacios\/[\w-]+\/sitios|sitios(?:\/[\w-]+\/diseno)?)$/.test(url.hash));
  if (!second.url().includes('/diseno'))
    await second.getByRole('button', { name: 'Abrir sitio en Forma · Proyecto de smoke' }).click();
  await second.locator('.app-shell iframe').first().waitFor();
  await page.getByRole('button', { name: 'Agregar elementos', exact: true }).click();
  const start = Date.now();
  await page.getByText('Título', { exact: true }).first().click();
  await until(
    async () => (await documentContent(page, site)).includes('Nuevo título'),
    'Falta el cambio de diseño en D1.',
  );
  const delay = Date.now() - start;
  await second.bringToFront();
  await second.evaluate(() => window.dispatchEvent(new Event('focus')));
  await second.waitForFunction(hasHeading, null, { timeout: 24000 });
  console.log(
    '✓ El segundo navegador recibió el cambio de diseño. Confirmación de guardado ' + delay + ' ms.',
  );
  await page.bringToFront();
  await context.setOffline(true);
  await page.getByText('Párrafo', { exact: true }).first().click();
  await page.waitForTimeout(1500);
  assert(!(await documentContent(second, site)).includes('"tagName":"p"'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.app-shell iframe').first().waitFor();
  await page.waitForFunction(
    () =>
      Array.from(document.querySelectorAll('.gjs-frame')).some((f) =>
        f.contentDocument?.querySelector('p'),
      ),
    null,
    { timeout: 10000 },
  );
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(
    async () => (await documentContent(second, site)).includes('"tagName":"p"'),
    'La edición pendiente no llegó a D1.',
  );
  console.log('✓ Edición sin red, recarga offline y reanudación de la cola después de reconectar.');
  await page.getByRole('button', { name: 'Recursos', exact: true }).click();
  await checkSelect(page, 'Filtrar recursos por carpeta');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1HsAAAAASUVORK5CYII=',
    'base64',
  );
  const sha = createHash('sha256').update(png).digest('hex');
  await page
    .getByLabel('Archivos de recursos')
    .setInputFiles({ name: 'prueba.png', mimeType: 'image/png', buffer: png });
  await until(
    async () =>
      second.evaluate(
        async ([id, hash]) =>
          (await (await fetch('/api/sites/' + id + '/sync')).json()).rows?.some(
            (r) => r.key === 'design/assets' && r.value.includes('/assets/' + hash),
          ),
        [site, sha],
      ),
    'El recurso subido no llegó al inventario del proyecto.',
  );
  const image = await second.request.get(origin + '/api/sites/' + site + '/assets/' + sha);
  assert.equal(image.status(), 200);
  assert.deepEqual(await image.body(), png);
  assert.equal((await fetch(origin + '/media/published/' + site + '/' + sha)).status, 404);
  await page.getByRole('button', { name: 'Modo de comentarios', exact: true }).click();
  await page
    .frameLocator('.gjs-frame')
    .locator('h2')
    .first()
    .click({ position: { x: 6, y: 6 } });
  await page.getByPlaceholder('Añadir un comentario…').fill('Comentario de prueba');
  await page.getByRole('button', { name: 'Comentar', exact: true }).click();
  await until(
    async () =>
      second.evaluate(
        async (id) =>
          (await (await fetch('/api/sites/' + id + '/sync')).json()).rows?.some(
            (r) => r.key.startsWith('message/') && JSON.parse(r.value).text === 'Comentario de prueba',
          ),
        site,
      ),
    'El comentario no llegó al segundo perfil.',
  );
  console.log(
    '✓ El panel de recursos subió una imagen privada a R2 y el comentario del lienzo llegó al otro perfil.',
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
