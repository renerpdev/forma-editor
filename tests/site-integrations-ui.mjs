import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';
import { automaticPreviewTarget } from '../shared/publishTypes.ts';

await requireLocalSmoke();
const owner = new Browser(), site = randomUUID(), otherSite = randomUUID();
await register(owner, 'integration-owner-' + runId + '@example.test', randomBytes(24).toString('base64url'));
for (const [id, name] of [[site, 'Taller de integraciones'], [otherSite, 'Sitio independiente']]) {
  await owner.request('/api/sites', { method: 'POST', status: 201, data: { id, name, workspaceId: owner.id } });
}
const endpoint = '/api/sites/' + site, settings = endpoint + '/integrations', inbox = endpoint + '/forms/submissions';
const initial = {
  settings: { name: 'Taller de integraciones', hosting: 'static', domain: '', language: 'es' }, pages: ['home'],
  'page/home': { id: 'home', name: 'Inicio', frames: [{ component: { type: 'wrapper',
    formaPage: { id: 'home', name: 'Inicio', path: '/', seoTitle: '', description: '' }, components: [
      {type:'default',tagName:'form',components:[{type:'default',tagName:'input',attributes:{name:'consulta'}}]},
    ] } }] },
};
await owner.request(endpoint + '/sync', { method: 'POST', data: { id: randomUUID(), edits: Object.entries(initial).map(([key, value]) => edit(key, 0, value)) } });
const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true });
const errors = [], route = origin + '/#/sitios/' + site + '/ajustes/';
const names = ['Google Tag', 'Google Maps', 'Meta Pixel', 'Cloudflare Turnstile', 'Google reCAPTCHA v2', 'Resend'];
const testKey = () => randomBytes(20).toString('base64url');
const secrets = { 'Cloudflare Turnstile': testKey(), 'Google reCAPTCHA v2': testKey(), Resend: 're_' + testKey() };
const tags = [['', 'G-TEST01'], ['Etiqueta principal', 'GT-TEST02'], ['Conversiones', 'AW-12345'], ['Contenedor', 'GTM-TEST04']];
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const dialog = (scope, name) => scope.getByRole('dialog', { name, exact: true });
const captureDir = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(), 'forma-integration-ui-')) : undefined;
async function session(mobile = false) {
  const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 860 },
    isMobile: mobile, hasTouch: mobile, locale: 'es-UY' });
  context.on('weberror', error => errors.push(error.error().message));
  await context.addCookies([...owner.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  return page;
}
const focusIsOn = element => element.evaluate(node => node === document.activeElement);

try {
  const page = await session();
  const nav = page.getByRole('navigation', { name: 'Ajustes del sitio' });
  const apps = page.getByRole('region', { name: 'Apps conectadas', exact: true });
  const forms = page.getByRole('form', { name: 'Recepción de formularios' });
  const mail = page.getByRole('form', { name: 'Notificaciones por correo' });
  const views = page.getByRole('navigation', { name: 'Vistas de formularios' });
  const configuration = views.getByRole('link', { name: 'Configuración', exact: true });
  const submissions = views.getByRole('link', { name: 'Envíos', exact: true });
  const captcha = forms.getByLabel('Protección CAPTCHA'), delivery = mail.getByLabel('Entrega de respuestas');
  const recipients = mail.getByLabel('Enviar notificaciones a');
  const recipientList = 'equipo@example.test, avisos@example.test';
  const notifications = { senderName: 'Forma Estudio', subject: 'Consulta de {{formName}}',
    replyTo: '{{email}}', body: '{{siteName}}\n\n{{formData}}\n{{formDashboardUrl}}' };
  const formSwitch = forms.getByRole('switch', { name: 'Activar recepción de formularios' });
  const catalog = dialog(page, 'Catálogo de apps'), browse = button(apps, 'Buscar apps');
  async function configure(name) {
    await browse.click();
    await button(catalog, 'Configurar ' + name).click();
    return page.getByRole('form', { name: 'Configurar ' + name, exact: true });
  }
  async function saveApp(editor, name, existing = false) {
    await button(editor, existing ? 'Guardar cambios' : 'Conectar app').click();
    await apps.getByRole('status').filter({ hasText: name + (existing ? ' se actualizó.' : ' se conectó.') }).waitFor();
  }
  await page.goto(route + 'formularios');
  await page.getByText('Todavía no se recibieron envíos.', { exact: true }).waitFor();
  assert.equal(await submissions.getAttribute('aria-current'), 'page');
  await configuration.click();
  await page.waitForURL(route + 'formularios/configuracion');
  await formSwitch.and(page.locator('input:enabled')).waitFor();
  assert.equal(await formSwitch.isChecked(), false);
  assert.deepEqual(await captcha.locator('option').allTextContents(), ['Sin CAPTCHA']);
  assert.deepEqual(await delivery.locator('option').allTextContents(), ['Solo bandeja de entrada']);
  let failNextRead = false;
  let settingsReads = 0;
  let hostingUnavailable = false;
  await page.route(url => url.pathname === endpoint + '/publication-domains', handle => hostingUnavailable
    ? handle.fulfill({ status: 503, json: {message: 'No se pudo comprobar el proyecto de prueba.'} })
    : handle.fulfill({ json: {hosting:'ready',projectName:'forma-taller',domains:['forma-taller.vercel.app'],selected:'forma-taller.vercel.app',
      stagingDomains:[automaticPreviewTarget],stagingSelected:automaticPreviewTarget} }));
  await page.route(url => url.pathname === settings, handle => {
    if (handle.request().method() === 'GET') settingsReads++;
    if (!failNextRead) return handle.continue();
    failNextRead = false;
    return handle.fulfill({ status: 503, json: { message: 'No se pudo cargar la configuración de prueba.' } });
  });
  await button(nav, 'Integraciones').click();
  await page.waitForURL(route + 'integraciones');
  await apps.getByText('Todavía no agregaste apps a este sitio.').waitFor();
  assert.equal(settingsReads, 0, 'Form configuration and integrations should share the prefetched settings.');
  // Exercise retry on a cold visit, after the settings held by the previous layout are gone.
  failNextRead = true;
  await page.reload();
  await button(apps, 'Reintentar').click();
  await apps.getByText('Todavía no agregaste apps a este sitio.').waitFor();
  const hosting = page.getByRole('region', { name: 'Alojamiento administrado por Forma' });
  await hosting.getByRole('status').filter({ hasText: 'Vercel conectado' }).waitFor();
  await hosting.getByText('forma-taller', {exact:true}).waitFor();
  await hosting.getByRole('link', {name:'Ajustes de publicación'}).click();
  await page.waitForURL(route + 'publicacion');
  await hosting.getByRole('status').filter({ hasText: 'Vercel conectado' }).waitFor();
  const stagingPicker = page.getByRole('combobox', {name:'Dominio de staging'});
  const productionPicker = page.getByRole('combobox', {name:'Dominio de producción'});
  assert(await stagingPicker.isEnabled());
  assert.equal(await stagingPicker.locator('option:checked').innerText(),'URL automática de Vercel');
  assert(await productionPicker.isEnabled());
  assert.equal(await productionPicker.inputValue(),'forma-taller.vercel.app');
  hostingUnavailable = true;
  await button(page,'Actualizar dominios de Staging').click();
  await hosting.getByRole('alert').waitFor();
  assert.equal(await hosting.getByText('Vercel conectado', {exact:true}).count(),0);
  hostingUnavailable = false;
  await button(hosting,'Volver a comprobar').click();
  await hosting.getByText('Vercel conectado', {exact:true}).waitFor();
  await button(nav,'Integraciones').click();
  await browse.click();
  assert.equal(await catalog.getByRole('listitem').count(), 6);
  assert(await focusIsOn(catalog.getByRole('searchbox')));
  await catalog.getByRole('searchbox').fill('inexistente');
  await catalog.getByRole('status').filter({ hasText: 'No se encontraron apps' }).waitFor();
  await catalog.getByRole('searchbox').fill('google');
  assert.equal(await catalog.getByRole('listitem').count(), 3);
  await page.keyboard.press('Escape');
  await catalog.waitFor({ state: 'detached' });
  assert(await focusIsOn(browse));

  let editor = await configure('Google Tag');
  assert.equal(await editor.getAttribute('autocomplete'), 'off');
  for (let i = 0; i < tags.length; i++) {
    if (i) await button(editor, 'Agregar etiqueta').click();
    const group = editor.getByRole('group', { name: 'Etiqueta ' + (i + 1), exact: true });
    if (i) assert(await focusIsOn(group.getByLabel('Nombre visible')));
    await group.getByLabel('Nombre visible').fill(tags[i][0]);
    await group.getByLabel('ID de etiqueta').fill(i === 1 ? tags[0][1] : tags[i][1]);
  }
  await button(editor, 'Conectar app').click();
  await editor.getByRole('alert').filter({ hasText: 'identificador distinto' }).waitFor();
  await editor.getByRole('group', { name: 'Etiqueta 2', exact: true }).getByLabel('ID de etiqueta').fill(tags[1][1]);
  await button(editor, 'Agregar etiqueta').click();
  await button(editor, 'Quitar etiqueta 5').click();
  await button(editor, 'Cancelar').click();
  assert(await focusIsOn(button(dialog(page, 'Descartar cambios'), 'Seguir editando')));
  await page.keyboard.press('Escape');
  await button(nav, 'Formularios').click();
  await button(dialog(page, 'Hay cambios sin guardar'), 'Seguir editando').click();
  await saveApp(editor, 'Google Tag');
  assert.deepEqual((await owner.json(settings)).apps.googleTag.tags.map(tag => [tag.name, tag.id]), tags);

  editor = await configure('Google Maps');
  await editor.getByLabel('Clave de navegador').fill('invalid-map-key');
  await button(editor, 'Conectar app').click();
  await editor.getByRole('alert').filter({ hasText: 'clave de navegador válida' }).waitFor();
  await editor.getByLabel('Clave de navegador').fill('AIza' + 'x'.repeat(35));
  await saveApp(editor, 'Google Maps');
  editor = await configure('Meta Pixel');
  await editor.getByLabel('ID del píxel').fill('1234567890');
  assert(await editor.getByRole('switch').isChecked());
  await editor.getByRole('switch').uncheck();
  await saveApp(editor, 'Meta Pixel');
  for (const [name, secret] of Object.entries(secrets)) {
    editor = await configure(name);
    if (name === 'Resend') await editor.getByLabel('Correo del remitente').fill('avisos@example.test');
    else await editor.getByLabel('Clave del sitio').fill(name === 'Cloudflare Turnstile' ? 'site-key-turnstile' : 'site-key-recaptcha');
    await editor.locator('input[type="password"]').fill(secret);
    await saveApp(editor, name);
  }
  const configured = await owner.json(settings);
  assert.equal(Object.keys(configured.apps).length, 6);
  for (const value of Object.values(secrets)) assert.equal(JSON.stringify(configured).includes(value), false, 'The settings response exposed a credential.');
  assert.deepEqual((await owner.json('/api/sites/' + otherSite + '/integrations')).apps, {});
  if (captureDir) await page.screenshot({ path: join(captureDir, 'apps-escritorio.png'), animations: 'disabled' });
  for (const name of Object.keys(secrets)) {
    await button(apps, 'Editar ' + name).click();
    editor = page.getByRole('form', { name: 'Editar ' + name });
    await editor.getByText('Clave guardada', { exact: true }).waitFor();
    assert.equal(await editor.locator('input[type="password"]').count(), 0);
    await button(editor, 'Cambiar clave').click();
    assert.equal(await editor.locator('input[type="password"]').inputValue(), '');
    await button(editor, 'Conservar clave guardada').click();
    await button(editor, 'Cancelar').click();
  }
  await button(apps, 'Editar Resend').click();
  editor = page.getByRole('form', { name: 'Editar Resend' });
  await editor.getByLabel('Correo del remitente').fill('formularios@example.test');
  const request = page.waitForRequest(req => new URL(req.url()).pathname === settings + '/resend' && req.method() === 'PUT');
  await saveApp(editor, 'Resend', true);
  assert.deepEqual((await request).postDataJSON().config, { sender: 'formularios@example.test' });
  await button(apps, 'Editar Meta Pixel').click();
  editor = page.getByRole('form', { name: 'Editar Meta Pixel' });
  await editor.getByRole('switch').check();
  const concurrent = await owner.json(settings);
  await owner.request(settings + '/metaPixel', { method: 'PUT', data: { revision: concurrent.revision, config: { pixelId: '5551234', waitForConsent: false } } });
  await button(editor, 'Guardar cambios').click();
  await editor.getByRole('alert').waitFor();
  assert.equal(await editor.getByLabel('ID del píxel').inputValue(), '1234567890');
  await button(editor, 'Descartar edición y actualizar').click();
  await apps.getByText('5551234', { exact: true }).waitFor();
  await button(apps, 'Editar Meta Pixel').click();
  editor = page.getByRole('form', { name: 'Editar Meta Pixel' });
  await editor.getByRole('switch').check();
  await saveApp(editor, 'Meta Pixel', true);

  await button(nav, 'Formularios').click();
  await configuration.click();
  await formSwitch.check();
  assert.equal(await captcha.locator('option').count(), 3);
  await captcha.selectOption('turnstile');
  await delivery.selectOption('resend');
  await recipients.fill(recipientList);
  await mail.getByLabel('Nombre del remitente').fill(notifications.senderName);
  await mail.getByLabel('Asunto').fill(notifications.subject);
  const replyTo = mail.getByLabel('Dirección de respuesta');
  await replyTo.fill('dirección inválida');
  await mail.getByLabel('Plantilla del correo').fill(notifications.body);
  await button(mail, 'Guardar notificaciones por correo').click();
  await mail.getByRole('alert').waitFor();
  assert(await focusIsOn(replyTo));
  await replyTo.fill(notifications.replyTo);
  await submissions.click();
  await button(dialog(page, 'Hay cambios sin guardar'), 'Seguir editando').click();
  await button(nav, 'Integraciones').click();
  await button(dialog(page, 'Hay cambios sin guardar'), 'Seguir editando').click();
  await button(forms, 'Guardar ajustes de formularios').click();
  await forms.getByRole('status').filter({ hasText: 'Se guardaron los ajustes' }).waitFor();
  assert.equal((await owner.json(settings)).forms.delivery, 'inbox');
  assert.equal(await recipients.inputValue(), recipientList);
  await button(mail, 'Guardar notificaciones por correo').click();
  await mail.getByRole('status').filter({ hasText: 'Se guardaron las notificaciones' }).waitFor();
  assert.deepEqual((await owner.json(settings)).forms, {
    enabled: true, captcha: 'turnstile', delivery: 'resend', recipient: recipientList, notifications,
  });
  await page.reload();
  await formSwitch.and(page.locator('input:enabled')).waitFor();
  assert(await formSwitch.isChecked());
  assert.equal(await captcha.inputValue(), 'turnstile');
  assert.equal(await recipients.inputValue(), recipientList);
  assert.equal(await mail.getByLabel('Plantilla del correo').inputValue(), notifications.body);
  if (captureDir) await page.screenshot({ path: join(captureDir, 'ajustes-formularios-escritorio.png'), animations: 'disabled' });
  await button(nav, 'Integraciones').click();
  await button(apps, 'Quitar Cloudflare Turnstile').click();
  const dependency = dialog(page, 'Quitar Cloudflare Turnstile');
  await dependency.getByText(/Elegí otra opción de CAPTCHA/).waitFor();
  await dependency.getByRole('link', { name: 'Abrir Formularios' }).click();
  await formSwitch.and(page.locator('input:enabled')).waitFor();
  await captcha.selectOption('recaptcha');
  await button(forms, 'Guardar ajustes de formularios').click();
  await forms.getByRole('status').filter({ hasText: 'Se guardaron los ajustes' }).waitFor();

  const design = await session();
  await design.goto(origin+'/#/sitios/'+site+'/diseno');
  await design.locator('iframe.gjs-frame:visible').first().waitFor();
  await button(design,'Agregar elementos').click();
  await design.getByRole('searchbox',{name:'Buscar bloques'}).fill('Mapa de Google');
  await button(design,'Mapa de Google').click();
  const latitude = design.getByLabel('Latitud',{exact:true});
  const longitude = design.getByLabel('Longitud',{exact:true});
  await latitude.fill('-34,9'); await latitude.press('Enter');
  await longitude.fill('-56,2'); await longitude.press('Enter');
  const mapZoom = design.getByLabel('Zoom del mapa',{exact:true});
  await mapZoom.fill('12'); await mapZoom.press('Enter');
  await button(design,'Menú de Forma').click();
  const download = design.waitForEvent('download');
  await design.getByRole('menuitem',{name:'Exportar ZIP',exact:true}).click();
  const zip = await JSZip.loadAsync(await readFile(await (await download).path()));
  const bundle = await zip.file('assets/integraciones.js').async('string');
  const homeHtml = await zip.file('index.html').async('string');
  assert(homeHtml.includes('data-forma-managed'));
  assert(homeHtml.includes('data-widget="google-map"') && homeHtml.includes('data-map-zoom="12"'));
  assert(homeHtml.includes('query=-34.9%2C-56.2'));
  for (const publicValue of ['G-TEST01','GTM-TEST04','5551234','site-key-recaptcha']) assert(bundle.includes(publicValue));
  const privateValues = [...Object.values(secrets),'formularios@example.test','equipo@example.test',notifications.subject,notifications.senderName];
  for (const value of privateValues) assert(!bundle.includes(value));
  await button(design,'Menú de Forma').click();
  await design.getByRole('menuitem',{name:'Recuperación del proyecto',exact:true}).click();
  const backupDownload = design.waitForEvent('download');
  await button(dialog(design,'Recuperación del proyecto'),'Descargar respaldo editable').click();
  const backup = await readFile(await (await backupDownload).path(),'utf8');
  for (const value of privateValues) assert(!backup.includes(value));
  await design.context().close();

  // Simulate a paginated history, including a failed page read that can be retried.
  const listed = [
    { formName: 'Consulta técnica', pagePath: '/contacto/', createdAt: Date.UTC(2026, 1, 3), fields: { Nombre: 'Ada', Servicios: ['Diseño', 'Edición'] }, deliveryStatus: 'stored' },
    { formName: 'Solicitud comercial', pagePath: '/empresa/', createdAt: Date.UTC(2026, 1, 2), fields: { Asunto: 'Presupuesto' }, deliveryStatus: 'sent' },
    { formName: 'Agenda', pagePath: '/agenda/', createdAt: Date.UTC(2026, 1, 1), fields: { Día: 'Lunes' }, deliveryStatus: 'pending' },
    { formName: 'Novedades', pagePath: '/', createdAt: Date.UTC(2025, 11, 31), fields: { Correo: 'ana@example.test' }, deliveryStatus: 'failed' },
  ].map(row => ({ ...row, id: randomUUID(), sourceHost: 'contacto.example.test' }));
  const counts = { total: listed.length, forms: listed.map(row => ({ name: row.formName, count: 1 })) };
  let failNextPage = true;
  await page.route(url => url.pathname === inbox, handle => {
    const cursor = new URL(handle.request().url()).searchParams.get('cursor');
    if (cursor && failNextPage) {
      failNextPage = false;
      return handle.fulfill({ status: 503, json: { message: 'No se pudo cargar la página de envíos de prueba.' } });
    }
    const last = listed[1];
    return handle.fulfill({ json: { ...counts, submissions: cursor ? listed.slice(2) : listed.slice(0, 2),
      nextCursor: cursor ? null : last.createdAt + '.' + last.id } });
  });
  const received = page.getByRole('region', { name: 'Envíos recibidos' });
  await submissions.click();
  await received.getByText('4 envíos en total').waitFor();
  await button(received, 'Actualizar').click();
  await received.getByText('Consulta técnica', { exact: true }).waitFor();
  const row = received.getByRole('listitem').filter({ hasText: 'Consulta técnica' });
  await row.locator('summary').focus();
  await page.keyboard.press('Enter');
  await row.getByText('Ada', { exact: true }).waitFor();
  assert.equal(await row.locator('dd').last().textContent(), 'Diseño\nEdición');
  await button(received, 'Mostrar más envíos').click();
  await button(received, 'Reintentar').click();
  await received.getByText('Error de correo').waitFor();
  assert.equal(await received.getByRole('listitem').count(), 4);
  for (const label of ['En bandeja', 'Correo enviado', 'Correo pendiente']) await received.getByText(label, { exact: true }).waitFor();
  if (captureDir) await page.screenshot({ path: join(captureDir, 'formularios-escritorio.png'), animations: 'disabled' });

  const mobile = await session(true);
  await mobile.goto(route + 'integraciones');
  const mobileApps = mobile.getByRole('region', { name: 'Apps conectadas', exact: true });
  await button(mobileApps, 'Editar Resend').waitFor();
  assert(await mobileApps.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  await button(mobileApps, 'Buscar apps').tap();
  const mobileCatalog = dialog(mobile, 'Catálogo de apps');
  await mobileCatalog.getByRole('searchbox').fill('resend');
  assert(await mobileCatalog.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  if (captureDir) await mobile.screenshot({ path: join(captureDir, 'catalogo-movil.png'), animations: 'disabled' });
  await button(mobileCatalog, 'Editar Resend').tap();
  await mobile.getByText('Clave guardada', { exact: true }).waitFor();
  await button(mobile.getByRole('form', { name: 'Editar Resend' }), 'Cancelar').tap();
  const mobileNav = mobile.getByRole('navigation', { name: 'Ajustes del sitio' });
  await button(mobileNav, 'Formularios').tap();
  const mobileForms = mobile.getByRole('region', { name: 'Formularios', exact: true });
  await mobileForms.getByText('Todavía no se recibieron envíos.').waitFor();
  await mobileForms.getByRole('link', { name: 'Configuración', exact: true }).tap();
  await mobileForms.getByLabel('Enviar notificaciones a').waitFor();
  assert(await mobileForms.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  if (captureDir) await mobile.screenshot({ path: join(captureDir, 'formularios-movil.png'), animations: 'disabled' });
  await mobile.context().close();

  await configuration.click();
  await formSwitch.uncheck();
  await captcha.selectOption('none');
  await delivery.selectOption('inbox');
  await button(forms, 'Guardar ajustes de formularios').click();
  await forms.getByRole('status').filter({ hasText: 'Se guardaron los ajustes' }).waitFor();
  await button(mail, 'Guardar notificaciones por correo').click();
  await mail.getByRole('status').filter({ hasText: 'Se guardaron las notificaciones' }).waitFor();
  assert.equal((await owner.json(settings)).forms.recipient, recipientList);
  await button(nav, 'Integraciones').click();
  for (const name of names) {
    const trigger = button(apps, 'Quitar ' + name);
    await trigger.click();
    const confirm = dialog(page, 'Quitar ' + name);
    assert(await focusIsOn(button(confirm, 'Cancelar')));
    if (name === 'Google Tag') {
      await page.keyboard.press('Escape');
      await confirm.waitFor({ state: 'detached' });
      assert(await focusIsOn(trigger));
      await trigger.click();
    }
    await button(confirm, 'Quitar app').click();
    await apps.getByRole('status').filter({ hasText: 'Se quitó ' + name + '.' }).waitFor();
  }
  await apps.getByText('Todavía no agregaste apps a este sitio.').waitFor();
  assert.deepEqual((await owner.json(settings)).apps, {});
  assert.deepEqual(errors, []);
  console.log('Site integrations and forms UI passed.' + (captureDir ? ' Screenshots: ' + captureDir : ''));
} finally { await browser.close(); }
