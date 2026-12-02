import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const { dependencies: { lenis: lenisVersion } } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const clickName = 'Play saved sequence', hoverName = 'Hover for opacity';
const action = (property, from, to, start, duration, ease) => ({ id: property, property, from, to, start, duration, ease });

// Serialized as an existing project would have saved it, independently of current creation defaults.
const clickSequence = {
  id: 'click-sequence', name: 'Saved click sequence', trigger: 'click', eventName: 'forma:activate',
  enabled: true, device: 'all', repeat: 1, alternate: true, actions: [
    action('x', 0, 64, 0, 1, 'none'),
    action('y', 24, 16, 0.5, 0.5, 'none'),
    action('rotation', 0, 32, 0, 1, 'power2.out'),
    action('scale', 100, 120, 0, 1, 'back.out(1.4)'),
    action('opacity', 100, 40, 0, 1, 'none'),
  ],
};
const hoverSequence = {
  ...clickSequence, id: 'hover-sequence', name: 'Saved hover sequence', trigger: 'hover', repeat: 0, alternate: false,
  actions: [action('opacity', 30, 65, 0, 0.6, 'none')],
};

const flipSequence = { ...hoverSequence, id: 'flip-card', name: 'Flip card', actions: [action('rotationY', 0, 180, 0, .35, 'power2.inOut')] };
const writingSequence = { ...clickSequence, id: 'typewriter', name: 'Typewriter', repeat: 0, alternate: false,
  actions: [action('typewriter', 0, 100, 0, .6, 'none')] };

function savedPage(id, path, customCode) {
  const text = content => [{ type: 'textnode', content }];
  const control = (label, interaction) => ({
    type: 'text', tagName: 'button', attributes: { type: 'button' }, classes: ['motion-sample'],
    components: text(label), formaInteractions: [interaction],
  });
  return { id, name: id, frames: [{ component: {
    type: 'wrapper', formaPage: { id, name: id, path, seoTitle: '', description: '', customCode },
    components: [
      control(clickName, clickSequence), control(hoverName, hoverSequence),
      { type: 'link', tagName: 'a', attributes: { href: '/scripted/', 'data-forma-page': 'scripted' }, components: text('Scripted page') },
      { type: 'link', tagName: 'a', attributes: { href: '#' + id + '-destination' }, components: text('Skip to destination') },
      { tagName: 'div', classes: ['nested-scroll'], components: [{ tagName: 'p', classes: ['long-content'], components: text('Nested content') }] },
      { type: 'text', tagName: 'h2', attributes: { id: id + '-destination', tabindex: '-1' }, classes: ['destination'], components: text('Destination') },
      { type: 'text', tagName: 'h2', components: text('A typed heading'), formaInteractions: [writingSequence] },
      { tagName: 'article', attributes: { 'data-forma-flip-card': '', tabindex: '0' }, formaInteractions: [flipSequence], components: [
        { tagName: 'div', attributes: { 'data-forma-flip-rotor': '' }, components: [
          { type: 'text', tagName: 'div', attributes: { 'data-forma-flip-face': 'front' }, components: text('Front of card') },
          { type: 'text', tagName: 'div', attributes: { 'data-forma-flip-face': 'back' }, components: text('Card description') },
        ] },
      ] },
    ],
  } }] };
}

async function openSavedProject(browser, errors) {
  const owner = new Browser(), site = randomUUID();
  await register(owner, 'motion-' + runId + '@example.test', randomBytes(24).toString('base64url'));
  await owner.request('/api/sites', { method: 'POST', status: 201, data: { id: site, workspaceId: owner.id, name: 'Motion' } });
  const rows = {
    settings: { name: 'Motion', domain: 'motion.example.test', hosting: 'static' }, pages: ['home', 'scripted'],
    'page/home': savedPage('home', '/'),
    'page/scripted': savedPage('scripted', '/scripted/', { body: '<script>document.body.dataset.scripted = "ready";</script>' }),
    'design/styles': [
      { selectors: ['motion-sample'], style: { display: 'block', width: '180px', height: '48px', margin: '28px', opacity: '0.82' } },
      { selectors: ['nested-scroll'], style: { height: '90px', overflow: 'auto' } },
      { selectors: ['long-content'], style: { height: '600px' } },
      { selectors: ['destination'], style: { 'margin-top': '300vh' } },
    ],
  };
  await owner.request('/api/sites/' + site + '/sync', { method: 'POST', data: {
    id: randomUUID(), edits: Object.entries(rows).map(([key, value]) => edit(key, 0, value)),
  } });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([...owner.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.install();
  await page.goto(origin + '/#/sitios/' + site + '/diseno');
  return page;
}

function readPose(element) {
  const style = getComputedStyle(element);
  const matrix = style.transform === 'none' ? new DOMMatrix() : new DOMMatrix(style.transform);
  return { x: matrix.e, y: matrix.f, angle: Math.atan2(matrix.b, matrix.a) * 180 / Math.PI,
    scale: Math.hypot(matrix.a, matrix.b), opacity: Number(style.opacity) };
}

function near(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected} ± ${tolerance}, got ${actual}`);
}

function checkPose(pose, t) {
  const remaining = 1 - t;
  near(pose.x, 64 * t, 0.1, 'horizontal position');
  near(pose.y, t < 0.5 ? 0 : 24 - 8 * (2 * t - 1), 0.1, 'delayed vertical position');
  near(pose.angle, 32 * (1 - remaining ** 3), 0.1, 'decelerating rotation');
  near(pose.scale, 1 + 0.2 * (1 + 1.4 * remaining ** 2 - 2.4 * remaining ** 3), 0.003, 'overshooting scale');
  near(pose.opacity, 1 - 0.6 * t, 0.003, 'opacity');
}

async function pauseClock(page) {
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 60_000)));
}

async function checkEditor(page) {
  const frame = page.frameLocator('iframe.gjs-frame:visible').first();
  assert.equal(await frame.locator('html').evaluate(root => root.ownerDocument.defaultView.lenisVersion), undefined);
  const target = button(frame, clickName);
  await target.click();
  const original = await target.evaluate(readPose);
  const inspector = page.getByRole('complementary', { name: 'Inspector de propiedades' });
  await button(inspector, 'Interacciones').click();
  await inspector.getByRole('button', { name: /Saved click sequence/ }).click();
  const timeline = page.getByRole('region', { name: 'Línea de tiempo de la interacción' });
  const ruler = timeline.getByRole('slider', { name: 'Posición de reproducción' });
  const play = button(timeline, 'Reproducir animación'), pause = button(timeline, 'Pausar animación');
  const speed = timeline.getByRole('combobox', { name: 'Velocidad de reproducción' });
  await ruler.waitFor();
  await pauseClock(page);
  const bounds = await ruler.boundingBox(), span = Number(await ruler.getAttribute('max'));
  for (const wanted of [0.25, 0.75, 0.25]) {
    await ruler.click({ position: { x: Math.round(bounds.width * wanted / span), y: bounds.height / 2 } });
    const t = Number(await ruler.inputValue());
    near(t, wanted, 0.04, 'scrub time in seconds');
    checkPose(await target.evaluate(readPose), t);
  }
  await button(timeline, 'Ir al final').click();
  checkPose(await target.evaluate(readPose), 1);
  await play.click();
  await page.clock.runFor(240);
  near((await target.evaluate(readPose)).x, 64 * 0.24, 2, 'play from the end should restart the sequence');
  await pause.click();
  await button(timeline, 'Ir al inicio').click();
  await speed.selectOption('0.5');
  await play.click();
  await page.clock.runFor(400);
  const slowTime = Number(await ruler.inputValue());
  near(slowTime, 0.2, 0.035, 'half speed');
  const slowPose = await target.evaluate(readPose);
  near(slowPose.x / 64, slowTime, 0.006, 'transport time');
  checkPose(slowPose, slowPose.x / 64);
  await pause.click();
  const paused = await target.evaluate(readPose);
  await page.clock.runFor(250);
  assert.deepEqual(await target.evaluate(readPose), paused);
  await speed.selectOption('2');
  await play.click();
  await page.clock.runFor(200);
  near(Number(await ruler.inputValue()) - slowTime, 0.4, 0.06, 'double speed');
  await page.clock.runFor(1050);
  assert(await play.isVisible(), 'Playback should stop after the reverse iteration.');
  checkPose(await target.evaluate(readPose), 0);
  await button(timeline, 'Cerrar línea de tiempo').click();
  assert.deepEqual(await target.evaluate(readPose), original, 'Closing the timeline should restore the authored styles.');
  await page.clock.resume();
}

async function checkTriggers(scope) {
  // Observe actual animation frames in both preview sandboxes and when opening the exported file.
  async function waitForPose(target, matches, label) {
    const deadline = performance.now() + 5000;
    let pose;
    do {
      pose = await target.evaluate(readPose);
      if (matches(pose)) return pose;
      await new Promise(resolve => setTimeout(resolve, 16));
    } while (performance.now() < deadline);
    assert.fail(label + ': ' + JSON.stringify(pose));
  }
  const click = button(scope, clickName), hover = button(scope, hoverName);
  await click.click();
  const started = performance.now();
  const middle = await waitForPose(click, p => p.x > 16 && p.x < 46, 'forward interaction');
  checkPose(middle, middle.x / 64);
  await waitForPose(click, p => p.x > 59, 'forward end');
  const reverse = await waitForPose(click, p => p.x < 48 && p.x > 16, 'reverse interaction');
  checkPose(reverse, reverse.x / 64);
  checkPose(await waitForPose(click, p => p.x === 0, 'reverse end'), 0);
  near((performance.now() - started) / 1000, 2, 0.5, 'duration of both iterations in seconds');

  const original = await hover.evaluate(readPose);
  near(original.opacity, 0.82, 0.001, 'authored opacity');
  await hover.hover();
  await waitForPose(hover, p => p.opacity > 0.4 && p.opacity < 0.56, 'hover midpoint');
  await waitForPose(hover, p => Math.abs(p.opacity - 0.65) < 0.001, 'hover end');
  await click.hover();
  const restored = await waitForPose(hover, p => p.opacity === original.opacity, 'hover restoration');
  assert.deepEqual(restored, original, 'Leaving a hover should restore the authored style.');
  checkPose(await click.evaluate(readPose), 0);
}

async function checkAdvancedEffects(scope) {
  const heading = scope.getByRole('heading', { name: 'A typed heading' });
  await heading.click();
  await heading.evaluate(el => new Promise((resolve, reject) => {
    const end = performance.now() + 1500;
    function check() {
      if (el.querySelector('[data-forma-typing-tail]')?.textContent && el.textContent === 'A typed heading') resolve();
      else if (performance.now() > end) reject(new Error('Missing typewriter frames.'));
      else requestAnimationFrame(check);
    }
    check();
  }));
  const card = scope.locator('[data-forma-flip-ready]');
  await card.hover();
  await card.locator('[data-forma-flip-rotor]').evaluate(el => new Promise((resolve, reject) => {
    const end = performance.now() + 1500;
    function check() {
      const transform = getComputedStyle(el).transform;
      if (transform !== 'none' && new DOMMatrix(transform).m11 < -.95) resolve();
      else if (performance.now() > end) reject(new Error('The exported rotor did not reveal its reverse.'));
      else requestAnimationFrame(check);
    }
    check();
  }));
  assert.equal(await card.locator('[data-forma-flip-face="back"]').textContent(), 'Card description');
}

async function checkKeyboardDuringInertia(page, scope) {
  const root = scope.locator('html');
  for (const key of ['Home', 'End', 'PageDown']) {
    await scope.getByRole('link', { name: 'Skip to destination' }).focus();
    await root.evaluate(async () => {
      window.scrollTo({ top: 300, behavior: 'instant' });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      document.body.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
      await new Promise(requestAnimationFrame);
    });
    await page.keyboard.press(key);
    await root.evaluate((el, key) => new Promise((resolve, reject) => {
      const started = performance.now();
      function check() {
        const end = document.scrollingElement.scrollHeight - innerHeight;
        if ((key === 'Home' && scrollY === 0) || (key === 'End' && scrollY >= end - 1) || (key === 'PageDown' && scrollY > 440)) resolve();
        else if (performance.now() - started > 2000) reject(new Error(key + ' did not interrupt wheel inertia at ' + scrollY));
        else requestAnimationFrame(check);
      }
      check();
    }), key);
  }
}

async function checkSiteScroll(page, scope) {
  const html = scope.locator('html');
  await scope.locator('html.lenis').waitFor();
  assert.equal(await html.evaluate(root => root.ownerDocument.defaultView.lenisVersion), lenisVersion);
  const nested = scope.locator('.nested-scroll');
  await nested.hover();
  await page.mouse.wheel(0, 120);
  await nested.evaluate(el => new Promise((resolve, reject) => {
    const started = performance.now();
    function check() {
      if (el.scrollTop > 0) resolve();
      else if (performance.now() - started > 2000) reject(new Error('The nested scroller did not move.'));
      else requestAnimationFrame(check);
    }
    check();
  }));
  assert.equal(await html.evaluate(() => scrollY), 0);
  const samples = await html.evaluate(async () => {
    const event = new WheelEvent('wheel', { deltaY: 420, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    const positions = [];
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      positions.push(scrollY);
    } while (scrollY < 419 && performance.now() - start < 3000);
    return { handled: event.defaultPrevented, positions };
  });
  assert(samples.handled && samples.positions.some(y => y > 0 && y < 419) && samples.positions.at(-1) >= 419,
    'Lenis must scroll the site document through intermediate frames: ' + JSON.stringify(samples));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await scope.locator('html:not(.lenis)').waitFor();
  assert(await html.evaluate(() => document.body.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }))),
    'With reduced motion the browser must handle the wheel.');
  const link = scope.getByRole('link', { name: 'Skip to destination' });
  const fragment = await link.getAttribute('href');
  assert.equal(fragment, '#' + await scope.getByRole('heading', { name: 'Destination' }).getAttribute('id'));
  await link.press('Enter');
  await scope.locator(fragment + ':focus').waitFor();
  assert(await html.evaluate((root, hash) => location.hash === hash && scrollY > innerHeight, fragment));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await scope.locator('html.lenis').waitFor();
  await checkKeyboardDuringInertia(page, scope);
  await html.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
}

async function checkPreviews(page) {
  await button(page, 'Vista previa').click();
  const iframe = page.locator('iframe[title="Vista previa de la página"]'), frame = iframe.contentFrame();
  await button(frame, clickName).waitFor();
  assert(!(await iframe.getAttribute('sandbox')).includes('allow-same-origin'));
  assert.match(await frame.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'), /script-src 'nonce-/);
  await checkTriggers(frame);
  await checkSiteScroll(page, frame);
  assert.equal(await page.locator('.site-preview').evaluate(el => el.scrollTop), 0);
  await checkAdvancedEffects(frame);
  await frame.getByRole('link', { name: 'Scripted page' }).click();
  await frame.locator('body[data-scripted="ready"]').waitFor();
  assert.equal(await frame.locator('body').evaluate(node => node.ownerDocument.defaultView.origin), 'null');
  await checkTriggers(frame);
  await checkSiteScroll(page, frame);
  await button(page, 'Salir de vista previa').click();
}

async function checkOfflineZip(browser, page, directory, errors) {
  await button(page, 'Menú de Forma').click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Exportar ZIP', exact: true }).click();
  const download = await downloading;
  assert.equal(await download.failure(), null);
  const zip = await JSZip.loadAsync(await readFile(await download.path()));
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const destination = resolve(directory, entry.name);
    assert.ok(destination.startsWith(directory + sep));
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, await entry.async('nodebuffer'));
  }
  for (const [file, source] of [['forma-LICENSE.txt', '../LICENSE'], ['anime-LICENSE.txt', '../node_modules/animejs/LICENSE.md'], ['lenis-LICENSE.txt', '../node_modules/lenis/LICENSE']]) {
    const license = await readFile(join(directory, 'assets', file), 'utf8');
    const original = await readFile(new URL(source, import.meta.url), 'utf8');
    assert.ok(license.replaceAll('\r\n', '\n').includes(original.replaceAll('\r\n', '\n').trim()), file + ' should preserve the original license.');
  }
  const offline = await browser.newContext({ offline: true });
  const external = [];
  offline.on('request', request => { if (/^https?:/.test(request.url())) external.push(request.url()); });
  const visitor = await offline.newPage();
  visitor.on('pageerror', error => errors.push(error.message));
  await visitor.goto(pathToFileURL(join(directory, 'scripted', 'index.html')).href);
  await visitor.locator('body[data-scripted="ready"]').waitFor();
  const scripts = await visitor.locator('script[src]').evaluateAll(nodes => nodes.map(script => script.src));
  for (const file of ['anime.min.js', 'animaciones.js']) {
    assert.ok(scripts.includes(pathToFileURL(join(directory, 'assets', file)).href), file);
  }
  await checkTriggers(visitor);
  await checkSiteScroll(visitor, visitor);
  await checkAdvancedEffects(visitor);
  assert.deepEqual(external, [], 'The extracted page should work without an HTTP connection.');
  const native = await browser.newContext({ offline: true, javaScriptEnabled: false });
  try {
    const page = await native.newPage();
    await page.goto(pathToFileURL(join(directory, 'index.html')).href);
    await page.getByRole('link', { name: 'Skip to destination' }).press('Enter');
    await page.locator('#home-destination:focus').waitFor();
    assert(await page.locator('html').evaluate(root => !root.classList.contains('lenis') && scrollY > innerHeight));
    assert(await page.getByText('Card description', { exact: true }).isVisible());
  } finally { await native.close(); }
}

export async function runSmoke({ config } = {}) {
  assert.ok(config && process.env.FORMA_SMOKE_ORIGIN, 'Use the disposable motion smoke runner.');
  await requireLocalSmoke();
  const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true });
  const directory = await mkdtemp(join(tmpdir(), 'forma-motion-zip-'));
  try {
    const errors = [], page = await openSavedProject(browser, errors);
    await checkEditor(page);
    console.log('Verified saved actions, scrubbing, playback, speed and style restoration in the editor.');
    await checkPreviews(page);
    console.log('Verified animations, Lenis scroll, nested scrollers, live reduced motion and keyboard navigation in both site previews.');
    await checkOfflineZip(browser, page, directory, errors);
    assert.deepEqual(errors, []);
    console.log('Verified the offline ZIP, bundled motion, keyboard interrupts and native links with JavaScript disabled.');
  } finally {
    try { await browser.close(); } finally { await rm(directory, { recursive: true, force: true }); }
  }
}
