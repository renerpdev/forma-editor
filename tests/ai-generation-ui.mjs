import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import JSZip from 'jszip';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const menuItem = (scope, name) => scope.getByRole('menuitem', { name, exact: true });
const reference = { name: 'referencia.png', mimeType: 'image/png' };

async function largePngReference(page) {
  const encoded = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 960;
    const context = canvas.getContext('2d'), pixels = context.createImageData(canvas.width, canvas.height);
    for (let start = 0; start < pixels.data.length; start += 65_536) {
      crypto.getRandomValues(pixels.data.subarray(start, start + 65_536));
    }
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const file = Buffer.from(encoded, 'base64');
  assert(file.length > 2 * 1024 ** 2 && file.length <= 4 * 1024 ** 2);
  return file;
}

async function rows(actor, path) {
  return (await actor.json(path + '/sync?since=0')).rows;
}

async function waitFor(read) {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (value) return value;
    await pause(150);
  }
  throw new Error('The expected draft was not synchronized.');
}

async function browserPage(browser, actor, viewport) {
  const context = await browser.newContext({ viewport });
  await context.addCookies([...actor.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  return page;
}

export async function runSmoke({ config } = {}) {
  assert(config && process.env.FORMA_SMOKE_ORIGIN, 'Use the disposable AI smoke runner.');
  await requireLocalSmoke();
  const owner = new Browser(), guest = new Browser();
  const guestEmail = 'ai-guest-' + runId + '@example.test';
  await register(owner, 'ai-owner-' + runId + '@example.test', randomBytes(24).toString('base64url'));
  await register(guest, guestEmail, randomBytes(24).toString('base64url'));
  const session = await owner.json('/api/session');
  assert.equal(session.user.aiAvailable, true);
  assert.equal(session.user.aiImagesAvailable, true);
  assert(!JSON.stringify(session).includes('forma-smoke-provider-key'));
  assert(!JSON.stringify(session).includes('gpt-6.2-sol'));
  const workspace = '/api/workspaces/' + owner.id;
  const libraryPath = workspace + '/ai/skills';
  const brief = 'Sitio para un estudio de interiorismo.';
  const systemOnly = await owner.json(workspace + '/ai/site-plan', {method:'POST', data:{prompt:brief}});
  assert.equal(systemOnly.pages.length, 3, 'A website brief has distinct navigable destinations by default.');
  assert(systemOnly.pages.every(page => page.purpose));
  assert.equal(systemOnly.direction.heroLayout, 'stacked');
  const defaultPage = await owner.json(workspace + '/ai/site-page', {method:'POST', data:{prompt:brief, plan:systemOnly, path:'/'}});
  assert(defaultPage.sections[0].visual);
  assert.equal(defaultPage.sections[1].items.filter(item => item.visual).length, 2);
  const landingBrief = 'Quiero una landing de una sola página para un estudio de interiorismo.';
  const landingPlan = await owner.json(workspace + '/ai/site-plan', {method:'POST', data:{prompt:landingBrief}});
  assert.deepEqual(landingPlan.pages.map(page => page.path), ['/']);
  const landing = await owner.json(workspace + '/ai/site-page', {method:'POST', data:{prompt:landingBrief, plan:landingPlan, path:'/'}});
  assert.equal(landing.sections.filter(section => section.visual).length, 2, 'One page can have several distinct editorial images.');
  await owner.request(libraryPath, {method:'POST',status:201,data:{
    name:'Sin seleccionar', scope:'personal', description:'Dejar fuera de esta generación.', markdown:'# private-skill-unselected',
  }});
  const folderId = randomUUID();
  await owner.request(workspace + '/folders', { method: 'POST', status: 201, data: { id: folderId, name: 'Borradores del estudio' } });
  await new Browser().request(workspace + '/ai/site-plan', { method: 'POST', status: 401, data: { prompt: 'Test' } });

  const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true });
  try {
    const page = await browserPage(browser, owner, { width: 1360, height: 900 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const screenshots = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(), 'forma-ai-review-')) : undefined;
    const dashboard = origin + '/#/espacios/' + owner.id + '/sitios/carpeta/' + folderId;
    await page.goto(dashboard);
    const library = page.getByRole('dialog', {name:'Biblioteca de skills',exact:true});
    const newSkill = page.getByRole('dialog',{name:'Nueva skill',exact:true});
    await button(page, 'Más opciones de nuevo sitio').click();
    await menuItem(page, 'Biblioteca de skills').click();
    await button(library,'Nueva skill').click();
    const uploaded = '---\nname: editorial-personal\ndescription: Composición editorial de interiores.\n---\n\n# private-skill-personal-v1\nAbrí con la foto a la izquierda y usá filas para los servicios.';
    await newSkill.getByLabel('Archivo Markdown',{exact:true}).setInputFiles({name:'SKILL.md',mimeType:'text/markdown',buffer:Buffer.from(uploaded)});
    await page.waitForFunction(()=>document.querySelector('.site-skill-editor textarea')?.value.includes('private-skill-personal-v1'));
    assert.equal(await newSkill.getByRole('textbox',{name:'Nombre',exact:true}).inputValue(),'editorial-personal');
    assert.match(await newSkill.getByRole('textbox',{name:'Descripción',exact:true}).inputValue(),/editorial/);
    await button(newSkill,'Guardar skill').click();
    await newSkill.waitFor({state:'hidden'});
    await button(library,'Nueva skill').click();
    await newSkill.getByRole('combobox',{name:'Biblioteca',exact:true}).selectOption('workspace');
    const pasted = '# Marca Nido\n\nprivate-skill-brand-v1\nUsá color arcilla, luz lateral y una entrada por fundido.';
    await newSkill.getByRole('textbox',{name:'Instrucciones en Markdown',exact:true}).fill(pasted);
    assert.equal(await newSkill.getByRole('textbox',{name:'Nombre',exact:true}).inputValue(),'Marca Nido');
    await button(newSkill,'Guardar skill').click();
    await newSkill.waitFor({state:'hidden'});
    if (screenshots) await library.screenshot({path:join(screenshots,'biblioteca.png')});
    await button(library,'Cerrar').click();
    const {skills} = await owner.json(libraryPath);
    const personal = skills.find(skill => skill.name === 'editorial-personal');
    const brand = skills.find(skill => skill.name === 'Marca Nido');
    assert.equal(personal.scope,'personal'); assert.equal(brand.scope,'workspace');
    assert.equal((await owner.json(libraryPath+'/'+personal.id)).skill.markdown,uploaded);
    assert.equal((await owner.json(libraryPath+'/'+brand.id)).skill.markdown,pasted);
    assert(skills.every(skill => !Object.hasOwn(skill,'markdown')));
    await button(page, 'Más opciones de nuevo sitio').click();
    await menuItem(page, 'Generar con IA').click();
    await page.getByRole('heading', { name: 'Describe tu sitio' }).waitFor();
    await page.getByRole('textbox', { name: 'Descripción del sitio' }).fill(brief);
    await button(page,'Elegir skills').click();
    await library.getByRole('checkbox',{name:'editorial-personal',exact:true}).check();
    await library.getByRole('checkbox',{name:'Marca Nido',exact:true}).check();
    await button(library,'Aplicar selección').click();
    const referenceInput = page.getByLabel('Imagen de referencia', { exact: true });
    await page.getByText('PNG, JPG o WebP de hasta 4 MiB.', { exact: true }).waitFor();
    const overLimit = Buffer.alloc(4 * 1024 ** 2 + 1);
    Buffer.from('89504e470d0a1a0a', 'hex').copy(overLimit);
    await referenceInput.setInputFiles({ ...reference, buffer: overLimit });
    await page.getByRole('alert').filter({ hasText: 'hasta 4 MiB' }).waitFor();
    const oversizedBrief = { prompt: brief, image: 'data:image/png;base64,' + overLimit.toString('base64'), plan: systemOnly, path: '/' };
    for (const operation of ['site-plan', 'site-page', 'site-image']) {
      const error = await owner.json(workspace + '/ai/' + operation, { method: 'POST', data: oversizedBrief, status: 400 });
      assert.match(error.message, /hasta 4 MiB/);
    }
    const attachment = process.env.FORMA_AI_SMOKE_REFERENCE ? await readFile(process.env.FORMA_AI_SMOKE_REFERENCE) : await largePngReference(page);
    await referenceInput.setInputFiles({ ...reference, buffer: attachment });
    const expectedImage = 'data:image/png;base64,' + attachment.toString('base64');
    const planning = page.waitForResponse(response => response.url().endsWith('/ai/site-plan'));
    await button(page, 'Generar estructura').click();
    const proposed = await planning;
    assert(proposed.ok(), 'Site outline: ' + proposed.status() + ' ' + (proposed.ok() ? '' : (await proposed.json()).message));
    const {direction} = await proposed.json();
    assert.equal(direction.heroLayout,'image-left');
    assert.equal(direction.featureLayout,'rows');
    assert.equal(direction.motion,'fade');
    const pinned = [personal,brand].map(({id,revision})=>({id,revision}));
    assert.deepEqual(proposed.request().postDataJSON().skillRefs,pinned);
    assert(proposed.request().postDataJSON().image === expectedImage, 'The plan must receive the original reference.');
    await owner.request(libraryPath+'/'+brand.id,{method:'PATCH',data:{
      revision:brand.revision, name:brand.name, description:brand.description, markdown:'# private-skill-brand-v2\nOtra dirección.',
    }});
    await page.getByRole('heading', { name: 'Organiza las páginas' }).waitFor();
    const directionSummary = page.getByRole('region',{name:'Dirección visual'});
    await button(directionSummary,'Editar dirección visual').click();
    const directionDialog = page.getByRole('dialog',{name:'Editar dirección visual'});
    await directionDialog.getByRole('combobox',{name:'Espaciado',exact:true}).selectOption('compact');
    if (screenshots) await directionDialog.screenshot({path:join(screenshots,'direccion.png')});
    await button(directionDialog,'Aplicar dirección').click();
    await directionSummary.getByText(/Espaciado compacto/i).waitFor();
    assert.equal((await owner.json(workspace)).sites.length, 0);
    await page.getByRole('combobox', { name: 'Sección para agregar' }).selectOption('faq');
    await button(page, 'Agregar').click();
    await page.locator('.ai-outline-sections ol').getByText('Preguntas frecuentes', { exact: true }).waitFor();
    await page.getByRole('combobox', { name: 'Sección para agregar' }).selectOption('custom');
    await button(page, 'Agregar').click();
    const addSection = page.getByRole('dialog', { name: 'Agregar sección' });
    await addSection.getByLabel('Nombre de la sección').fill('Cuaderno de materiales');
    await addSection.getByLabel('Propósito de la sección').fill('Comparar las muestras de roble y arcilla.');
    await button(addSection, 'Agregar sección').click();
    await button(page, 'Editar Cuaderno de materiales').click();
    const editSection = page.getByRole('dialog', { name: 'Editar sección' });
    await editSection.getByLabel('Nombre de la sección').fill('Archivo de materiales');
    await button(editSection, 'Guardar cambios').click();
    await button(page, 'Subir Archivo de materiales').click();
    const pageRequest = page.waitForRequest(request => request.url().endsWith('/ai/site-page'));
    const photoRequest = page.waitForRequest(request => request.url().endsWith('/ai/site-image') && request.postDataJSON().prompt.includes('Wide interior'));
    const detailRequest = page.waitForRequest(request => request.url().endsWith('/ai/site-image') && request.postDataJSON().aspect === 'portrait');
    await button(page, 'Generar diseño').click();
    const sentPage = (await pageRequest).postDataJSON();
    assert.equal(sentPage.plan.direction.spacing,'compact');
    const approved = sentPage.plan.pages[0].sections;
    assert.deepEqual(approved.at(-2), { name: 'Archivo de materiales', purpose: 'Comparar las muestras de roble y arcilla.' });
    assert.deepEqual(sentPage.skillRefs,pinned);
    assert(sentPage.image === expectedImage, 'The page must receive the original reference.');
    assert((await photoRequest).postDataJSON().image === expectedImage, 'An uncropped photo request must receive the original reference.');
    const detail = (await detailRequest).postDataJSON();
    assert(detail.image.startsWith('data:image/webp;base64,') && detail.image !== expectedImage, 'The requested detail must use its own crop.');
    const home = page.frameLocator('iframe[title="Vista previa de Inicio"]');
    await home.getByRole('heading', { name: 'Diseño para vivir mejor' }).waitFor();
    await home.getByRole('heading', { name: 'Archivo de materiales' }).waitFor();
    assert(await button(page, 'Crear sitio').isDisabled());
    assert.equal(await home.locator('b').count(), 0);
    await home.getByText('Espacios para vivir a medida.', { exact: true }).first().waitFor();
    await page.getByText('3 de 3 páginas listas', { exact: true }).waitFor();
    await page.getByText('4 de 4 imágenes listas', { exact: true }).waitFor();
    await home.getByRole('link', { name: 'Ver proyectos', exact: true }).click();
    const work = page.frameLocator('iframe[title="Vista previa de Nuestro trabajo"]');
    await work.getByRole('heading', { name: 'Proyectos con carácter' }).waitFor();
    await work.locator('header').getByRole('link', { name: 'Inicio', exact: true }).click();
    const cover = home.getByRole('img', { name: 'Sala de estar con luz natural' });
    await cover.waitFor();
    assert(await cover.evaluate(async image => { await image.decode(); return image.naturalWidth > 1; }));
    for (const name of ['Encuentro de roble y cal','Cuenco de arcilla sobre la mesa baja']) {
      const picture = home.getByRole('img',{name,exact:true});
      await picture.scrollIntoViewIfNeeded();
      assert(await picture.evaluate(async image => { await image.decode(); return image.naturalWidth > 1; }));
    }
    await cover.scrollIntoViewIfNeeded();
    assert(Number(await cover.evaluate(el=>getComputedStyle(el).order)) < 0);
    await home.locator('.ai-feature-row').first().waitFor();
    assert.equal(await home.locator('.ai-site').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(250, 244, 232)');
    assert.equal(await cover.evaluate(element => getComputedStyle(element).animationName), 'forma-ai-entry');
    await page.getByRole('combobox', { name: 'Tema' }).selectOption('nocturne');
    await page.waitForFunction(() => document.querySelector('.ai-preview-frame iframe')?.srcdoc.includes('#111d29'));
    await page.getByRole('combobox', { name: 'Tema' }).selectOption('editorial');
    await page.waitForFunction(() => document.querySelector('.ai-preview-frame iframe')?.srcdoc.includes('#faf4e8'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await cover.evaluate(element => getComputedStyle(element).animationName), 'none');
    await button(page, 'Vista móvil').click();
    assert((await page.locator('.ai-preview-frame').boundingBox()).width <= 391);
    if (screenshots) {
      await button(page, 'Vista de escritorio').click();
      const desktop = await cover.evaluate(async image => {
        await image.decode();
        const box = image.getBoundingClientRect();
        return { x: box.x, right: box.right, width: innerWidth, columns: getComputedStyle(image.parentElement).gridTemplateColumns };
      });
      assert(desktop.x < desktop.width / 2 && desktop.right <= desktop.width && desktop.columns.split(' ').length === 2);
      await pause(220);
      await page.screenshot({ path: join(screenshots, 'desktop.png'), animations: 'disabled' });
      await button(page, 'Vista móvil').click();
      await page.setViewportSize({ width: 390, height: 844 });
      assert(await page.locator('.ai-builder-layout').evaluate(el => el.scrollWidth <= el.clientWidth));
      await page.locator('.ai-site-canvas').scrollIntoViewIfNeeded();
      const mobile = await cover.evaluate(image => ({ width: innerWidth, left: image.getBoundingClientRect().left,
        right: image.getBoundingClientRect().right, columns: getComputedStyle(image.parentElement).gridTemplateColumns }));
      assert(mobile.left >= 0 && mobile.right <= mobile.width && mobile.columns.split(' ').length === 1);
      await pause(220);
      await page.screenshot({ path: join(screenshots, 'mobile.png'), animations: 'disabled' });
      await page.setViewportSize({ width: 1360, height: 900 });
      console.log('Ventanas de generación capturadas en ' + screenshots);
    }

    await button(page, 'Crear sitio').click();
    await page.waitForURL(/#\/sitios\/[\w-]+\/diseno$/);
    await page.frameLocator('iframe.gjs-frame:visible').first().getByRole('heading', { name: 'Diseño para vivir mejor' }).waitFor();
    const siteId = new URL(page.url()).hash.split('/')[2];
    const path = '/api/sites/' + siteId;
    const original = await waitFor(async () => {
      const current = await rows(owner, path);
      return current.some(row => row.key === 'page/generated-page-nuestro-trabajo' && row.value) ? current : null;
    });
    assert.equal((await owner.json(path)).folderId, folderId);
    assert.deepEqual(JSON.parse(original.find(row => row.key === 'pages').value), ['generated-home', 'generated-page-nuestro-trabajo', 'generated-page-consultas']);
    assert.equal(await page.frameLocator('iframe.gjs-frame:visible').first().locator('b').count(), 0);
    const assets = JSON.parse(original.find(row => row.key === 'design/assets').value);
    const images = assets.filter(item => item.type === 'image');
    assert.equal(images.length, 4);
    for (const image of images) {
      assert.match(image.src, /^\/api\/sites\/[\w-]+\/assets\/[\da-f]{64}$/);
      const asset = await owner.request(image.src);
      assert.equal(asset.headers.get('content-type'), 'image/jpeg');
      assert((await asset.arrayBuffer()).byteLength > 1);
    }
    const homePage = original.find(row => row.key === 'page/generated-home');
    assert.match(homePage.value, /"formaInteractions":/);
    assert.equal(images.filter(image => homePage.value.includes(image.src)).length, 3);
    assert(!homePage.value.includes('<b>'));
    const zipDownload = page.waitForEvent('download');
    await button(page, 'Menú de Forma').click();
    await menuItem(page, 'Exportar ZIP').click();
    const exported = await JSZip.loadAsync(await readFile(await (await zipDownload).path()));
    assert(exported.file('assets/animaciones.js'));
    assert.equal(Object.keys(exported.files).filter(name => name.endsWith('.woff2')).length, 3);
    assert.equal(Object.keys(exported.files).filter(name => /^assets\/fonts\/.+-LICENSE\.txt$/.test(name)).length, 2);
    assert.equal(Object.keys(exported.files).filter(name => /^assets\/archivo-\d+\.jpg$/.test(name)).length, 4);
    const markup = await exported.file('index.html').async('string');
    assert(markup.includes('Archivo de materiales'));
    assert.match(markup, /Espacios para vivir a medida\./);
    assert.match(markup, /data-forma-motion/);
    assert.match(markup, /ai-feature-row/);
    assert(markup.includes('Cuenco de arcilla sobre la mesa baja') && markup.includes('Encuentro de roble y cal'));
    assert(exported.file('nuestro-trabajo/index.html') && exported.file('consultas/index.html'));
    assert(!JSON.stringify(original).includes('private-skill-') && !markup.includes('private-skill-'));
    const design = JSON.parse(original.find(row => row.key === 'design/site').value);
    assert.equal(design.variableCollections[0].variables.find(variable => variable.id === 'ai-surface').value,'#faf4e8');

    const plain=await browserPage(browser,owner,{width:940,height:780});
    let stillRequests=0;
    const pageErrors=[],generatedPaths=[];
    plain.on('request',request=>{
      if (request.url().endsWith('/ai/site-image')) stillRequests++;
      if (request.url().endsWith('/ai/site-page')) generatedPaths.push(request.postDataJSON().path);
    });
    plain.on('response',async response=>{
      if (response.url().endsWith('/ai/site-page') && !response.ok()) {
        pageErrors.push([response.request().postDataJSON().path,response.status(),(await response.json()).message]);
      }
    });
    await plain.goto(dashboard);
    await button(plain,'Más opciones de nuevo sitio').click();
    await menuItem(plain,'Generar con IA').click();
    await plain.getByRole('textbox',{name:'Descripción del sitio'}).fill('Un sitio tipográfico para un estudio de interiorismo, sin imágenes ni animaciones.');
    await button(plain,'Generar estructura').click();
    await plain.getByRole('region',{name:'Dirección visual'}).getByText(/Sin animación/i).waitFor();
    await button(plain,'Generar diseño').click();
    await plain.getByText('3 de 3 páginas listas',{exact:true}).waitFor({timeout:30_000}).catch(cause=>{
      throw new Error('Text-only generation did not finish. Page errors: '+JSON.stringify(pageErrors),{cause});
    });
    const textCover=plain.frameLocator('iframe[title="Vista previa de Inicio"]');
    await textCover.getByRole('heading',{name:'Diseño para vivir mejor'}).waitFor();
    assert.equal(await textCover.locator('.ai-card-grid .ai-card').count(),1);
    assert.equal(await textCover.locator('[data-forma-motion], img.ai-illustration').count(),0);
    assert.equal(stillRequests,0,'A text-only art direction must not spend image calls.');
    assert(await button(plain,'Crear sitio').isEnabled());
    const previousCount = generatedPaths.length;
    await button(plain, 'Editar estructura').click();
    await button(plain, 'Editar Encargos').click();
    const rename = plain.getByRole('dialog', { name: 'Editar sección' });
    await rename.getByLabel('Nombre de la sección').fill('Consultas de materiales');
    await button(rename, 'Guardar cambios').click();
    const revisedRequest = plain.waitForRequest(request => request.url().endsWith('/ai/site-page'));
    await button(plain, 'Generar diseño').click();
    const revisedHome = (await revisedRequest).postDataJSON().plan.pages[0];
    assert.equal(revisedHome.sections[1].name, 'Consultas de materiales');
    assert.equal(revisedHome.sections[1].kind, 'features');
    await button(plain, 'Crear sitio').waitFor();
    await plain.getByText('3 de 3 páginas listas',{exact:true}).waitFor();
    assert.deepEqual(generatedPaths.slice(previousCount), ['/'], 'A renamed section invalidates only its own page.');
    await plain.close();

    const schema = { id: 'posts', name: 'Artículos', fields: [
      { key: 'title', type: 'text', name: 'Título' }, { key: 'notes', type: 'longtext', name: 'Notas' }, { key: 'photo', type: 'image', name: 'Foto' },
    ] };
    const collectionOrder = original.find(row => row.key === 'collections');
    await owner.request(path + '/sync', { method: 'POST', data: { id: randomUUID(), edits: [
      edit('collections', collectionOrder.rev, ['posts']), edit('schema/posts', 0, schema), edit('entries/posts', 0, []),
    ] } });
    await owner.request(workspace + '/invites', { method: 'POST', data: { email: guestEmail, role: 'content-editor' } });
    const invite = await guest.mailbox(guestEmail, 'Invitación');
    await guest.request('/api/invitations/accept', { method: 'POST', data: { token: new URLSearchParams(invite.hash.slice(1)).get('invitacion') } });
    const recordRoute = path + '/ai/cms-record', recordQuery = { collectionId: 'posts', prompt: 'Redacta una nota de otoño' };
    for (const [role, status] of [['content-editor', 403], ['marketer', 403], ['reviewer', 403], ['site-manager', 200], ['designer', 200]]) {
      await owner.request(workspace + '/members/' + guest.id, { method: 'PATCH', data: { role } });
      await guest.request(recordRoute, { method: 'POST', status, data: recordQuery });
      await guest.request(workspace + '/ai/site-plan', { method: 'POST', status: 403, data: { prompt: 'Test' } });
      await guest.request(workspace + '/ai/site-image', { method: 'POST', status: 403, data: { prompt: 'Test' } });
    }
    await owner.request(recordRoute, { method: 'POST', status: 404, data: { ...recordQuery, collectionId: 'unknown' } });
    await owner.request(workspace + '/members/' + guest.id, { method: 'PATCH', data: { role: 'content-editor' } });

    const cms = origin + '/#/sitios/' + siteId + '/cms';
    await page.goto(cms);
    await button(page, 'Nuevo registro').click();
    await page.getByRole('textbox', { name: 'Título', exact: true }).waitFor();
    assert.equal(await page.getByRole('textbox', { name: 'Título', exact: true }).inputValue(), '');
    assert.equal(await page.getByRole('dialog', { name: 'Generar registro con IA' }).count(), 0);
    await button(page, 'Volver a registros').click();
    await button(page, 'Más opciones de nuevo registro').click();
    await menuItem(page, 'Generar con IA').click();
    const dialog = page.getByRole('dialog', { name: 'Generar registro con IA' });
    await dialog.getByLabel('Imagen de referencia', { exact: true }).setInputFiles({ ...reference, buffer: Buffer.alloc(2 * 1024 ** 2 + 1) });
    await dialog.getByRole('alert').filter({ hasText: 'hasta 2 MiB' }).waitFor();
    await dialog.getByRole('textbox').fill('Artículo sobre interiores y luz en otoño.');
    await button(dialog, 'Generar borrador').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await page.getByRole('textbox', { name: 'Título', exact: true }).inputValue(), 'Una casa para el otoño');
    assert.equal(await page.getByRole('textbox', { name: 'Notas', exact: true }).inputValue(), 'Materiales cálidos y luz natural.');
    assert.equal(await page.getByRole('textbox', { name: 'Foto', exact: true }).inputValue(), '');
    assert(!(await rows(owner, path)).some(row => row.key.startsWith('entry/posts/')));
    await page.getByRole('textbox', { name: 'Notas', exact: true }).fill('Texto revisado antes de guardar.');
    await button(page, 'Guardar registro').click();
    const entry = await waitFor(async () => (await rows(owner, path)).find(row => row.key.startsWith('entry/posts/') && row.value));
    assert.equal(JSON.parse(entry.value).values.notes, 'Texto revisado antes de guardar.');

    const limited = await browserPage(browser, guest, { width: 1360, height: 900 });
    await limited.goto(cms);
    await button(limited, 'Nuevo registro').waitFor();
    assert.equal(await button(limited, 'Más opciones de nuevo registro').count(), 0);
    assert.deepEqual(errors, []);
    console.log('AI smoke passed: clean copy, image generation and R2 assets, motion, ZIP export, editable CMS, and role permissions.');
  } finally { await browser.close(); }
}
