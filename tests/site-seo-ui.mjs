import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

await requireLocalSmoke();
const owner = new Browser(), designer = new Browser(), site = randomUUID(), endpoint = '/api/sites/' + site;
const designerEmail = 'seo-designer-' + runId + '@example.test';
await register(owner,'seo-owner-' + runId + '@example.test',randomBytes(24).toString('base64url'));
await register(designer,designerEmail,randomBytes(24).toString('base64url'));
await owner.request('/api/sites',{method:'POST',status:201,data:{id:site,workspaceId:owner.id,name:'Estudio editorial'}});
const initial = {
  settings:{name:'Estudio editorial',domain:'https://public.example.test',hosting:'static'}, pages:['home','about'],
};
for (const [id,path] of [['home','/'],['about','/estudio/']]) {
  initial['page/'+id] = {id,name:id,frames:[{component:{type:'wrapper',formaPage:{id,name:id,path,seoTitle:id,description:''},
    components:[{type:'text',tagName:'h1',components:id}]}}]};
}
await owner.request(endpoint+'/sync',{method:'POST',data:{id:randomUUID(),edits:Object.entries(initial).map(([k,v])=>edit(k,0,v))}});
await owner.request(endpoint+'/invites',{method:'POST',data:{email:designerEmail,role:'designer'}});
const invitation = await designer.mailbox(designerEmail,'Invitación');
await designer.request('/api/invitations/accept',{method:'POST',data:{token:new URLSearchParams(invitation.hash.slice(1)).get('invitacion')}});
const browser = await chromium.launch({executablePath:process.env.FORMA_CHROME_PATH || undefined,headless:true});
const errors = [];
async function session(who, mobile = false) {
  const context = await browser.newContext({viewport:mobile ? {width:390,height:844} : {width:1280,height:860},
    isMobile:mobile,hasTouch:mobile,locale:'es-UY'});
  context.on('weberror',error=>errors.push(error.error().message));
  await context.addCookies([...who.cookies].filter(([,v])=>v).map(([name,value])=>({name,value,url:origin})));
  return context.newPage();
}
const button = (scope,name) => scope.getByRole('button',{name,exact:true});
const seoUrl = origin+'/#/sitios/'+site+'/ajustes/seo';
const llms = '# Guía editorial\n\n[Estudio](https://public.example.test/estudio/)\n';
const token = 'test_Google-token_42';
async function savedSettings() {
  return JSON.parse((await owner.json(endpoint+'/sync?since=0')).rows.find(row=>row.key==='settings').value);
}
try {
  const page = await session(owner);
  const captures = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(),'forma-seo-')) : undefined;
  await page.goto(origin+'/#/sitios/'+site+'/ajustes');
  const nav = page.getByRole('navigation',{name:'Ajustes del sitio'});
  await page.getByRole('heading', { name:'Estudio editorial', level:1 }).waitFor();
  const sidebar = await nav.elementHandle();
  await button(nav,'SEO').click(); await page.waitForURL(seoUrl);
  const heading = page.getByRole('heading',{name:'Optimización para buscadores'});
  await heading.waitFor();
  assert(await sidebar.evaluate(node => node.isConnected && node.querySelector('[aria-current="page"]').textContent === 'SEO'));
  await sidebar.dispose();
  const index = page.getByRole('form',{name:'Indexación',exact:true});
  const allowIndexing = index.getByRole('switch',{name:'Permitir rastreo e indexación del sitio'}).and(page.locator('input:enabled'));
  await allowIndexing.waitFor();
  assert(!await index.getByRole('switch',{name:'Permitir indexación en Staging'}).isChecked());
  assert(await allowIndexing.isChecked());
  if (captures) await page.screenshot({path:join(captures,'seo-escritorio.png')});
  const canonical = page.getByRole('textbox',{name:'URL base canónica'});
  await canonical.fill('https://canonical.example.test/revista///');
  await button(nav,'General').click();
  await button(page.getByRole('dialog',{name:'Hay cambios sin guardar'}),'Seguir editando').click();
  const save = async title => {
    const section = page.getByRole('form',{name:title,exact:true});
    await button(section,'Guardar '+title).click();
    await section.getByRole('status').filter({hasText:'Cambios guardados.'}).waitFor();
  };
  const google = page.getByRole('textbox',{name:'ID de verificación de Google'});
  await google.fill('<meta name="google-site-verification">');
  await button(page,'Guardar Verificación de Google').click();
  await page.getByRole('alert').filter({hasText:'identificador de verificación'}).waitFor();
  await google.fill(token); await save('Verificación de Google');
  assert.equal(await canonical.inputValue(),'https://canonical.example.test/revista///');
  await save('URL canónica global');
  assert.equal(await canonical.inputValue(),'https://canonical.example.test/revista');
  await page.getByRole('switch',{name:'Usar la URL canónica global como base del sitemap'}).check(); await save('Sitemap');
  await index.getByRole('switch',{name:'Permitir bots de entrenamiento de IA'}).uncheck();
  await index.getByRole('textbox',{name:'robots.txt'}).fill('User-agent: *\nDisallow: /interno/');
  await save('Indexación');
  const upload = page.getByLabel('Archivo llms.txt');
  await upload.setInputFiles({name:'bad.txt',mimeType:'text/plain',buffer:Buffer.from([0xff,0x00])});
  await page.getByRole('alert').filter({hasText:'UTF-8'}).waitFor();
  await upload.setInputFiles({name:'llms.txt',mimeType:'text/plain',buffer:Buffer.from(llms)});
  await save('llms.txt');
  if (captures) {
    await page.getByRole('form',{name:'llms.txt',exact:true}).scrollIntoViewIfNeeded();
    await page.screenshot({path:join(captures,'seo-archivos-escritorio.png')});
  }
  for (let attempt=0; attempt<75 && (await savedSettings()).seo?.llmsText!==llms; attempt++) await pause(200);
  assert.deepEqual((await savedSettings()).seo,{allowAiTraining:false,robotsText:'User-agent: *\nDisallow: /interno/',sitemapUsesCanonical:true,
    googleVerification:token,canonicalBase:'https://canonical.example.test/revista',llmsText:llms});
  await page.reload();
  assert.equal(await google.and(page.locator('input:enabled')).inputValue(),token);
  await button(page,'Abrir diseño').click();
  await page.locator('iframe.gjs-frame:visible').first().waitFor();
  await button(page,'Menú de Forma').click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem',{name:'Exportar ZIP',exact:true}).click();
  const archive = await JSZip.loadAsync(await readFile(await (await download).path()));
  assert.equal(await archive.file('llms.txt').async('string'),llms);
  assert((await archive.file('robots.txt').async('string')).includes('Sitemap: https://public.example.test/sitemap.xml'));
  assert((await archive.file('sitemap.xml').async('string')).includes('<loc>https://canonical.example.test/revista/estudio/</loc>'));
  assert((await archive.file('index.html').async('string')).includes('name="google-site-verification" content="'+token+'"'));
  const about = await archive.file('estudio/index.html').async('string');
  assert(about.includes('rel="canonical" href="https://canonical.example.test/revista/estudio/"') && !about.includes(token));
  const mobile = await session(owner,true);
  await mobile.goto(seoUrl); await mobile.getByRole('heading',{name:'Optimización para buscadores'}).waitFor();
  assert.equal(await mobile.locator('.account-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  if (captures) {
    await mobile.screenshot({path:join(captures,'seo-movil.png')});
    const verification = mobile.getByRole('form',{name:'Verificación de Google',exact:true});
    await verification.scrollIntoViewIfNeeded();
    await mobile.screenshot({path:join(captures,'seo-archivos-movil.png')});
  }
  await button(mobile,'Quitar llms.txt').click();
  await button(mobile,'Guardar llms.txt').click();
  await mobile.getByRole('form',{name:'llms.txt',exact:true}).getByRole('status').waitFor();
  for (let attempt=0; attempt<75 && (await savedSettings()).seo?.llmsText; attempt++) await pause(200);
  assert.equal((await savedSettings()).seo.llmsText,undefined);
  const restricted = await session(designer); await restricted.goto(seoUrl);
  await restricted.getByRole('alert').filter({hasText:'administrador o gestor de sitios'}).waitFor();
  assert.equal(await restricted.getByRole('form',{name:'Indexación'}).count(),0);
  assert.deepEqual(errors,[]);
  console.log('Site SEO settings, synchronization, ZIP, mobile layout and permissions passed.' + (captures ? ' Screenshots: '+captures : ''));
} finally { await browser.close(); }
