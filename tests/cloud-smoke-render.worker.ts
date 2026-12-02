import { render } from '../cloud/render';
import type { Env } from '../cloud/types';
import { assemble, type DocumentMap } from '../shared/documents';
import { selectManifest } from '../shared/releaseManifest';
import { publishedAppsKey, type PublishedSiteApps } from '../shared/publishedSiteApps';
import type { PagePublicationSettings } from '../shared/pageSettings';
import puppeteer from '@cloudflare/puppeteer';

const site = 'smoke';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1HsAAAAASUVORK5CYII=', 'base64');

function page(id: string, path: string, components: object[], publication: PagePublicationSettings, collectionId?: string) {
  const formaPage = { id, path, name: id, seoTitle: 'Título ' + id, description: 'Descripción ' + id, collectionId,
    ...(id === 'missing' && { kind: 'not-found' }), ...publication };
  return { id, name: id, frames: [{ component: { type: 'wrapper', formaPage, components } }] };
}

function snapshot(sha: string, heading: string, summary: string, origin: string): DocumentMap {
  const serialize = JSON.stringify;
  return {
    settings: serialize({ name: 'Smoke', hosting: 'static', domain: '' }),
    pages: serialize(['home', 'noticias', 'private', 'missing']),
    'page/home': serialize(page('home', '/', [
      { type: 'text', tagName: 'h1', components: heading },
      { type: 'image', attributes: { src: '/api/sites/' + site + '/assets/' + sha, alt: 'Imagen de prueba' } },
    ], {
      customCode: {
        head: '<style data-author-home>h1 { color: navy; }</style>\n<script src="https://cdn.example.test/analytics.js" defer></script>',
        body: '<script data-author-body>window.__formaSnippetRan = true;</script>\n<aside data-author-end>Fin del sitio</aside>',
      },
      canonicalUrl:'https://preferred.example.test/portada/',
      openGraph:{title:'Invitación & agenda',description:'Una "portada" compartida.',image:'https://media.example.test/share.png'},
    })),
    'page/noticias': serialize(page('noticias', '/noticias/', [], {
      customCode:{head:'<meta data-author-news name="theme-color" content="#112233">',body:'<footer data-author-news-end>Noticias</footer>'},
    }, 'noticias')),
    'page/private': serialize(page('private','/archivo/',[],{noIndex:true,customCode:{
      body:`<style data-media-test>main { background-image: url('/api/sites/smoke/assets/${sha}'); }</style>\n<img data-own-src src="${origin}/api/sites/smoke/assets/${sha}">\n<script data-external-test>const external = "https://cdn.example.test/api/sites/elsewhere/assets/${sha}";</script>`,
    }})),
    'page/missing': serialize(page('missing','/404.html',[],{customCode:{body:'<aside data-author-404>Ayuda</aside>'}})),
    collections: serialize(['noticias']),
    'schema/noticias': serialize({ id: 'noticias', name: 'Noticias', fields: [{ key:'title',name:'Título', type:'text' }] }),
    'entries/noticias': serialize(['visible', 'borrador']),
    'entry/noticias/visible': serialize({ id: 'visible', slug: 'visible', values: { title:'Una noticia', summary } }),
    'entry/noticias/borrador': serialize({ id: 'borrador', slug: 'borrador', values: {} }),
  };
}

function motionDesign(distance: number, title: string): DocumentMap {
  // This is the persisted format written by the previous animation engine.
  const button = { type: 'default', tagName: 'button', attributes: { type: 'button' }, components: 'Play animation',
    formaInteractions: [{
      id: 'move', name: 'Move and fade', trigger: 'click', eventName: 'forma:activate', enabled: true,
      device: 'all', repeat: 0, alternate: false, actions: [
        { id: 'slide', property: 'x', from: 0, to: distance, start: 0, duration: 0.65, ease: 'power2.inOut' },
        { id: 'fade', property: 'opacity', from: 100, to: 40, start: 0, duration: 0.65, ease: 'none' },
      ],
    }],
  };
  return {
    settings: JSON.stringify({ name: 'Motion smoke', domain: '', hosting: 'static' }),
    pages: JSON.stringify(['home', 'news', 'about']),
    'page/home': JSON.stringify(page('home', '/', [
      { type: 'text', tagName: 'h1', components: 'Animation preview' }, button,
      { type: 'default', tagName: 'nav', components: [
        { type: 'link', attributes: { 'data-forma-page': 'news', href: '/news/article/' }, components: 'View article' },
      ] },
    ], {})),
    'page/news': JSON.stringify(page('news', '/news/', [
      { type: 'text', tagName: 'h1', attributes: { 'data-forma-bind-text': 'title' }, components: 'Article' }, button,
    ], {}, 'news')),
    'page/about': JSON.stringify(page('about', '/about/', [{ type: 'text', tagName: 'h1', components: 'Static page' }], {})),
    collections: '["news"]',
    'schema/news': JSON.stringify({ id: 'news', name: 'News', fields: [{ key: 'title', name: 'Title', type: 'text' }] }),
    'entries/news': '["article"]',
    'entry/news/article': JSON.stringify({ id: 'article', slug: 'article', values: { title } }),
  };
}

async function motionPublication(env: Env, mode: string) {
  const entries = ['entry/news/article'];
  const previous = selectManifest(motionDesign(36, 'Published article'), undefined, { scope: 'site', entries });
  const selection = selectManifest(motionDesign(96, 'Updated article'), previous, {
    scope: mode === 'motion-entry' ? 'entry' : 'site', entries,
  });
  if (mode === 'motion-snapshot') return Response.json({ snapshot: assemble(selection) });
  const bindings = { ...env, APP_ORIGIN: 'https://forma.example.test' };
  const output = await render(bindings, site, selection, 'motion.example.test', mode !== 'motion-staging');
  return new Response(output.bytes, { headers: { 'Content-Type': 'application/zip' } });
}

async function inertBuild(env: Env) {
  const browser = await puppeteer.launch(env.BROWSER);
  const attempted: string[] = [];
  try {
    const tab = await browser.newPage();
    const origin = 'https://build-fixture.forma.invalid';
    await tab.setRequestInterception(true);
    tab.on('request', async request => {
      const url = new URL(request.url());
      if (['about:', 'data:', 'blob:'].includes(url.protocol)) { await request.continue(); return; }
      if (url.origin !== origin) {
        if (url.protocol === 'http:' || url.protocol === 'https:') attempted.push(url.hostname);
        await request.abort();
        return;
      }
      const response = await env.ASSETS.fetch(new Request(new URL(url.pathname, origin)));
      await request.respond({status:response.status,contentType:response.headers.get('Content-Type') ?? 'text/plain',
        body:Buffer.from(await response.arrayBuffer())});
    });
    await tab.goto(origin + '/render-shell.html', {waitUntil:'networkidle0'});
    const backup = assemble({
      settings:JSON.stringify({name:'Probe',domain:'',hosting:'static'}),pages:'["home"]',
      'page/home':JSON.stringify(page('home','/',[],{customCode:{
        head:'<script>top.postMessage("forma-inert-smoke","*");</script><link rel="stylesheet" href="https://css.fixture.invalid/custom.css">',
        body:'<script src="https://js.fixture.invalid/custom.js"></script>',
      }})),
    });
    const result = await tab.evaluate(async backup => {
      let ran = false;
      window.addEventListener('message', event => { if (event.data === 'forma-inert-smoke') ran = true; });
      const archive = await (window as any).formaRender(backup, '', '', 'smoke', false, {apps:{
        googleTagIds:['G-INERT'],metaPixel:{pixelId:'123456789',waitForConsent:false}, googleMapsKey:'AIza'+'M'.repeat(35),
      }});
      await new Promise(resolve => setTimeout(resolve, 20));
      return {ran,hasArchive:typeof archive === 'string' && archive.length > 0};
    },backup);
    return Response.json({...result,attempted});
  } finally { await browser.close(); }
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/sites/smoke/published-preview') return motionPublication(env, 'motion-snapshot');
    const mode = url.searchParams.get('mode') ?? '';
    if (['motion-staging', 'motion-production', 'motion-entry'].includes(mode)) return motionPublication(env, mode);
    if (mode === 'inert-build') return inertBuild(env);
    if (!['preview', 'production', 'entry', 'local', 'seo-production', 'seo-staging', 'seo-no-map', 'apps-turnstile', 'apps-recaptcha','fonts-production','fonts-staging','cms-visibility'].includes(mode))
      return new Response(null, { status: 404 });
    const digest = await crypto.subtle.digest('SHA-256', png);
    const sha = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
    await env.FILES.put('assets/' + site + '/' + sha, png, { httpMetadata: { contentType: 'image/png' } });
    const visible = 'entry/noticias/visible';
    const local = mode === 'local';
    const applicationOrigin = local ? 'http://localhost:8787' : 'https://forma.example.test';
    const previous = selectManifest(snapshot(sha, 'Diseño publicado', 'Resumen publicado', applicationOrigin), undefined, { scope: 'site', entries: [visible] });
    const current = snapshot(sha, 'Edición de prueba', 'Resumen en revisión', applicationOrigin);
    if (mode.startsWith('fonts-')) {
      const font = await (await env.ASSETS.fetch(new Request('https://fixture.forma.invalid/assets/forma-test.woff2'))).arrayBuffer();
      const fontHash = [...new Uint8Array(await crypto.subtle.digest('SHA-256',font))].map(n=>n.toString(16).padStart(2,'0')).join('');
      await env.FILES.put('assets/'+site+'/'+fontHash,font,{httpMetadata:{contentType:'font/woff2'}});
      const files = [{src:'/api/sites/'+site+'/assets/'+fontHash,format:'woff2',size:font.byteLength,subset:'latin',unicodeRange:'U+0041'}];
      current.settings = JSON.stringify({...JSON.parse(current.settings),fonts:[{
        id:'estudio-a',name:'Estudio A',source:'google',fallback:['Georgia','serif'],license:{name:'Test',text:'Forma font fixture license'},
        faces:[{weight:400,style:'normal',display:'swap',files},{weight:700,style:'italic',display:'swap',files}],
      }]});
    }
    if (mode.startsWith('apps-')) {
      const turnstile = mode === 'apps-turnstile';
      const apps: PublishedSiteApps = { formEndpoint:'https://receiver.example.test/api/public/forms/smoke', apps:{
        googleTagIds:['G-STUDIO42','AW-1234','GTM-CONTAINER42'], googleMapsKey:'AIza'+'M'.repeat(35),
        metaPixel:{pixelId:'123456789',waitForConsent:turnstile},
        forms:{captcha:turnstile ? 'turnstile' : 'recaptcha',siteKey:'sitekey-fixture'},
      }};
      current[publishedAppsKey] = JSON.stringify(apps);
      const input = (name:string,value:string,type='hidden') => ({type:'default',tagName:'input',attributes:{name,value,type}});
      const submit = {type:'default',tagName:'button',attributes:{type:'submit'},components:'Enviar'};
      current['page/home'] = JSON.stringify(page('home','/',[
        {type:'default',tagName:'div',attributes:{'data-widget':'google-map','data-map-lat':'-34.9','data-map-lng':'-56.2','data-map-zoom':'12'}},
        {type:'default',tagName:'form',attributes:{'data-form-name':'Contacto'},components:[
          input('email','','email'),input('tema','a'),input('tema','b'),input('reset','opción'),submit,
        ]},
        {type:'default',tagName:'form',attributes:{action:'https://external.example.test/list',method:'get'},components:[input('q','original'),submit]},
      ],{}));
    }
    if (mode.startsWith('seo-') || mode === 'entry') {
      current.settings = JSON.stringify({ ...JSON.parse(current.settings), seo: {
        googleVerification:'test_google-id_19', canonicalBase:'https://canonical.example.test/revista/',
        sitemapUsesCanonical:true, generateSitemap:mode !== 'seo-no-map', indexStaging:true,
        allowAiTraining:false, robotsText:'User-agent: *\nDisallow: /interno/',
        llmsText:'# Revista\n\n[Inicio](https://sitio.example.test/)\n',
      } });
    }
    const entries = mode === 'preview' ? [visible, 'entry/noticias/borrador'] : mode === 'entry' ? [visible] : [];
    const selection = selectManifest(current, previous, { scope: mode === 'entry' ? 'entry' : 'site', entries });
    if (mode === 'cms-visibility') {
      selection[visible] = JSON.stringify({...JSON.parse(selection[visible]),noIndex:true});
      selection['entry/noticias/archive'] = JSON.stringify({id:'archive',slug:'retirada',archived:true,values:{title:'Archivada'}});
      selection['entries/noticias'] = JSON.stringify(['visible','archive']);
    }
    // Reserved URLs exercise origin selection in the renderer. Production bindings never enter this Worker.
    const bindings = { ...env, APP_ORIGIN: applicationOrigin, LOCAL_MAIL: local ? '1' : '0' };
    const output = await render(bindings, site, selection, 'sitio.example.test', mode !== 'preview' && mode !== 'seo-staging' && mode !== 'fonts-staging');
    return new Response(output.bytes, { headers: { 'Content-Type': 'application/zip' } });
  },
};
