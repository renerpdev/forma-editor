import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { edit } from './cloud-client.mjs';

const text = (tagName, content, classes = []) => ({ tagName, type: 'text', classes, components: [{ type:'textnode', content }] });
const group = (tagName, classes, components) => ({ tagName, classes, components });
const page = (id, path, components) => ({ id, name:id, frames:[{ component:{ type:'wrapper', components,
  formaPage:{ id, name:id, path, seoTitle:'', description:'' } } }] });

async function write(client, site, changes) {
  const endpoint = '/api/sites/' + site + '/sync';
  const { rows } = await client.json(endpoint + '?since=0');
  const edits = Object.entries(changes).map(([key,value]) => edit(key, rows.find(r => r.key === key)?.rev ?? 0, value));
  await client.request(endpoint, { method:'POST', data:{ id:randomUUID(), edits } });
}

export async function seedCardDesigns(owner, illustrated, draft) {
  const nodes = [
    group('header',['studio-nav'],[text('strong','NORTE / ESTUDIO'),text('span','Arquitectura   ·   Contacto')]),
    group('section',['studio-hero'],[
      group('div',['studio-intro'],[text('p','ESTUDIO DE ARQUITECTURA'),text('h1','Espacios para habitar.'),text('p','Montevideo, Uruguay')]),
      { type:'image', attributes:{src:'/media/architecture.webp',alt:'Arquitectura'}, classes:['studio-photo'] },
    ]),
    group('section',['studio-work'],[text('p','PROYECTOS SELECCIONADOS'),text('h2','Arquitectura del sur')]),
  ];
  const styles = [
    ['studio-nav',{display:'flex','justify-content':'space-between',padding:'22px 48px',background:'#182926',color:'#d7e6dc','font':'20px system-ui'}],
    ['studio-hero',{display:'grid','grid-template-columns':'1fr 1fr',background:'#233e39',color:'#faf8ee'}],
    ['studio-intro',{padding:'76px 48px',font:'20px system-ui'}],
    ['studio-photo',{width:'100%',height:'500px','object-fit':'cover'}],
    ['studio-work',{padding:'44px 48px',background:'#eee9dc',color:'#233e39',font:'24px system-ui'}],
  ].map(([selector,style]) => ({selectors:[selector], style}));
  styles.push({ selectors:['studio-title'], style:{'font-size':'72px','line-height':'1.04',margin:'36px 0'} });
  nodes[1].components[0].components[1].classes = ['studio-title'];
  await write(owner, illustrated, { pages:['front'], 'page/front':page('front','/',nodes), 'design/styles':styles });
  const { name } = await owner.json('/api/sites/' + draft);
  await write(owner, draft, {
    settings:{ name, domain:'', hosting:'static' },
    pages:['hidden','home','empty','story'],
    'page/home':page('home','/',[]),
    'page/hidden':page('hidden','/hidden/',[{ ...text('p','Oculto'), attributes:{hidden:true} }]),
    'page/empty':page('empty','/empty/',[group('div',[],[])]),
    'page/story':page('story','/story/',[text('p','Una página sin imágenes')]),
  });
}

export async function inspectCardDesigns({ page: directory, context, owner, draft, draftName, illustratedName, emptyName, screenshots }) {
  const card = name => directory.getByRole('article', { name, exact:true });
  const frame = name => card(name).locator('.site-design-preview[data-state=ready] iframe').contentFrame();
  const heading = frame(illustratedName).getByRole('heading',{name:'Espacios para habitar.', includeHidden:true});
  await heading.waitFor({ state:'attached' });
  assert.deepEqual(await heading.evaluate(el => [
    el.ownerDocument.defaultView.innerWidth, getComputedStyle(el).fontSize,
    getComputedStyle(el.closest('section')).backgroundColor,
  ]), [1200,'72px','rgb(35, 62, 57)']);
  await frame(illustratedName).locator('img').evaluate(el => el.decode());
  await frame(draftName).locator('p').filter({hasText:'Una página sin imágenes'}).waitFor();
  await card(emptyName).locator('.site-design-preview[data-state=empty]').waitFor({ state:'attached' });
  assert.ok(await card(emptyName).locator('.site-wireframe').isVisible());
  assert.equal(await card(emptyName).locator('iframe').count(),0);
  const thumbnail = card(illustratedName).locator('iframe');
  assert.equal(await thumbnail.getAttribute('sandbox'),'allow-same-origin');
  assert.equal(await frame(illustratedName).locator('script,iframe,a[href]').count(),0);
  await directory.mouse.move(0,0);
  if (screenshots) await card(illustratedName).screenshot({path:join(screenshots,'site-design-preview.png'),animations:'disabled'});
  await context.setOffline(true);
  try {
    await directory.reload();
    await frame(draftName).getByText('Una página sin imágenes').waitFor();
  } finally { await context.setOffline(false); }
  await write(owner,draft,{'page/story':page('story','/story/',[text('p','Diseño actualizado')])});
  await directory.reload();
  await frame(draftName).getByText('Diseño actualizado').waitFor();
  await write(owner,draft,{'page/story':page('story','/story/',[])});
  await directory.reload();
  await card(draftName).locator('.site-design-preview[data-state=empty]').waitFor({state:'attached'});
  assert.equal(await card(draftName).locator('iframe').count(),0);

  await write(owner,draft,{pages:['home'],'design/styles':[{selectors:[],selectorsAdd:'body',style:{'background-color':'#204030'}}]});
  await directory.reload();
  const color = await frame(draftName).locator('body').evaluate(el => getComputedStyle(el).backgroundColor);
  assert.equal(color,'rgb(32, 64, 48)');

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1HsAAAAASUVORK5CYII=', 'base64');
  const sha = createHash('sha256').update(png).digest('hex');
  const url = '/api/sites/' + draft + '/assets/' + sha;
  await owner.request(url,{method:'PUT',headers:{'Content-Type':'image/png'},raw:png});
  await write(owner,draft,{'design/styles':[],'page/home':page('home','/',[
    {type:'image',attributes:{src:url,alt:''},style:{width:'320px',height:'160px'}},
  ])});
  await directory.reload();
  const privateImage = frame(draftName).locator('img');
  assert.ok(await privateImage.evaluate(img => img.naturalWidth === 1));
  await context.setOffline(true);
  try {
    await directory.reload();
    assert.ok(await privateImage.evaluate(img => img.naturalWidth === 1));
  } finally { await context.setOffline(false); }
}
