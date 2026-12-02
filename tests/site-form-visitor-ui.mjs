import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';
import { wrangler } from '../scripts/cloudflare-cli.mjs';
import { Browser, edit, origin, register } from './cloud-client.mjs';

const publishedHost = 'contact.example.test';
const publishedOrigin = 'https://' + publishedHost;
const receiverOrigin = 'https://forms.forma.test';
const siteName = 'Visitor form smoke';
const formName = 'Contacto de visitantes';
const visitorMessage = '¿Cuándo empieza el próximo taller?';
const inboxSettings = { enabled: true, captcha: 'none', delivery: 'inbox', recipient: '' };
const captchaScripts = {
  turnstile: 'https://challenges.cloudflare.com/turnstile/v0/api.js',
  recaptcha: 'https://www.google.com/recaptcha/api.js',
};

async function createPublishedFixture(owner, site, { config, persist }) {
  const endpoint = '/api/sites/' + site;
  await owner.request('/api/sites', { method: 'POST', status: 201, data: { id: site, name: siteName, workspaceId: owner.id } });
  const home = { id: 'home', name: 'Inicio', frames: [{ component: { type: 'wrapper',
    formaPage: { id: 'home', name: 'Inicio', path: '/', seoTitle: '', description: '' },
    components: [{ type: 'default', tagName: 'form', attributes: { 'data-form-name': formName }, components: [
      { type: 'default', tagName: 'input', attributes: { name: 'consulta', 'aria-label': 'Consulta' } },
      { type: 'default', tagName: 'button', attributes: { type: 'submit' }, components: 'Enviar' },
    ] }],
  } }] };
  await owner.request(endpoint + '/sync', { method: 'POST', data: { id: randomUUID(), edits: [
    edit('settings', 0, { name: siteName, domain: '', hosting: 'static' }), edit('pages', 0, ['home']), edit('page/home', 0, home),
  ] } });

  // Record the alias in the disposable D1 database so the real receiver can authorize it.
  const release = randomUUID();
  const sql = `UPDATE managed_hosting SET state='ready',account_id='team_fixture',team_id='team_fixture',
      project_id='prj_fixture',domain='${publishedHost}' WHERE site_id='${site}';
    INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated,host,remote_id)
      SELECT '${release}',s.id,w.owner,'production','prj_fixture',1,'ready',1,1,'${publishedHost}','dpl_fixture'
      FROM sites s JOIN workspaces w ON w.id=s.workspace_id WHERE s.id='${site}';
    INSERT INTO live_releases(site_id,env,release_id,domain) VALUES('${site}','production','${release}','${publishedHost}');`;
  await wrangler(['d1', 'execute', 'DB', '--local', '--persist-to', persist, '--config', config, '--command', sql], { capture: true });
}

async function visitExport(browser, editor, receiverPath, onReceipt) {
  await editor.getByRole('button', { name: 'Menú de Forma', exact: true }).click();
  const download = editor.waitForEvent('download');
  await editor.getByRole('menuitem', { name: 'Exportar ZIP', exact: true }).click();
  const zip = await JSZip.loadAsync(await readFile(await (await download).path()));
  const visitor = await browser.newContext({ serviceWorkers: 'block' });
  const external = [];
  await visitor.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === publishedOrigin) {
      const key = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = zip.file(key);
      if (!file) return route.fulfill({ status: 404, body: '' });
      const contentType = key.endsWith('.js') ? 'text/javascript' : key.endsWith('.css') ? 'text/css' : 'text/html';
      return route.fulfill({ contentType, body: await file.async('nodebuffer') });
    }
    if (onReceipt && url.href === receiverOrigin + receiverPath) return onReceipt(route);
    external.push(url.origin + url.pathname);
    // Observe the selected script at the network boundary without executing any vendor code.
    if (request.resourceType() === 'script') return route.fulfill({ contentType: 'text/javascript', body: '' });
    return route.abort();
  });
  const page = await visitor.newPage();
  await page.goto(publishedOrigin);
  const form = page.locator('form[data-forma-managed]');
  await form.getByRole('status').waitFor({ state: 'attached' });
  return { visitor, form, external };
}

async function submitWithLostAcknowledgement(browser, editor, receiverPath) {
  const receipts = [];
  const { visitor, form, external } = await visitExport(browser, editor, receiverPath, async route => {
    const request = route.request(), headers = await request.allHeaders();
    const forwarded = new Headers();
    for (const name of ['origin', 'content-type', 'access-control-request-method', 'access-control-request-headers']) {
      if (headers[name]) forwarded.set(name, headers[name]);
    }
    const post = request.method() === 'POST';
    const response = await fetch(origin + receiverPath, {
      method: request.method(), headers: forwarded, body: post ? request.postDataBuffer() : undefined, redirect: 'error',
    });
    const body = await response.text();
    if (post) {
      receipts.push({
        status: response.status, accepted: JSON.parse(body).ok, data: request.postDataJSON(),
        origin: headers.origin, credentials: Boolean(headers.cookie || headers.authorization),
        allowedOrigin: response.headers.get('Access-Control-Allow-Origin'),
      });
      if (response.ok && receipts.length === 1) return route.abort('connectionreset');
    }
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body });
  });
  try {
    assert.equal(await form.locator('[data-forma-challenge]').count(), 0);
    const field = form.getByLabel('Consulta'), submit = form.getByRole('button', { name: 'Enviar' });
    await field.fill(visitorMessage);
    await submit.click();
    await form.getByText('No se pudo confirmar el envío. Volvé a intentarlo.', { exact: true }).waitFor();
    assert.equal(await field.inputValue(), visitorMessage);
    await submit.click();
    await form.getByText('Mensaje recibido. Gracias.', { exact: true }).waitFor();
    assert.equal(await field.inputValue(), '');
    assert.deepEqual(external, []);
    assert.equal(receipts.length, 2);
    assert.deepEqual(receipts[1], receipts[0]);
    const { data } = receipts[0];
    assert.ok(data.requestId);
    assert.deepEqual(receipts[0], {
      status: 200, accepted: true, origin: publishedOrigin, credentials: false, allowedOrigin: publishedOrigin,
      data: { requestId: data.requestId, formName, pagePath: '/', fields: { consulta: visitorMessage } },
    });
  } finally { await visitor.close(); }
}

export async function runSmoke({ config, persist }) {
  assert.ok(process.env.FORMA_SMOKE_ORIGIN && new URL(origin).port !== '8787', 'Run the forms suite through the isolated site settings runner.');
  const owner = new Browser(), site = randomUUID(), endpoint = '/api/sites/' + site;
  const receiverPath = '/api/public/forms/' + site, list = endpoint + '/forms/submissions';
  await register(owner, 'forms-' + site + '@example.test', randomBytes(24).toString('base64url'));
  await createPublishedFixture(owner, site, { config, persist });
  const integrations = endpoint + '/integrations';
  async function update(path, data, status = 200) {
    const { revision } = await owner.json(integrations);
    return owner.json(endpoint + path, { method: 'PUT', status, data: { revision, ...data } });
  }
  assert.deepEqual((await owner.json(integrations)).apps, {});
  await update('/form-settings', { forms: inboxSettings });
  for (const captcha of Object.keys(captchaScripts)) {
    await update('/form-settings', { forms: { ...inboxSettings, captcha } }, 409);
  }
  assert.partialDeepStrictEqual((await owner.json(integrations)).forms, inboxSettings);

  const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true });
  try {
    const account = await browser.newContext({ serviceWorkers: 'block' });
    await account.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await account.addCookies([...owner.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
    const editor = await account.newPage();
    const siteUrl = origin + '/#/sitios/' + site;
    await editor.goto(siteUrl + '/diseno');
    await editor.locator('iframe.gjs-frame:visible').first().waitFor();
    await submitWithLostAcknowledgement(browser, editor, receiverPath);

    const inbox = await owner.json(list);
    assert.equal(inbox.total, 1);
    assert.deepEqual(inbox.forms, [{ name: formName, count: 1 }]);
    assert.equal(inbox.submissions.length, 1);
    assert.partialDeepStrictEqual(inbox.submissions[0], {
      formName, pagePath: '/', sourceHost: publishedHost, fields: { consulta: visitorMessage }, deliveryStatus: 'stored',
    });
    const admin = await account.newPage();
    await admin.goto(siteUrl + '/ajustes/formularios');
    const region = admin.getByRole('region', { name: 'Envíos recibidos' });
    const filter = region.getByLabel('Filtrar por formulario');
    await region.getByText('1 envío en total', { exact: true }).waitFor();
    await filter.getByRole('option', { name: 'Todos los formularios' }).waitFor({ state: 'attached' });
    assert.equal(await filter.getByRole('option', { name: formName + ' (1)', exact: true }).count(), 1);
    const filtered = admin.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === list && url.searchParams.get('form') === formName;
    });
    await filter.selectOption(formName);
    assert.equal((await (await filtered).json()).submissions.length, 1);
    await region.locator('summary').filter({ hasText: formName }).click();
    await region.getByText(visitorMessage, { exact: true }).waitFor();
    assert.equal(await region.getByRole('listitem').count(), 1);
    const empty = await owner.json(list + '?form=Another');
    assert.equal(empty.submissions.length, 0);
    await admin.getByRole('navigation', { name: 'Vistas de formularios' }).getByRole('link', { name: 'Configuración' }).click();
    await admin.waitForURL(siteUrl + '/ajustes/formularios/configuracion');
    assert.equal(await admin.getByLabel('Protección CAPTCHA').inputValue(), 'none');

    // Token verification and error handling are covered by the published-app and Worker suites.
    // With both integrations available, an export must request only the explicitly selected script.
    for (const provider of Object.keys(captchaScripts)) {
      await update('/integrations/' + provider, { config: { siteKey: 'public-' + provider, secret: 'fixture-' + provider } });
    }
    for (const captcha of ['none', ...Object.keys(captchaScripts)]) {
      await update('/form-settings', { forms: { ...inboxSettings, captcha } });
      const { visitor, form, external } = await visitExport(browser, editor, receiverPath);
      try {
        const challenges = await form.locator('[data-forma-challenge]').evaluateAll(nodes => nodes.map(node => node.dataset.formaChallenge));
        assert.deepEqual(challenges, captcha === 'none' ? [] : [captcha]);
        assert.deepEqual(external, captcha === 'none' ? [] : [captchaScripts[captcha]]);
      } finally { await visitor.close(); }
    }
    console.log('Anonymous export, retry, site inbox and selected CAPTCHA passed.');
  } finally { await browser.close(); }
}
