import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

await requireLocalSmoke();
const owner = new Browser(), site = randomUUID(), endpoint = '/api/sites/'+site;
await register(owner,'font-editor-'+runId+'@example.test',randomBytes(24).toString('base64url'));
await owner.request('/api/sites',{method:'POST',status:201,data:{id:site,workspaceId:owner.id,name:'Estudio A'}});
const bytes = await readFile(new URL('./fixtures/forma-test.woff2',import.meta.url));
const sha = createHash('sha256').update(bytes).digest('hex');
const src = endpoint+'/assets/'+sha;
await owner.request(src,{method:'PUT',headers:{'Content-Type':'font/woff2'},raw:bytes});
const family = {id:'estudio-a',name:'Forma Test A',source:'custom',fallback:['Georgia','serif'],
  faces:[{weight:400,style:'normal',display:'swap',files:[{src,format:'woff2',size:bytes.length}]}]};
const initial = {
  settings:{name:'Estudio A',hosting:'static',domain:'',fonts:[family]},pages:['home'],
  'page/home':{id:'home',name:'Inicio',frames:[{component:{type:'wrapper',formaPage:{id:'home',name:'Inicio',path:'/',seoTitle:'',description:'',
    customCode:{head:'<style>h1{font-weight:400}</style>'}},
    components:[{type:'text',tagName:'h1',attributes:{id:'proof-heading'},components:[{type:'textnode',content:'AAAA'}]}]}}]},
};
await owner.request(endpoint+'/sync',{method:'POST',data:{id:randomUUID(),edits:Object.entries(initial).map(([k,v])=>edit(k,0,v))}});
const chrome = await chromium.launch({executablePath:process.env.FORMA_CHROME_PATH || undefined,headless:true});
const button = (scope,name)=>scope.getByRole('button',{name,exact:true});
const deadline = 25_000;
async function until(read, description) {
  const end = Date.now()+deadline;
  do { const value=await read(); if (value) return value; await pause(150); } while (Date.now()<end);
  throw Error(description);
}
async function stored(id) { return (await owner.json('/api/sites/'+id+'/sync?since=0')).rows; }
async function confirmFace(heading, fallback) {
  await until(async () => {
    const stack = await heading.evaluate(el=>getComputedStyle(el).fontFamily);
    return stack.includes(family.name) && stack.includes(fallback);
  },'The selected font and current fallback must apply on the canvas.');
  const faces = await heading.evaluate(async el =>
    (await el.ownerDocument.fonts.load('400 24px "Forma Test A"','A')).map(font=>font.status));
  assert(faces.length && faces.every(status=>status==='loaded'),'The browser must decode the registered font in the active document.');
}
try {
  const context = await chrome.newContext({viewport:{width:1280,height:860}});
  await context.addCookies([...owner.cookies].filter(([,v])=>v).map(([name,value])=>({name,value,url:origin})));
  const errors=[], page=await context.newPage();
  context.on('weberror',error=>errors.push(error.error().message));
  await page.goto(origin+'/#/sitios/'+site+'/diseno');
  const heading = page.frameLocator('iframe.gjs-frame:visible').first().getByRole('heading',{name:'AAAA'});
  await heading.click();
  const pick = page.getByRole('combobox',{name:'Fuente',exact:true});
  await pick.selectOption('custom');
  const custom = page.getByRole('textbox',{name:'Familia CSS personalizada',exact:true});
  const divider = page.getByRole('separator',{name:'Cambiar ancho del panel derecho'});
  await divider.press('End');
  assert((await custom.boundingBox()).width <= 177);
  assert(await custom.evaluate(el => el.labels[0].scrollWidth <= el.labels[0].clientWidth + 1));
  await divider.press('Home');
  assert(await custom.evaluate(el => el.labels[0].scrollWidth > el.labels[0].clientWidth && getComputedStyle(el.labels[0]).textOverflow === 'ellipsis'));
  await pick.selectOption({label:family.name});
  await confirmFace(heading,'Georgia');
  await until(async () => (await stored(site)).some(row=>row.value?.includes('var(--forma-font-estudio-a,')),
    'The style should reference the installed family independently of the fallback.');

  const settings = (await stored(site)).find(row=>row.key==='settings'), values=JSON.parse(settings.value);
  values.fonts[0].fallback=['Verdana','sans-serif'];
  await owner.request(endpoint+'/sync',{method:'POST',data:{id:randomUUID(),edits:[edit('settings',settings.rev,values)]}});
  await page.reload(); await confirmFace(heading,'Verdana');
  await button(page,'Vista previa').click();
  const preview = page.frameLocator('iframe[title="Vista previa de la página"]');
  await confirmFace(preview.getByRole('heading',{name:'AAAA'}),'Verdana');
  await button(page,'Salir de vista previa').click();
  await button(page,'Menú de Forma').click();
  const archiveDownload=page.waitForEvent('download');
  await page.getByRole('menuitem',{name:'Exportar ZIP',exact:true}).click();
  const zip=await JSZip.loadAsync(await readFile(await (await archiveDownload).path()));
  assert.deepEqual(await zip.file('assets/fonts/'+sha+'.woff2').async('nodebuffer'),bytes);
  const css=await zip.file('assets/estilos.css').async('string');
  assert(css.includes('url("fonts/'+sha+'.woff2")') && css.includes('--forma-font-estudio-a:"Forma Test A", "Verdana", sans-serif'));
  assert(!css.includes(src));
  for (const missing of [false,true]) {
    const visitor = await chrome.newContext();
    const publicSite = await visitor.newPage(), website = 'https://tipografia.example.test';
    const external = [];
    await publicSite.route('**/*',async route => {
      const url = new URL(route.request().url());
      if (url.origin !== website) { external.push(url.origin); return route.abort(); }
      const key = url.pathname === '/' ? 'index.html' : url.pathname.slice(1), resource = zip.file(key);
      if (!resource || (missing && key.endsWith('.woff2'))) return route.fulfill({status:404,body:''});
      const contentType = key.endsWith('.woff2') ? 'font/woff2' : key.endsWith('.css') ? 'text/css' : key.endsWith('.js') ? 'text/javascript' : 'text/html';
      return route.fulfill({contentType,body:await resource.async('nodebuffer')});
    });
    await publicSite.goto(website);
    const title=publicSite.getByRole('heading',{name:'AAAA'});
    if (!missing) await confirmFace(title,'Verdana');
    else {
      const fallback = await title.evaluate(async el => {
        await document.fonts.ready;
        const sample = document.createElement('span');
        sample.textContent='AAAA'; sample.style.cssText='position:absolute;white-space:pre;font-size:48px;font-weight:400';
        sample.style.fontFamily=getComputedStyle(el).fontFamily; document.body.append(sample);
        const actual=sample.getBoundingClientRect().width;
        sample.style.fontFamily='"Verdana", sans-serif';
        const expected=sample.getBoundingClientRect().width;
        sample.remove();
        return {actual,expected,failed:[...document.fonts].some(face=>face.status==='error')};
      });
      assert(fallback.failed && fallback.actual===fallback.expected,'The page must use its configured fallback when the font cannot load.');
    }
    assert.deepEqual(external,[]);
    await visitor.close();
  }

  await button(page,'Menú de Forma').click();
  await page.getByRole('menuitem',{name:'Recuperación del proyecto',exact:true}).click();
  const backupDownload=page.waitForEvent('download');
  await button(page.getByRole('dialog',{name:'Recuperación del proyecto'}),'Descargar respaldo editable').click();
  const backup=await readFile(await (await backupDownload).path());
  const file=JSON.parse(backup).data.pages[0].frames[0].component.formaSite.fonts[0].faces[0].files[0];
  assert.equal(file.src,'data:font/woff2;base64,'+bytes.toString('base64'));
  const dashboard=await context.newPage();
  await dashboard.goto(origin+'/#/sitios');
  await dashboard.getByLabel('Respaldo de Forma').setInputFiles({name:'portatil.json',mimeType:'application/json',buffer:backup});
  await dashboard.waitForURL(url=>/#\/sitios\/[\w-]+\/diseno$/.test(url.hash) && !url.hash.includes(site));
  const copy=new URL(dashboard.url()).hash.split('/')[2];
  const copiedSrc='/api/sites/'+copy+'/assets/'+sha;
  await until(async () => {
    const rows=await stored(copy).catch(()=>[]);
    const cfg=rows.find(row=>row.key==='settings');
    return cfg && JSON.parse(cfg.value).fonts?.[0].faces[0].files[0].src===copiedSrc;
  },'A portable backup must upload the font into the new site and synchronize its own URL.');
  assert.deepEqual(Buffer.from(await (await owner.request(copiedSrc)).arrayBuffer()),bytes);
  assert.deepEqual(errors,[]);
  console.log('Verified actual font loading in the canvas, scripted preview and static site, fallback on a missing file, and a portable backup imported into another site.');
} finally { await chrome.close(); }
