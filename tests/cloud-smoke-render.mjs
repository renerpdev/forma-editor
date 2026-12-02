import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { unstable_dev } from 'wrangler';
import { build } from 'vite';
import { root, scriptError, writeConfig } from '../scripts/cloudflare-cli.mjs';
import { checkPublishedApps, launchPublishedBrowser } from './published-app-checks.mjs';
import { checkPublishedMotion } from './published-motion-checks.mjs';

const source = join(root, 'tests', 'cloud-smoke-render.worker.ts');
const fixture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1HsAAAAASUVORK5CYII=', 'base64');
const sha = createHash('sha256').update(fixture).digest('hex');

async function smoke() {
  const temporary = await mkdtemp(join(tmpdir(), 'forma-render-smoke-'));
  let worker;
  try {
    const assets = join(temporary, 'dist');
    await build({ root, logLevel: 'warn', build: { outDir: assets, emptyOutDir: true, chunkSizeWarningLimit: 2000 } });
    const fontFixture = join(root,'tests/fixtures/forma-test.woff2');
    await copyFile(fontFixture,join(assets,'assets/forma-test.woff2'));
    const config = await writeConfig(temporary, next => {
      next.name = 'forma-local-render-smoke';
      next.main = source;
      next.assets.run_worker_first = ['/api/smoke-render', '/api/sites/smoke/published-preview'];
      next.assets.directory = assets;
      next.r2_buckets = [{ binding: 'FILES', bucket_name: 'forma-smoke' }];
      delete next.d1_databases;
      delete next.triggers;
      delete next.observability;
      delete next.placement;
      return next;
    });
    worker = await unstable_dev(source, { config, local: true, ip: '127.0.0.1', port: 0,
      persistTo: temporary, logLevel: 'error', experimental: { disableExperimentalWarning: true, watch: false } });
    const safety = await worker.fetch('/api/smoke-render?mode=inert-build');
    assert.equal(safety.status,200);
    assert.deepEqual(await safety.json(),{ran:false,hasArchive:true,attempted:[]});
    for (const mode of ['preview', 'production', 'entry', 'local', 'seo-production', 'seo-staging', 'seo-no-map']) {
      const res = await worker.fetch('/api/smoke-render?mode=' + mode);
      assert.equal(res.status, 200, 'Falló Browser Rendering local al preparar ' + mode + '. Revisa el error de Wrangler.');
      const zip = await JSZip.loadAsync(await res.arrayBuffer());
      assert(zip.file('assets/forma-LICENSE.txt'), 'The exported Forma runtime must include its license');
      for (const name of ['anime.min.js', 'animaciones.js', 'anime-LICENSE.txt']) {
        assert.equal(zip.file('assets/' + name), null, 'Sites without motion should omit ' + name);
      }
      const configured = mode.startsWith('seo-');
      const home = await zip.file('index.html').async('string');
      assert.ok(home.includes(mode === 'entry' ? 'Diseño publicado' : 'Edición de prueba'));
      const authorHead = '<style data-author-home>h1 { color: navy; }</style>\n<script src="https://cdn.example.test/analytics.js" defer></script>';
      const authorBody = '<script data-author-body>window.__formaSnippetRan = true;</script>\n<aside data-author-end>Fin del sitio</aside>';
      assert(home.indexOf(authorHead)>home.indexOf('assets/interacciones.js') && home.indexOf(authorHead)<home.indexOf('</head>'),
        'The complete head fragment must follow the shared head in its original order.');
      assert(home.includes(authorBody+'</body>') || home.includes(authorBody+'\n</body>'));
      assert(home.includes('rel="canonical" href="https://preferred.example.test/portada/"'));
      assert(home.includes('property="og:title" content="Invitación &amp; agenda"'));
      assert(home.includes('property="og:description" content="Una &quot;portada&quot; compartida."'));
      assert(home.includes('property="og:image" content="https://media.example.test/share.png"'));
      const entry = await zip.file('noticias/visible/index.html').async('string');
      assert.ok(entry.includes(['preview', 'entry'].includes(mode) ? 'Resumen en revisión' : 'Resumen publicado'));
      assert(entry.includes('property="og:title" content="Una noticia — Smoke"'));
      assert(entry.includes('property="og:description" content="'+(['preview','entry'].includes(mode)?'Resumen en revisión':'Resumen publicado')+'"'));
      const base = configured ? 'https://canonical.example.test/revista' : 'https://sitio.example.test';
      assert(entry.includes('rel="canonical" href="' + base + '/noticias/visible/"'));
      assert.equal(home.includes('name="google-site-verification" content="test_google-id_19"'), configured && mode !== 'seo-staging');
      assert.equal(entry.includes('name="google-site-verification"'), false);
      assert(entry.includes('data-author-news') && entry.includes('data-author-news-end') && !entry.includes('data-author-home'));
      const missing = await zip.file('404.html').async('string');
      const privatePage = await zip.file('archivo/index.html').async('string');
      assert(privatePage.includes('const external = "https://cdn.example.test/api/sites/elsewhere/assets/'+sha+'";'));
      for (const html of [missing,privatePage]) assert(html.includes('name="robots" content="noindex"'));
      assert(missing.includes('data-author-404') && !missing.includes('data-author-news'));
      const robots = await zip.file('robots.txt').async('string');
      assert.equal(home.includes('name="robots" content="noindex"'), mode === 'preview');
      if (mode === 'preview') assert.equal(robots, 'User-agent: *\nDisallow: /\n');
      if (configured) {
        assert(robots.includes('Disallow: /interno/') && robots.includes('User-agent: GPTBot'));
        assert.equal(await zip.file('llms.txt').async('string'),'# Revista\n\n[Inicio](https://sitio.example.test/)\n');
      } else assert.equal(zip.file('llms.txt'),null);
      const hasMap = mode !== 'preview' && mode !== 'seo-no-map';
      assert.equal(Boolean(zip.file('sitemap.xml')), hasMap);
      assert.equal(robots.includes('Sitemap: https://sitio.example.test/sitemap.xml'),hasMap);
      if (hasMap) {
        const sitemap = await zip.file('sitemap.xml').async('string');
        assert(sitemap.includes('<loc>'+base+'/noticias/visible/</loc>'));
        assert(!sitemap.includes('/archivo/') && !sitemap.includes('/404.html'));
      }
      assert.equal(Boolean(zip.file('noticias/borrador/index.html')), mode === 'preview');
      if (mode !== 'preview' && mode !== 'local' && mode !== 'seo-staging') {
        assert.ok(home.includes('https://forma.example.test/media/published/smoke/' + sha));
        assert(privatePage.includes("url('https://forma.example.test/media/published/smoke/"+sha+"')"));
        assert(privatePage.includes('data-own-src src="https://forma.example.test/media/published/smoke/'+sha+'"'));
      } else {
        const path = Object.keys(zip.files).find(name => /^assets\/archivo-\d+\.png$/.test(name));
        assert.ok(path && home.includes(path), 'La imagen debe viajar en el ZIP para ' + mode + '.');
        assert.deepEqual(await zip.file(path).async('nodebuffer'), fixture);
        assert(privatePage.includes("url('../"+path+"')"),'Managed media in author CSS should be portable without changing other source text.');
        assert(privatePage.includes('data-own-src src="../'+path+'"'));
        assert.ok(!home.includes('localhost:'));
      }
      console.log('✓ HTML, entradas de CMS e imagen verificados para ' + mode + '.');
    }
    const cms = await worker.fetch('/api/smoke-render?mode=cms-visibility');
    assert.equal(cms.status,200);
    const visibleEntries = await JSZip.loadAsync(await cms.arrayBuffer());
    assert.equal(visibleEntries.file('noticias/retirada/index.html'),null);
    assert((await visibleEntries.file('noticias/visible/index.html').async('string')).includes('name="robots" content="noindex"'));
    assert(!(await visibleEntries.file('sitemap.xml').async('string')).includes('/noticias/'));
    await checkPublishedApps(worker);
    console.log('Verified published apps, consent, maps and both form widgets with isolated providers.');
    const browser = await launchPublishedBrowser();
    try { await checkPublishedMotion(worker, browser); }
    finally { await browser.close(); }
    console.log('Verified Anime.js playback on staging, production, CMS-only publication and the private snapshot preview.');
    const font = await readFile(fontFixture), fontHash = createHash('sha256').update(font).digest('hex');
    for (const env of ['production','staging']) {
      const res = await worker.fetch('/api/smoke-render?mode=fonts-'+env);
      assert.equal(res.status,200);
      const zip = await JSZip.loadAsync(await res.arrayBuffer());
      const css = await zip.file('assets/estilos.css').async('string');
      assert(css.includes('@font-face') && css.includes('font-family:"Estudio A"') && css.includes('font-weight:700;'));
      assert(css.includes('font-style:italic') && css.includes('font-display:swap') && css.includes('unicode-range:U+0041'));
      assert(css.includes('--forma-font-estudio-a:"Estudio A", "Georgia", serif'));
      assert(css.includes('url("fonts/'+fontHash+'.woff2")') && !css.includes('/assets/'+fontHash) && !css.includes('/media/published/smoke/'+fontHash));
      assert.deepEqual(await zip.file('assets/fonts/'+fontHash+'.woff2').async('nodebuffer'),font);
      assert.equal(Object.keys(zip.files).filter(name=>name.endsWith('.woff2')).length,1);
      assert.equal(await zip.file('assets/fonts/estudio-a-LICENSE.txt').async('string'),'Forma font fixture license');
    }
    console.log('Verified same-site font bytes, CSS fallbacks, Unicode ranges and the license in both publication environments.');
  } finally {
    try { if (worker) await worker.stop(); }
    finally { await rm(temporary, { recursive: true, force: true }); }
  }
}
smoke().catch(scriptError);
