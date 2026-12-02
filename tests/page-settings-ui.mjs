import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

const site = randomUUID(), api = '/api/sites/' + site;
const timeout = 25_000;
const home = { id: 'home', name: 'Inicio', path: '/', heading: 'Portada del estudio' };
const guide = { id: 'guide', name: 'Guía', path: '/guia/', heading: 'Contenido de la guía' };
const other = { id: 'other', name: 'Contacto', path: '/contacto/', heading: 'Canales de contacto' };
const utility = { id: 'not-found', name: 'Página 404', path: '/404.html', heading: 'Página no encontrada', kind: 'not-found' };
const siteOrigin = 'https://forma-page-smoke.example.test';
const canonical = siteOrigin + '/ediciones/guia/';
const ogImage = origin + '/media/architecture.webp';
const seoTitle = 'Guía del estudio';
const designerTitle = 'Guía del estudio revisada';
const description = 'Una guía editorial de prueba.';
const socialTitle = 'Guía para compartir';
const socialDescription = 'La edición social de la guía.';
const contactTitle = 'Contacto editorial';
const contactDescription = 'Cómo contactar con el estudio.';
const headLabel = 'Código antes de </head>', bodyLabel = 'Código antes de </body>';
const marker = 'forma-' + runId;
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1HsAAAAASUVORK5CYII=';
const literalCss = ".forma-smoke-unused { background-image: url( '" + pixel + "' ); filter: url( '#forma-smoke-filter' ); }";
const headCode = '<style data-forma-smoke="head">:root{--forma-smoke-head:' + marker + '}\n' + literalCss + '</style>\n'
  + '<script data-forma-smoke="head">document.documentElement.dataset.formaSmokeHead=' + JSON.stringify(marker) + ';</script>';
const bodyCode = '<style data-forma-smoke="body">:root{--forma-smoke-body:' + marker + '}</style>\n'
  + '<script data-forma-smoke="body">document.documentElement.dataset.formaSmokeBody=' + JSON.stringify(marker) + ';</script>';
const designerHead = headCode + '\n<!-- designer head revision -->';
const designerBody = bodyCode + '\n<!-- designer body revision -->';
const discardedCode = '<!-- discarded-' + runId + ' -->';
const button = (scope, name) => scope.getByRole('button',{name,exact:true});
const title = (scope, name) => scope.getByRole('heading',{name,exact:true});
const checks = new Set(['Permitir indexación','Usar el título SEO','Usar la descripción SEO']);
const field = (scope, label) => scope.getByRole(checks.has(label) ? 'checkbox' : 'textbox',{name:label,exact:true});
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));

async function until(read, message) {
  const deadline = Date.now() + timeout;
  do {
    const result = await read();
    if (result) return result;
    await delay(125);
  } while (Date.now() < deadline);
  assert.fail(message);
}

class FixtureAccount extends Browser {
  async request(url, options) {
    if (url !== '/api/auth/sign-up/email') return super.request(url,options);
    for (let attempt = 0; attempt < 5; attempt++) {
      const response = await super.request(url,{...options,status:[200,429]});
      if (response.ok) return response;
      const seconds = Number(response.headers.get('Retry-After') || response.headers.get('X-Retry-After') || 10);
      await response.body?.cancel();
      await delay((Math.min(30,Math.max(1,seconds || 10)) + 0.1) * 1000);
    }
    throw new Error('The local signup quota did not reopen.');
  }
}

async function seedSite(owner,workspaceId,siteId) {
  await owner.request('/api/sites',{method:'POST',status:201,data:{id:siteId,name:'Ediciones Forma',workspaceId}});
  const values = {settings:{name:'Ediciones Forma',domain:siteOrigin,hosting:'static',language:'es'},
    pages:[home.id,guide.id,other.id,utility.id], collections:[], 'design/styles':[], 'design/symbols':[], 'design/assets':[]};
  for (const {id,name,path,heading,kind} of [home,guide,other,utility]) {
    values['page/' + id] = {id,name,frames:[{component:{type:'wrapper',
      formaPage:{id,name,path,seoTitle:id===other.id ? contactTitle : '',description:id===other.id ? contactDescription : '',...(kind ? {kind} : {})},
      components:[{tagName:'h1',type:'text',components:[{type:'textnode',content:heading}]}],
    }}]};
  }
  await owner.request('/api/sites/' + siteId + '/sync',{method:'POST',data:{id:randomUUID(),edits:Object.entries(values).map(([k,v])=>edit(k,0,v))}});
}

async function fixture() {
  const people = {};
  for (const key of ['admin','designer','limited']) {
    const client = new FixtureAccount(), email = 'settings-' + key + '-' + runId + '@example.test';
    await register(client,email,randomBytes(24).toString('base64url'));
    people[key] = {client,email};
  }
  const {client:owner} = people.admin;
  const workspace = await owner.json('/api/workspaces',{method:'POST',status:201,data:{name:'Ajustes de páginas'}});
  await seedSite(owner,workspace.id,site);
  for (const [person,role] of [[people.designer,'designer'],[people.limited,'marketer']]) {
    await owner.request(api + '/invites',{method:'POST',data:{email:person.email,role}});
    const mail = await person.client.mailbox(person.email,'Invitación');
    const token = new URLSearchParams(mail.hash.slice(1)).get('invitacion');
    assert.ok(token);
    await person.client.request('/api/invitations/accept',{method:'POST',data:{token}});
  }
  return {...people,workspaceId:workspace.id};
}

async function storedPage(client, id, siteId=site) {
  const query = new URLSearchParams({since:'0'});
  for (;;) {
    const result = await client.json('/api/sites/' + siteId + '/sync?' + query);
    const row = result.rows.find(record => record.key === 'page/' + id);
    if (row?.value) {
      const data = JSON.parse(row.value);
      return { data, meta:data.frames[0].component.formaPage, rev:row.rev };
    }
    if (!result.after) assert.fail('Missing D1 page ' + id);
    query.set('after',result.after);
    query.set('until',String(result.until));
  }
}

async function browserPage(browser, client, errors, size={width:1400,height:860}, siteId=site) {
  const context = await browser.newContext({viewport:size,acceptDownloads:true});
  await context.addCookies([...client.cookies].filter(([,value])=>value).map(([name,value])=>({name,value,url:origin})));
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  page.on('pageerror',error=>errors.push(error.name + ': ' + error.message.slice(0,150)));
  await page.goto(origin + '/#/sitios/' + siteId + '/diseno',{waitUntil:'domcontentloaded'});
  return {page,context};
}

const selected = (page, name) => button(page,'Página actual, ' + name);
const pagesDrawer = page => page.getByRole('complementary',{name:'Páginas',exact:true});
async function closeTools(page) {
  const active=page.getByRole('complementary',{name:'Herramientas'}).locator('button[aria-expanded="true"]');
  if (await active.count()) await active.click();
  await pagesDrawer(page).waitFor({state:'hidden'});
}
async function leftGear(page, target) {
  const toggle = button(page.getByRole('complementary',{name:'Herramientas'}),'Páginas');
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  const list = pagesDrawer(page);
  await button(list,'Ajustes de ' + target.name).click();
  return settingsPanel(page,target);
}
async function pickerRows(page,current) {
  await selected(page,current.name).click();
  const dialog = page.getByRole('dialog',{name:'Selector de páginas',exact:true});
  const expand = button(dialog,'Mostrar todas las páginas');
  if (await expand.isVisible()) await expand.click();
  return dialog;
}
async function rowGear(page, current, target) {
  const rows = await pickerRows(page,current);
  await button(rows,'Ajustes de ' + target.name).click();
  return settingsPanel(page,target);
}
async function choosePage(page, current, target) {
  const rows=await pickerRows(page,current);
  await button(rows,target.name).click();
  await selected(page,target.name).waitFor();
  await page.frameLocator('iframe.gjs-frame:visible').getByRole('heading',{name:target.heading,exact:true}).waitFor();
}
async function settingsPanel(page,target) {
  const dialog=page.getByRole('dialog',{name:'Ajustes de página: ' + target.name,exact:true});
  await dialog.waitFor();
  assert.notEqual(await dialog.getAttribute('aria-modal'),'true');
  return dialog;
}
async function openSection(panel,name) {
  const toggle=button(panel,name);
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
}

function probe(root) {
  const css=root.ownerDocument.defaultView.getComputedStyle(root);
  return [root.dataset.formaSmokeHead || '',root.dataset.formaSmokeBody || '',
    css.getPropertyValue('--forma-smoke-head').trim(), css.getPropertyValue('--forma-smoke-body').trim()];
}
async function editorIsClean(page) {
  await cleanDocument(page.locator('html'),'Forma document');
  for (const frame of await page.locator('iframe.gjs-frame').all())
    await cleanDocument(frame.contentFrame().locator('html'),'GrapesJS canvas');
}
async function cleanDocument(root, context) {
  assert.deepEqual(await root.evaluate(probe),['','','',''],'Page code affected the ' + context);
  assert.equal(await root.locator('style[data-forma-smoke], script[data-forma-smoke]').count(),0,
    'Page code was inserted into the ' + context);
}
async function fillSettings(panel) {
  await openSection(panel,'SEO');
  await field(panel,'Título SEO').fill(seoTitle);
  await field(panel,'Descripción SEO').fill(description);
  await field(panel,'Permitir indexación').uncheck();
  await field(panel,'URL canónica').fill(canonical);
  await openSection(panel,'Open Graph');
  for (const [switchLabel,inputLabel,value] of [
    ['Usar el título SEO','Título de Open Graph',socialTitle],
    ['Usar la descripción SEO','Descripción de Open Graph',socialDescription],
  ]) {
    assert.equal(await field(panel,switchLabel).isChecked(),true);
    await field(panel,switchLabel).uncheck();
    await field(panel,inputLabel).fill(value);
  }
  await field(panel,'URL de la imagen de Open Graph').fill(ogImage);
  await openSection(panel,'Código personalizado');
  await field(panel,headLabel).fill(headCode);
  await field(panel,bodyLabel).fill(bodyCode);
}
function assertStored(meta,expectedTitle,head=headCode,body=bodyCode) {
  assert.equal(meta.seoTitle,expectedTitle);
  assert.equal(meta.description,description);
  assert.equal(meta.canonicalUrl,canonical);
  assert.equal(meta.noIndex,true);
  assert.deepEqual(meta.openGraph,{title:socialTitle,description:socialDescription,image:ogImage});
  assert.deepEqual(meta.customCode,{head,body});
}

function metadata(doc) {
  const value = selector => doc.querySelector(selector)?.getAttribute('content') ?? null;
  return {
    title:doc.title,description:value('meta[name="description"]'),canonical:doc.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null,
    robots:value('meta[name="robots"]'),ogTitle:value('meta[property="og:title"]'),ogDescription:value('meta[property="og:description"]'),
    ogImage:value('meta[property="og:image"]'),headScript:!!doc.head.querySelector('script[data-forma-smoke="head"]'),
    bodyScript:!!doc.body.querySelector('script[data-forma-smoke="body"]'),
    headStyle:!!doc.head.querySelector('style[data-forma-smoke="head"]'),bodyStyle:!!doc.body.querySelector('style[data-forma-smoke="body"]'),
  };
}
function assertPublished(data, expectedTitle) {
  assert.equal(data.title,expectedTitle);
  assert.equal(data.description,description);
  assert.equal(data.canonical,canonical);
  assert.match(data.robots,/\bnoindex\b/i);
  assert.equal(data.ogTitle,socialTitle);
  assert.equal(data.ogDescription,socialDescription);
  assert.equal(data.ogImage,ogImage);
  assert.ok(data.headScript && data.bodyScript && data.headStyle && data.bodyStyle,'Custom markup must be in its respective head and body');
}

async function previewAndExport(page) {
  await choosePage(page,home,guide);
  await editorIsClean(page);
  await button(page,'Vista previa').click();
  const element=page.locator('iframe[title="Vista previa de la página"]');
  const frame=element.contentFrame();
  await frame.locator('html[data-forma-smoke-body="' + marker + '"]').waitFor();
  const grants=(await element.getAttribute('sandbox')).split(/\s+/);
  assert.ok(grants.includes('allow-scripts') && !grants.includes('allow-same-origin'));
  assert.equal(await frame.locator('html').evaluate(root=>root.ownerDocument.defaultView.origin),'null');
  assert.deepEqual(await frame.locator('html').evaluate(probe),[marker,marker,marker,marker]);
  const source=await frame.locator('html').evaluate(root=>root.outerHTML);
  const snapshot=await inspectHtml(page,source);
  assertPublished(snapshot,designerTitle);
  await editorIsClean(page);
  await selected(page,guide.name).click();
  await button(page.getByRole('dialog',{name:'Selector de páginas',exact:true}),'Ajustes de la página actual, '+guide.name).click();
  const fromPreview = await settingsPanel(page,guide);
  await pagesDrawer(page).waitFor();
  assert(await button(page,'Vista previa').isVisible(), 'Opening page settings should return to the editor with its Pages drawer.');
  await button(fromPreview,'Cerrar').click();
  await fromPreview.waitFor({state:'hidden'});
  await choosePage(page,guide,other);
  await button(page,'Vista previa').click();
  await frame.getByRole('heading',{name:other.heading,exact:true}).waitFor();
  await cleanDocument(frame.locator('html'),'sibling page preview');
  await editorIsClean(page);
  await button(page,'Salir de vista previa').click();
  await button(page,'Menú de Forma').click();
  const download=page.waitForEvent('download');
  await page.getByRole('menuitem',{name:'Exportar ZIP',exact:true}).click();
  const file=await download;
  assert.equal(await file.failure(),null);
  const zip=await JSZip.loadAsync(await readFile(await file.path()));
  const output=await zip.file('guia/index.html').async('string');
  assertPublished(await inspectHtml(page,output),designerTitle);
  for (const name of ['index.html','contacto/index.html','404.html']) {
    const otherFile=await zip.file(name).async('string');
    assert.ok(!otherFile.includes(marker) && !otherFile.includes(discardedCode),name);
  }
  const fallback=await inspectHtml(page,await zip.file('contacto/index.html').async('string'));
  assert.equal(fallback.ogTitle,contactTitle,'Untouched Open Graph titles must inherit SEO');
  assert.equal(fallback.ogDescription,contactDescription);
  assert.equal(fallback.canonical,siteOrigin+other.path);
  assert.doesNotMatch(fallback.robots ?? '',/\bnoindex\b/i);
  const sitemap=await zip.file('sitemap.xml').async('string');
  assert.ok(sitemap.includes(siteOrigin+other.path) && !sitemap.includes(siteOrigin+guide.path)
    && !sitemap.includes(canonical) && !sitemap.includes(utility.path));

  await button(page,'Menú de Forma').click();
  await page.getByRole('menuitem',{name:'Recuperación del proyecto',exact:true}).click();
  const recovery=page.getByRole('dialog',{name:'Recuperación del proyecto',exact:true});
  const backupDownload=page.waitForEvent('download');
  await button(recovery,'Descargar respaldo editable').click();
  const backupFile=await backupDownload;
  assert.equal(await backupFile.failure(),null);
  const backup=JSON.parse(await readFile(await backupFile.path(),'utf8'));
  assert.equal(backup.format,'forma-project');
  const pages=new Map(backup.data.pages.map(item=>[item.id,item.frames[0].component.formaPage]));
  assertStored(pages.get(guide.id),designerTitle,designerHead,designerBody);
  for (const sibling of [home,other,utility]) {
    const code=pages.get(sibling.id).customCode;
    assert.ok(!code?.head && !code?.body,sibling.name + ' must not acquire another page’s snippets');
  }
  await button(recovery,'Cerrar diálogo').click();
  await recovery.waitFor({ state: 'hidden' });
}
async function inspectHtml(page,html) {
  // Detached DOMParser documents do not execute the fixture scripts.
  const handle=await page.evaluateHandle(source=>new DOMParser().parseFromString(source,'text/html'),html);
  try { return await handle.evaluate(metadata); }
  finally { await handle.dispose(); }
}

async function coldState(page,actor,siteId) {
  // Observe only this fixture's sync cursor and conflict flag. All writes go through the editor.
  return page.evaluate(async ({actor,siteId})=>{
    const db=await new Promise((resolve,reject)=>{
      const open=indexedDB.open('forma-account-'+actor);
      open.onupgradeneeded=()=>open.transaction.abort();
      open.onsuccess=()=>resolve(open.result);
      open.onerror=()=>reject(open.error);
    });
    try {
      const rows=db.transaction('projects','readonly').objectStore('projects');
      const read=key=>new Promise((resolve,reject)=>{
        const request=rows.get(key+siteId);
        request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error);
      });
      const [base,conflict]=await Promise.all([read('base:'),read('ui-conflict:')]);
      return {revision:base?.seq ?? 0,conflict:!!conflict};
    } finally { db.close(); }
  },{actor,siteId});
}

async function coldFirstEdits(browser,owner,workspace,errors) {
  for (let attempt=1;attempt<=3;attempt++) {
    const fresh=randomUUID();
    await seedSite(owner,workspace,fresh);
    const {page,context}=await browserPage(browser,owner,errors,undefined,fresh);
    try {
      await selected(page,home.name).waitFor();
      const panel=await leftGear(page,guide);
      const initial=await until(async()=>{
        const state=await coldState(page,owner.id,fresh);
        return state.revision>0 && state;
      },'Cold editor did not finish the initial download');
      assert.equal(initial.conflict,false,'Cold editor produced a conflict before an edit');
      await openSection(panel,'SEO');
      const value='Primer cambio '+attempt;
      await field(panel,'Título SEO').fill(value);
      await button(panel,'Guardar').click();
      await panel.waitFor({state:'hidden'});
      await until(async()=> (await storedPage(owner,guide.id,fresh)).meta.seoTitle===value,'The first cold edit did not reach D1');
      assert.equal((await coldState(page,owner.id,fresh)).conflict,false,'Cold edit left a conflict behind');
    } finally { await context.close(); }
  }
}

async function checkTemplateCopy(page, owner) {
  const picker = page.getByRole('dialog', { name: 'Selector de páginas', exact: true });
  await page.locator('.page-switcher-trigger').click();
  const expand = button(picker,'Mostrar todas las páginas');
  if (await expand.isVisible()) await expand.click();
  await button(picker,guide.name).click();
  const template = 'Modelo de guía', copy = 'Guía derivada';
  for (const [source, action, dialogTitle, name, submit] of [
    [guide.name, 'Crear plantilla con ', 'Nueva plantilla', template, 'Crear plantilla'],
    [template, 'Crear página con ', 'Nueva página', copy, 'Crear página'],
  ]) {
    await selected(page,source).click();
    await button(picker,action+source).click();
    const dialog = page.getByRole('dialog',{ name:dialogTitle,exact:true });
    await field(dialog,'Nombre').fill(name);
    await button(dialog,submit).click();
    await selected(page,name).waitFor();
  }
  const settings = await leftGear(page,{name:copy});
  assert.equal(await field(settings,headLabel).inputValue(), designerHead);
  assert.equal(await field(settings,bodyLabel).inputValue(), designerBody);
  assert.equal(await field(settings,'URL canónica').inputValue(), '');
  await field(settings,headLabel).fill(''); await field(settings,bodyLabel).fill('');
  await button(settings,'Guardar').click();
  await settings.waitFor({state:'hidden'});
  await until(async () => {
    const {rows} = await owner.json(api+'/sync?since=0');
    const metadata = rows.filter(r => r.key.startsWith('page/') && r.value).map(r => JSON.parse(r.value).frames[0].component.formaPage);
    const derived = metadata.find(p => p.name===copy);
    return derived && !derived.customCode && metadata.find(p => p.name===template)?.customCode?.head===designerHead;
  }, 'Page creation or clearing the copied code did not persist');
  assertStored((await storedPage(owner,guide.id)).meta,designerTitle,designerHead,designerBody);
}

async function limited(browser,person,owner,errors) {
  for (const [role,segment] of [['marketer','diseno'],['content-editor','cms'],['reviewer','revision']]) {
    await owner.request(api+'/members/'+person.id,{method:'PATCH',data:{role}});
    const {page,context}=await browserPage(browser,person,errors);
    try {
      await page.waitForURL(url=>url.hash==='#/sitios/'+site+'/'+segment);
      await page.locator('.restricted-body:not([inert])').waitFor();
      assert.ok(await button(page.locator('header.toolbar'),'Menú de cuenta').isVisible());
      assert.equal(await page.getByRole('dialog',{name:/^Ajustes de página/}).count(),0);
      assert.equal(await button(page,'Ajustes de '+guide.name).count(),0);
      assert.equal(await field(page,headLabel).count(),0);
      assert.equal(await field(page,bodyLabel).count(),0);
      if (role!=='content-editor') {
        await page.getByRole('combobox',{name:'Página del sitio'}).selectOption({label:guide.name});
        const draft=page.frameLocator('iframe[title="Borrador del sitio"]');
        await draft.getByRole('heading',{name:guide.heading,exact:true}).waitFor();
        const sandbox=await page.locator('iframe[title="Borrador del sitio"]').getAttribute('sandbox');
        assert.ok(sandbox !== null && !sandbox.split(/\s+/).includes('allow-scripts'));
        assert.deepEqual(await draft.locator('html').evaluate(probe),['','',marker,marker],
          role + ' may read the styled page without executing author scripts');
        assert.equal(await draft.locator('script[data-forma-smoke]').count(),0);
      }
      await editorIsClean(page);
      const current=await storedPage(owner,guide.id);
      const changed=structuredClone(current.data);
      changed.frames[0].component.formaPage.customCode.head='<!-- un cambio de prueba sin permiso -->';
      await person.request(api+'/sync',{method:'POST',status:403,data:{id:randomUUID(),edits:[edit('page/'+guide.id,current.rev,changed)]}});
      assertStored((await storedPage(owner,guide.id)).meta,designerTitle,designerHead,designerBody);
    } finally { await context.close(); }
  }
}

async function smoke() {
  await requireLocalSmoke();
  const people=await fixture();
  const owner=people.admin.client, errors=[];
  const browser=await chromium.launch({executablePath:process.env.FORMA_CHROME_PATH || undefined,headless:true,args:['--disable-dev-shm-usage']});
  const screenshots=process.env.FORMA_SMOKE_SCREENSHOTS==='1' ? await mkdtemp(join(tmpdir(),'forma-page-settings-')) : null;
  let activePage;
  try {
    const admin=await browserPage(browser,owner,errors);
    const page=admin.page;
    activePage=page;
    await selected(page,home.name).waitFor();
    const panel=await leftGear(page,guide);
    await fillSettings(panel);
    await field(panel,'URL canónica').fill('ruta-sin-origen');
    await button(panel,'Guardar').click();
    await panel.getByRole('alert').filter({hasText:/canónica/i}).waitFor();
    assert.equal(await field(panel,headLabel).inputValue(),headCode);
    await field(panel,'URL canónica').fill(canonical);
    await editorIsClean(page);
    if (screenshots) await page.screenshot({path:join(screenshots,'drawer-desktop.png'),animations:'disabled'});
    await button(panel,'Guardar').click();
    await panel.waitFor({state:'hidden'});
    assert.equal(await selected(page,home.name).isVisible(),true);
    const saved=await until(async()=>{const x=await storedPage(owner,guide.id);return x.meta.seoTitle===seoTitle && x;},'Page settings did not reach D1');
    assertStored(saved.meta,seoTitle);
    const homeCode=(await storedPage(owner,home.id)).meta.customCode;
    assert.ok(!homeCode?.head && !homeCode?.body);
    await page.reload({waitUntil:'domcontentloaded'});
    await selected(page,home.name).waitFor();
    await selected(page,home.name).click();
    await button(page.getByRole('dialog',{name:'Selector de páginas',exact:true}),'Ajustes de la página actual, ' + home.name).click();
    const currentPanel=await settingsPanel(page,home);
    assert.equal(await field(currentPanel,'Nombre').inputValue(),home.name);
    await button(currentPanel,'Cerrar').click();

    await closeTools(page);
    const discard=await rowGear(page,home,other);
    await pagesDrawer(page).waitFor();
    const [left,right]=await Promise.all([pagesDrawer(page).boundingBox(),discard.boundingBox()]);
    assert.ok(left && right && left.width>0 && right.width>0 &&
      Math.abs(left.x+left.width-right.x)<=2 && Math.min(left.y+left.height,right.y+right.height)>Math.max(left.y,right.y),
      'The Pages drawer must open directly to the left of Page settings on desktop');
    await field(discard,'Nombre').fill('Cambio sin guardar');
    await openSection(discard,'Código personalizado');
    await field(discard,bodyLabel).fill(discardedCode);
    await button(discard,'Cerrar').click();
    const confirmation=page.getByRole('alertdialog',{name:'Descartar cambios',exact:true});
    await button(confirmation,'Seguir editando').click();
    assert.equal(await field(discard,'Nombre').inputValue(),'Cambio sin guardar');
    await button(discard,'Cerrar').click();
    await button(confirmation,'Descartar cambios').click();
    await discard.waitFor({state:'hidden'});
    assert.equal(await selected(page,home.name).isVisible(),true);
    const untouched=(await storedPage(owner,other.id)).meta;
    assert.equal(untouched.name,other.name);
    assert.ok(!untouched.customCode?.head && !untouched.customCode?.body);
    const checkDiscard=await rowGear(page,home,other);
    assert.equal(await field(checkDiscard,'Nombre').inputValue(),other.name);
    await openSection(checkDiscard,'Código personalizado');
    assert.equal(await field(checkDiscard,bodyLabel).inputValue(),'');
    await button(checkDiscard,'Cerrar').click();
    const utilityPanel=await rowGear(page,home,utility);
    await openSection(utilityPanel,'SEO');
    assert.ok(await field(utilityPanel,'Permitir indexación').isDisabled());
    assert.ok(!await field(utilityPanel,'Permitir indexación').isChecked());
    await button(utilityPanel,'Cerrar').click();
    console.log('Passed editing from both gears without navigating, discard confirmation, persistence and 404 indexing.');

    const designer=await browserPage(browser,people.designer.client,errors,{width:320,height:740});
    const mobile=designer.page;
    activePage=mobile;
    await selected(mobile,home.name).waitFor();
    assert.equal(await button(mobile,'Menú de cuenta').innerText(),'SF');
    const restored=await rowGear(mobile,home,guide);
    await openSection(restored,'Código personalizado');
    assert.equal(await field(restored,headLabel).inputValue(),headCode);
    assert.equal(await field(restored,bodyLabel).inputValue(),bodyCode);
    await field(restored,headLabel).fill(designerHead);
    await field(restored,bodyLabel).fill(designerBody);
    const bounds=await restored.boundingBox();
    assert.ok(bounds && bounds.x>=-1 && bounds.x+bounds.width<=321 && bounds.height>0,'The drawer must fit at 320px');
    assert.ok(await restored.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'The drawer must not scroll horizontally');
    assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'The editor must not scroll horizontally');
    await openSection(restored,'SEO');
    assert.equal(await field(restored,'URL canónica').inputValue(),canonical);
    assert.equal(await field(restored,'Permitir indexación').isChecked(),false);
    await field(restored,'Título SEO').fill(designerTitle);
    if (screenshots) await mobile.screenshot({path:join(screenshots,'drawer-mobile.png'),animations:'disabled'});
    await button(restored,'Guardar').click();
    await restored.waitFor({state:'hidden'});
    assert.ok(await selected(mobile,home.name).isVisible());
    await pagesDrawer(mobile).waitFor();
    const designerSave=await until(async()=>{ const x=await storedPage(owner,guide.id); return x.meta.seoTitle===designerTitle && x; },
      'Designer update did not sync');
    assertStored(designerSave.meta,designerTitle,designerHead,designerBody);
    await mobile.reload({waitUntil:'domcontentloaded'});
    await selected(mobile,home.name).waitFor();
    await closeTools(mobile);
    const mobilePanel=await rowGear(mobile,home,guide);
    await button(mobilePanel,'Cerrar').click();
    await mobilePanel.waitFor({state:'hidden'});
    await button(pagesDrawer(mobile),'Ajustes de ' + guide.name).waitFor();
    await mobile.setViewportSize({width:1400,height:860});
    await previewAndExport(mobile);
    console.log('Passed designer editing at 320px, SEO/Open Graph in the preview and ZIP, sitemap filtering and isolated script/CSS execution.');
    await limited(browser,people.limited.client,owner,errors);
    console.log('Passed marketer, content editor and reviewer restrictions on page settings and custom code.');
    await checkTemplateCopy(mobile, owner);
    await coldFirstEdits(browser,owner,people.workspaceId,errors);
    assert.deepEqual(errors,[]);
    console.log('Passed three additional cold contexts on freshly seeded sites without a pre-edit conflict; each first save reached D1.');
    if (screenshots) console.log('Local screenshots: '+screenshots);
  } catch (error) {
    if (activePage && !activePage.isClosed()) {
      const state=await activePage.getByRole('status',{name:'Estado de guardado',exact:true}).textContent({timeout:1500}).catch(()=>null);
      if (state) console.error('Editor save status:',state);
      if (screenshots) {
        await activePage.screenshot({path:join(screenshots,'failure.png'),animations:'disabled'}).catch(()=>{});
        console.error('Failure screenshot:',join(screenshots,'failure.png'));
      }
    }
    throw error;
  } finally { await browser.close(); }
}

smoke().catch(error=>{
  console.error(String(error.stack || error).replace(/(#invitacion=|[?&]token=)[^\s"'&]+/gi,'$1[redacted]'));
  process.exitCode=1;
});
