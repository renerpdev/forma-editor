import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { mock } from 'node:test';
import JSZip from 'jszip';
import { VercelApi } from '../cloud/vercelApi.ts';

const { dependencies: { lenis: lenisVersion } } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

// Only serve files referenced by the real deployment payload, with the actual bytes sent by upload().
async function publicationFiles(worker, mode) {
  const response = await worker.fetch('/api/smoke-render?mode=motion-' + mode);
  assert.equal(response.status, 200, mode + ' render failed');
  const archive = await JSZip.loadAsync(await response.arrayBuffer());
  const uploaded = new Map(), files = new Map();
  const provider = mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url.origin, 'https://api.vercel.com');
    assert.equal(init.method, 'POST');
    if (url.pathname === '/v2/files') {
      uploaded.set(init.headers.get('x-vercel-digest'), Buffer.from(init.body));
      return new Response(null, { status: 200 });
    }
    assert.equal(url.pathname, '/v13/deployments');
    const payload = JSON.parse(init.body);
    assert.equal(payload.target, mode === 'staging' ? undefined : 'production');
    const output = payload.projectSettings.outputDirectory + '/';
    for (const ref of payload.files) {
      assert(ref.file.startsWith(output) && uploaded.has(ref.sha), 'Missing published file ' + ref.file);
      files.set(ref.file.slice(output.length), uploaded.get(ref.sha));
    }
    return Response.json({ id: 'dpl-smoke', readyState: 'READY' });
  });
  try {
    const api = new VercelApi('test-only');
    const link = { accountId: 'smoke', teamId: 'smoke', projectId: 'fixture', projectName: 'fixture', domain: 'motion.example.test' };
    const refs = await api.upload(archive, link.teamId);
    await api.deploy(link, link.projectName, refs, mode === 'staging' ? 'preview' : 'production', mode);
    return files;
  } finally { provider.mock.restore(); }
}

async function playAndMeasure(button, distance) {
  const initial = await button.evaluate(element => [getComputedStyle(element).transform, getComputedStyle(element).opacity]);
  assert.deepEqual(initial, ['none', '1']);
  await button.click();
  const samples = await button.evaluate((element, destination) => new Promise(resolve => {
    const frames = [];
    const started = performance.now();
    function sample() {
      const style = getComputedStyle(element);
      const x = style.transform === 'none' ? 0 : new DOMMatrixReadOnly(style.transform).m41;
      const opacity = Number(style.opacity);
      frames.push({ x, opacity });
      if ((Math.abs(x - destination) < 0.05 && Math.abs(opacity - 0.4) < 0.001) || performance.now() - started > 3000) {
        resolve(frames);
      } else requestAnimationFrame(sample);
    }
    sample();
  }), distance);
  assert(samples.some(({ x, opacity }) => x > 0 && x < distance && opacity > 0.4 && opacity < 1),
    'The browser must paint an intermediate translation and opacity after the click');
  assert(Math.abs(samples.at(-1).x - distance) < 0.05, 'Final translation: ' + samples.at(-1).x);
  assert(Math.abs(samples.at(-1).opacity - 0.4) < 0.001, 'Final opacity: ' + samples.at(-1).opacity);
}

const motionAssets = ['assets/anime.min.js', 'assets/animaciones.js'];

async function checkAnimatedPage(page, base, relative, distance) {
  const scripts = await page.locator('script[src]').evaluateAll(nodes => nodes.map(node => node.getAttribute('src')));
  assert.deepEqual(scripts.filter(src => motionAssets.some(file => src.endsWith(file))), motionAssets.map(file => relative + file));
  const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map(resource => resource.name));
  for (const file of motionAssets) assert(loaded.includes(base + file), 'The published page must download ' + file);
  await playAndMeasure(page.getByRole('button', { name: 'Play animation' }), distance);
}

async function checkPrivatePreview(context, workerOrigin) {
  const user = { id: 'reviewer', name: 'Reviewer', email: 'reviewer@example.test', emailVerified: true };
  const workspace = { id: 'reviewer', name: 'Test workspace', role: 'reviewer', createdAt: '2026-01-01' };
  const site = { id: 'smoke', name: 'Motion smoke', pages: 3, workspaceId: workspace.id, role: 'reviewer',
    createdAt: workspace.createdAt, updatedAt: workspace.createdAt };
  const account = new Map([
    ['/api/session', { user, google: false, github: false }],
    ['/api/workspaces', { workspaces: [workspace] }],
    ['/api/workspaces/reviewer', { ...workspace, sites: [site], folders: [] }],
    ['/api/sites/smoke', site],
  ]);
  await context.route(workerOrigin + '/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (account.has(path)) return route.fulfill({ json: account.get(path) });
    return route.fallback();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const snapshot = page.waitForResponse(workerOrigin + '/api/sites/smoke/published-preview');
  await page.goto(workerOrigin + '/#/sitios/smoke/preview');
  assert.equal((await snapshot).status(), 200);
  const frame = page.frameLocator('iframe[title="Vista previa de la página"]');
  await frame.getByRole('heading', { name: 'Animation preview' }).waitFor();
  assert.equal(await frame.locator('html.lenis').evaluate(root => root.ownerDocument.defaultView.lenisVersion), lenisVersion);
  await playAndMeasure(frame.getByRole('button', { name: 'Play animation' }), 96);
  await frame.getByRole('link', { name: 'View article' }).click();
  await frame.getByRole('heading', { name: 'Updated article' }).waitFor();
  await playAndMeasure(frame.getByRole('button', { name: 'Play animation' }), 96);
  assert.deepEqual(errors, []);
  await page.close();
}

export async function checkPublishedMotion(worker, browser) {
  const publications = new Map();
  const animeLicense = await readFile(new URL('../node_modules/animejs/LICENSE.md', import.meta.url), 'utf8');
  const animeNotices = await readFile(new URL('../public/ANIMEJS_NOTICES.txt', import.meta.url), 'utf8');
  const formaLicense = await readFile(new URL('../LICENSE', import.meta.url), 'utf8');
  const lenisLicense = await readFile(new URL('../node_modules/lenis/LICENSE', import.meta.url), 'utf8');
  assert(animeNotices.includes(animeLicense.trim()), 'The published notices must preserve the package license');
  for (const mode of ['staging', 'production', 'entry']) {
    const files = await publicationFiles(worker, mode);
    for (const [name, license] of [['anime', animeNotices], ['forma', formaLicense], ['lenis', lenisLicense]]) {
      assert.equal(files.get('assets/' + name + '-LICENSE.txt')?.toString().trim(), license.trim());
    }
    assert(files.get('assets/anime.min.js')?.toString().includes(animeNotices.trim()));
    assert.equal(files.has('assets/gsap.min.js'), false);
    publications.set(mode, files);
  }
  const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', txt: 'text/plain' };
  const server = createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const [mode, ...segments] = pathname.slice(1).split('/');
    const path = segments.join('/') + (pathname.endsWith('/') ? 'index.html' : '');
    const bytes = publications.get(mode)?.get(path);
    response.writeHead(bytes ? 200 : 404, { 'Content-Type': mime[path.split('.').at(-1)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store' });
    response.end(bytes);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    const workerOrigin = 'http://127.0.0.1:' + worker.port;
    const context = await browser.newContext({ reducedMotion: 'no-preference' });
    try {
      const external = [];
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (!['http:', 'https:'].includes(url.protocol) || url.origin === origin || url.origin === workerOrigin) return route.continue();
        external.push(url.origin);
        return route.abort();
      });
      for (const mode of publications.keys()) {
        const page = await context.newPage();
        const errors = [], base = origin + '/' + mode + '/';
        page.on('pageerror', error => errors.push(error.message));
        const distance = mode === 'entry' ? 36 : 96;
        await page.goto(base);
        await checkAnimatedPage(page, base, '', distance);
        await page.getByRole('link', { name: 'View article' }).click();
        await page.getByRole('heading', { name: 'Updated article' }).waitFor();
        await checkAnimatedPage(page, base, '../../', distance);
        await page.goto(base + 'about/');
        await page.getByRole('heading', { name: 'Static page' }).waitFor();
        assert.equal(await page.locator('html.lenis').evaluate(root => root.ownerDocument.defaultView.lenisVersion), lenisVersion);
        const scripts = await page.locator('script[src]').evaluateAll(nodes => nodes.map(node => new URL(node.src).pathname));
        assert.deepEqual(scripts, ['/' + mode + '/assets/interacciones.js']);
        const downloads = await page.evaluate(() => performance.getEntriesByType('resource').map(resource => resource.name));
        for (const file of motionAssets) assert(!downloads.includes(base + file), 'Static pages should omit ' + file);
        assert.equal(await page.evaluate(() => typeof window.anime), 'undefined');
        assert.deepEqual(errors, []);
        await page.close();
      }
      await checkPrivatePreview(context, workerOrigin);
      assert.deepEqual(external, [], 'Published motion and the private preview must run without external requests');
    } finally { await context.close(); }
  } finally { await new Promise(resolve => server.close(resolve)); }
}
