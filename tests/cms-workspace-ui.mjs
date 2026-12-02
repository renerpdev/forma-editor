import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { wrangler } from '../scripts/cloudflare-cli.mjs';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

const production = 'cms.example.test', staging = 'staging.cms.example.test';
const site = randomUUID(), path = '/api/sites/' + site, address = origin + '/#/sitios/' + site + '/cms';
const siteName = 'Revista del estudio', collectionName = 'Artículos';
let publishedAt;
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const entry = n => 'Artículo ' + String(n).padStart(3, '0');
const key = n => 'entry/posts/post-' + n;
const record = n => ({
  id: 'post-' + n, slug: n === 53 ? 'cronica-otono' : 'articulo-' + n,
  values: { title: n === 53 ? 'Crónica de otoño' : entry(n), notes: 'Línea ' + n },
});
const schema = { id: 'posts', name: collectionName, fields: [
  { key: 'title', type: 'text', name: 'Título' }, { key: 'notes', type: 'longtext', name: 'Notas' },
  { key: 'featured', type: 'switch', name: 'Destacado' },
] };
const pageData = (id, name, pathname, extra = {}) => ({ id, name, frames: [{ component: {
  type: 'wrapper', formaPage: { id, name, path: pathname, seoTitle: '', description: '', ...extra }, components: [],
} }] });

async function until(read, description) {
  const end = Date.now() + 25_000;
  do { const result = await read(); if (result) return result; await pause(120); } while (Date.now() < end);
  throw new Error(description);
}

async function seed({ config, persist }) {
  assert.ok(config && persist && process.env.FORMA_SMOKE_ORIGIN, 'Use the disposable cms smoke runner.');
  await requireLocalSmoke();
  const owner = new Browser(), content = new Browser(), reviewer = new Browser();
  const email = role => 'cms-' + role + '-' + runId + '@example.test';
  for (const [role, actor] of [['admin', owner], ['content-editor', content], ['reviewer', reviewer]])
    await register(actor, email(role), randomBytes(22).toString('base64url'));
  await owner.request('/api/sites', { method: 'POST', status: 201, data: { id: site, name: siteName, workspaceId: owner.id } });
  for (const [role, actor] of [['content-editor', content], ['reviewer', reviewer]]) {
    await owner.request(path + '/invites', { method: 'POST', data: { role, email: email(role) } });
    const invite = await actor.mailbox(email(role), 'Invitación');
    await actor.request('/api/invitations/accept', { method: 'POST', data: { token: new URLSearchParams(invite.hash.slice(1)).get('invitacion') } });
  }
  const rows = Array.from({ length: 53 }, (_, i) => record(i + 1));
  const resources = {
    settings: { name: siteName, domain: '', hosting: 'static' }, pages: ['home', 'articles'],
    'page/home': pageData('home', 'Inicio', '/'), 'page/articles': pageData('articles', 'Artículo', '/articulos/', { collectionId: 'posts' }),
    'design/styles': [], 'design/assets': [], collections: ['posts', 'people'], 'schema/posts': schema,
    'schema/people': { id: 'people', name: 'Personas', fields: [{ key: 'title', name: 'Nombre', type: 'text' }] },
    'entries/people': [], 'entries/posts': rows.map(row => row.id),
    ...Object.fromEntries(rows.map(row => ['entry/posts/' + row.id, row])),
  };
  const edits = Object.entries(resources).map(([name, value]) => edit(name, 0, value));
  for (let i = 0; i < edits.length; i += 48)
    await owner.json(path + '/sync', { method: 'POST', data: { id: randomUUID(), edits: edits.slice(i, i + 48) } });

  // A previous release in local R2 gives the records API a real published baseline.
  publishedAt = Date.now();
  const release = randomUUID(), manifest = { 'schema/posts': JSON.stringify(schema), [key(1)]: JSON.stringify(record(1)) };
  const bucket = JSON.parse(await readFile(config, 'utf8')).r2_buckets[0].bucket_name;
  const manifestFile = join(dirname(config), 'published-manifest.json');
  await writeFile(manifestFile, JSON.stringify(manifest));
  await wrangler(['r2', 'object', 'put', bucket + '/releases/' + site + '/' + release + '/manifest.json',
    '--local', '--config', config, '--persist-to', persist, '--file', manifestFile], { capture: true });
  const sql = `UPDATE managed_hosting SET state='ready', account_id='team_cms', team_id='team_cms', project_id='prj_cms',
    domain='${production}', staging_domain='${staging}' WHERE site_id='${site}';
    INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated,host,remote_id,target_domain,ready_at)
      SELECT '${release}',s.id,w.owner,'production','prj_cms',s.seq,'ready',${publishedAt},${publishedAt},'${production}','dpl_cms','${production}',${publishedAt}
      FROM sites s JOIN workspaces w ON w.id=s.workspace_id WHERE s.id='${site}';
    INSERT INTO live_releases(site_id,env,release_id,domain) VALUES('${site}','production','${release}','${production}');`;
  await wrangler(['d1', 'execute', 'DB', '--local', '--config', config, '--persist-to', persist, '--command', sql], { capture: true });
  return { owner, content, reviewer, release };
}

async function list(actor, query = {}) {
  const params = new URLSearchParams({ collectionId: 'posts', environment: 'production', domain: production, ...query });
  return actor.json(path + '/cms/records?' + params);
}

async function readResources(actor) {
  const records = new Map(), params = new URLSearchParams({ since: '0' });
  for (;;) {
    const page = await actor.json(path + '/sync?' + params);
    for (const row of page.rows) records.set(row.key, row);
    if (!page.after) return records;
    params.set('until', String(page.until));
    params.set('after', page.after);
  }
}

async function openEditor(chrome, actor, fixture, publications, errors, recordReads = []) {
  const context = await chrome.newContext({ viewport: { width: 1536, height: 900 }, serviceWorkers: 'block', acceptDownloads: true });
  await context.addCookies([...actor.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
  context.on('weberror', error => errors.push(error.error().message));
  context.on('response', response => {
    const url = new URL(response.url());
    if (response.ok() && response.request().method() === 'GET' && url.pathname === path + '/cms/records')
      recordReads.push(url.searchParams);
  });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname !== path + '/releases') return route.continue();
    if (route.request().method() === 'POST') {
      publications.push(route.request().postDataJSON());
      return route.fulfill({ status: 202, json: { id: randomUUID(), state: 'queued' } });
    }
    return route.fulfill({ json: { hosting: 'ready', domain: production, stagingDomain: staging, runs: {},
      live: { production: { id: fixture.release, host: production, at: publishedAt } } } });
  });
  const page = await context.newPage();
  await page.goto(address, { waitUntil: 'domcontentloaded' });
  return page;
}

async function checkRecordsLoading(page, captures) {
  const table = page.getByRole('table', { name: collectionName, exact: true });
  const region = page.getByRole('region', { name: 'Tabla de registros de ' + collectionName });
  const endpoint = '**' + path + '/cms/records?**';
  const gate = Promise.withResolvers();
  const hold = async route => {
    if (new URL(route.request().url()).searchParams.get('search') === 'articulo-8') await gate.promise;
    await route.continue();
  };
  await page.route(endpoint, hold);
  const search = page.getByRole('searchbox', { name: 'Buscar registros', exact: true });
  const skeleton = table.locator('tbody.cms-table-skeleton');
  try {
    await search.fill('articulo-8');
    await skeleton.waitFor();
    assert.equal(await region.getAttribute('aria-busy'), 'true');
    assert.equal(await skeleton.getAttribute('aria-hidden'), 'true');
    assert.equal(await skeleton.locator('tr').count(), 6);
    assert.equal(await table.getByRole('row').count(), 1, 'Assistive technology should only receive the real header while rows are loading.');
    assert.equal(await page.getByRole('status').filter({ hasText: 'Cargando registros…' }).evaluate(status =>
      getComputedStyle(status).clipPath === 'inset(50%)'), true, 'Keep the loading announcement visually hidden.');
    if (captures) {
      await page.screenshot({ path: join(captures, 'carga-registros.png'), animations: 'disabled' });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: join(captures, 'carga-registros-movil.png'), animations: 'disabled' });
      await page.setViewportSize({ width: 1536, height: 900 });
      console.log('CMS loading screenshots: ' + captures);
    }
  } finally { gate.resolve(); }
  await button(table, entry(8)).waitFor();
  await skeleton.waitFor({ state: 'hidden' });
  await page.unroute(endpoint, hold);
  await search.fill('');
  await until(async () => await table.locator('tbody tr').count() === 50, 'Clearing the search must restore the cached table.');
}

async function checkCachedRecordsRefresh(page) {
  const endpoint = '**' + path + '/cms/records?**';
  const gate = Promise.withResolvers();
  const hold = async route => { await gate.promise; await route.continue(); };
  await page.route(endpoint, hold);
  const region = page.getByRole('region', { name: 'Tabla de registros de ' + collectionName });
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await until(async () => await region.getAttribute('aria-busy') === 'true', 'The cached records should revalidate on focus.');
    assert.equal(await region.locator('tbody tr').count(), 50);
    assert.equal(await region.locator('.cms-table-skeleton').count(), 0);
  } finally {
    gate.resolve();
  }
  await until(async () => await region.getAttribute('aria-busy') === 'false', 'The records refresh should finish.');
  await page.unroute(endpoint, hold);
}

async function checkCollectionPrefetch(page, reads) {
  const sidebar = page.getByRole('navigation', { name: 'Lista de colecciones' });
  const firstPage = (params, collection, environment, domain) => params.get('collectionId') === collection &&
    params.get('environment') === environment && params.get('domain') === domain && params.get('page') === '1' &&
    params.get('pageSize') === '50' && !params.get('search') && params.get('sort') === 'createdAt';
  const productionReads = collection => reads.filter(params => firstPage(params, collection, 'production', production)).length;
  const articles = page.getByRole('table', { name: collectionName, exact: true });
  const articleRows = articles.locator('tbody');
  await articleRows.getByText('Publicado', { exact: true }).waitFor();
  await until(() => productionReads('people') > 0, 'The next collection must be prefetched before selecting it.');
  const firstReadCounts = ['posts', 'people'].map(productionReads);
  await sidebar.getByRole('button', { name: /^Personas/ }).click();
  await page.getByText('Esta colección aún no tiene registros.', { exact: true }).waitFor();
  assert.equal(await page.getByText('Cargando registros…', { exact: true }).count(), 0);
  await sidebar.getByRole('button', { name: /^Artículos/ }).click();
  await articleRows.getByText('Publicado', { exact: true }).waitFor();
  assert.deepEqual(['posts', 'people'].map(productionReads), firstReadCounts, 'Switching warm collections must reuse their previous requests.');

  const target = page.getByRole('combobox', { name: 'Destino de publicación de los registros' });
  await target.selectOption('preview');
  await until(() => reads.some(params => firstPage(params, 'posts', 'preview', staging)), 'Staging must use its own records request.');
  await articleRows.getByText('Borrador', { exact: true }).first().waitFor();
  assert.equal(await articleRows.getByText('Publicado', { exact: true }).count(), 0);
  await target.selectOption('production');
  await articleRows.getByText('Publicado', { exact: true }).waitFor();
  assert.equal(productionReads('posts'), firstReadCounts[0]);
}

async function checkGrid(page, owner) {
  const table = page.getByRole('table', { name: collectionName });
  const rows = table.locator('tbody tr');
  await page.getByRole('navigation', { name: 'Lista de colecciones' }).getByRole('button', { name: /^Artículos\s*53 registros/ }).waitFor();
  await until(async () => await rows.count() === 50, 'The first page must contain 50 real records.');
  for (const column of ['nombre', 'publicado', 'estado', 'creado', 'modificado'])
    assert.equal(await table.getByRole('button', { name: new RegExp('^Ordenar por ' + column + ',') }).count(), 1);
  await button(page, 'Página siguiente').click();
  await page.getByText('Página 2 de 2', { exact: true }).waitFor();
  assert.equal(await rows.count(), 3);
  await button(page, 'Página anterior').click();
  await page.getByText('Página 1 de 2', { exact: true }).waitFor();
  await button(table, 'Ordenar por nombre, ascendente').click();
  await until(async () => (await rows.first().innerText()).includes(entry(1)), 'Ascending order did not reach the table.');
  await button(table, 'Ordenar por nombre, descendente').click();
  await until(async () => (await rows.first().innerText()).includes('Crónica de otoño'), 'Descending order did not reach the table.');
  const search = page.getByRole('searchbox', { name: 'Buscar registros', exact: true });
  const filtered = await list(owner, { search: 'cronica', sort: 'name', direction: 'desc' });
  assert.deepEqual(filtered.items.map(row => row.id), ['post-53'], 'The records API must fold accents when searching.');
  const queried = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === path + '/cms/records' && url.searchParams.get('search') === 'cronica';
  });
  await search.fill('cronica');
  const response = await queried;
  assert.equal(response.status(), 200);
  await button(table, 'Crónica de otoño').waitFor();
  await until(async () => await rows.count() === 1, 'The accent-insensitive search did not narrow the table.');
  // A changed sidebar label proves the workspace accepted the team snapshot while this search was active.
  const resources = await readResources(owner);
  const story = resources.get(key(53)), people = resources.get('schema/people');
  const next = JSON.parse(story.value);
  next.values.title = 'Crónica de otoño del equipo';
  await owner.json(path + '/sync', { method: 'POST', data: { id: randomUUID(), edits: [
    edit(key(53), story.rev, next), edit('schema/people', people.rev, { ...JSON.parse(people.value), name: 'Personas del equipo' }),
  ] } });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByRole('navigation', { name: 'Lista de colecciones' }).getByRole('button', { name: /^Personas del equipo/ }).waitFor();
  assert.equal(await search.inputValue(), 'cronica');
  await button(table, next.values.title).waitFor();
  assert.equal(await rows.count(), 1);
  await search.fill('articulo-1');
  await button(table, entry(1)).waitFor();
  await search.fill('');
  await button(table, 'Ordenar por nombre, ascendente').click();
  const published = rows.filter({ has: button(page, entry(1)) });
  await published.getByText('Publicado', { exact: true }).waitFor();
  assert.equal(await published.locator('time').first().getAttribute('datetime'), new Date(publishedAt).toISOString());
  assert.equal(await published.locator('time').count(), 3);
  await until(async () => await rows.count() === 50, 'Clearing the search should restore the full first page.');
  return table;
}

async function checkCsv(page, table, owner, captures) {
  await button(page, 'Exportar CSV').hover();
  await page.getByRole('tooltip').filter({ hasText: 'hoja de cálculo' }).waitFor();
  await button(page, 'Exportar CSV').click();
  const complete = page.getByRole('dialog', { name: 'Exportar CSV' });
  assert.ok(await complete.getByRole('radio', { name: /Colección completa.*53 registros/ }).isChecked());
  await button(complete, 'Cancelar').click();
  await button(page, 'Seleccionar registros').click();
  const toolbar = page.locator('.cms-records-toolbar:visible'), checkbox = page.getByRole('checkbox', { name: 'Seleccionar ' + entry(2), exact: true });
  const toolbarActions = () => toolbar.getByRole('button').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label') || node.textContent.trim()));
  const allActions = ['Exportar CSV', 'Eliminar registros', 'Actualizar registros', 'Cancelar selección'];
  assert.deepEqual(await toolbarActions(), ['Cancelar selección']);
  const destination = toolbar.getByRole('combobox', { name: 'Destino de publicación de los registros' });
  assert.ok(await destination.isVisible());
  assert.deepEqual(await destination.getByRole('option').allTextContents(), ['Staging', 'Producción']);
  assert.equal(await toolbar.getByRole('searchbox').count(), 0);
  if (captures) await page.screenshot({ path: join(captures, 'seleccion-vacia.png') });
  await checkbox.check();
  assert.deepEqual(await toolbarActions(), allActions);
  await checkbox.uncheck();
  assert.deepEqual(await toolbarActions(), ['Cancelar selección']);
  await checkbox.check();
  assert.deepEqual(await toolbarActions(), allActions);
  await button(page, 'Exportar CSV').click();
  const exporter = page.getByRole('dialog', { name: 'Exportar CSV' });
  assert.ok(await exporter.getByRole('radio', { name: /Solo seleccionados/ }).isChecked());
  const download = page.waitForEvent('download');
  await button(exporter, 'Descargar CSV').click();
  const csv = await readFile(await (await download).path(), 'utf8');
  assert.ok(csv.includes(entry(2)) && !csv.includes(entry(1)));
  assert.match(csv, /[a-f\d]{64}/);
  await button(page, 'Cancelar selección').click();
  await button(page, 'Importar CSV o TSV').click();
  const importer = page.getByRole('dialog', { name: 'Importar CSV o TSV' });
  const upload = data => importer.getByLabel('Archivo CSV o TSV', { exact: true }).setInputFiles({
    name: 'edicion.csv', mimeType: 'text/csv', buffer: Buffer.from(data),
  });
  await upload('slug,title\r\narticulo-2,Otro');
  await importer.getByRole('alert').filter({ hasText: 'slug' }).waitFor();
  assert.ok(await button(importer, 'Confirmar importación').isDisabled());
  await button(importer, 'Confirmar importación').hover({ force: true });
  await page.getByRole('tooltip').filter({ hasText: 'Corrige los errores' }).waitFor();
  await upload(csv.replace(entry(2), 'Edición desde CSV') + ',aporte-csv,,Aporte del CSV,"Dos, líneas\r\ncon ""comillas""",\r\n');
  await importer.getByRole('cell', { name: 'Aporte del CSV' }).waitFor();
  await page.getByRole('tooltip').filter({ hasText: 'Corrige los errores' }).waitFor({ state: 'hidden' });
  await importer.getByRole('heading', { name: 'Vista previa' }).hover();
  if (captures) await page.screenshot({ path: join(captures, 'importacion.png') });
  assert.equal((await list(owner, { search: 'aporte-csv' })).total, 0);
  await button(importer, 'Confirmar importación').click();
  await importer.getByRole('status').filter({ hasText: 'Importación completada' }).waitFor();
  await button(importer, 'Cerrar').click();
  await until(async () => (await list(owner, { search: 'aporte-csv' })).total === 1, 'The imported record did not reach D1.');
  assert.equal((await list(owner, { search: 'Edición desde CSV' })).items[0].id, 'post-2');
  const added = (await list(owner, { search: 'aporte-csv' })).items[0];
  assert.equal(JSON.parse((await readResources(owner)).get(added.key).value).values.notes, 'Dos, líneas\r\ncon "comillas"');
  await button(table, 'Aporte del CSV').waitFor();
}

async function checkRowActionTooltips(page, menu, captures) {
  const publish = menu.getByRole('menuitem', { name: 'Publicar ahora' });
  const dequeue = menu.getByRole('menuitem', { name: 'Quitar de la cola' });
  const tipFor = async item => page.getByRole('tooltip').filter({ hasText: await item.getAttribute('aria-description') });
  async function assertBeside(item, side) {
    const tooltip = await tipFor(item);
    await tooltip.waitFor();
    const [tip, anchor, bounds] = await Promise.all([tooltip.boundingBox(), item.boundingBox(), menu.boundingBox()]);
    assert.equal(await tooltip.getAttribute('data-side'), side);
    assert.ok(side === 'left' ? tip.x + tip.width < bounds.x : tip.x > bounds.x + bounds.width,
      'The tooltip must stay outside the entire action list.');
    const { width, height } = page.viewportSize();
    assert.ok(tip.x >= 0 && tip.y >= 0 && tip.x + tip.width <= width && tip.y + tip.height <= height,
      'The tooltip must stay inside the viewport.');
    const arrow = await tooltip.evaluate(node => {
      const style = getComputedStyle(node);
      return { offset: parseFloat(style.getPropertyValue('--tooltip-arrow')),
        visible: style.overflow === 'visible' && getComputedStyle(node, '::before').content !== 'none' };
    });
    assert.ok(arrow.visible && tip.y + arrow.offset >= anchor.y && tip.y + arrow.offset <= anchor.y + anchor.height,
      'The tooltip arrow must point to the active option.');
  }
  await publish.hover();
  await pause(450);
  assert.equal(await (await tipFor(publish)).isVisible(), false, 'Passing over an option must not immediately show its tooltip.');
  await dequeue.hover();
  await assertBeside(dequeue, 'left');
  if (captures) await page.screenshot({ path: join(captures, 'tooltip-lateral-izquierdo.png') });
  await dequeue.press('ArrowUp');
  assert.ok(await publish.evaluate(node => node === document.activeElement));
  await assertBeside(publish, 'left');

  const edge = await page.addStyleTag({ content: '.cms-table [role="menu"]:popover-open { left: 6px !important; top: 4px !important; bottom: auto !important; }' });
  try {
    const first = menu.getByRole('menuitem').first();
    await publish.press('Home');
    assert.ok(await first.evaluate(node => node === document.activeElement));
    await assertBeside(first, 'right');
    if (captures) await page.screenshot({ path: join(captures, 'tooltip-lateral-derecho.png') });
  } finally { await edge.evaluate(node => node.remove()); }
}

async function checkPublication(page, table, owner, publications, captures) {
  const choose = page.getByRole('combobox', { name: 'Destino de publicación de los registros' });
  const live = table.getByRole('row').filter({ has: button(page, entry(1)) });
  await live.getByText('Publicado', { exact: true }).waitFor();
  await selectRecord(page, entry(1));
  const productionWidth = await choose.evaluate(select => select.offsetWidth);
  await choose.selectOption('preview');
  await live.getByText('Borrador', { exact: true }).waitFor();
  assert.ok(await choose.evaluate(select => select.offsetWidth) < productionWidth, 'The table selector fits the selected environment label.');
  assert.ok(await button(page, 'Cancelar selección').isVisible());
  assert.equal(await live.getByRole('checkbox').isChecked(), false, 'Changing the destination clears the previous selection.');
  for (const n of [3, 4]) await page.getByRole('checkbox', { name: 'Seleccionar ' + entry(n), exact: true }).check();
  const bulk = page.getByRole('group', { name: 'Acciones de selección' });
  await button(bulk, 'Actualizar registros').click();
  if (captures) await page.screenshot({ path: join(captures, 'acciones.png') });
  const enqueue = page.getByRole('menuitem', { name: 'Agregar a la cola' });
  assert.equal(await enqueue.getAttribute('aria-description'), 'Incluye los registros activos en la próxima publicación de Staging.');
  assert.equal(await page.getByRole('menuitem', { name: 'Publicar ahora' }).getAttribute('aria-description'),
    'Publica ahora los registros seleccionados en Staging.');
  await enqueue.click();
  await until(async () => (await list(owner, { environment: 'preview', domain: staging, status: 'queued' })).total === 2,
    'Both selected records must enter the shared staging queue.');
  assert.equal((await list(owner, { status: 'queued' })).total, 0);
  await button(page, 'Cancelar selección').click();
  const firstQueued = table.getByRole('row').filter({ has: button(page, entry(3)) });
  await firstQueued.getByText('En cola', { exact: true }).waitFor();
  await button(firstQueued, 'Acciones de ' + entry(3)).click();
  await checkRowActionTooltips(page, page.getByRole('menu', { name: 'Acciones de ' + entry(3) }), captures);
  await page.getByRole('menuitem', { name: 'Publicar ahora' }).click();
  const confirm = page.getByRole('dialog', { name: 'Publicar ahora' });
  await confirm.getByText(staging, { exact: true }).waitFor();
  assert.equal(publications.length, 0);
  await button(confirm, 'Confirmar publicación').click();
  await until(() => publications.length === 1, 'Confirmed record publication was not submitted.');
  const sent = publications[0];
  assert.equal(sent.domain, staging);
  assert.equal(sent.environment, 'preview');
  assert.deepEqual(sent.records.map(row => row.key), [key(3)]);
  assert.ok(sent.records[0].revision > 0 && sent.records[0].queueToken);
  await confirm.waitFor({ state: 'hidden' });
  await selectRecord(page, entry(3));
  await bulkAction(page, 'Guardar como borrador');
  await until(async () => (await list(owner, { environment: 'preview', domain: staging, status: 'queued' })).total === 1,
    'Removing one queued record should preserve the other.');
  await button(page, 'Cancelar selección').click();
  await choose.selectOption('production');
  await live.getByText('Publicado', { exact: true }).waitFor();
  await button(live, 'Acciones de ' + entry(1)).click();
  await page.getByRole('menuitem', { name: 'Retirar publicación' }).click();
  const withdrawal = page.getByRole('dialog', { name: 'Retirar publicación' });
  await withdrawal.getByText(production, { exact: true }).waitFor();
  assert.equal(publications.length, 1);
  await button(withdrawal, 'Confirmar retirada').click();
  await until(() => publications.length === 2, 'The confirmed withdrawal was not submitted.');
  assert.equal(publications[1].recordAction, 'unpublish');
  assert.equal(publications[1].domain, production);
  assert.deepEqual(publications[1].records.map(row => row.key), [key(1)]);
  await withdrawal.waitFor({ state: 'hidden' });
}

const filters = page => page.getByRole('dialog', { name: 'Filtros de registros' });
async function selectRecord(page, title) {
  const trigger = button(page, 'Seleccionar registros');
  if (await trigger.isVisible()) await trigger.click();
  await page.getByRole('checkbox', { name: 'Seleccionar ' + title, exact: true }).check();
}
async function bulkAction(page, label) {
  await button(page, 'Actualizar registros').click();
  await page.getByRole('menuitem', { name: new RegExp('^' + label + '(?:$| \\()') }).click();
}
async function resetFilters(page) {
  await button(page, 'Filtrar registros').click();
  await button(filters(page), 'Restablecer').click();
  await button(filters(page), 'Aplicar filtros').click();
}

async function checkBulkAndFilters(page, table, owner, captures) {
  await selectRecord(page, entry(5));
  await bulkAction(page, 'Archivar');
  await button(page.getByRole('dialog', { name: 'Archivar registros' }), 'Confirmar archivo').click();
  await until(async () => (await list(owner, { status: 'archived' })).items[0]?.id === 'post-5', 'The archive flag was not persisted.');
  await button(page, 'Cancelar selección').click();
  await button(page, 'Filtrar registros').click();
  const form = filters(page);
  for (const name of ['Estado', 'Indexación', 'Publicación', 'Creación', 'Modificación']) await form.getByRole('group', { name, exact: true }).waitFor();
  await form.getByRole('radio', { name: 'Archivado' }).check();
  const rows = table.locator('tbody tr');
  assert.ok(await rows.count() > 1, 'The draft filters must not change the table before applying.');
  if (captures) await page.screenshot({ path: join(captures, 'filtros.png') });
  await button(form, 'Aplicar filtros').click();
  await until(async () => await rows.count() === 1 && (await rows.first().innerText()).includes('Archivado'), 'The archive filter did not match the record.');
  await selectRecord(page, entry(5));
  await bulkAction(page, 'Desarchivar');
  await button(page.getByRole('dialog', { name: 'Desarchivar registros' }), 'Confirmar desarchivo').click();
  await page.getByText('No se encontraron registros.', { exact: true }).waitFor();
  await button(page, 'Cancelar selección').click();
  await resetFilters(page);
  await button(table, entry(5)).waitFor();
  await selectRecord(page, entry(5));
  await bulkAction(page, 'Desactivar la indexación');
  await until(async () => (await list(owner, { indexing: 'no' })).items.some(row => row.id === 'post-5' && row.noIndex), 'The no-index flag was not persisted.');
  await button(page, 'Cancelar selección').click();
  await button(page, 'Filtrar registros').click();
  await form.getByRole('group', { name: 'Indexación' }).getByRole('radio', { name: 'No', exact: true }).check();
  await form.getByRole('group', { name: 'Modificación' }).getByRole('radio', { name: '24 h' }).check();
  await button(form, 'Aplicar filtros').click();
  await until(async () => await rows.count() === 1 && (await rows.first().innerText()).includes(entry(5)), 'The combined indexing and modified-date filters did not apply.');
  await selectRecord(page, entry(5));
  await bulkAction(page, 'Activar la indexación');
  await page.getByText('No se encontraron registros.', { exact: true }).waitFor();
  await button(page, 'Cancelar selección').click();
  await resetFilters(page);
  await selectRecord(page, entry(6));
  await button(page, 'Eliminar registros').click();
  const deletion = page.getByRole('dialog', { name: 'Eliminar registros' });
  assert.equal((await list(owner, { entryId: 'post-6' })).total, 1);
  await button(deletion, 'Cancelar').click();
  await button(page, 'Eliminar registros').click();
  await button(deletion, 'Confirmar eliminación').click();
  await until(async () => (await list(owner, { entryId: 'post-6' })).total === 0, 'Confirmed deletion did not remove the record from the draft.');
  await button(page, 'Cancelar selección').click();
}

async function nativeConfirm(page, action, accept) {
  const next = page.waitForEvent('dialog');
  const clicked = action();
  const dialog = await next;
  assert.equal(dialog.type(), 'confirm');
  assert.match(dialog.message(), /cambios/i);
  if (accept) await dialog.accept(); else await dialog.dismiss();
  await clicked;
}

async function checkEditor(page, table, owner, captures) {
  await button(table, entry(1)).click();
  const title = page.getByRole('textbox', { name: 'Título', exact: true });
  await title.waitFor();
  const sidebar = page.getByRole('complementary', { name: 'Colecciones CMS' });
  const other = button(page.getByRole('navigation', { name: 'Lista resumida de registros' }), entry(3));
  await other.waitFor();
  const bounds = await Promise.all([sidebar, other, title].map(element => element.boundingBox()));
  assert.ok(bounds.every(Boolean) && bounds[0].x + bounds[0].width <= bounds[1].x + 1 && bounds[1].x + bounds[1].width <= bounds[2].x + 1,
    'Collections, the compact record list and the form must appear in three separate desktop columns.');
  const heading = page.locator('header:visible').filter({ has: button(page, 'Opciones del registro') }).last();
  await heading.getByText('Publicado', { exact: true }).waitFor();
  const destination = heading.getByRole('combobox', { name: 'Destino de publicación de los registros' });
  assert.deepEqual((await destination.getByRole('option').allTextContents()).map(label => label.trim()), ['Staging', 'Producción']);
  const productionWidth = await destination.evaluate(select => select.offsetWidth);
  await destination.selectOption('preview');
  assert.ok(await destination.evaluate(select => select.offsetWidth) < productionWidth, 'The editor selector fits the selected environment label.');
  if (captures) await page.screenshot({ path: join(captures, 'registro-staging.png') });
  await destination.selectOption('production');
  assert.equal(await destination.getAttribute('aria-description'), 'Consulta el estado y la cola de publicación de Producción.');
  const publishRecord = button(heading, 'Publicar ahora');
  assert.ok(await publishRecord.isEnabled());
  assert.equal(await publishRecord.getAttribute('aria-description'), 'Publica la versión guardada en Producción.');
  await button(heading, 'Opciones del registro').click();
  const menu = page.getByRole('menu', { name: 'Opciones del registro', exact: true });
  const option = name => menu.getByRole('menuitem', { name, exact: true });
  const saveOption = option('Guardar registro');
  assert.ok(await saveOption.isDisabled(), 'An unchanged record must not be saveable from the menu.');
  assert.equal(await option('Agregar a la cola').getAttribute('aria-description'),
    'Agrega el registro a la próxima publicación en Producción.');
  assert.equal(await option('Publicar ahora').getAttribute('aria-description'), 'Publica este registro en Producción.');
  await page.keyboard.press('Escape');
  if (captures) await page.screenshot({ path: join(captures, 'registro.png') });
  await title.fill('Cambio sin guardar');
  await button(heading, 'Opciones del registro').click();
  assert.ok(await saveOption.isEnabled());
  assert.equal(await option('Guardar y agregar a la cola').getAttribute('aria-description'),
    'Guarda el registro y márcalo para la próxima publicación en Producción.');
  assert.equal(await option('Guardar y publicar ahora').getAttribute('aria-description'), 'Guarda y publica este registro en Producción.');
  await page.keyboard.press('Escape');
  await nativeConfirm(page, () => other.click(), false);
  assert.equal(await title.inputValue(), 'Cambio sin guardar');
  await nativeConfirm(page, () => other.click(), true);
  await until(async () => (await title.inputValue()) === entry(3), 'Discarding should open the chosen record.');
  assert.equal((await list(owner, { search: 'Cambio sin guardar' })).total, 0);
  await title.fill('Cambio antes de recargar');
  for (const accept of [false,true]) {
    const dialogEvent = page.waitForEvent('dialog');
    await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
    const prompt = await dialogEvent;
    assert.equal(prompt.type(), 'beforeunload');
    if (accept) {
      const loaded = page.waitForEvent('domcontentloaded');
      await prompt.accept(); await loaded;
      await until(async () => (await title.inputValue({timeout:1500}).catch(()=>'pending')) === entry(3),
        'An accepted reload must discard the personal draft.');
    } else {
      await prompt.dismiss(); assert.equal(await title.inputValue(), 'Cambio antes de recargar');
    }
  }
  await button(page, 'Duplicar').click();
  await page.getByRole('region', { name: 'Nuevo registro', exact: true }).waitFor();
  assert.equal(await title.inputValue(), entry(3));
  assert.equal(await page.getByRole('textbox', { name: 'Slug', exact: true }).inputValue(), 'articulo-3-copia');
  assert.ok(await button(page, 'Guardar registro').isEnabled(), 'A prefilled duplicate can be saved immediately.');
  await title.fill('Copia verificada');
  await button(page, 'Guardar registro').click();
  await until(async () => (await list(owner, { search: 'articulo-3-copia' })).items.some(row => row.id !== 'post-3' && row.status === 'draft'), 'The duplicate must save as its own draft.');
  await sidebar.getByRole('button', { name: /^Personas/ }).click();
  await sidebar.getByRole('button', { name: /^Artículos/ }).click();
  await button(page, 'Nuevo registro').click();
  await title.waitFor();
  await other.waitFor();
  assert.equal(await title.inputValue(), '');
  const save = button(page, 'Guardar registro');
  assert.ok(await save.isDisabled(), 'A blank new record has no changes to save.');
  await title.fill('Título temporal');
  assert.ok(await save.isEnabled());
  await title.fill('');
  assert.ok(await save.isDisabled());
  await button(heading, 'Opciones del registro').click();
  await menu.waitFor();
  assert.deepEqual(await menu.getByRole('menuitem').allTextContents(), ['Guardar registro', 'Agregar a la cola', 'Publicar ahora']);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('complementary', { name: 'Asistente de colección' }).count(), 0);
  await sidebar.getByRole('button', { name: /^Artículos/ }).click();
  await button(page, 'Ajustes de colección').click();
  await page.getByRole('complementary', { name: 'Asistente de colección' }).waitFor();
  await page.getByRole('heading', { name: 'Vista previa del formulario' }).waitFor();
  await sidebar.getByRole('button', { name: /^Artículos/ }).click();
}

async function checkCollectionSave(page, owner) {
  const sidebar = page.getByRole('complementary', { name: 'Colecciones CMS' });
  const form = page.locator('.cms-schema .cms-document');
  const name = form.getByRole('textbox', { name: 'Nombre de la colección', exact: true });
  const save = button(form, 'Guardar cambios');
  const configure = button(sidebar, 'Ajustes de Artículos');
  await configure.click();
  await name.waitFor();
  assert.ok(await save.isDisabled(), 'An unchanged collection must not offer to save.');
  await name.press('Control+s');
  assert.ok(await name.isVisible(), 'Saving an unchanged collection must leave its editor open.');
  await name.fill('Artículos actualizados');
  assert.ok(await save.isEnabled());
  await nativeConfirm(page, () => button(form, 'Cancelar').click(), false);
  await name.fill(collectionName);
  assert.ok(await save.isDisabled());
  const route = form.getByRole('textbox', { name: 'Ruta de la colección' });
  await route.fill('/ARTÍCULOS');
  assert.ok(await save.isDisabled(), 'Equivalent URLs must not enable saving.');
  await route.fill('editorial');
  assert.ok(await save.isEnabled());
  await route.fill('/articulos/');

  await button(form, 'Editar campo Notas').click();
  const fieldName = form.getByRole('textbox', { name: 'Nombre del campo' });
  assert.ok(await save.isDisabled());
  await fieldName.fill('Notas internas');
  assert.ok(await save.isEnabled());
  await button(form, 'Aplicar campo').click();
  await button(form, 'Editar campo Notas internas').click();
  await fieldName.fill('Notas');
  assert.ok(await save.isDisabled(), 'Inline edits are part of the definition the main button saves.');
  await button(form, 'Aplicar campo').click();
  assert.ok(await save.isDisabled());
  await button(form, 'Añadir grupo').click();
  assert.ok(await save.isDisabled());
  await form.getByRole('textbox', { name: 'Nombre del grupo' }).fill('Más datos');
  assert.ok(await save.isEnabled());
  await button(form, 'Cancelar grupo').click();
  assert.ok(await save.isDisabled());
  await button(form, 'Cancelar').click();
  await button(page, 'Ajustes de colección').waitFor();

  await button(sidebar, 'Nueva colección').click();
  const create = button(form, 'Crear colección');
  assert.ok(await create.isDisabled());
  await name.fill('Colección temporal');
  assert.ok(await create.isEnabled());
  await name.fill('');
  assert.ok(await create.isDisabled());
  await button(form, 'Autores').click();
  assert.ok(await create.isEnabled(), 'A template supplies saveable collection settings.');
  await create.click();
  await button(sidebar, 'Ajustes de Autores').click();
  assert.ok(await save.isDisabled());
  await button(form, 'Añadir campo').click();
  await button(form.getByRole('group', { name: 'Tipos de campo' }), 'Texto').click();
  assert.ok(await save.isDisabled(), 'Opening a blank field is not a schema change.');
  await button(form, 'Añadir grupo').click();
  await form.getByRole('textbox', { name: 'Nombre del grupo' }).fill('Perfil');
  await save.click();
  await until(async () => [...(await readResources(owner)).values()].some(row =>
    row.key.startsWith('schema/') && row.value && JSON.parse(row.value).fieldGroups?.some(group => group.name === 'Perfil')),
    'Saving a pending group must persist the collection change.');
}

async function checkPermissions(chrome, fixture, publications, errors) {
  const page = await openEditor(chrome, fixture.content, fixture, publications, errors);
  const table = page.getByRole('table', { name: collectionName });
  await button(table, 'Aporte del CSV').waitFor();
  assert.equal(await button(page, 'Nueva colección').count(), 0);
  assert.equal(await button(page, 'Ajustes de colección').count(), 0);
  const scope = page.getByRole('combobox', { name: 'Destino de publicación de los registros' });
  await scope.selectOption('preview');
  await page.getByRole('searchbox', { name: 'Buscar registros', exact: true }).fill('articulo-1');
  await selectRecord(page, entry(1));
  const restricted = page.getByRole('group', { name: 'Acciones de selección' });
  assert.ok(await button(restricted, 'Eliminar registros').isDisabled());
  await button(restricted, 'Actualizar registros').click();
  assert.equal(await page.getByRole('menuitem', { name: 'Agregar a la cola' }).count(), 0);
  assert.equal(await page.getByRole('menuitem', { name: 'Publicar ahora' }).count(), 0);
  assert.ok(await page.getByRole('menuitem', { name: 'Archivar', exact: true }).isDisabled());
  await page.keyboard.press('Escape');
  await button(restricted, 'Cancelar selección').click();
  await page.getByRole('searchbox', { name: 'Buscar registros', exact: true }).fill('');
  await button(page, 'Importar CSV o TSV').click();
  const dialog = page.getByRole('dialog', { name: 'Importar CSV o TSV' });
  await dialog.getByLabel('Archivo CSV o TSV', { exact: true }).setInputFiles({
    name: 'texto.csv', mimeType: 'text/csv', buffer: Buffer.from('slug,title\r\naporte-editor,Aporte del editor de contenido\r\n'),
  });
  await dialog.getByRole('cell', { name: 'Aporte del editor de contenido' }).waitFor();
  await button(dialog, 'Confirmar importación').click();
  await dialog.getByRole('status').filter({ hasText: 'Importación completada' }).waitFor();
  await button(dialog, 'Cerrar').click();
  await until(async () => (await list(fixture.owner, { search: 'aporte-editor' })).total === 1, 'The content editor import did not reach D1.');
  await page.reload();
  await button(table, 'Aporte del editor de contenido').waitFor();
  await button(table, 'Aporte del editor de contenido').click();
  const save = button(page, 'Guardar registro');
  const notes = page.getByRole('textbox', { name: 'Notas', exact: true });
  await notes.waitFor();
  assert.ok(await save.isDisabled());
  const original = await notes.inputValue();
  await notes.fill('Edición temporal');
  assert.ok(await save.isEnabled());
  await notes.fill(original);
  assert.ok(await save.isDisabled(), 'Reverting a change must disable the primary save button.');
  const featured = page.getByRole('switch', { name: 'Destacado' });
  await featured.check();
  assert.ok(await save.isEnabled());
  await featured.uncheck();
  assert.ok(await save.isDisabled(), 'An optional switch returned to its initial off state has no changes.');
  const slug = page.getByRole('textbox', { name: 'Slug', exact: true });
  await slug.fill((await slug.inputValue()).toUpperCase());
  assert.ok(await save.isDisabled(), 'A slug that normalizes to the saved URL has no changes.');
  await notes.press('Control+s');
  assert.ok(await notes.isVisible(), 'The save shortcut must leave a clean record open.');
  await button(page, 'Volver a registros').click();
  await button(table, 'Aporte del editor de contenido').waitFor();
  await page.route('**' + path + '/cms/records?**', route => route.fulfill({ status: 403, json: { message: 'Se retiró el acceso al CMS.' } }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByRole('alert').filter({ hasText: 'Se retiró el acceso al CMS.' }).waitFor();
  assert.equal(await table.locator('tbody tr').count(), 0, 'A denied read must remove the cached records.');
  const reviewerPage = await openEditor(chrome, fixture.reviewer, fixture, publications, errors);
  await reviewerPage.waitForURL(url => url.hash.endsWith('/revision'));
  await reviewerPage.getByRole('heading', { name: 'Revisión', exact: true }).waitFor();
  assert.equal(await button(reviewerPage, 'Importar CSV o TSV').count(), 0);
  assert.equal(await button(reviewerPage, 'Nuevo registro').count(), 0);
}

export async function runSmoke(storage) {
  const fixture = await seed(storage);
  const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true });
  const publications = [], errors = [];
  try {
    const captures = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(), 'forma-cms-vistas-')) : undefined;
    const recordReads = [];
    const page = await openEditor(browser, fixture.owner, fixture, publications, errors, recordReads);
    await checkCollectionPrefetch(page, recordReads);
    await checkRecordsLoading(page, captures);
    await checkCachedRecordsRefresh(page);
    const table = await checkGrid(page, fixture.owner);
    if (captures) await page.screenshot({ path: join(captures, 'coleccion.png') });
    await checkCsv(page, table, fixture.owner, captures);
    await checkPublication(page, table, fixture.owner, publications, captures);
    await checkBulkAndFilters(page, table, fixture.owner, captures);
    await checkEditor(page, table, fixture.owner, captures);
    await checkCollectionSave(page, fixture.owner);
    await checkPermissions(browser, fixture, publications, errors);
    assert.deepEqual(errors, []);
    console.log('Verified the CMS table, record editor, CSV, domain-scoped publishing actions and role permissions.' +
      (captures ? ' Screenshots: ' + captures : ''));
  } finally { await browser.close(); }
}
