import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

await requireLocalSmoke();
const site = randomUUID(), endpoint = '/api/sites/' + site;
const settingsUrl = origin + '/#/sitios/' + site + '/ajustes/fuentes';
const owner = new Browser(), designer = new Browser();
const email = suffix => 'fonts-' + suffix + '-' + runId + '@example.test';
for (const [account, role] of [[owner, 'owner'], [designer, 'designer']]) {
  await register(account, email(role), randomBytes(24).toString('base64url'));
}
await owner.request('/api/sites', { method: 'POST', status: 201, data: { id: site, workspaceId: owner.id, name: 'Estudio tipográfico' } });
const initial = {
  settings: { name: 'Estudio tipográfico', domain: '', hosting: 'static' },
  pages: ['home'], 'page/home': { id: 'home', name: 'Inicio', frames: [{ component: {
    type: 'wrapper', formaPage: { id: 'home', name: 'Inicio', path: '/', description: '', seoTitle: '' },
    components: [{ tagName: 'h1', type: 'text', components: [{ type: 'textnode', content: 'Tipografía' }] }],
  } }] },
};
await owner.request(endpoint + '/sync', { method: 'POST', data: { id: randomUUID(), edits: Object.entries(initial).map(([key, value]) => edit(key, 0, value)) } });
await owner.request(endpoint + '/invites', { method: 'POST', data: { email: email('designer'), role: 'designer' } });
const invitation = await designer.mailbox(email('designer'), 'Invitación');
await designer.request('/api/invitations/accept', { method: 'POST', data: { token: new URLSearchParams(invitation.hash.slice(1)).get('invitacion') } });

const liveGoogle = process.env.FORMA_SMOKE_GOOGLE_FONTS === '1';
const samples = Object.fromEntries(await Promise.all(['ttf', 'woff', 'woff2', 'otf'].map(async format =>
  [format, await readFile(new URL('./fixtures/forma-test.' + format, import.meta.url))])));
const fixtureAsset = endpoint + '/assets/' + createHash('sha256').update(samples.woff2).digest('hex');
if (!liveGoogle) await owner.request(fixtureAsset, { method: 'PUT', headers: { 'Content-Type': 'font/woff2' }, raw: samples.woff2 });
const { families: snapshot } = JSON.parse(await readFile(new URL('../cloud/googleFontCatalog.json', import.meta.url)));
const imports = [];
const abeezee = {
  id: 'abeezee', family: 'ABeeZee', variants: [{ weight: 400, style: 'normal' }, { weight: 400, style: 'italic' }],
  defaultSubset: 'latin', subsets: ['latin', 'latin-ext'], category: 'sans-serif',
};
const asymmetric = {
  id: 'forma-script-fixture', family: 'Forma Script Fixture', defaultSubset: 'latin', category: 'sans-serif',
  subsets: ['latin', 'greek', 'cyrillic'], variants: [
    { weight: 400, style: 'normal', subsets: ['latin', 'greek'] },
    { weight: 400, style: 'italic', subsets: ['greek', 'cyrillic'] },
    { weight: 700, style: 'normal', subsets: ['cyrillic'] },
  ],
};
const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true });
const errors = [];

// Keep the default UI smoke repeatable offline. The live mode uses the same UI and Worker for Google.
async function mockCatalog(context) {
  const catalog = endpoint + '/fonts/catalog';
  await context.route(url => url.pathname === catalog, route => route.fulfill({ json: {
    families: [...snapshot.map(family => ({ id: family.toLowerCase().replaceAll(' ', '-'), family })),
      { id: asymmetric.id, family: asymmetric.family }],
  } }));
  for (const detail of [abeezee, asymmetric])
    await context.route(url => url.pathname === catalog + '/' + detail.id, route => route.fulfill({ json: detail }));
  await context.route(url => url.pathname === endpoint + '/fonts/google', async route => {
    const selection = route.request().postDataJSON();
    const detail = [abeezee, asymmetric].find(item => item.id === selection.fontId);
    assert(detail);
    for (const variant of selection.variants) {
      assert.deepEqual(Object.keys(variant).sort(), ['style', 'weight']);
      const offered = detail.variants.find(item => item.weight === variant.weight && item.style === variant.style);
      assert(offered && selection.subsets.every(subset => (offered.subsets ?? detail.subsets).includes(subset)));
    }
    imports.push(selection);
    await route.fulfill({ json: { family: {
      id: 'google-' + detail.id, name: detail.family, source: 'google', fallback: ['sans-serif'],
      faces: selection.variants.map(variant => ({ ...variant, display: 'swap', files: selection.subsets.map(subset => ({
        src: fixtureAsset, format: 'woff2', size: samples.woff2.length, subset, unicodeRange: subset === 'latin' ? 'U+0-FF' : 'U+100-24F',
      })) })),
      license: { name: 'Test fixture', text: 'Original Forma test font used for browser verification.' },
    } } });
  });
}
async function session(account, mobile = false) {
  const context = await browser.newContext({
    locale: 'es-UY', viewport: mobile ? { width: 390, height: 844 } : { width: 1349, height: 864 },
    hasTouch: mobile, isMobile: mobile, serviceWorkers: liveGoogle ? 'allow' : 'block',
  });
  await context.addCookies([...account.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
  if (!liveGoogle && account === owner) await mockCatalog(context);
  context.on('weberror', event => errors.push(event.error().message));
  return context.newPage();
}
const button = (page, name) => page.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { name, exact: true });
async function storedFonts(accept) {
  for (let i = 0; i < 100; i++) {
    const response = await owner.json(endpoint + '/sync?since=0');
    const settings = response.rows.find(row => row.key === 'settings' && row.value !== null);
    const fonts = settings ? JSON.parse(settings.value).fonts ?? [] : [];
    if (accept(fonts)) return fonts;
    await pause(150);
  }
  assert.fail('Timed out waiting for the font settings to synchronize');
}
const customFont = fonts => fonts.find(family => family.source === 'custom');
const googleFont = fonts => fonts.find(family => family.id === 'google-abeezee');

try {
  const page = await session(owner);
  const captures = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(), 'forma-fonts-')) : undefined;
  await page.goto(origin + '/#/sitios/' + site + '/ajustes');
  const nav = page.getByRole('navigation', { name: 'Ajustes del sitio' });
  await button(nav, 'Fuentes').click();
  await page.waitForURL(settingsUrl);
  await heading(page, 'Google Fonts').waitFor();
  const picker = page.getByRole('combobox', { name: 'Elegí una fuente del catálogo' });
  const list = page.getByRole('listbox', { name: 'Fuentes de Google' });
  const catalogOutline = () => picker.evaluate(el => getComputedStyle(el.closest('.font-catalog-input')).outlineStyle);
  await picker.click();
  await list.getByRole('option', { name: 'ADLaM Display', exact: true }).waitFor();
  assert.equal(await catalogOutline(), 'none', 'Opening the catalog by click must not draw a focus ring.');
  assert.deepEqual((await list.getByRole('option').allTextContents()).slice(0, 3), ['ABeeZee', 'ADLaM Display', 'AR One Sans']);
  if (captures) await page.screenshot({ path: join(captures, 'catalogo.png') });
  await picker.fill('zzzz-font-zzzz');
  await list.getByText('Sin resultados').waitFor();
  await picker.fill('aBeeZee');
  assert.equal(await list.getByRole('option').count(), 1);
  await picker.press('ArrowDown');
  assert.equal(await catalogOutline(), 'solid', 'Navigating catalog options with the keyboard must show focus.');
  await picker.press('Enter');
  const variants = page.getByRole('form', { name: 'Opciones de ABeeZee' });
  const normal = variants.getByRole('checkbox', { name: '400 (Regular)', exact: true });
  const italic = variants.getByRole('checkbox', { name: '400 (Regular) cursiva', exact: true });
  const latin = variants.getByRole('checkbox', { name: 'Latino', exact: true });
  const extended = variants.getByRole('checkbox', { name: 'Latino extendido', exact: true });
  await normal.waitFor({ timeout: 30000 });
  assert(await normal.isChecked() && await latin.isChecked() && !await italic.isChecked() && !await extended.isChecked());
  await button(nav, 'General').click();
  await button(dialog(page, 'Hay cambios sin guardar'), 'Seguir editando').click();
  await button(variants, 'Agregar fuente').click();
  await variants.getByRole('status').filter({ hasText: 'Fuente agregada.' }).waitFor({ timeout: 45000 });
  assert(await button(variants, 'Agregar fuente').isDisabled());
  const firstGoogle = googleFont(await storedFonts(fonts => googleFont(fonts)?.faces.length === 1));
  const firstBinary = await owner.request(firstGoogle.faces[0].files[0].src);
  assert.equal(firstBinary.headers.get('Content-Type'), 'font/woff2');
  assert.equal(Buffer.from(await firstBinary.arrayBuffer()).toString('ascii', 0, 4), 'wOF2');
  await button(page, 'Editar ABeeZee, 400, Normal').click();
  const googleEdit = dialog(page, 'Editar variante');
  assert(await googleEdit.getByLabel('Peso', { exact: true }).isDisabled());
  await googleEdit.getByLabel('Carga (font-display)').selectOption('optional');
  await button(googleEdit, 'Guardar cambios').click(); await googleEdit.waitFor({ state: 'hidden' });

  const input = page.getByLabel('Archivo de fuente');
  await input.setInputFiles({ name: 'Dañada.woff2', mimeType: 'font/woff2', buffer: Buffer.from('Invalid font') });
  let form = dialog(page, 'Agregar fuente personalizada');
  await button(form, 'Agregar fuente').click();
  await form.getByRole('alert').filter({ hasText: 'contenido del archivo' }).waitFor();
  await button(form, 'Cancelar').click();
  for (const [index, format] of Object.keys(samples).entries()) {
    await input.setInputFiles({ name: 'Taller-BoldItalic.' + format, mimeType: 'font/' + format, buffer: samples[format] });
    form = dialog(page, 'Agregar fuente personalizada');
    assert.equal(await form.getByLabel('Nombre de la familia').inputValue(), 'Taller');
    assert.equal(await form.getByLabel('Peso', { exact: true }).inputValue(), '700');
    assert.equal(await form.getByLabel('Estilo', { exact: true }).inputValue(), 'italic');
    if (!index) await form.getByLabel('Carga (font-display)').selectOption('optional');
    await button(form, 'Agregar fuente').click();
    await form.waitFor({ state: 'hidden' });
    await storedFonts(fonts => customFont(fonts)?.faces[0].files.length === index + 1);
  }
  const custom = customFont(await storedFonts(fonts => customFont(fonts)?.faces[0].files.length === 4));
  assert.equal(custom.faces[0].display, 'optional');
  for (const file of custom.faces[0].files) {
    const actual = await owner.request(file.src);
    assert.equal(actual.headers.get('Content-Type'), 'font/' + file.format);
    assert.deepEqual(Buffer.from(await actual.arrayBuffer()), samples[file.format]);
  }
  await button(page, 'Configurar respaldos de ABeeZee').click();
  form = dialog(page, 'Fuentes de respaldo de ABeeZee');
  await button(form, 'Agregar respaldo').click();
  await form.getByLabel('Fuente de respaldo 2').fill('Taller');
  await button(form, 'Subir respaldo 2').click();
  assert.equal(await form.getByLabel('Fuente de respaldo 1').inputValue(), 'Taller');
  await button(form, 'Guardar cambios').click(); await form.waitFor({ state: 'hidden' });
  await button(page, 'Editar Taller, 700, Cursiva').click();
  form = dialog(page, 'Editar variante');
  await form.getByLabel('Nombre de la familia').fill('Taller Editorial');
  await form.getByLabel('Peso', { exact: true }).fill('650');
  await form.getByLabel('Estilo', { exact: true }).selectOption('normal');
  await form.getByLabel('Carga (font-display)').selectOption('fallback');
  await button(form, 'Guardar cambios').click(); await form.waitFor({ state: 'hidden' });
  const renamed = await storedFonts(fonts => customFont(fonts)?.name === 'Taller Editorial' && googleFont(fonts)?.fallback[0] === 'Taller Editorial');
  assert.equal(customFont(renamed).id, custom.id);
  assert.deepEqual([customFont(renamed).faces[0].weight, customFont(renamed).faces[0].style, customFont(renamed).faces[0].display], [650, 'normal', 'fallback']);
  await italic.check(); await extended.check();
  if (captures) await page.screenshot({ path: join(captures, 'fuentes-escritorio.png') });
  await button(variants, 'Agregar fuente').click();
  await variants.getByRole('status').filter({ hasText: 'Fuente agregada.' }).waitFor({ timeout: 45000 });
  const merged = googleFont(await storedFonts(fonts => googleFont(fonts)?.faces.every(face => face.files.length === 2) && googleFont(fonts).faces.length === 2));
  assert.deepEqual(merged.fallback, ['Taller Editorial', 'sans-serif']);
  assert.equal(merged.faces[0].files[0].src, firstGoogle.faces[0].files[0].src);
  assert.equal(merged.faces[0].display, 'optional');
  if (!liveGoogle) {
    assert.deepEqual(imports.slice(1).map(group => [group.variants.map(v => v.style), group.subsets]), [
      [['normal'], ['latin-ext']], [['italic'], ['latin', 'latin-ext']],
    ]);
    const regularRow = page.getByRole('listitem').filter({ has: button(page, 'Editar ABeeZee, 400, Normal') });
    await regularRow.getByText(samples.woff2.length + ' B', { exact: true }).waitFor();
  }

  const mobile = await session(owner, true);
  await mobile.goto(settingsUrl); await heading(mobile, 'Fuentes instaladas').waitFor();
  assert.equal(await mobile.locator('.account-content').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
  const mobilePicker = mobile.getByRole('combobox', { name: 'Elegí una fuente del catálogo' });
  await mobilePicker.click(); await mobilePicker.fill('abeezee');
  await mobile.getByRole('option', { name: /ABeeZee.*Instalada/ }).click();
  await mobile.getByText('La selección ya está instalada.', { exact: true }).waitFor();
  if (captures) await mobile.screenshot({ path: join(captures, 'fuentes-movil.png') });
  await button(mobile, 'Quitar Taller Editorial, 650, Normal').click();
  form = dialog(mobile, 'Quitar variante');
  await button(form, 'Cancelar').click();
  await button(mobile, 'Quitar Taller Editorial, 650, Normal').click();
  await button(form, 'Quitar variante').click();
  await mobile.getByRole('status').filter({ hasText: 'Variante quitada.' }).waitFor();
  assert.equal((await storedFonts(fonts => !customFont(fonts) && !!googleFont(fonts))).length, 1);

  if (!liveGoogle) {
    await mobilePicker.click(); await mobilePicker.fill(asymmetric.family);
    await mobilePicker.press('Enter');
    const scripts = mobile.getByRole('form', { name: 'Opciones de ' + asymmetric.family });
    await scripts.waitFor({ timeout: 8000 }).catch(async failure => {
      const state = await mobilePicker.evaluate(el => ({ value: el.value, expanded: el.getAttribute('aria-expanded'),
        options: document.getElementById(el.getAttribute('aria-controls'))?.textContent.slice(0, 80) }));
      throw new Error('The second keyboard selection did not open its variants. ' + JSON.stringify(state), { cause: failure });
    });
    const checkbox = name => scripts.getByRole('checkbox', { name, exact: true });
    await checkbox('Griego').check();
    await checkbox('400 (Regular) cursiva').check();
    assert.equal(await checkbox('Latino').count(), 0);
    assert(await checkbox('Griego').isChecked());
    await scripts.getByRole('status').filter({ hasText: 'Para incluir Latino' }).waitFor();
    await checkbox('700 (Negrita)').check();
    await scripts.getByRole('status').filter({ hasText: 'no comparten alfabetos' }).waitFor();
    assert(await button(scripts, 'Agregar fuente').isDisabled());
    await checkbox('700 (Negrita)').uncheck(); await checkbox('400 (Regular) cursiva').uncheck();
    assert(await checkbox('Latino').isChecked() && await checkbox('Griego').isChecked());
    await checkbox('400 (Regular) cursiva').check();
    await button(scripts, 'Agregar fuente').click();
    await scripts.getByRole('status').filter({ hasText: 'Fuente agregada.' }).waitFor();
    assert.deepEqual(imports.at(-1), { fontId: asymmetric.id,
      subsets: ['greek'], variants: [{ weight: 400, style: 'normal' }, { weight: 400, style: 'italic' }] });
  }

  const restricted = await session(designer); await restricted.goto(settingsUrl);
  await restricted.getByRole('alert').filter({ hasText: /administrador o gestor de sitios/ }).waitFor();
  assert.equal(await heading(restricted, 'Fuentes personalizadas').count(), 0);
  await designer.request(endpoint + '/fonts/catalog', { status: 403 });
  await designer.request(endpoint + '/fonts/google', { method: 'POST', data: { fontId: 'abeezee', subsets: ['latin'], variants: [{ weight: 400, style: 'normal' }] }, status: 403 });
  assert.deepEqual(errors, []);
  console.log('Site fonts UI passed for ' + (liveGoogle ? 'live Google Fonts' : 'the offline catalog fixture') + ', four upload formats, edit, fallback, merge, permissions and mobile.' + (captures ? ' Screenshots: ' + captures : ''));
} finally { await browser.close(); }
