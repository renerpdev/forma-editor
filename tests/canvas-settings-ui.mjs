import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';
import { checkSpacingControls } from './spacing-controls.mjs';

const site=randomUUID(), otherSite=randomUUID();
const endpoint='/api/sites/'+site;
const tag='smoke-swatch';
const points={
  desktop: ['Escritorio',1200,13,7], tablet: ['Tableta',820,23,7], landscape: ['Móvil horizontal',720,33,7],
  mobile: ['Móvil',390,33,10], wide1280: ['1280 px y más',1280,43,7], wide1440: ['1440 px y más',1440,53,17],
  wide1920: ['1920 px y más',1920,53,27],
};
const wideSizes = ['wide1920', 'wide1440', 'wide1280'];
const edgeCases=[
  [320,33,10],[640,33,10],[641,33,7],[767,33,7],[768,23,7],[991,23,7],[992,13,7],
  [1279,13,7],[1280,43,7],[1439,43,7],[1440,53,17],[1919,53,17],[1920,53,27],
];
const labels={
  width:'Ancho del lienzo',zoom:'Escala del lienzo',text:'Tamaño base del texto',vision:'Simulación de visión',
  edges:'Mostrar bordes de los elementos',empty:'Mostrar elementos vacíos',xray:'Modo de rayos X',spacing:'Mostrar espaciado en el lienzo',
  ruler:'Regla del lienzo',guides:'Guía del lienzo',
  guideWidth:'Ancho máximo de las guías', desktopColumns:'Columnas de guía en escritorio',
  tabletColumns:'Columnas de guía en tableta', mobileColumns:'Columnas de guía en móviles',
};
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const settings=page=>page.getByRole('dialog',{name:'Ajustes del lienzo',exact:true});
const trigger=page=>page.getByRole('button',{name:/^Ajustes del lienzo, .*px$/});
const frameElement=page=>page.locator('iframe.gjs-frame:visible').first();
const activeFrame=page=>frameElement(page).contentFrame();
const timeout=22000;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function eventually(check,reason) {
  const end=Date.now()+timeout;
  do {
    const value=await check();
    if(value) return value;
    await wait(90);
  } while(Date.now()<end);
  assert.fail(reason);
}

async function seed(owner,workspace,id) {
  await owner.request('/api/sites',{method:'POST',status:201,data:{id,name:'Estudio responsive',workspaceId:workspace}});
  const node=(id,classes,text)=>({tagName:'div',attributes:{id,'data-smoke-node':id},classes,
    ...(text?{type:'text',components:[{type:'textnode',content:text}]}:{components:[]})});
  const page={id:'home',name:'Inicio',frames:[{id:'frame-home',component:{type:'wrapper',
    formaPage:{id:'home',name:'Inicio',path:'/',seoTitle:'',description:''},
    components:[{tagName:'section',classes:['smoke-shell'],attributes:{id:'scene'},components:[
      node('swatch-main',[tag],'Elemento principal'),node('swatch-peer',[tag],'Elemento hermano'),node('swatch-empty',['smoke-empty']),
    ]}],
  }}]};
  const resources={settings:{name:'Estudio responsive',hosting:'static',domain:''},pages:['home'],'page/home':page,
    'design/styles':[{selectors:['smoke-shell'],style:{padding:'22px',display:'grid',gap:'12px'}},
      {selectors:[tag],style:{display:'block','min-height':'32px','background-color':'#b8d2df'}},
      {selectors:['smoke-empty'],style:{'min-height':'30px',width:'100px'}}],
    'design/assets':[],'design/symbols':[],collections:[]};
  await owner.request('/api/sites/'+id+'/sync',{method:'POST',data:{id:randomUUID(),edits:Object.entries(resources).map(([k,v])=>edit(k,0,v))}});
}

async function fixture() {
  const owner=new Browser(),peer=new Browser(), email='canvas-peer-'+runId+'@example.test';
  await register(owner,'canvas-owner-'+runId+'@example.test',randomBytes(24).toString('base64url'));
  await register(peer,email,randomBytes(24).toString('base64url'));
  const workspace=await owner.json('/api/workspaces',{method:'POST',status:201,data:{name:'Laboratorio de lienzo'}});
  await seed(owner,workspace.id,site);
  await seed(owner,workspace.id,otherSite);
  await owner.request(endpoint+'/invites',{method:'POST',data:{email,role:'designer'}});
  const invitation=await peer.mailbox(email,'Invitación');
  const token=new URLSearchParams(invitation.hash.slice(1)).get('invitacion');
  assert.ok(token);
  await peer.request('/api/invitations/accept',{method:'POST',data:{token}});
  return {owner,peer};
}

async function openEditor(browser,client,id,errors,viewport={width:1480,height:890}) {
  const context=await browser.newContext({viewport,acceptDownloads:true});
  await context.addCookies([...client.cookies].filter(([,v])=>v).map(([name,value])=>({name,value,url:origin})));
  const page=await context.newPage();
  page.setDefaultTimeout(timeout);
  page.on('pageerror',e=>errors.push(e.name+': '+e.message.slice(0,150)));
  await page.goto(origin+'/#/sitios/'+id+'/diseno',{waitUntil:'domcontentloaded'});
  await activeFrame(page).locator('#swatch-main').waitFor();
  return {page,context};
}

async function panel(page) {
  if(!await settings(page).isVisible()) await trigger(page).click();
  await settings(page).waitFor();
  return settings(page);
}
async function dismiss(page) {
  if(await settings(page).isVisible()){
    await page.keyboard.press('Escape');
    await settings(page).waitFor({state:'hidden'});
  }
}
async function setNumber(scope,name,value) {
  const input=scope.getByLabel(name,{exact:true});
  await input.fill(String(value));
  await input.press('Enter');
}
async function setCheck(scope,name,on) {
  await scope.getByRole('checkbox',{name,exact:true}).setChecked(on);
}
async function select(scope,name,value) {
  await scope.getByRole('combobox',{name,exact:true}).selectOption(value);
}

async function physicalWidth(page,expected) {
  const html=activeFrame(page).locator('html');
  await eventually(async()=>html.evaluate((root,width)=>{
    const view=root.ownerDocument.defaultView;
    return view.innerWidth===width && view.matchMedia('(width: '+width+'px)').matches;
  },expected),'The actual editor iframe/media viewport did not reach '+expected+'px');
}
async function breakpoint(page,key) {
  await dismiss(page);
  const [name,width]=points[key];
  const control=button(page,name);
  await control.click();
  assert.equal(await control.getAttribute('aria-pressed'),'true',name);
  await physicalWidth(page,width);
}

async function assertGuideGrid(page, columns, maxWidth) {
  const guide = page.locator('.canvas-guides[data-guides="filled"]');
  await guide.waitFor();
  await eventually(async () => {
    const frame = await frameElement(page).evaluate(node => {
      const box = node.getBoundingClientRect();
      return { x: box.x, width: box.width, scale: box.width / node.offsetWidth };
    });
    const box = await guide.boundingBox();
    return box && await guide.locator(':scope > i').count() === columns &&
      Math.abs(box.width - Math.min(frame.width, maxWidth * frame.scale)) < 1 &&
      Math.abs(box.x + box.width / 2 - frame.x - frame.width / 2) < 1;
  },`The guide grid should have ${columns} centered columns and a maximum CSS width of ${maxWidth}px.`);
}

async function guideSettings(page) {
  let popup = await panel(page);
  await select(popup, labels.guides, 'filled');
  await assertGuideGrid(page, 12, 960);
  await breakpoint(page, 'tablet');
  await assertGuideGrid(page, 12, 960);
  await breakpoint(page, 'landscape');
  await assertGuideGrid(page, 2, 960);
  await breakpoint(page, 'mobile');
  await assertGuideGrid(page, 2, 960);

  popup = await panel(page);
  await setNumber(popup, labels.guideWidth, 680);
  await setNumber(popup, labels.desktopColumns, 16);
  await setNumber(popup, labels.tabletColumns, 8);
  await setNumber(popup, labels.mobileColumns, 4);
  await setNumber(popup, labels.width, 767);
  await physicalWidth(page, 767);
  await assertGuideGrid(page, 4, 680);
  await setNumber(popup, labels.width, 768);
  await physicalWidth(page, 768);
  await assertGuideGrid(page, 8, 680);
  await breakpoint(page, 'desktop');
  await assertGuideGrid(page, 16, 680);
  popup = await panel(page);
  await setNumber(popup, labels.zoom, 50);
  await eventually(() => frameElement(page).evaluate(node =>
    Math.abs(node.getBoundingClientRect().width / node.offsetWidth - .5) < .02), 'The canvas was not zoomed to 50%.');
  await assertGuideGrid(page, 16, 680);
  await button(popup, 'Ajustar al espacio disponible').click();
  await select(popup, labels.guides, 'none');
  await dismiss(page);
}
async function resizeDesktopInFit(page) {
  const handle = page.getByRole('separator', {name:'Redimensionar el sitio desde la derecha'});
  assert.equal(await handle.getAttribute('aria-valuemax'), '16384');
  const frame = frameElement(page);
  const initial = await frame.boundingBox();
  const scale = initial.width / 1200;
  assert(scale < 1, 'The desktop fixture must start fitted into a narrower workspace.');
  await handle.hover();
  const grip = await handle.boundingBox(), x = grip.x + grip.width/2, y = grip.y + grip.height/2;
  await page.mouse.move(x,y); await page.mouse.down(); await page.mouse.move(x - 40,y,{steps:5}); await page.mouse.up();
  await eventually(async () => {
    const size = await frame.evaluate(el => ({ width:el.contentWindow.innerWidth, rendered:el.getBoundingClientRect().width }));
    return Math.abs(size.width - (1200 - 80/scale)) <= 2 && Math.abs(size.rendered - (initial.width - 80)) <= 2;
  }, 'Fit must keep the released edge in place and change the logical viewport.');
  await breakpoint(page,'desktop');
}
async function addWide(page, screens) {
  const picker = page.getByRole('group', {name:'Dispositivo del lienzo'});
  const toolbarSizes = () => picker.getByRole('button').evaluateAll(buttons => buttons.map(el => el.dataset.device));
  const baseSizes = ['desktop','tablet','landscape','mobile'];
  assert.deepEqual(await toolbarSizes(), baseSizes);
  const popup = await panel(page);
  await setNumber(popup, labels.width, 1920);
  await physicalWidth(page, 1920);
  assert.equal(await button(picker, points.desktop[0]).getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await toolbarSizes(), baseSizes, 'Changing the canvas width must not enable a size');
  await dismiss(page);
  await breakpoint(page, 'desktop');
  const menu = page.getByRole('menu', {name:'Breakpoints grandes'});
  const added = new Set(), icons = new Set();
  for (const key of ['wide1440','wide1280','wide1920']) {
    await button(page, 'Más breakpoints').click();
    for (const size of wideSizes) {
      const name = (added.has(size) ? '' : 'Agregar ') + points[size][0];
      assert.ok(await menu.getByRole('menuitem', {name,exact:true}).isVisible());
    }
    if (!added.size && screens) await page.screenshot({path:join(screens,'breakpoints.png'),animations:'disabled'});
    const item = menu.getByRole('menuitem', {name:'Agregar ' + points[key][0],exact:true});
    const drawing = await item.locator('.canvas-device-icon svg').innerHTML();
    icons.add(drawing);
    await item.click();
    added.add(key);
    const icon = button(picker, points[key][0]);
    await physicalWidth(page, points[key][1]);
    assert.deepEqual(await toolbarSizes(), [...wideSizes.filter(size => added.has(size)), ...baseSizes]);
    assert.equal(await icon.getAttribute('aria-pressed'), 'true');
    assert.equal(await icon.textContent(), '');
    assert.equal(await icon.locator('svg').innerHTML(), drawing);
  }
  assert.equal(icons.size, 3, 'Each large breakpoint needs a distinct monitor');
  if (screens) await picker.screenshot({path:join(screens,'barra.png'),animations:'disabled'});
}
async function elementStyles(root) {
  return root.evaluate(element=>{
    const doc=element.ownerDocument, view=doc.defaultView;
    const nodes=['swatch-main','swatch-peer'].map(id=>doc.querySelector('[data-smoke-node="'+id+'"]'));
    if(nodes.some(node=>!node)) return null;
    return nodes.flatMap(node=>{
      const style=view.getComputedStyle(node);
      return [parseFloat(style.paddingLeft),parseFloat(style.marginTop)];
    });
  });
}
async function assertStyles(page,padding,margin) {
  const expected=[padding,margin,padding,0];
  await eventually(async()=>JSON.stringify(await elementStyles(activeFrame(page).locator('html')))===JSON.stringify(expected),
    'Unexpected class/element cascade at the current breakpoint, expected '+expected.join('/'));
}
async function setStyle(page,scope,property,value) {
  const target=page.getByRole('group',{name:'Destino de los estilos'});
  try { await button(target,scope).click(); }
  catch (cause) {
    const choices = await target.getByRole('button').allTextContents();
    const selected = await activeFrame(page).locator('.gjs-selected').evaluateAll(nodes => nodes.map(el => ({ id:el.id, tag:el.tagName })));
    throw Error('Style target unavailable: '+JSON.stringify({scope,choices,selected}), { cause });
  }
  await button(page.getByRole('complementary',{name:'Inspector de propiedades'}),property).dblclick();
  const dialog=page.getByRole('dialog',{name:'Ajustar '+property.toLowerCase()});
  const input=dialog.getByRole('textbox',{name:property,exact:true});
  await input.fill(value+'px');
  await input.press('Enter');
  await dialog.waitFor({state:'hidden'});
}

async function sameCanvas(original) {
  const state=await original.evaluate(({frame,doc})=>{
    const active=[...document.querySelectorAll('iframe.gjs-frame')].find(el=>el.offsetWidth && el.offsetHeight);
    return {frame:active===frame,document:active?.contentDocument===doc};
  });
  assert.deepEqual(state,{frame:true,document:true},'Hydrating the same sparse page must preserve its live canvas');
}

async function editCascade(page,owner,original) {
  await breakpoint(page,'desktop');
  await activeFrame(page).locator('#swatch-main').click();
  await button(page.getByRole('group',{name:'Destino de los estilos'}),'.'+tag).waitFor();
  await eventually(async()=>{
    const {rows}=await owner.json(endpoint+'/sync?since=0');
    const meta=rows.find(item=>item.key==='design/site');
    const added = meta?.value && JSON.parse(meta.value).largeBreakpoints?.added;
    return Array.isArray(added) && wideSizes.every(key => added.includes(key));
  },'The explicitly added breakpoints did not reach D1');
  await sameCanvas(original);
  const padding=value=>setStyle(page,'.'+tag,'Relleno izquierdo',value);
  const margin=value=>setStyle(page,'Elemento','Margen superior',value);
  await padding(13); await margin(7); await assertStyles(page,13,7);
  for(const key of ['landscape','wide1440']){
    await breakpoint(page,key); await assertStyles(page,13,7);
  }
  // Write the inner overrides first. Later writes on either outer branch must not outrank them.
  await breakpoint(page,'mobile'); await margin(10);
  await breakpoint(page,'wide1440'); await padding(53); await margin(17);
  await breakpoint(page,'landscape'); await padding(33);
  await breakpoint(page,'tablet'); await padding(23);
  await breakpoint(page,'wide1280'); await padding(43);
  await breakpoint(page,'wide1920'); await assertStyles(page,53,17); await margin(27);
  for(const [key,[, ,pad,gap]] of Object.entries(points)){
    await breakpoint(page,key); await assertStyles(page,pad,gap);
    const inspector=page.getByRole('complementary',{name:'Inspector de propiedades'});
    for(const [scope,label,value] of [['.'+tag,'Relleno izquierdo',pad],['Elemento','Margen superior',gap]]){
      await button(inspector.getByRole('group',{name:'Destino de los estilos'}),scope).click();
      assert.equal(parseFloat(await button(inspector,label).innerText()),value,key+' inspector '+label);
    }
  }
  await sameCanvas(original);
}

async function largeFrameResize(page, screens) {
  const handle = side => page.locator('.frame-resize-handle[data-edge="'+side+'"]');
  const ruler = page.locator('.resize-ruler');
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const geometry = () => page.locator('.canvas-live-area').evaluate(host => {
    const iframe = host.querySelector('.design-viewport[hidden]') ? host.querySelector('.site-preview iframe') : host.querySelector('iframe.gjs-frame');
    const box = iframe.getBoundingClientRect();
    const tab = side => host.querySelector('.frame-resize-handle[data-edge="'+side+'"] > span').getBoundingClientRect();
    const outline = host.querySelector('.resize-outline')?.getBoundingClientRect();
    const port = host.closest('.canvas-board[data-expanded=true]') ?? host.querySelector('.site-preview, .design-viewport:not([hidden])');
    const room = port.getBoundingClientRect();
    return { width: iframe.clientWidth, rendered: box.width, scale: box.width / iframe.offsetWidth,
      left: box.left, right: box.right, rightTab: tab('right').left, leftTab: tab('left').right,
      firstPixel: tab('left').left, lastPixel: tab('right').right, availableLeft: room.left, availableRight: room.left + port.clientWidth,
      overflow: port.scrollWidth - port.clientWidth,
      outline: outline && [outline.left, outline.right] };
  });
  function aligned(g) {
    assert(Math.abs(g.right - g.rightTab) <= 1 && Math.abs(g.left - g.leftTab) <= 1,
      'Each grip must touch its actual frame edge: '+JSON.stringify(g));
    if (g.outline) assert(Math.abs(g.outline[0]-g.left)<=1 && Math.abs(g.outline[1]-g.right)<=1);
  }
  function fullyVisible(g) {
    assert(g.overflow<=1 && g.firstPixel>=g.availableLeft-1 && g.lastPixel<=g.availableRight+1,
      'Large breakpoints must zoom out to keep the entire frame and its grips visible without scrolling: '+JSON.stringify(g));
  }
  async function pull(side, dx, release, capture = false) {
    const grip = handle(side);
    await grip.hover(); await settle();
    const before = await geometry(); aligned(before);
    assert(before.outline, 'Hover should highlight the frame.');
    assert.equal(await ruler.count(),0,'Hover must not open the drag ruler.');
    if (screens && capture) await page.screenshot({path:join(screens,'borde-1440.png'),animations:'disabled'});
    const rect = await grip.boundingBox(), x = rect.x+rect.width/2, y = rect.y+rect.height/2;
    await page.mouse.move(x,y); await page.mouse.down(); await settle();
    assert.equal(await ruler.count(),0,'A stationary press must not open the ruler.');
    for (const part of [.35,.7,1]) {
      await page.mouse.move(x+dx*part,y+31*part,{steps:2}); await ruler.waitFor(); await settle();
      fullyVisible(await geometry());
    }
    if (screens && capture) await page.screenshot({path:join(screens,'arrastre-1440.png'),animations:'disabled'});
    const during = await geometry(); aligned(during);
    assert(Math.abs(during.width-before.width - dx*(side==='right'?2:-2)/before.scale) <= 2,
      'The drag must use the displayed scale on '+side+': '+JSON.stringify({before,during,dx}));
    assert(during.scale <= before.scale + .0001,'Automatic fitting must not zoom in past the starting scale.');
    if (Math.abs(during.scale-before.scale)<.0001)
      assert(Math.abs(during[side]-before[side]-dx)<=1.5,'The grabbed edge must follow the pointer when there is room at the current zoom.');
    if (release === 'lost') {
      assert(await grip.evaluate(el => el.hasPointerCapture(1)));
      await grip.evaluate(el => el.releasePointerCapture(1));
      await page.mouse.move(x+dx+4,y+36);
      await eventually(async()=> (await geometry()).width !== during.width,'The parent document must keep tracking after capture is lost.');
      await page.mouse.move(x+dx,14);
    } else if (release === 'blur') await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    else await page.mouse.move(x+dx,14);
    await page.mouse.up(); await ruler.waitFor({state:'hidden'}); await settle();
    const after = await geometry();
    fullyVisible(after);
    assert.equal(after.width,during.width,'Releasing away from the handle must keep the chosen width.');
    assert(Math.abs(after.rendered-during.rendered)<=1 && Math.abs(after[side]-during[side])<=1.5,
      'Releasing must keep the scale and position of the resized frame.');
    return after;
  }
  for (const key of ['wide1280','wide1440','wide1920']) {
    await breakpoint(page,key);
    const start = await geometry();
    const after = await pull('right',28,key==='wide1440'?'lost':'outside',key==='wide1440');
    assert(after.width>points[key][1] && after.scale<start.scale,'Widening '+key+' must increase its CSS width and reduce the display scale.');
    if (key==='wide1920') {
      const larger = await pull('right',36,'outside');
      assert(larger.width>after.width && larger.scale<after.scale,'A second drag should continue from the last size and scale.');
      await handle('right').press('End'); await physicalWidth(page,16384); await settle();
      fullyVisible(await geometry()); assert.equal(await ruler.count(),0);
    }
    await breakpoint(page,'desktop'); await breakpoint(page,key);
    assert.equal((await geometry()).width,points[key][1]);
  }
  await breakpoint(page,'wide1440');
  await setNumber(await panel(page),labels.zoom,100); await dismiss(page);
  const limited = handle('left');
  await limited.hover();
  const edge = await limited.boundingBox(), edgeX = edge.x+edge.width/2, edgeY = edge.y+edge.height/2;
  await page.mouse.move(edgeX,edgeY); await page.mouse.down(); await page.mouse.move(edgeX+12,edgeY,{steps:3});
  await ruler.waitFor(); await settle();
  fullyVisible(await geometry()); await physicalWidth(page,1440);
  await page.mouse.up(); await settle(); fullyVisible(await geometry());
  const popup = await panel(page);
  await setNumber(popup,labels.width,1640); await setNumber(popup,labels.zoom,100); await dismiss(page);
  const view = page.locator('.design-viewport:visible');
  await view.evaluate(el=>{el.scrollLeft=(el.scrollWidth-el.clientWidth)/2;}); await settle();
  const middle=await geometry(), viewport=await view.boundingBox();
  aligned(middle);
  assert(middle.leftTab < viewport.x && middle.rightTab > viewport.x+viewport.width,'A manual zoom must not leave ghost grips on the panel.');
  await view.evaluate(el=>{el.scrollLeft=0;}); await settle();
  const original = await geometry(), start = await handle('left').boundingBox();
  await page.mouse.move(start.x + start.width/2,start.y + start.height/2); await page.mouse.down();
  await page.mouse.move(start.x + start.width/2 + 16,start.y + start.height/2,{steps:3});
  await ruler.waitFor(); await settle(); fullyVisible(await geometry());
  await page.keyboard.press('Escape'); await page.mouse.up(); await physicalWidth(page,original.width); await settle();
  assert(Math.abs((await geometry()).scale-original.scale)<.001,'Explicit cancellation must restore the previous zoom.');
  const fromManual = await pull('left',30,'blur');
  assert(fromManual.scale<1,'Resizing an already cropped large frame must fit it into view.');
  await pull('right',20,'outside');
  await setNumber(await panel(page), labels.zoom, 50); await dismiss(page);
  const smaller = await pull('right',14,'outside');
  assert(Math.abs(smaller.scale-.5)<.001,'An already fitting manual zoom should be preserved.');
  await breakpoint(page,'wide1440'); await button(await panel(page),'Ajustar al espacio disponible').click(); await dismiss(page);
  await button(page,'Vista previa').click(); await page.locator('.site-preview iframe').waitFor(); await settle();
  const inPreview = await pull('right',22,'outside');
  await button(page,'Salir de vista previa').click(); await physicalWidth(page,inPreview.width);
  await breakpoint(page,'wide1440');
  await button(page,'Expandir lienzo').click(); await page.locator('.canvas-board[data-expanded="true"]').waitFor(); await settle();
  await pull('right',8,'outside'); await pull('left',4,'outside');
  await button(page,'Enfocar lienzo').click(); await breakpoint(page,'desktop');
}

async function resizeAndTooltips(page, screens) {
  const right = page.getByRole('separator', { name: 'Redimensionar el sitio desde la derecha' });
  const left = page.getByRole('separator', { name: 'Redimensionar el sitio desde la izquierda' });
  const ruler = page.locator('.resize-ruler');
  const picker = page.getByRole('group', { name: 'Dispositivo del lienzo' });
  for (const [order, key] of [...wideSizes,'desktop','tablet','landscape','mobile'].entries()) {
    const control = button(picker, points[key][0]);
    await control.hover();
    const tooltip = page.getByRole('tooltip');
    await eventually(async () => (await tooltip.textContent())?.includes('(' + (order + 1) + ')'), 'Missing breakpoint shortcut.');
    assert.equal(await control.getAttribute('aria-describedby'), await tooltip.getAttribute('id'));
    if (key === 'tablet') {
      assert.match(await tooltip.innerText(), /991 px.*breakpoint menor/s);
      assert.equal(await tooltip.getAttribute('data-side'), 'below');
      assert.equal(await tooltip.evaluate(el => getComputedStyle(el, '::before').top), '0px');
      if (screens) await page.screenshot({ path:join(screens,'tooltip-tableta.png'), animations:'disabled' });
    }
  }
  await page.keyboard.press('Escape');
  await page.getByRole('tooltip').waitFor({state:'hidden'});
  await page.keyboard.press('5');
  await physicalWidth(page, 820);
  const tablet = button(picker, 'Tableta');
  assert.equal(await tablet.getAttribute('aria-pressed'), 'true');
  await activeFrame(page).locator('#swatch-main').click();
  await right.hover();
  await page.locator('.resize-outline').waitFor();
  assert.equal(await ruler.count(),0);
  const start = await right.boundingBox();
  const x = start.x + start.width / 2, y = start.y + start.height / 2;
  const scale = await frameElement(page).evaluate(el => el.getBoundingClientRect().width / el.offsetWidth);
  await page.mouse.move(x,y); await page.mouse.down();
  await page.mouse.move(x + Math.round(66 * scale),y,{steps:6});
  await ruler.waitFor();
  assert.equal(await ruler.locator('.resize-range-label').innerText(), '768–991 px');
  await physicalWidth(page, 952);
  await eventually(async () => {
    const [frame, outline] = await Promise.all([frameElement(page).boundingBox(),page.locator('.resize-outline').boundingBox()]);
    return frame && outline && Math.abs(frame.x - outline.x) < 1 && Math.abs(frame.width - outline.width) < 1;
  }, 'The highlighted edges must coincide with the live iframe.');
  if (screens) await page.screenshot({path:join(screens,'redimensionar-tableta.png'),animations:'disabled'});
  await page.mouse.move(x + 300,y); await physicalWidth(page, 991);
  await page.mouse.move(x - 280,y); await physicalWidth(page, 768);
  assert.equal(await tablet.getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Escape'); await page.mouse.up(); await physicalWidth(page, 820);
  assert(await activeFrame(page).locator('#swatch-main').evaluate(el => el.classList.contains('gjs-selected')));
  await page.mouse.move(10,10); await button(picker,'Tableta').focus(); await ruler.waitFor({state:'hidden'});

  const popup = await panel(page);
  await setNumber(popup, labels.zoom, 50); await dismiss(page);
  await left.hover();
  const grip = await left.boundingBox(), lx = grip.x + grip.width/2, ly = grip.y + grip.height/2;
  await page.mouse.move(lx,ly); await page.mouse.down(); await page.mouse.move(lx - 25,ly,{steps:5}); await page.mouse.up();
  await physicalWidth(page, 920);
  await setStyle(page,'.'+tag,'Relleno izquierdo',26); await assertStyles(page,26,7);
  await right.focus(); await right.press('End'); await physicalWidth(page, 991);
  await assertStyles(page,26,7);
  await setStyle(page,'.'+tag,'Relleno izquierdo',23);
  await right.press('Shift+ArrowLeft'); await physicalWidth(page, 981);
  await right.press('Home'); await physicalWidth(page, 768);
  await button(page,'Vista previa').click();
  const preview = page.locator('.site-preview iframe').contentFrame().locator('html');
  await right.focus(); await right.press('Shift+ArrowRight');
  await eventually(() => preview.evaluate(el => el.ownerDocument.defaultView.matchMedia('(width: 778px)').matches),
    'Preview did not respond at the intermediate width.');
  await button(page,'Salir de vista previa').click(); await physicalWidth(page,778);
  await breakpoint(page, 'desktop');
  await assertStyles(page,13,7);
  assert.equal(await right.getAttribute('aria-valuemin'), '992');
  assert.equal(await right.getAttribute('aria-valuemax'), '1279');
  await button(await panel(page),'Ajustar al espacio disponible').click(); await dismiss(page);
}

async function dimensions(page) {
  let popup=await panel(page);
  await setNumber(popup,labels.width,700);
  await physicalWidth(page,700);
  assert.equal(await button(page,points.landscape[0]).getAttribute('aria-pressed'),'true');
  await assertStyles(page,33,7);
  await setNumber(popup,labels.width,1536);
  await physicalWidth(page,1536);
  assert.equal(await button(page,points.wide1440[0]).getAttribute('aria-pressed'),'true');
  await assertStyles(page,53,17);
  await setNumber(popup,labels.zoom,50);
  await eventually(async()=>frameElement(page).evaluate(frame=>
    Math.abs(frame.getBoundingClientRect().width/frame.offsetWidth-0.5)<0.02),'The canvas did not visually scale to 50%');
  await physicalWidth(page,1536);
  await assertStyles(page,53,17);
  await button(popup,'Ajustar al espacio disponible').click();
  const usableWidth=await page.locator('.canvas-region').evaluate(el =>
    el.clientWidth - 2 - 2 * parseFloat(getComputedStyle(el).getPropertyValue('--frame-grip-width')));
  await eventually(async()=>{
    const frame=await frameElement(page).boundingBox();
    return frame && frame.width<=usableWidth+1 && frame.width>=usableWidth-1536/100-1;
  },'Fit should use the available width between the two grip gutters.');
  await dismiss(page);
}

const overlay=page=>page.locator('.canvas-box-overlay[data-box="hover"]');
async function hoverSelection(page) {
  await breakpoint(page,'mobile');
  const frame=activeFrame(page), main=frame.locator('#swatch-main'), peer=frame.locator('#swatch-peer');
  const selected=frame.locator('.gjs-selected');
  const viewport=await page.locator('.design-viewport:visible').boundingBox(), bounds=await frameElement(page).boundingBox();
  const gray={x:(viewport.x+bounds.x)/2,y:bounds.y+90};
  const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  async function outlines(node) {
    await node.hover(); await overlay(page).waitFor();
    const [box,edge]=await Promise.all([node.boundingBox(),overlay(page).boundingBox()]);
    assert(Math.abs(box.y-edge.y)<2 && Math.abs(box.width-edge.width)<2,'Hover must follow the unselected element under the pointer.');
    const second=await page.locator('.grapes-mount [data-hl]').evaluateAll(nodes=>nodes.some(el=>
      el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && getComputedStyle(el).outlineStyle!=='none'));
    assert.equal(second,false,'Only one hover border should be painted.');
  }
  await outlines(main);
  await main.click(); await settle();
  assert.equal(await selected.getAttribute('id'),'swatch-main');
  assert.equal(await overlay(page).count(),0,'Selecting the hovered element must leave just its selection outline.');
  await outlines(peer);
  await page.evaluate(({x,y})=>document.elementFromPoint(x,y).dispatchEvent(new PointerEvent('pointerover',{bubbles:true,clientX:x,clientY:y})),gray);
  await settle();
  assert.equal(await overlay(page).count(),0,'A pointer that reached the outer canvas must also clear a missed iframe leave.');
  assert.equal(await selected.count(),1);
  await page.mouse.move(gray.x,gray.y); await outlines(peer);
  await page.mouse.move(gray.x,gray.y); await settle();
  assert.equal(await overlay(page).count(),0);
  assert.equal(await selected.count(),1,'Moving out of the frame must preserve the selection.');
  await page.mouse.click(gray.x,gray.y); await settle();
  assert.equal(await selected.count(),0);

  const popup=await panel(page);
  await setCheck(popup,labels.spacing,true); await setCheck(popup,labels.xray,true); await dismiss(page);
  await main.click(); await settle();
  const fill=page.locator('.canvas-box-overlay[data-box=selection]');
  assert.equal(await fill.count(),1);
  assert.equal(await fill.evaluate(el=>getComputedStyle(el).outlineStyle),'none','Spacing must decorate the native selection without outlining it again.');
  assert.equal(await overlay(page).count(),0);
  await peer.click({modifiers:['Shift']}); await settle();
  assert.equal(await selected.count(),2);
  await main.hover(); await settle();
  assert.equal(await overlay(page).count(),0,'The other member of a multi-selection also owns its outline.');

  await main.click(); await peer.hover(); await settle();
  // Explicitly exercise an outer click delivered without a preceding leave from the iframe.
  await page.evaluate(({x,y})=>document.elementFromPoint(x,y).dispatchEvent(new MouseEvent('click',{bubbles:true,button:0,clientX:x,clientY:y})),gray);
  await settle();
  assert.equal(await frame.locator('.gjs-hovered,.gjs-selected').count(),0);
  assert.equal(await page.locator('.canvas-box-overlay').count(),0,'A gutter click must clear both hover and selection, independently of frame leave.');
  assert.equal(await page.locator('.element-heading strong').innerText(),'Sin selección');
  await page.mouse.move(gray.x,gray.y); await outlines(main);
  await page.mouse.click(gray.x,gray.y);
  await panel(page); await setCheck(popup,labels.spacing,false); await setCheck(popup,labels.xray,false); await dismiss(page);
  await breakpoint(page,'desktop');
}

async function viewAids(page) {
  await breakpoint(page,'desktop');
  await activeFrame(page).locator('#swatch-main').click();
  const region=page.locator('.canvas-region');
  let popup=await panel(page);
  const vision=popup.getByRole('combobox',{name:labels.vision});
  await vision.selectOption('achromatopsia');
  await eventually(async()=>region.getAttribute('data-vision').then(v=>v==='achromatopsia'),'Vision preset missing');
  await eventually(async()=>frameElement(page).evaluate(frame=>{
    for(let el=frame;el;el=el.parentElement) if(getComputedStyle(el).filter!=='none') return true;
    return false;
  }),'Vision simulation did not affect the visible frame');
  await vision.selectOption('none');
  const html=activeFrame(page).locator('html');
  const textSizeInput=popup.getByLabel(labels.text,{exact:true});
  for (const size of [9,24,32]){
    await button(popup,size+' px').click();
    assert.equal(await textSizeInput.inputValue(),String(size));
    assert.equal(await popup.locator('.canvas-text-sizes button[aria-pressed]').count(),0);
    await eventually(async()=>html.evaluate((root,n)=>getComputedStyle(root).fontSize===n+'px',size),'Text size did not apply: '+size);
  }
  await button(popup,'Restablecer texto').click();
  assert.equal(await textSizeInput.inputValue(),'16');
  await eventually(async()=>html.evaluate(root=>getComputedStyle(root).fontSize==='16px'),'Text size did not reset');
  await setCheck(popup,labels.edges,false); await setCheck(popup,labels.empty,false);
  await eventually(async()=>activeFrame(page).locator('#swatch-empty').evaluate(el=>getComputedStyle(el).visibility==='hidden'),
    'Empty elements were not hidden');
  await setCheck(popup,labels.empty,true);
  await eventually(async()=>activeFrame(page).locator('#swatch-empty').evaluate(el=>getComputedStyle(el).visibility!=='hidden'),
    'Empty elements did not return');
  await setCheck(popup,labels.xray,false);
  await setCheck(popup,labels.spacing,true);
  await dismiss(page);
  await activeFrame(page).locator('#swatch-peer').hover();
  assert.equal(await region.getAttribute('data-edges'),'false');
  assert.equal(await overlay(page).isVisible(),false,'Hover borders remained when both modes were off');
  const selection=page.locator('.canvas-box-overlay[data-box="selection"]');
  await selection.waitFor();
  const scale=await frameElement(page).evaluate(frame=>frame.getBoundingClientRect().width/frame.offsetWidth);
  const padding=await selection.locator('.canvas-box-padding').evaluate(el=>parseFloat(getComputedStyle(el).borderLeftWidth));
  const margin=await selection.locator('.canvas-box-margin').evaluate(el=>parseFloat(getComputedStyle(el).borderTopWidth));
  assert.ok(Math.abs(padding-13*scale)<1.1 && Math.abs(margin-7*scale)<1.1,
    'The selection overlay must measure the authored padding and margin at the canvas scale');
  popup=await panel(page);
  await setCheck(popup,labels.edges,true);
  await dismiss(page);
  await activeFrame(page).locator('#swatch-peer').hover();
  await overlay(page).waitFor();
  popup=await panel(page);
  await setCheck(popup,labels.edges,false);
  await popup.getByLabel(labels.width,{exact:true}).focus();
  const chord=(process.platform==='darwin'?'Meta':'Control')+'+Shift+x';
  await page.keyboard.press(chord);
  assert.equal(await popup.getByRole('checkbox',{name:labels.xray}).isChecked(),false,'A shortcut fired in an input');
  await dismiss(page);
  await trigger(page).focus(); await page.keyboard.press(chord);
  await eventually(async()=>region.getAttribute('data-xray').then(v=>v==='true'),'The X-ray shortcut did not toggle the canvas');
  await activeFrame(page).locator('#swatch-peer').hover();
  await overlay(page).waitFor();
  popup=await panel(page);
  assert.ok(await popup.getByRole('checkbox',{name:labels.xray}).isChecked());
  await select(popup,labels.ruler,'pinned');
  const ruler=page.locator('.canvas-ruler[data-ruler="pinned"]').first();
  await ruler.waitFor();
  assert.ok(await ruler.locator('[data-px]').count()>2,'A pinned ruler must draw measurements');
  await select(popup,labels.guides,'lines');
  await page.locator('.canvas-guides[data-guides="lines"]').waitFor();
  await select(popup,labels.guides,'filled');
  const columns=page.locator('.canvas-guides[data-guides="filled"]');
  await columns.waitFor();
  assert.equal(await columns.locator(':scope > i').count(),16);
  await select(popup,labels.ruler,'crosshair'); await dismiss(page);
  await activeFrame(page).locator('#swatch-main').hover();
  await page.locator('.canvas-crosshair').first().waitFor();
  const bounds=await activeFrame(page).locator('#swatch-main').boundingBox();
  const tick=page.locator('.canvas-pointer-value');
  await page.mouse.move(bounds.x+25,bounds.y+8);
  await eventually(async()=>Math.abs((await page.locator('.canvas-crosshair').boundingBox()).x-(bounds.x+25))<3,
    'The ruler cursor did not align with the pointer');
  const previous=Number(await tick.textContent());
  await page.mouse.move(bounds.x+90,bounds.y+8);
  await eventually(async()=>Number(await tick.textContent())>previous+40,'The ruler did not update its pixel reading');
  popup=await panel(page);
  await button(popup,'Abajo').click(); await dismiss(page);
  const location=async where=>{
    const [bar,canvas]=await Promise.all([page.locator('.canvas-bar').boundingBox(),region.boundingBox()]);
    return !!bar && !!canvas && (where==='bottom'?bar.y>=canvas.y+canvas.height-2:bar.y+bar.height<=canvas.y+2);
  };
  await eventually(()=>location('bottom'),'Canvas toolbar did not move below the frame');
  popup=await panel(page); await button(popup,'Arriba').click(); await dismiss(page);
  await eventually(()=>location('top'),'Canvas toolbar did not return above the frame');
  // Leave visible aids enabled while exporting and syncing preferences.
  popup=await panel(page);
  await button(popup,'Abajo').click(); await vision.selectOption('deuteranopia');
  await button(popup,'24 px').click(); await setCheck(popup,labels.empty,false);
  await dismiss(page);
}

async function expanded(page) {
  await button(page,'Expandir lienzo').click();
  const board=page.locator('.canvas-board[data-expanded="true"]');
  await board.waitFor();
  const tile=key=>board.locator('.canvas-breakpoint-frame[data-breakpoint="'+key+'"]');
  for(const key of Object.keys(points)) assert.equal(await tile(key).count(),1,key);
  const tablet=tile('tablet');
  const readOnly=tablet.locator('iframe');
  const grants=await readOnly.getAttribute('sandbox');
  assert.ok(grants!==null && !grants.split(/\s+/).includes('allow-scripts'),'Inactive frame must be read only');
  const image=readOnly.contentFrame().locator('html');
  await eventually(async()=>JSON.stringify(await elementStyles(image))===JSON.stringify([23,7,23,0]),
    'Inactive tablet did not render the project at its own responsive width');
  await button(tablet,'Activar Tableta').click();
  await physicalWidth(page,820);
  assert.ok(await tablet.locator('iframe.gjs-frame:visible').count(),'The selected frame must become editable');
  assert.ok(await board.isVisible());
  await assertStyles(page,23,7);
  const handle=tablet.getByRole('separator',{name:'Redimensionar el sitio desde la derecha'});
  await handle.press('ArrowLeft'); await physicalWidth(page,819);
  await handle.press('ArrowRight'); await physicalWidth(page,820);
  await button(page,'Enfocar lienzo').click();
  await board.waitFor({state:'hidden'});
  await physicalWidth(page,820);
}

async function exportAndMeasure(browser,page) {
  await button(page,'Menú de Forma').click();
  const download=page.waitForEvent('download');
  await page.getByRole('menuitem',{name:'Exportar ZIP',exact:true}).click();
  const file=await download;
  assert.equal(await file.failure(),null);
  const zip=await JSZip.loadAsync(await readFile(await file.path()));
  const html=await zip.file('index.html').async('string'), css=await zip.file('assets/estilos.css').async('string');
  for(const [kind,width] of [['min',1280],['min',1440],['min',1920],['max',991],['max',767],['max',640]])
    assert.match(css,new RegExp('\\(\\s*'+kind+'-width\\s*:\\s*'+width+'px\\s*\\)'),'Missing exported breakpoint '+width);
  for(const marker of ['canvas-box-overlay','canvas-ruler','canvas-guides','canvas-crosshair','data-forma-canvas','canvas-breakpoint-frame']){
    assert.ok(!html.includes(marker) && !css.includes(marker),'An editor visual aid leaked into the ZIP: '+marker);
  }
  const exported=await browser.newContext({viewport:{width:1200,height:700},serviceWorkers:'block'});
  try {
    // Serve the actual downloaded HTML and assets to a browser without contacting a host.
    await exported.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!=='http://canvas-export.example.test') return route.abort();
      const path=url.pathname==='/'?'index.html':url.pathname.slice(1), item=zip.file(path);
      if(!item) return route.fulfill({status:404,body:''});
      const mime=path.endsWith('.css')?'text/css':path.endsWith('.js')?'text/javascript':'text/html';
      return route.fulfill({contentType:mime,body:await item.async('nodebuffer')});
    });
    const result=await exported.newPage();
    await result.goto('http://canvas-export.example.test/');
    const root=result.locator('html');
    assert.deepEqual(await root.evaluate(el=>[getComputedStyle(el).fontSize,getComputedStyle(el).filter]),['16px','none']);
    await result.locator('[data-smoke-node="swatch-empty"]').waitFor();
    for(const [width,pad,margin] of edgeCases){
      await result.setViewportSize({width,height:700});
      assert.deepEqual(await elementStyles(root),[pad,margin,pad,0],'Exported CSS at '+width+'px');
    }
  } finally { await exported.close(); }
}

async function preferencesAndMobile(browser,owner,peer,errors,screenshots) {
  const pref=await eventually(async()=>{
    const value=await owner.json(endpoint+'/preferences/canvas-settings');
    return value?.guides==='filled' && value?.toolbar==='bottom' && value?.vision==='deuteranopia' && value?.textSize===24 && value;
  },'Personal canvas preferences did not reach the server');
  assert.ok(pref.spacing && pref.xray && !pref.empty);
  assert.deepEqual([pref.guideMaxWidth,pref.desktopGuideColumns,pref.tabletGuideColumns,pref.mobileGuideColumns],[680,16,8,4]);
  for(const [person,target,persisted,sharedLarge] of [[owner,site,true,true],[peer,site,false,true],[owner,otherSite,false,false]]){
    const {page,context}=await openEditor(browser,person,target,errors,persisted?{width:320,height:740}:undefined);
    try {
      await physicalWidth(page,1200);
      for (const key of wideSizes) assert.equal(await button(page,points[key][0]).isVisible(),sharedLarge,
        'The toolbar must reflect only the sizes added to the current site');
      if (persisted) {
        await button(page,'Más breakpoints').click();
        const available = page.getByRole('menu', {name:'Breakpoints grandes'}).getByRole('menuitem', {name:points.wide1920[0],exact:true});
        await available.click();
        await physicalWidth(page,1920);
        assert.equal(await button(page,points.wide1920[0]).getAttribute('aria-pressed'),'true');
        await breakpoint(page,'desktop');
      }
      const popup=await panel(page);
      await eventually(async()=> (await popup.getByRole('checkbox',{name:labels.xray}).isChecked())===persisted,
        'The user/site preference did not match');
      assert.equal(await popup.getByRole('combobox',{name:labels.guides}).inputValue(),persisted?'filled':'none');
      assert.equal(await popup.getByRole('combobox',{name:labels.vision}).inputValue(),persisted?'deuteranopia':'none');
      assert.equal(await popup.getByLabel(labels.text,{exact:true}).inputValue(),persisted?'24':'16');
      if(persisted){
        for (const [label,value] of [[labels.guideWidth,'680'],[labels.desktopColumns,'16'],[labels.tabletColumns,'8'],[labels.mobileColumns,'4']])
          assert.equal(await popup.getByLabel(label,{exact:true}).inputValue(),value);
        const box=await popup.boundingBox();
        assert.ok(box && box.x>=-1 && box.x+box.width<=321 && box.y>=-1 && box.y+box.height<=741,'Settings popover overflows at 320px');
        assert.ok(await popup.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        const bottom=button(popup,'Abajo');
        await bottom.scrollIntoViewIfNeeded();
        const reachable=await bottom.boundingBox();
        assert.ok(reachable && reachable.y>=0 && reachable.y+reachable.height<=741,
          'The last settings control must remain reachable on a small screen');
        await setNumber(popup,labels.width,375);
        await physicalWidth(page,375);
        await assertGuideGrid(page,4,680);
        if(screenshots) await page.screenshot({path:join(screenshots,'mobile.png'),animations:'disabled'});
      }
      await dismiss(page);
      if(persisted) {
        const tablet = button(page.getByRole('group',{name:'Dispositivo del lienzo'}),'Tableta');
        await tablet.hover();
        const tooltip=page.getByRole('tooltip');
        await eventually(()=>tooltip.getAttribute('data-side').then(side=>side==='above'),'The tooltip should open above the bottom toolbar.');
        assert.equal(await tooltip.evaluate(el => getComputedStyle(el, '::before').bottom), '0px');
        const bounds=await tooltip.boundingBox();
        assert(bounds && bounds.x>=0 && bounds.x+bounds.width<=321 && bounds.y>=0);
      }
    } finally { await context.close(); }
  }
}

async function legacyPicker(browser, owner, errors) {
  const sync = '/api/sites/' + otherSite + '/sync';
  const metadata = async () => (await owner.json(sync + '?since=0')).rows.find(row => row.key === 'design/site');
  const previous = await metadata();
  const value = { ...JSON.parse(previous?.value ?? '{}'), largeBreakpoints:['wide1280','wide1440','wide1920'] };
  await owner.request(sync, {method:'POST', data:{id:randomUUID(), edits:[edit('design/site',previous?.rev ?? 0,value)]}});
  const {page,context} = await openEditor(browser,owner,otherSite,errors);
  try {
    assert.ok(await button(page,points.wide1920[0]).isVisible());
    assert.equal(await button(page,points.wide1440[0]).count(),0);
    assert.equal(await button(page,points.wide1280[0]).count(),0);
    await button(page,'Más breakpoints').click();
    await page.getByRole('menuitem',{name:'Agregar '+points.wide1280[0],exact:true}).click();
    await physicalWidth(page,1280);
    await eventually(async () => {
      const saved = await metadata();
      return JSON.stringify(JSON.parse(saved.value).largeBreakpoints.added) === JSON.stringify(['wide1280','wide1920']);
    },'Adding a size to an older site must keep its explicit 1920 selection');
    await page.reload();
    await activeFrame(page).locator('#swatch-main').waitFor();
    assert.ok(await button(page,points.wide1920[0]).isVisible());
    assert.ok(await button(page,points.wide1280[0]).isVisible());
    assert.equal(await button(page,points.wide1440[0]).count(),0);
  } finally { await context.close(); }
}

async function checkInspectorSelection(page, owner, screenshots) {
  const inspector = page.getByRole('complementary', {name:'Inspector de propiedades'});
  const heading = inspector.locator('.element-heading strong');
  const main = activeFrame(page).locator('#swatch-main');
  const tabs = inspector.getByRole('group', {name:'Panel del inspector'});
  const body = page.getByRole('navigation', {name:'Ruta del elemento'}).getByRole('button', {name:'Cuerpo',exact:true});
  async function clickGutter(right = false) {
    const viewport = await page.locator('.design-viewport:visible').boundingBox();
    const frame = await frameElement(page).boundingBox();
    const left = right ? frame.x + frame.width : viewport.x;
    const end = right ? viewport.x + viewport.width : frame.x;
    assert.ok(end-left>8, 'The chosen viewport must expose a gray gutter');
    const x = (left+end)/2, y = viewport.y+Math.min(80,viewport.height/2);
    const target = await page.evaluate(([x,y]) => document.elementFromPoint(x,y)?.className,[x,y]);
    await page.mouse.click(x,y);
    await eventually(async () => await heading.innerText() === 'Sin selección','The gutter did not clear the selection: '+target);
    assert.equal(await activeFrame(page).locator('.gjs-selected').count(),0);
  }
  async function capture(name) {
    if (!screenshots) return;
    const box = await inspector.boundingBox();
    const last = await inspector.locator('.inspector-empty-section').last().boundingBox();
    const height = Math.min(box.height,Math.ceil(last.y+last.height-box.y+8));
    await page.screenshot({clip:{...box,height},path:join(screenshots,'inspector-'+name+'.png'),animations:'disabled'});
  }

  await breakpoint(page,'mobile');
  await main.click();
  await button(tabs,'Ajustes').click();
  assert.ok(await main.evaluate(el=>el.classList.contains('gjs-selected')));
  await clickGutter();
  assert.equal(await button(tabs,'Ajustes').getAttribute('aria-pressed'),'true');
  await inspector.getByText('Selecciona un elemento',{exact:true}).waitFor();
  assert.equal(await button(inspector,'Duplicar elemento').count(),0);
  await capture('ajustes');
  await button(tabs,'Estilos').click();
  const selector = inspector.getByRole('textbox',{name:'Selector de estilo'});
  assert.ok(await selector.isDisabled());
  assert.equal(await selector.inputValue(),'Ninguno');
  await capture('estilos');

  await button(page,'Navegador').click();
  const root = page.locator('.tree-root');
  assert.equal(await root.getAttribute('aria-current'),null);
  await root.click();
  assert.equal(await heading.innerText(),'Cuerpo');
  assert.equal(await body.getAttribute('aria-current'),'true');
  await clickGutter(true);
  assert.equal(await body.getAttribute('aria-current'),null);
  assert.equal(await root.getAttribute('aria-current'),null);
  await button(page,'Navegador').click();

  await button(tabs,'Interacciones').click();
  assert.ok(await button(inspector,'Añadir disparador de elemento').isDisabled());
  await capture('interacciones');
  await button(inspector,'Añadir disparador de página').click();
  const timeline = page.getByRole('region',{name:'Línea de tiempo de la interacción'});
  await timeline.waitFor();
  assert.equal(await heading.innerText(),'Sin selección');
  assert.equal(await inspector.getByRole('combobox',{name:'Disparador',exact:true}).inputValue(),'load');
  await clickGutter();
  assert.equal(await button(tabs,'Interacciones').getAttribute('aria-pressed'),'true');
  assert.equal(await timeline.count(),0);
  await inspector.getByRole('button',{name:/Carga de página · Inicio/}).click();
  await timeline.waitFor();
  await button(tabs,'Estilos').click();

  await main.click();
  await button(page,'Expandir lienzo').click();
  await button(page,'Activar Tableta').click();
  assert.ok(await main.evaluate(el=>el.classList.contains('gjs-selected')));
  const gap = await page.locator('.canvas-board').evaluate(board => {
    const frames = [...board.querySelectorAll('.canvas-breakpoint-frame')].map(el=>el.getBoundingClientRect()).sort((a,b)=>a.x-b.x);
    const a=frames[0], b=frames[1];
    return {x:(a.right+b.left)/2,y:a.top+45};
  });
  await page.mouse.click(gap.x,gap.y);
  await eventually(async () => await heading.innerText() === 'Sin selección','The gap between comparison frames must deselect');
  await button(page,'Enfocar lienzo').click();
  const peer = activeFrame(page).locator('#swatch-peer');
  await peer.click();
  await inspector.getByRole('group',{name:'Destino de los estilos'}).waitFor();
  const popup = await panel(page);
  await setNumber(popup,labels.zoom,50);
  await dismiss(page);
  assert.ok(await peer.evaluate(el=>el.classList.contains('gjs-selected')));
  const location = () => owner.json('/api/sites/'+otherSite+'/preferences/location');
  await eventually(async () => (await location())?.element === 'swatch-peer','The selected element was not saved');
  await peer.dblclick();
  await activeFrame(page).locator('[contenteditable="true"]').first().fill('Edición conservada');
  await clickGutter(true);
  await eventually(async () => {
    const pref=await location();
    return pref?.page === 'home' && !pref.element && !pref.body;
  },'Clearing the element must clear its saved location');
  await page.reload();
  await peer.filter({hasText:'Edición conservada'}).waitFor();
  assert.equal(await heading.innerText(),'Sin selección');

  await button(page,'Menú de Forma').click();
  const downloading=page.waitForEvent('download');
  await page.getByRole('menuitem',{name:'Exportar ZIP',exact:true}).click();
  const file=await downloading;
  const zip=await JSZip.loadAsync(await readFile(await file.path()));
  const html=await zip.file('index.html').async('string');
  assert.match(html,/<body\b[^>]*\bdata-forma-motion=/i,'The page-load trigger must be bound to the exported page body');
}

async function smoke() {
  await requireLocalSmoke();
  const {owner,peer}=await fixture(), errors=[];
  const browser=await chromium.launch({executablePath:process.env.FORMA_CHROME_PATH || undefined,headless:true,args:['--disable-dev-shm-usage']});
  const screens=process.env.FORMA_SMOKE_SCREENSHOTS==='1'?await mkdtemp(join(tmpdir(),'forma-canvas-settings-')):null;
  try {
    const {page}=await openEditor(browser,owner,site,errors);
    const desktop=button(page,'Escritorio');
    assert.equal(await desktop.getAttribute('aria-pressed'),'true');
    assert.ok(await desktop.locator('svg.canvas-base-star path').isVisible(), 'The desktop base breakpoint must show its asterisk');
    await physicalWidth(page,1200);
    await guideSettings(page);
    const original=await frameElement(page).evaluateHandle(frame=>({frame,doc:frame.contentDocument}));
    const initialSettings = await panel(page);
    if (screens) await initialSettings.screenshot({path:join(screens,'ajustes.png'),animations:'disabled'});
    await dismiss(page);
    await hoverSelection(page);
    await resizeDesktopInFit(page);
    await addWide(page, screens);
    await largeFrameResize(page, screens);
    try { await editCascade(page,owner,original); }
    finally { await original.dispose(); }
    await resizeAndTooltips(page,screens);
    await dimensions(page);
    console.log('Passed device widths, fit and 50% scale, inverse editing order, class and element inheritance.');
    await viewAids(page);
    if(screens) {
      await page.screenshot({path:join(screens,'desktop.png'),animations:'disabled'});
      await panel(page);
      await page.screenshot({path:join(screens,'settings-desktop.png'),animations:'disabled'});
      await dismiss(page);
    }
    await expanded(page);
    if(screens) {
      await button(page,'Expandir lienzo').click();
      await page.screenshot({path:join(screens,'expanded.png'),animations:'disabled'});
      await button(page,'Enfocar lienzo').click();
    }
    await exportAndMeasure(browser,page);
    await preferencesAndMobile(browser,owner,peer,errors,screens);
    await legacyPicker(browser,owner,errors);
    const selection = await openEditor(browser,owner,otherSite,errors);
    try {
      await checkInspectorSelection(selection.page,owner,screens);
      await checkSpacingControls(selection.page,activeFrame(selection.page),async () =>
        (await owner.json('/api/sites/'+otherSite+'/sync?since=0')).rows.find(row=>row.key==='design/styles')?.value,screens);
      console.log('Passed live spacing drags, modifier changes, undo, centering, precise edits and overlay geometry.');
    }
    finally { await selection.context.close(); }
    console.log('Passed gray-canvas deselection, inspector tabs, explicit body selection, inline text and page triggers.');
    assert.deepEqual(errors,[]);
    console.log('Passed independent opt-in, three distinct monitor icons, per-site persistence and legacy picker upgrade.');
    console.log('Passed visual aids, shortcut, toolbar placement, expanded frame activation, real exported CSS at 13 boundaries, private preferences and 320px.');
    if(screens) console.log('Local screenshots: '+screens);
  } finally {await browser.close();}
}

await smoke().catch(error=>{
  console.error(String(error.stack||error).replace(/(#invitacion=|[?&]token=)[^\s"'&]+/gi,'$1[redacted]'));
  process.exitCode=1;
});
