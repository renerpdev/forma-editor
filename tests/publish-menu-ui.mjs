import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import JSZip from 'jszip';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';
import { automaticPreviewTarget } from '../shared/publishTypes.ts';

await requireLocalSmoke();
const owner = new Browser(), site = randomUUID();
await register(owner,'publish-menu-'+runId+'@example.test',randomBytes(24).toString('base64url'));
const workspace = await owner.json('/api/workspaces',{method:'POST',status:201,data:{name:'Estudio'}});
await owner.request('/api/sites',{method:'POST',status:201,data:{id:site,workspaceId:workspace.id,name:'Sitio del estudio'}});
const previousZipHost = 'entrega-anterior.example.test', zipHost = 'otra-entrega.example.test';
const pageData = {id:'home',name:'Inicio',frames:[{component:{type:'wrapper',
  formaPage:{id:'home',name:'Inicio',path:'/',seoTitle:'',description:''},components:[]}}]};
await owner.request('/api/sites/'+site+'/sync',{method:'POST',data:{id:randomUUID(),edits:[
  edit('settings',0,{name:'Sitio del estudio',domain:previousZipHost,hosting:'static'}),edit('pages',0,['home']),edit('page/home',0,pageData),
]}});

const defaultHost = 'estudio.example', host = 'estudio-forma.vercel.app', at = Date.now()-3*86400000;
const staging = 'pre.estudio.example', stagingAlternative = 'equipo.estudio.example';
const live = {production:{host,id:'release-prod',at},preview:{host:staging,id:'release-preview',at:Date.now()-7500000}};
const result = {hosting:'ready',live,history:[{id:'old',at,environment:'production',domain:defaultHost}],runs:{
  production:{state:'ready',startedAt:Date.now()}, preview:{state:'ready',startedAt:Date.now()},
}};
const browser = await chromium.launch({executablePath:process.env.FORMA_CHROME_PATH||undefined,headless:true});
try {
  const context = await browser.newContext({viewport:{width:1260,height:820},serviceWorkers:'block'});
  await context.addCookies([...owner.cookies].filter(([,v])=>v).map(([name,value])=>({name,value,url:origin})));
  const errors = [], withdrawals = [], publications = [], page = await context.newPage();
  let savedDomain = defaultHost, stagingDomain = stagingAlternative;
  let statusReads = 0, holdStatus, statusFailure;
  await page.clock.install();
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/api/sites/'+site+'/publication-domains',route=>{
    const request=route.request();
    if (request.method()==='PATCH') {
      const data=request.postDataJSON();
      if (data.environment==='preview') {
        assert.equal(data.previous,stagingDomain); assert.equal(data.domain,staging);
        stagingDomain=data.domain;
      } else {
        assert.equal(data.environment,'production');
        assert.equal(data.previous,savedDomain); assert.equal(data.domain,host);
        savedDomain=data.domain;
      }
    }
    return route.fulfill({json:{hosting:'ready',projectName:'forma-estudio',selected:savedDomain,domains:[defaultHost,host],stagingSelected:stagingDomain,stagingDomains:[stagingAlternative,staging]}});
  });
  await context.route('**/api/sites/'+site+'/releases**',async route=>{
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path.endsWith('/unpublish') && request.method()==='POST') {
      const data=request.postDataJSON();
      withdrawals.push(data);
      result.runs[data.environment]={state:'unpublishing',startedAt:Date.now()};
      return route.fulfill({status:202,json:{id:'withdrawal'}});
    }
    if (path.endsWith('/releases') && request.method()==='POST') {
      publications.push(request.postDataJSON());
      return route.fulfill({status:202,json:{id:'publish-fixture'}});
    }
    assert.equal(request.method(),'GET');
    statusReads++;
    if (holdStatus) await holdStatus.promise;
    if (statusFailure) return route.fulfill({ status: statusFailure, json: { message: 'No se pudo consultar el destino de prueba.' } });
    return route.fulfill({json:{...result,domain:savedDomain,stagingDomain}});
  });
  const button = (scope,name)=>scope.getByRole('button',{name,exact:true});
  const releaseRead = request => request.method() === 'GET' && new URL(request.url()).pathname === '/api/sites/'+site+'/releases';
  async function verifyZipDomain(domain) {
    await button(page,'Menú de Forma').click();
    const download = page.waitForEvent('download');
    await page.getByRole('menuitem',{name:'Exportar ZIP',exact:true}).click();
    const zip = await JSZip.loadAsync(await readFile(await (await download).path()));
    assert((await zip.file('sitemap.xml').async('string')).includes('<loc>https://'+domain+'/</loc>'));
    assert((await zip.file('index.html').async('string')).includes('rel="canonical" href="https://'+domain+'/"'));
  }
  holdStatus = Promise.withResolvers();
  await Promise.all([
    page.waitForRequest(releaseRead, { timeout: 10_000 }),
    page.goto(origin+'/#/sitios/'+site+'/ajustes'),
  ]);
  const navigation=page.getByRole('navigation',{name:'Ajustes del sitio'});
  assert.equal(await button(navigation,'Exportación').count(),0);
  const publishTrigger = button(page,'Publicar');
  const destinations = page.getByRole('dialog',{name:'Destinos de publicación'});
  const loading = destinations.getByText('Cargando destinos…',{exact:true});
  const closeDestinations = () => button(destinations,'Cerrar').click();
  assert.equal(await destinations.count(),0,'Settings starts the read before opening either control.');
  await publishTrigger.click();
  await loading.waitFor();
  assert(await button(destinations,'Publicar en destinos seleccionados').isDisabled());
  await closeDestinations(); await button(page,'Compartir').click();
  const share = page.getByRole('dialog',{name:'Compartir Sitio del estudio'});
  assert.equal(new URL(await share.getByRole('textbox',{name:'Enlace al editor'}).inputValue()).hash,'#/sitios/'+site+'/diseno');
  assert.equal(await share.getByRole('textbox',{name:'Enlace de Staging'}).count(),0);
  await page.keyboard.press('Escape');
  await publishTrigger.click();
  await loading.waitFor();
  holdStatus.resolve(); holdStatus = undefined;
  await destinations.getByText(defaultHost,{exact:true}).waitFor();
  assert.equal(statusReads,1,'A cold read survives closing and reopening the menu.');
  await closeDestinations(); await publishTrigger.click();
  await destinations.getByText(defaultHost,{exact:true}).waitFor();
  assert.equal(await loading.count(),0);
  assert.equal(statusReads,1,'A fresh destination does not start another read.');
  await closeDestinations(); await button(page,'Compartir').click();
  await share.getByRole('textbox',{name:'Enlace de Staging'}).waitFor();
  const namedStaging = share.getByRole('link',{name:'Abrir Staging en otra pestaña'});
  assert.equal(new URL(await namedStaging.getAttribute('href')).host,staging);
  assert.equal(new URL(await share.getByRole('link',{name:'Abrir Producción en otra pestaña'}).getAttribute('href')).host,host);
  assert.equal(statusReads,1,'Share can reuse the same site status.');
  await page.keyboard.press('Escape');

  await page.clock.fastForward(6 * 60_000);
  holdStatus = Promise.withResolvers();
  savedDomain = host;
  const revalidating = page.waitForRequest(req=>req.url().endsWith('/releases') && req.method()==='GET');
  await publishTrigger.click();
  await revalidating;
  await destinations.getByText(defaultHost,{exact:true}).waitFor();
  assert.equal(await loading.count(),0,'Even after several minutes in a project, its destinations stay visible during revalidation.');
  holdStatus.resolve(); holdStatus = undefined;
  await destinations.getByText(host,{exact:true}).waitFor();
  assert.equal(statusReads,2);
  await closeDestinations();

  await page.clock.fastForward(31_000);
  statusFailure = 503;
  await publishTrigger.click();
  await destinations.getByRole('alert').waitFor();
  await destinations.getByText(host,{exact:true}).waitFor();
  assert.equal(await button(destinations,'Publicar en destinos seleccionados').isEnabled(),false);
  statusFailure = 403;
  await button(destinations,'Actualizar estado').click();
  await destinations.getByText(host,{exact:true}).waitFor({state:'detached'});
  statusFailure = undefined; savedDomain = defaultHost;
  await button(destinations,'Actualizar estado').click();
  await destinations.getByText(defaultHost,{exact:true}).waitFor();
  await closeDestinations();

  const otherSite = randomUUID(), otherHost = 'segundo-sitio.example.test';
  await owner.request('/api/sites',{method:'POST',status:201,data:{id:otherSite,workspaceId:workspace.id,name:'Segundo sitio'}});
  await owner.request('/api/sites/'+otherSite+'/sync',{method:'POST',data:{id:randomUUID(),edits:[
    edit('settings',0,{name:'Segundo sitio',domain:'',hosting:'static'}),edit('pages',0,['home']),edit('page/home',0,pageData),
  ]}});
  const otherRead = Promise.withResolvers();
  await context.route('**/api/sites/'+otherSite+'/releases',async route => {
    await otherRead.promise;
    return route.fulfill({ json: { hosting:'ready', domain:otherHost, runs:{}, live:{} } });
  });
  await page.goto(origin+'/#/sitios/'+otherSite+'/ajustes');
  await page.getByRole('heading',{name:'Segundo sitio',exact:true}).waitFor();
  await publishTrigger.click(); await loading.waitFor();
  assert.equal(await destinations.getByText(defaultHost,{exact:true}).count(),0);
  otherRead.resolve();
  await destinations.getByText(otherHost,{exact:true}).waitFor();
  await closeDestinations();
  await page.goto(origin+'/#/sitios/'+site+'/ajustes');
  await page.getByRole('heading',{name:'Sitio del estudio',exact:true}).waitFor();

  const picker=page.getByRole('combobox',{name:'Dominio de producción'});
  await button(navigation,'Publicación').click();
  const publicationUrl = origin+'/#/sitios/'+site+'/ajustes/publicacion';
  const summary = page.locator('summary').filter({hasText:'Exportación ZIP'});
  const zipDomain = page.getByRole('textbox',{name:'Dominio para el ZIP (opcional)',exact:true});
  const zipForm = page.getByRole('form',{name:'Exportación ZIP',exact:true});
  const saveZip = button(zipForm,'Guardar dominio para el ZIP');
  await summary.waitFor();
  assert.equal(await zipDomain.isVisible(),false);
  await summary.focus(); await page.keyboard.press('Enter');
  assert.equal(await zipDomain.inputValue(),previousZipHost);
  await page.goto(origin+'/#/sitios/'+site+'/ajustes/exportacion');
  await page.waitForURL(publicationUrl+'/zip');
  await page.reload(); await zipDomain.waitFor();
  assert.equal(await button(navigation,'Publicación').getAttribute('aria-current'),'page');
  assert.equal(await zipDomain.inputValue(),previousZipHost);
  await zipDomain.fill('https://otra-entrega.example.test/con-ruta');
  await saveZip.click();
  await zipForm.getByRole('alert').filter({hasText:'sin ruta'}).waitFor();
  await zipDomain.fill(zipHost);
  await button(navigation,'General').click();
  await button(page.getByRole('dialog',{name:'Hay cambios sin guardar'}),'Seguir editando').click();
  const stagingPicker=page.getByRole('combobox',{name:'Dominio de staging'});
  await stagingPicker.getByRole('option',{name:staging,exact:true}).waitFor({state:'attached'});
  assert.equal(await stagingPicker.getByRole('option',{name:host}).count(),0);
  assert.equal(await picker.getByRole('option',{name:staging}).count(),0);
  const secondTab = await context.newPage();
  await secondTab.goto(origin+'/#/sitios/'+site+'/ajustes');
  const secondMenu = secondTab.getByRole('dialog',{name:'Destinos de publicación'});
  await button(secondTab,'Publicar').click();
  await secondMenu.getByText(defaultHost,{exact:true}).waitFor();
  await button(secondMenu,'Cerrar').click();
  await stagingPicker.selectOption(staging);
  await saveZip.click();
  await zipForm.getByRole('status').filter({hasText:'Ajustes guardados.'}).waitFor();
  assert.equal(await stagingPicker.inputValue(),staging);
  assert.equal(stagingDomain,stagingAlternative);
  assert.equal(savedDomain,defaultHost);
  await button(page,'Guardar dominio de staging').click();
  await page.getByRole('status').filter({hasText:'Dominio de staging guardado.'}).waitFor();
  await picker.getByRole('option',{name:defaultHost}).waitFor({state:'attached'});
  assert.equal(await picker.inputValue(),defaultHost);
  await picker.selectOption(host);
  await Promise.all([
    secondTab.waitForResponse(async response => releaseRead(response.request()) && (await response.json()).domain === host),
    button(page,'Guardar dominio de producción').click(),
  ]);
  await page.getByRole('status').filter({hasText:'Dominio de producción guardado.'}).waitFor();
  await button(secondTab,'Publicar').click();
  await secondMenu.getByText(host,{exact:true}).waitFor();
  await secondMenu.getByText(staging,{exact:true}).waitFor();
  await secondTab.close();
  await publishTrigger.click();
  await destinations.getByText(host,{exact:true}).waitFor();
  await destinations.getByText(staging,{exact:true}).waitFor();
  await closeDestinations();
  assert.equal(publications.length,0);
  await button(navigation,'Publicación').click();
  await page.waitForURL(publicationUrl);
  assert(new URL(page.url()).hash.endsWith('/ajustes/publicacion'));
  await page.reload();
  await picker.getByRole('option',{name:host}).waitFor({state:'attached'});
  assert.equal(await picker.inputValue(),host);
  assert.equal(await stagingPicker.inputValue(),staging);
  const screens = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(),'forma-domains-')) : undefined;
  if (screens) await page.screenshot({path:join(screens,'publicacion.png'),animations:'disabled'});
  await page.setViewportSize({width:390,height:844});
  await summary.click();
  assert.equal(await zipDomain.inputValue(),zipHost);
  assert.equal(await page.locator('.account-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  await button(page,'Publicar').click();
  const smallMenu = page.getByRole('dialog',{name:'Destinos de publicación'});
  const bounds = await smallMenu.boundingBox();
  assert(bounds && bounds.x>=0 && bounds.x+bounds.width<=390);
  await button(smallMenu,'Cerrar').click();
  await page.setViewportSize({width:1260,height:820});
  await button(navigation,'Respaldos').click();
  const settingsTools = page.getByRole('group',{name:'Herramientas del sitio'});
  assert(new URL(page.url()).hash.endsWith('/ajustes/respaldos'));
  await button(settingsTools,'Duplicar sitio').click();
  await page.getByRole('dialog',{name:'Duplicar sitio'}).getByRole('button',{name:'Cancelar'}).click();
  await button(settingsTools,'Publicar').click();
  const settingsMenu=page.getByRole('dialog',{name:'Destinos de publicación'});
  await settingsMenu.getByRole('checkbox',{name:'Publicar en Staging'}).waitFor();
  assert.equal(await settingsMenu.getByRole('checkbox',{name:'Publicar en Staging'}).isChecked(),true);
  await settingsMenu.getByRole('checkbox',{name:'Publicar en Producción'}).check();
  await button(settingsMenu,'Publicar en destinos seleccionados').click();
  await page.waitForFunction(() => !document.querySelector('.publish-trigger[aria-busy=true]'));
  assert.deepEqual(publications.map(request=>[request.environment,request.domain]).sort(),[['preview',staging],['production',host]]);
  await button(settingsMenu,'Cerrar').click();
  await button(page,'Abrir diseño').click();
  await page.locator('iframe.gjs-frame:visible').first().waitFor();
  await verifyZipDomain(zipHost);
  await page.goto(publicationUrl+'/zip');
  await zipDomain.fill(''); await saveZip.click();
  await zipForm.getByRole('status').filter({hasText:'Ajustes guardados.'}).waitFor();
  await button(page,'Abrir diseño').click();
  await page.locator('iframe.gjs-frame:visible').first().waitFor();
  await verifyZipDomain(host);
  await button(page,'Publicar').click();
  const menu=page.getByRole('dialog',{name:'Destinos de publicación'});
  const prod=menu.getByRole('region',{name:'Producción'}), preview=menu.getByRole('region',{name:'Staging'});
  await prod.getByText('Publicado hace 3 días',{exact:true}).waitFor();
  assert.equal(await prod.getByText(host,{exact:true}).count(),1);
  assert.equal(await prod.getByRole('combobox').count(),0);
  assert.equal(await prod.getByText(defaultHost,{exact:true}).count(),0);
  assert(await prod.locator('time').getAttribute('data-control-tip'));
  assert.equal(new URL(await prod.getByRole('link').getAttribute('href')).host,host);
  assert.equal(await prod.getByRole('link').getAttribute('target'),'_blank');
  const previewLink = preview.getByRole('link',{name:'Abrir '+staging+' en otra pestaña'});
  assert.equal(await preview.getByText('Vista previa privada',{exact:true}).count(),0);
  assert.equal(new URL(await previewLink.getAttribute('href')).host,staging);
  assert.equal(await previewLink.getAttribute('target'),'_blank');
  await preview.getByText('Publicado hace 2 horas',{exact:true}).waitFor();
  const domainBox=await prod.getByRole('link').boundingBox(), timeBox=await prod.locator('time').boundingBox();
  const withdraw=button(prod,'Retirar publicación de Producción'), actionBox=await withdraw.boundingBox();
  assert(timeBox.y>domainBox.y && Math.abs(actionBox.y-timeBox.y)<4);
  await preview.getByRole('checkbox').uncheck(); await prod.getByRole('checkbox').check();
  await Promise.all([page.waitForResponse(r=>r.url().endsWith('/releases') && r.request().method()==='POST'),
    button(menu,'Publicar en destinos seleccionados').click()]);
  assert.deepEqual(publications.slice(2).map(request=>[request.environment,request.domain]),[['production',host]]);
  await withdraw.click(); await button(prod,'Cancelar').click();
  assert.equal(withdrawals.length,0);
  await withdraw.click(); await button(prod,'Retirar').click();
  await prod.getByText('Retirando la publicación…',{exact:true}).waitFor();
  assert.equal(await withdraw.isEnabled(),false);
  assert.equal(withdrawals.length,1);
  assert.deepEqual([withdrawals[0].environment,withdrawals[0].releaseId,withdrawals[0].domain],['production',live.production.id,host]);
  assert(withdrawals[0].requestId);
  delete live.production;
  result.runs.production={state:'unpublished',startedAt:Date.now()};
  await prod.getByText('Publicación retirada.',{exact:true}).waitFor();
  assert.equal(await prod.getByRole('link').count(),0);
  assert.equal(await prod.getByRole('checkbox').isEnabled(),true);
  assert.equal(await preview.getByRole('link').count(),1);
  await menu.getByText('Se incluirán el diseño y los registros encolados para cada dominio seleccionado.').waitFor();
  assert.equal(await menu.getByText('Contenido de esta publicación',{exact:true}).count(),0);
  assert.equal(await menu.getByRole('combobox').count(),0);
  assert.equal(await menu.getByRole('option',{name:'Restaurar una versión'}).count(),0);
  await button(menu,'Cerrar').click(); await button(page,'Compartir').click();
  const shareStaging=page.getByRole('textbox',{name:'Enlace de Staging'});
  await shareStaging.waitFor();
  assert.equal(new URL(await shareStaging.inputValue()).host, staging);
  const withdrawnProduction = share.getByRole('group',{name:'Producción',exact:true});
  assert.equal(new URL(await withdrawnProduction.getByRole('textbox').inputValue()).host,savedDomain);
  await withdrawnProduction.getByText('Publicación retirada. El dominio sigue configurado.').waitFor();
  const automaticPage = await context.newPage();
  const automaticHost = 'forma-estudio.vercel.app', deploymentHost = 'forma-estudio-test123-equipo.vercel.app';
  const automaticSite = {hosting:'ready',domain:automaticHost,stagingDomain:automaticPreviewTarget,previewEnabled:false,live:{},runs:{}};
  await automaticPage.route('**/api/sites/'+site+'/releases',route=> {
    assert.equal(route.request().method(),'GET');
    return route.fulfill({json:automaticSite});
  });
  await automaticPage.goto(publicationUrl);
  const automaticMenu = automaticPage.getByRole('dialog',{name:'Destinos de publicación'});
  await button(automaticPage,'Publicar').click();
  const prodCheck = automaticMenu.getByRole('checkbox',{name:'Publicar en Producción'});
  const stageCheck = automaticMenu.getByRole('checkbox',{name:'Publicar en Staging'});
  await automaticMenu.getByText('Publicá primero en Producción para habilitar Staging.').waitFor();
  assert(await prodCheck.isChecked());
  assert(await stageCheck.isDisabled());
  assert(await button(automaticMenu,'Publicar en destinos seleccionados').isEnabled());
  await button(automaticMenu,'Cerrar').click();
  await button(automaticPage,'Compartir').click();
  const beforePublishing = automaticPage.getByRole('group',{name:'Producción',exact:true});
  const configuredProduction = 'https://'+automaticHost+'/';
  assert.equal(await beforePublishing.getByRole('link').getAttribute('href'),configuredProduction);
  assert.equal(await beforePublishing.getByRole('textbox').inputValue(),configuredProduction);
  await beforePublishing.getByText(/Todavía no hay una publicación/).waitFor();
  automaticSite.previewEnabled = true;
  automaticSite.live = {production:{host:automaticHost,id:'production',at}};
  await automaticPage.reload();
  await button(automaticPage,'Compartir').click();
  const automaticShare = automaticPage.getByRole('dialog',{name:'Compartir Sitio del estudio'});
  const stagingRow = automaticShare.getByRole('group',{name:'Staging',exact:true});
  await automaticShare.getByRole('textbox',{name:'Enlace de Producción'}).waitFor();
  assert.equal(await stagingRow.count(),1,'Sharing must show Staging even when only Production is live.');
  assert.equal(await stagingRow.getByRole('link').count(),0);
  assert.equal(await automaticShare.getByRole('textbox',{name:'Enlace de Staging'}).count(),0);
  await button(stagingRow,'Abrir publicación de Staging').click();
  assert(await stageCheck.isChecked());
  assert(!(await prodCheck.isChecked()));
  automaticSite.runs.preview = {state:'pending',startedAt:Date.now()};
  await automaticPage.reload();
  await button(automaticPage,'Compartir').click();
  await stagingRow.getByRole('status').filter({hasText:'en curso'}).waitFor();
  assert.equal(await stagingRow.getByRole('link').count(),0);
  automaticSite.live.preview = {host:deploymentHost,id:'staging',at};
  automaticSite.runs.preview = {state:'ready',startedAt:Date.now()};
  const openStaging = stagingRow.getByRole('link',{name:'Abrir Staging en otra pestaña'});
  await openStaging.waitFor();
  const stagingUrl = 'https://'+deploymentHost+'/';
  assert.equal(await openStaging.getAttribute('href'),stagingUrl);
  assert.equal(await openStaging.getAttribute('target'),'_blank');
  assert.equal(await stagingRow.getByRole('textbox',{name:'Enlace de Staging'}).inputValue(),stagingUrl);
  await context.grantPermissions(['clipboard-read','clipboard-write'],{origin});
  await button(stagingRow,'Copiar enlace').click();
  await stagingRow.getByRole('status').filter({hasText:'Enlace copiado.'}).waitFor();
  assert.equal(await automaticPage.evaluate(()=>navigator.clipboard.readText()),stagingUrl);
  assert.equal(new URL(await automaticShare.getByRole('textbox',{name:'Enlace de Producción'}).inputValue()).host,automaticHost);
  assert.equal(new URL(await automaticShare.getByRole('textbox',{name:'Enlace al editor'}).inputValue()).origin,origin);
  await automaticPage.reload(); await button(automaticPage,'Publicar').click();
  await automaticMenu.getByRole('link',{name:'Abrir '+deploymentHost+' en otra pestaña'}).waitFor();
  assert(await stageCheck.isEnabled());
  assert(await stageCheck.isChecked());
  assert.equal(new URL(await automaticMenu.getByRole('link',{name:'Abrir '+automaticHost+' en otra pestaña'}).getAttribute('href')).host,automaticHost);
  assert(!((await automaticMenu.innerText()).includes(automaticPreviewTarget)));
  await automaticPage.goto(origin+'/#/espacios/'+workspace.id+'/sitios');
  await button(automaticPage,'Acciones de Sitio del estudio').click();
  await automaticPage.getByRole('menuitem',{name:'Compartir',exact:true}).click();
  assert.equal(await openStaging.getAttribute('href'),stagingUrl,'The site card must share the same staging deployment.');
  assert(!((await automaticShare.innerText()).includes(automaticPreviewTarget)));
  await automaticPage.close();

  const editorPage = await context.newPage();
  const editorReads = [];
  editorPage.on('request', request => { if (releaseRead(request)) editorReads.push(request); });
  // Send this read through to the authenticated local Worker, which has no hosting provider configured.
  await editorPage.route('**/api/sites/'+site+'/releases', route => route.continue());
  const [realStatus] = await Promise.all([
    editorPage.waitForResponse(response => releaseRead(response.request()), { timeout: 10_000 }),
    editorPage.goto(origin+'/#/sitios/'+site+'/diseno'),
  ]);
  assert.equal(realStatus.status(),200);
  assert.equal((await realStatus.json()).hosting,'unavailable');
  await button(editorPage,'Publicar').click();
  const realMenu = editorPage.getByRole('dialog',{name:'Destinos de publicación'});
  await realMenu.getByText('La publicación no está disponible en este momento.',{exact:false}).waitFor();
  await button(realMenu,'Cerrar').click();
  await button(editorPage,'Compartir').click();
  await editorPage.getByText('El alojamiento de Producción no está disponible.',{exact:true}).waitFor();
  assert.equal(editorReads.length,1,'The editor and both controls share the actual Worker response.');
  await editorPage.close();

  const directoryPage = await context.newPage(), cardReads = [];
  directoryPage.on('request', request => {
    if (request.method() === 'GET' && request.url().endsWith('/releases')) cardReads.push(new URL(request.url()).pathname);
  });
  await directoryPage.goto(origin+'/#/espacios/'+workspace.id+'/sitios');
  const cardActions = button(directoryPage,'Acciones de Sitio del estudio');
  await cardActions.waitFor();
  assert.deepEqual(cardReads,[],'Listing sites does not request publication data for every card.');
  await Promise.all([
    directoryPage.waitForResponse(response => releaseRead(response.request()), { timeout: 10_000 }),
    cardActions.focus(),
  ]);
  await cardActions.click();
  await directoryPage.getByRole('menuitem',{name:'Compartir',exact:true}).click();
  const cardShare = directoryPage.getByRole('dialog',{name:'Compartir Sitio del estudio'});
  assert.equal(new URL(await cardShare.getByRole('textbox',{name:'Enlace de Staging'}).inputValue()).host,staging);
  assert.deepEqual(cardReads,['/api/sites/'+site+'/releases'],'Only the selected card is warmed, and its modal reuses the result.');
  await page.close();

  const viewer = new Browser(), viewerEmail = 'publish-viewer-'+runId+'@example.test';
  await register(viewer,viewerEmail,randomBytes(24).toString('base64url'));
  await owner.request('/api/workspaces/'+workspace.id+'/invites',{method:'POST',data:{email:viewerEmail,role:'reviewer'}});
  const invitation = await viewer.mailbox(viewerEmail,'Invitación');
  const token = new URLSearchParams(invitation.hash.slice(1)).get('invitacion');
  await viewer.request('/api/invitations/accept',{method:'POST',data:{token}});
  const viewerGate = Promise.withResolvers();
  await directoryPage.route('**/api/sites/'+site+'/releases',async route => {
    const response = await route.fetch();
    await viewerGate.promise;
    await route.fulfill({response});
  });
  await context.clearCookies();
  await context.addCookies([...viewer.cookies].filter(([,v])=>v).map(([name,value])=>({name,value,url:origin})));
  await Promise.all([
    directoryPage.waitForResponse(response => new URL(response.url()).pathname === '/api/workspaces/'+workspace.id &&
      response.request().headers()['x-forma-user'] === viewer.id),
    directoryPage.evaluate(actor => {
      const channel = new BroadcastChannel('forma-session');
      channel.postMessage({logout:actor});
      channel.close();
    },owner.id),
  ]);
  await cardShare.waitFor({state:'detached'});
  await cardActions.click();
  await directoryPage.getByRole('menuitem',{name:'Compartir',exact:true}).click();
  await cardShare.getByRole('textbox',{name:'Enlace al editor'}).waitFor();
  assert.equal(await cardShare.getByRole('textbox',{name:'Enlace de Staging'}).count(),0,
    'A new session must not see the previous account’s cached deployment while its own request is pending.');
  viewerGate.resolve();
  await cardShare.getByText('El alojamiento de Producción no está disponible.',{exact:true}).waitFor();
  assert.equal(await button(cardShare,'Abrir Publicar').count(),0);
  await directoryPage.close();
  assert.deepEqual(errors,[]);
  console.log('Verified editor and settings preload, card intent, shared in-flight reads, cached reopen, real Worker responses, revoked access, site/account isolation, cross-tab domain changes, ZIP export, publishing and withdrawal.' +
    (screens ? ' Screenshots: '+screens : ''));
} finally { await browser.close(); }
