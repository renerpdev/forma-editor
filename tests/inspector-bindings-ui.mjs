import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import JSZip from 'jszip';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

await requireLocalSmoke();
const owner = new Browser(), site = randomUUID();
await register(owner,'inspector-'+runId+'@example.test',randomBytes(24).toString('base64url'));
await owner.request('/api/sites',{method:'POST',status:201,data:{id:site,workspaceId:owner.id,name:'Inspector'}});
const picture = '/layouts/geometria.svg';
const text = (tagName,id,content,attributes={}) => ({tagName,name:id,type:tagName==='a'?'link':'text',
  attributes:{id,...attributes},components:[{type:'textnode',content}]});
const image = id => ({type:'image',tagName:'img',name:id,src:picture,attributes:{id,src:picture,alt:'Portada',width:'76',height:'40'}});
const elements = key => [
  text('div',key+'-div','Contenedor'),text('h2',key+'-title','Titular'),text('p',key+'-text','Párrafo de prueba'),
  image(key+'-image'),text('a',key+'-link','Un enlace',{href:'#'+key+'-title'}),text('button',key+'-button','Enviar',{type:'button'}),
  {tagName:'section',name:'Bloque compartible',components:[text('span',key+'-caption','Leyenda de la imagen')]},
  {tagName:'div',name:key+'-map',attributes:{id:key+'-map','data-widget':'google-map','data-map-lat':'-34.9','data-map-lng':'-56.2'}},
];
const fixturePage = (id,name,path,collectionId) => ({id,name,frames:[{component:{type:'wrapper',
  formaPage:{id,name,path,collectionId,seoTitle:'',description:''},components:elements(id)}}]});
const settings = {name:'Inspector',domain:'',hosting:'static'};
const index=fixturePage('index','Índice','/indice/');
index.frames[0].component.components=[{type:'forma-collection',attributes:{'data-forma-collection':'posts'},
  dataResolver:{collectionId:'index-row',dataSource:{path:'forma-lists.c-posts.items'}},components:[{
    type:'data-collection-item',tagName:'article',attributes:{'data-forma-item':''},components:[
      text('h5','row-heading','Nota',{'data-forma-bind-id':'@slug','data-forma-bind-heading':'level','data-forma-bind-visibility':'show',
        'data-forma-custom-attributes':encodeURIComponent(JSON.stringify([{name:'data-edicion',value:'',valueField:'attrvalue'}]))}),
      text('a','row-link','Ir a la nota',{href:'#row-heading'}),
    ],
  }]}];
const data = {settings,pages:['home','news','index'],'page/home':fixturePage('home','Inicio','/'),'page/index':index,
  'page/news':fixturePage('news','Nota','/notas/','posts'), collections:['posts'],
  'schema/posts':{id:'posts',name:'Notas',fields:[{key:'title',name:'Título de la nota',type:'text'},
    {key:'picture',name:'Foto',type:'image'},{key:'website',name:'Sitio',type:'link'},
    {key:'show',name:'Mostrar',type:'switch'},{key:'level',name:'Nivel',type:'number'},
    {key:'attrname',name:'Nombre de atributo',type:'text'},{key:'attrvalue',name:'Valor de atributo',type:'text'}]},
  'entries/posts':['one','two','three'],'entry/posts/one':{id:'one',slug:'edicion',values:{title:'Titular desde el CMS',picture,website:'/',
    show:'true',level:'4',attrname:'data-edicion',attrvalue:'Noviembre'}},
  'entry/posts/two':{id:'two',slug:'archivo',values:{title:'Nota de archivo',show:'false',level:'2',attrname:'data-archivo',attrvalue:'Anterior'}},
  'entry/posts/three':{id:'three',slug:'otra',values:{title:'Otra nota',show:'true',level:'9',attrname:'style',attrvalue:'Reserved'}},
  'design/assets':[{type:'image',src:picture,name:'Portada geométrica',formaSize:(await stat(new URL('../public'+picture,import.meta.url))).size}],
  'design/styles':[{selectors:[{name:'news-title',type:2}],style:{'letter-spacing':'3px'}}],
  'design/site':{variableCollections:[{id:'base',name:'Base',modes:[],variables:[
    {id:'measure',name:'Medida',type:'size',group:'',value:'96px',overrides:{}},
    {id:'space',name:'Espacio',type:'size',group:'',value:'12px',overrides:{}},
  ]}]},
};
await owner.request('/api/sites/'+site+'/sync',{method:'POST',data:{id:randomUUID(),edits:Object.entries(data).map(([k,v])=>edit(k,0,v))}});
const browser=await chromium.launch({executablePath:process.env.FORMA_CHROME_PATH || undefined,headless:true});
const button = (scope,name) => scope.getByRole('button',{name,exact:true});
const capture = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(),'forma-inspector-')) : '';
try {
  const context = await browser.newContext({viewport:{width:1360,height:900},serviceWorkers:'block'});
  await context.addCookies([...owner.cookies].filter(([,v])=>v).map(([name,value])=>({name,value,url:origin})));
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors=[]; page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/#/sitios/'+site+'/diseno');
  const inspector = page.getByRole('complementary',{name:'Inspector de propiedades'});
  const inspectorResize = inspector.getByRole('separator',{name:'Cambiar ancho del panel derecho'});
  const inspectorWidth = () => inspector.evaluate(node=>node.offsetWidth);
  await inspectorResize.waitFor();
  const frame=page.frameLocator('iframe.gjs-frame:visible').first();
  const map=frame.locator('#home-map');
  await map.waitFor();
  await frame.locator('html[data-forma-map-state="missing"]').waitFor();
  assert.match(await map.evaluate(node=>getComputedStyle(node,'::after').content), /Integraciones/);
  assert.equal(await map.evaluate(node=>getComputedStyle(node,'::before').display), 'block');
  async function select(id) { await frame.locator('#'+id).click(); }
  async function shot(file, target=inspector) { if(capture) await target.screenshot({path:join(capture,file+'.png'),animations:'disabled'}); }
  await shot('mapa-sin-integracion',map);
  async function dot(control) {
    const appearance = await control.locator('.binding-dot').evaluate(node=>{
      const bounds=node.getBoundingClientRect(), style=getComputedStyle(node), center=getComputedStyle(node,'::after');
      return [bounds.width,bounds.height,style.borderRadius,center.width,center.backgroundColor];
    });
    assert.deepEqual(appearance,[10,10,'50%','4px','rgb(255, 255, 255)']);
    const bounds=await control.boundingBox(); assert(bounds.width>=18 && bounds.height>=19);
  }
  const rail = page.getByRole('complementary',{name:'Herramientas'});
  const navigator = button(rail,'Navegador');
  const drawer = page.locator('#left-drawer');
  const tree = page.getByRole('group',{name:'Estructura de la página',exact:true});
  const pin = button(drawer,'Fijar panel izquierdo');
  const resize = drawer.getByRole('separator',{name:'Cambiar ancho del panel izquierdo'});
  const drawerWidth = () => drawer.evaluate(node=>node.offsetWidth);
  await navigator.click();
  await pin.waitFor();
  assert.equal(await pin.getAttribute('aria-pressed'),'true');
  const originalWidth = await drawerWidth();
  const grip = await resize.boundingBox();
  assert(grip);
  const edge = grip.x + grip.width / 2, height = grip.y + grip.height / 2;
  await page.mouse.move(edge,height);
  await page.mouse.down();
  await page.mouse.move(edge+75,height,{steps:5});
  await page.mouse.up();
  assert.equal(await drawerWidth(),originalWidth+75);
  await resize.press('Home');
  assert.equal(await drawerWidth(),200);
  await resize.press('End');
  assert.equal(await drawerWidth(),420);
  await shot('navegador-fijado',drawer);

  await button(tree,'home-caption').waitFor();
  await button(drawer,'Contraer todo el árbol').press('Enter');
  await button(tree,'Bloque compartible').waitFor({state:'hidden'});
  await button(tree,'Expandir Cuerpo').press('Enter');
  await button(tree,'Bloque compartible').waitFor();
  await button(tree,'Expandir Bloque compartible').waitFor();
  assert.equal(await button(tree,'home-caption').count(),0);
  await button(drawer,'Contraer todo el árbol').press('Enter');
  await button(tree,'Bloque compartible').waitFor({state:'hidden'});
  await button(drawer,'Expandir todo el árbol').press('Enter');
  await button(tree,'home-caption').waitFor();

  await button(inspector,'Ajustes').click();
  assert.equal(await navigator.getAttribute('aria-expanded'),'true','A pinned drawer stays open after an outside click.');
  await pin.click();
  assert.equal(await pin.getAttribute('aria-pressed'),'false');
  await resize.waitFor({state:'hidden'});
  assert.equal(await drawerWidth(),420);
  await select('home-title');
  await drawer.waitFor({state:'hidden'});
  await button(rail,'Páginas').click();
  assert.equal(await drawerWidth(),420);
  await button(drawer,'Ajustes de Inicio').click();
  const pageSettings = page.getByRole('dialog',{name:'Ajustes de página: Inicio'});
  await button(pageSettings,'SEO').click();
  assert(await drawer.isVisible(),'The page settings act as a second panel.');
  await button(pageSettings,'Cerrar').click();
  await pageSettings.waitFor({state:'hidden'});
  await button(rail,'Recursos').click();
  await drawer.getByRole('heading',{name:'Recursos',exact:true}).waitFor();
  assert.equal(await pin.getAttribute('aria-pressed'),'false');
  await button(inspector,'Estilos').click();
  await drawer.waitFor({state:'hidden'});
  const commentMode = button(page,'Modo de comentarios');
  await commentMode.click();
  await drawer.getByRole('heading',{name:'Comentarios',exact:true}).waitFor();
  await select('home-title');
  await drawer.waitFor({state:'hidden'});
  await page.getByRole('dialog',{name:'Nuevo comentario',exact:true}).waitFor();
  await commentMode.click();
  await inspectorResize.waitFor();
  const originalInspectorWidth = await inspectorWidth();
  const inspectorGrip = await inspectorResize.boundingBox();
  assert(inspectorGrip);
  const inspectorEdge = inspectorGrip.x + inspectorGrip.width / 2;
  const inspectorGripCenter = inspectorGrip.y + inspectorGrip.height / 2;
  await page.mouse.move(inspectorEdge,inspectorGripCenter);
  await page.mouse.down();
  await page.mouse.move(inspectorEdge-75,inspectorGripCenter,{steps:5});
  await page.mouse.up();
  assert.equal(await inspectorWidth(),originalInspectorWidth+75);
  await inspectorResize.press('Home');
  assert.equal(await inspectorWidth(),240);
  await inspectorResize.press('ArrowLeft');
  assert.equal(await inspectorWidth(),250);
  await inspectorResize.press('End');
  assert.equal(await inspectorWidth(),480);
  await shot('inspector-redimensionado',inspector);
  await page.reload();
  await navigator.click();
  await pin.waitFor();
  assert.equal(await pin.getAttribute('aria-pressed'),'false');
  assert.equal(await drawerWidth(),420);
  assert.equal(await inspectorWidth(),480);
  await page.setViewportSize({width:750,height:740});
  assert(await inspectorResize.evaluate(node => {
    const {x, y, width, height} = node.getBoundingClientRect();
    return !!document.elementFromPoint(x+width/2,y+height/2)?.closest('#left-drawer');
  }),'The floating drawer receives clicks above the inspector divider.');
  await page.setViewportSize({width:390,height:740});
  await inspectorResize.waitFor({state:'hidden'});
  const compact = await drawer.boundingBox();
  assert(compact && compact.x+compact.width<390,'A floating drawer leaves a visible area on compact screens.');
  await shot('navegador-compacto',drawer);
  await page.setViewportSize({width:1360,height:900});
  assert.equal(await drawerWidth(),420,'The desktop width is retained across viewport changes.');
  await pin.click();
  await page.setViewportSize({width:850,height:740});
  const canvasWidth = await page.getByRole('main',{name:'Espacio de trabajo'}).evaluate(node=>node.clientWidth);
  assert(canvasWidth >= 180,'Both docked panels leave room for the canvas.');
  assert(await drawerWidth() <= 420);
  assert(await inspectorWidth() >= 240);
  await page.setViewportSize({width:1360,height:900});
  assert.equal(await inspectorWidth(),480,'The inspector width is preserved after a temporary viewport limit.');
  await inspectorResize.press('Home');
  await inspectorResize.press('ArrowLeft');
  await resize.press('Home');
  await resize.press('ArrowRight');
  assert.equal(await drawerWidth(),210);

  await select('home-title');
  await button(inspector,'Estilos').click();
  const width=button(inspector,'Vincular variable a ancho');
  await width.scrollIntoViewIfNeeded(); await dot(width);
  await page.mouse.move(1,1);
  const widthContainer=inspector.getByRole('textbox',{name:'Ancho',exact:true});
  assert.equal(await width.evaluate(el=>getComputedStyle(el).opacity),'0','A resting style input should hide its binding dot.');
  await widthContainer.hover();
  assert.equal(await width.evaluate(el=>getComputedStyle(el).opacity),'1');
  await page.mouse.move(1,1);
  await width.focus(); await width.press('Enter');
  const widthPicker = page.getByRole('dialog',{name:'Variable para ancho'});
  await widthPicker.getByRole('button',{name:/Medida/}).click();
  const linked=button(inspector,'Ancho · Medida (96px)');
  await dot(linked); await linked.click();
  await button(widthPicker,'Usar valor base sin vínculo').click();
  await width.waitFor();
  const spacing=button(inspector,'Relleno superior');
  await spacing.dblclick();
  const spacingButton=page.getByRole('dialog',{name:'Ajustar relleno superior'}).getByRole('button',{name:'Vincular variable a relleno superior'});
  await dot(spacingButton); await spacingButton.click();
  await page.getByRole('dialog',{name:'Variable para relleno superior'}).getByRole('button',{name:/Espacio/}).click();
  await spacing.locator('.binding-dot').waitFor();

  await button(inspector,'Ajustes').click();
  const levels = inspector.getByRole('group',{name:'Nivel de encabezado'});
  await button(levels,'3').click();
  await frame.locator('h3#home-title').waitFor();
  if (!await tree.isVisible()) await navigator.click();
  const containerRow = button(tree,'home-div');
  const dragHandle = containerRow.locator('.row-grip');
  await dragHandle.hover();
  assert.equal(await dragHandle.evaluate(node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    const target = document.elementFromPoint(x+width/2,y+height/2);
    return target && getComputedStyle(target).cursor;
  }),'grab');
  const hiddenIndicator = containerRow.locator('[data-control-tip="Elemento oculto"]');
  await select('home-div'); await inspector.getByText('Ajustes de contenedor',{exact:true}).waitFor();
  assert.equal(await hiddenIndicator.count(),0);
  await button(inspector,'Oculto').click(); assert(await frame.locator('#home-div').evaluate(node=>node.hidden));
  await hiddenIndicator.waitFor();
  await button(inspector,'Visible').click(); assert(await frame.locator('#home-div').isVisible());
  await hiddenIndicator.waitFor({state:'hidden'});
  await select('home-title');
  await levels.waitFor();
  assert.deepEqual(await levels.getByRole('button').allTextContents(),['1','2','3','4','5','6']);
  for (const level of ['4','5','6']) {
    await button(levels,level).click();
    await frame.locator('h'+level+'#home-title').filter({hasText:'Titular'}).waitFor();
  }
  await select('home-text'); await inspector.getByText('Ajustes de párrafo',{exact:true}).waitFor();
  await inspector.getByRole('textbox',{name:'Texto',exact:true}).fill('Texto editado');
  await inspector.getByRole('textbox',{name:'ID HTML',exact:true}).focus();
  await frame.locator('#home-text').filter({hasText:'Texto editado'}).waitFor();
  await select('home-image'); await inspector.getByText('Ajustes de imagen',{exact:true}).waitFor();
  await inspector.getByText('Portada geométrica',{exact:true}).waitFor();
  await inspector.getByText('420 × 420 px',{exact:true}).waitFor();
  await button(inspector,'Reemplazar imagen…').waitFor(); await shot('imagen');
  await select('home-link'); await button(inspector,'Nueva pestaña').click();
  await frame.locator('#home-link[target="_blank"]').waitFor();
  await inspector.getByRole('combobox',{name:'Enlazar a'}).selectOption('home');
  await frame.locator('#home-link[data-forma-page="home"]').waitFor();
  await select('home-button');
  await inspector.getByRole('combobox',{name:'Tipo de botón'}).selectOption('reset');
  await frame.locator('#home-button[type="reset"]').waitFor();

  await button(page,'Página actual, Inicio').click();
  await button(page.getByRole('dialog',{name:'Selector de páginas'}),'Nota').click();
  await select('news-text');
  const bindText=button(inspector,'Vincular texto'); await dot(bindText); await bindText.focus(); await bindText.press('Enter');
  const picker=page.getByRole('dialog',{name:'Vincular texto'}), field=picker.getByRole('combobox',{name:'Campo de Notas'});
  await picker.locator('select:focus').waitFor();
  await field.selectOption('title');
  await frame.locator('#news-text[data-forma-bind-text="title"]').waitFor();
  await shot('texto-vinculado');
  const editBinding=button(inspector,'Editar vínculo de texto · Título de la nota');
  await editBinding.click();
  await page.getByRole('dialog',{name:'Editar vínculo de texto'}).getByRole('combobox').selectOption('');
  await frame.locator('#news-text:not([data-forma-bind-text])').waitFor();
  await select('news-image'); await dot(button(inspector,'Vincular imagen')); await dot(button(inspector,'Vincular texto alternativo'));
  await shot('imagen-vinculable');
  await select('news-link'); await dot(button(inspector,'Vincular destino del enlace'));
  async function bind(label,key) {
    await button(inspector,'Vincular '+label).click();
    const menu=page.getByRole('dialog',{name:'Vincular '+label,exact:true});
    await menu.getByRole('combobox',{name:'Campo de Notas'}).selectOption(key);
    await menu.waitFor({state:'hidden'});
  }
  await select('news-title');
  await bind('nivel de encabezado','level');
  await frame.locator('h4#news-title').waitFor();
  await bind('id html','@slug');
  await frame.locator('h4#edicion').waitFor();
  assert.equal(await frame.locator('h4#edicion').evaluate(el => getComputedStyle(el).letterSpacing),'3px');
  await select('edicion');
  await button(inspector,'Editar vínculo de nivel de encabezado · Nivel').click();
  await page.getByRole('dialog',{name:'Editar vínculo de nivel de encabezado'}).getByRole('combobox').selectOption('');
  await frame.locator('h2#edicion').waitFor();
  await bind('nivel de encabezado','level');
  await select('news-div');
  await bind('visibilidad','show');
  const addAttribute=button(inspector,'Añadir atributo'), list=inspector.getByRole('list',{name:'Atributos del elemento'});
  const attributeForm=inspector.getByRole('form',{name:'Editar atributo personalizado'});
  const nameInput=attributeForm.getByRole('textbox',{name:'Nombre del atributo'});
  const valueInput=attributeForm.getByRole('textbox',{name:'Valor del atributo'});
  assert.equal(await list.count(),0);
  await addAttribute.click();
  await nameInput.and(page.locator(':focus')).waitFor();
  await nameInput.fill('data-etapa'); await valueInput.fill('Borrador');
  await button(attributeForm,'Guardar atributo').click();
  await frame.locator('#news-div[data-etapa="Borrador"]').waitFor();
  const row=list.getByRole('listitem').filter({hasText:'data-etapa'});
  await page.mouse.move(1,1);
  assert.equal(await row.locator('.custom-attribute-actions').evaluate(el=>getComputedStyle(el).opacity),'0');
  await row.hover(); await button(row,'Editar atributo data-etapa').click();
  await nameInput.fill('id');
  assert(await button(attributeForm,'Guardar atributo').isDisabled());
  await attributeForm.getByRole('status').waitFor();
  await nameInput.fill('data-seccion'); await valueInput.fill('Final'); await button(attributeForm,'Guardar atributo').click();
  await frame.locator('#news-div[data-seccion="Final"]:not([data-etapa])').waitFor();
  const editedRow=list.getByRole('listitem').filter({hasText:'data-seccion'});
  await editedRow.hover(); await button(editedRow,'Quitar atributo data-seccion').click();
  await frame.locator('#news-div:not([data-seccion])').waitFor();
  await addAttribute.click(); await bind('nombre del atributo','attrname'); await bind('valor del atributo','attrvalue');
  await shot('atributo-personalizado');
  await button(attributeForm,'Guardar atributo').click();
  await frame.locator('#news-div[data-edicion="Noviembre"]').waitFor();
  const sample=page.getByRole('combobox',{name:'Registro de muestra'});
  await sample.selectOption('archivo');
  await frame.locator('h2#archivo').waitFor();
  await frame.locator('#news-div[hidden][data-archivo="Anterior"]:not([data-edicion])').waitFor({state:'attached'});
  assert.equal(await frame.locator('#news-div').isVisible(),false);
  await sample.selectOption('otra');
  await frame.locator('h2#otra').waitFor();
  await frame.locator('#news-div:not([hidden]):not([data-archivo])').waitFor();
  await sample.selectOption('edicion');
  await frame.locator('h4#edicion').waitFor();
  const download=page.waitForEvent('download');
  await button(page,'Menú de Forma').click();
  await page.getByRole('menuitem',{name:'Exportar ZIP',exact:true}).click();
  const archive=await JSZip.loadAsync(await readFile(await (await download).path()));
  const listOutput=await archive.file('indice/index.html').async('string');
  const rows=await page.evaluate(html=>[...new DOMParser().parseFromString(html,'text/html').querySelectorAll('article')].map(row=>{
    const heading=row.querySelector('h4,h2,h5');
    return [heading?.id,heading?.localName,heading?.hidden,heading?.getAttribute('data-edicion'),row.querySelector('a')?.getAttribute('href')];
  }),listOutput);
  assert.deepEqual(rows,[['edicion','h4',false,'Noviembre','#edicion'],['archivo','h2',true,'Anterior','#archivo'],['otra','h5',false,'Reserved','#otra']]);
  for (const [slug,expected] of [
    ['edicion',['h4',false,'Noviembre',null]],['archivo',['h2',true,null,'Anterior']],['otra',['h2',false,null,null]],
  ]) {
    const html=await archive.file('notas/'+slug+'/index.html').async('string');
    const result=await page.evaluate(({html,slug})=>{
      const doc=new DOMParser().parseFromString(html,'text/html'), element=doc.getElementById('news-div');
      return [doc.getElementById(slug)?.localName,element.hidden,element.getAttribute('data-edicion'),element.getAttribute('data-archivo'),
        doc.getElementById('news-link').getAttribute('href')];
    },{html,slug});
    assert.deepEqual(result,[...expected,'#'+slug]);
    assert(!html.includes('data-forma-custom-attributes') && !html.includes('data-forma-bind-') && !html.includes('Reserved'));
  }
  let synced=false;
  const deadline=Date.now()+18_000;
  do {
    const {rows}=await owner.json('/api/sites/'+site+'/sync?since=0');
    const saved=rows.find(row=>row.key==='page/news')?.value;
    synced=!!saved && saved.includes('data-forma-bind-heading') && saved.includes('data-forma-custom-attributes');
    if (!synced) await new Promise(resolve=>setTimeout(resolve,200));
  } while(!synced && Date.now()<deadline);
  assert(synced,'The template bindings must reach storage before reloading.');
  await page.reload();
  const pageSelector = page.getByRole('button',{name:/^Página actual, /});
  await pageSelector.click();
  await button(page.getByRole('dialog',{name:'Selector de páginas'}),'Nota').click();
  await sample.selectOption('edicion');
  await frame.locator('h4#edicion').waitFor();
  await frame.locator('#news-div[data-edicion="Noviembre"]').waitFor();
  await button(page,'Página actual, Nota').click();
  await button(page.getByRole('dialog',{name:'Selector de páginas'}),'Inicio').click();
  if (!await tree.isVisible()) await navigator.click();
  await frame.locator('h6#home-title').waitFor();
  await button(tree,'Bloque compartible').click(); await button(inspector,'Crear componente').click();
  const newComponent=page.getByRole('dialog',{name:'Crear componente compartido'});
  await newComponent.getByRole('textbox',{name:'Nombre del componente'}).fill('Ficha de portada');
  await button(newComponent,'Crear componente').click();
  await button(tree,'Ficha de portada').waitFor();
  const caption=frame.getByText('Leyenda de la imagen',{exact:true});
  await frame.locator('section[data-forma-editor-atomic]').filter({hasText:'Leyenda de la imagen'}).dblclick();
  await page.getByRole('navigation',{name:'Ruta del componente'}).waitFor();
  const componentTree = page.getByRole('group',{name:'Estructura del componente',exact:true});
  await button(drawer,'Contraer todo el árbol').click();
  await button(componentTree,'home-caption').waitFor({state:'hidden'});
  await button(drawer,'Expandir todo el árbol').click();
  await button(componentTree,'home-caption').waitFor();
  await caption.click(); await button(inspector,'Ajustes').click();
  const prop=button(inspector,'Vincular texto'); await dot(prop); await prop.click();
  const expose = page.getByRole('checkbox',{name:'Editar por instancia'});
  await expose.click();
  await expose.and(page.locator(':checked')).waitFor();
  await page.keyboard.press('Escape');
  await button(inspector,'Editar vínculo de texto').click();
  assert(await expose.isChecked());
  await expose.click();
  await expose.and(page.locator(':not(:checked)')).waitFor();
  await page.keyboard.press('Escape');
  await prop.waitFor();
  await owner.request('/api/sites/'+site+'/integrations/googleMaps',{method:'PUT',data:{revision:0,config:{apiKey:'AIza'+'M'.repeat(35)}}});
  await page.reload();
  await frame.locator('html[data-forma-map-state="configured"]').waitFor();
  assert.equal(await frame.locator('[data-widget="google-map"]').first().evaluate(node=>getComputedStyle(node,'::after').content), '"Mapa de Google"');
  assert.deepEqual(errors,[]);
  console.log('Verified drawer pinning and resizing, bulk Navigator expansion, element settings, style variables, CMS fields and component properties.'+(capture?' Screenshots: '+capture:''));
} finally { await browser.close(); }
