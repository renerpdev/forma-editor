import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { rawFiles } from './raw-files.mjs';

const { outputFiles } = await build({
  stdin: { resolveDir: fileURLToPath(new URL('..', import.meta.url)), contents: `
    export { aiDirectionOptions, aiVisualKey, readAiPage, readAiPlan } from './shared/aiGeneration';
    export { aiSiteColors, aiSiteProject, changeAiTheme } from './src/aiSiteProject';
    export { boundVariableId } from './src/designVariables';
  ` },
  bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external',
  plugins: [rawFiles],
  loader: { '.woff2': 'dataurl', '.txt': 'text' },
  define: { 'import.meta.url': JSON.stringify(import.meta.url) },
});
const bundle = { exports: {} };
new Function('module', 'exports', 'require', outputFiles[0].text)(bundle, bundle.exports, createRequire(import.meta.url));
const { aiDirectionOptions, aiSiteColors, aiSiteProject, aiVisualKey, boundVariableId, changeAiTheme, readAiPage, readAiPlan } = bundle.exports;
const plan = { name: 'Print studio', summary: 'Hand-set type.', language: 'en', theme: 'editorial',
  pages: [{ name: 'Home', path: '/', sections: ['hero', 'features'] }] };
const palette = { surface: '#FAF2E1', text: '#29241c', accent: '#AA422B' };

test('old plans and individual art direction choices round trip without acquiring defaults', () => {
  assert.deepEqual(readAiPlan(plan), plan);
  for (const [field, options] of Object.entries(aiDirectionOptions)) {
    for (const option of options) {
      const proposal = { ...plan, direction: { [field]: option } };
      assert.deepEqual(readAiPlan(proposal), proposal);
    }
  }
  const proposed = { ...plan, direction: { heroLayout: 'stacked', featureLayout: 'rows', spacing: 'spacious',
    typography: 'serif', motion: 'fade', palette, imageStyle: '<p>Ink &amp; paper.</p>' } };
  assert.deepEqual(readAiPlan(proposed)?.direction, { ...proposed.direction, imageStyle: 'Ink & paper.' });
});

test('unknown options, free-form styles, and malformed palette or photography fields are rejected', () => {
  for (const direction of [null, [], 'poster', { heroLayout: 'float' }, { featureLayout: true }, { spacing: '20px' },
    { typography: 'var(--font)' }, { motion: { type: 'fade' } }, { css: 'display:none' }, { constructor: 'value' },
    { palette: null }, { palette: { surface: '#ffffff' } }, { palette: { ...palette, accent: 'currentColor' } },
    { palette: { ...palette, text: '#12345678' } }, { palette: { ...palette, extra: '#abcdef' } },
    { imageStyle: 24 }, { imageStyle: 'A'.repeat(401) }, { imageStyle: '<b></b>' }]) {
    assert.equal(readAiPlan({ ...plan, direction }), null, JSON.stringify(direction));
  }
  assert.equal(readAiPlan({ ...plan, direction: { imageStyle: 'A'.repeat(400) } })?.direction.imageStyle.length, 400);
});

test('custom color roles retain the brand accent and choose readable text on every background', () => {
  const gray = aiSiteColors({ surface: '#777777', text: '#777777', accent: '#777777' });
  assert.equal(gray.text, '#000000');
  assert.equal(gray.muted, '#000000');
  assert.equal(gray.accentText, '#000000');
  assert.equal(gray.button, '#000000');
  const bright = aiSiteColors({ surface: '#ffffff', text: '#222222', accent: '#ffff00' });
  assert.equal(bright.text, '#222222');
  assert.equal(bright.accent, '#ffff00');
  assert.equal(bright.accentText, '#222222');
  assert.equal(bright.button, '#000000');
  const shaded = aiSiteColors({ surface: '#777777', text: '#000000', accent: '#000000' });
  assert.equal(shaded.band, shaded.surface);
  assert.equal(shaded.button, '#ffffff');
});

test('manual themes override fonts and colors, preserve layout and motion, and let users restore the proposed style', () => {
  const layout = { heroLayout: 'image-left', featureLayout: 'rows', spacing: 'spacious', motion: 'none', imageStyle: 'Raking light.' };
  const proposed = { ...plan, direction: { ...layout, typography: 'mono', palette } };
  assert.deepEqual(changeAiTheme(proposed, 'organic'), { ...plan, theme: 'organic', direction: layout });
  assert.deepEqual(changeAiTheme(proposed, 'editorial').direction, { ...layout, typography: 'mono', palette });
  assert.deepEqual(changeAiTheme(plan, 'nocturne'), { ...plan, theme: 'nocturne' });
});

test('generated classes bind effective colors and fonts to editable project variables', () => {
  const project = aiSiteProject({ ...plan, direction: { palette, typography: 'mono' } }, {}, {});
  const [collection] = project.variableCollections;
  assert.equal(collection.id, 'base');
  const variables = new Map(collection.variables.map(variable => [variable.id, variable]));
  assert.equal(collection.variables.filter(item => item.type === 'color').length, 8);
  assert.equal(collection.variables.filter(item => item.type === 'font').length, 2);
  for (const [selector, property, role, value] of [
    ['ai-site', 'background', 'ai-surface', palette.surface],
    ['ai-heading', 'color', 'ai-text', palette.text],
    ['ai-action', 'background', 'ai-accent', palette.accent],
    ['ai-item-heading', 'font-family', 'ai-heading-font', 'monospace'],
    ['ai-site', 'font-family', 'ai-body-font', 'monospace'],
  ]) {
    const declaration = project.classes[selector].desktop[property];
    assert.equal(boundVariableId(declaration), role);
    assert.equal(declaration, 'var(--forma-v-' + role + ')');
    assert.equal(variables.get(role).value, value);
  }
  const legacy = aiSiteProject(plan, {}, {});
  assert.equal(legacy.variableCollections, undefined);
  assert.equal(legacy.classes['ai-site'].desktop.background, '#fbf6ef');
});

const section = (heading, extra = {}) => ({ heading, body: '', action: '', items: [], ...extra });
const emailField = { type: 'email', name: 'email', label: 'Correo electrónico', required: true };
const subscription = { part: 'form', form: { name: 'Boletín', fields: [emailField], submitLabel: 'Suscribirme' },
  style: { display: 'flex', 'flex-direction': 'row' }, mobile: { 'flex-direction': 'column' } };

test('section layouts accept native forms with bounded editable fields and exclude unsafe form schemas', () => {
  const group = (...children) => ({ part: 'group', children });
  const draft = child => ({ description: '', sections: [section('Novedades', { layout: group(child) })] });
  assert.deepEqual(readAiPage(draft(subscription), 1), draft(subscription));
  const spec = subscription.form;
  const invalidSpecs = [
    undefined, {}, { ...spec, name: ' ' }, { ...spec, name: 'x'.repeat(121) }, { ...spec, name: 'A\nB' },
    { ...spec, submitLabel: ' ' }, { ...spec, submitLabel: 'x'.repeat(81) },
    { ...spec, action: '/submit' }, { ...spec, onsubmit: 'handler' }, { ...spec, method: 'get' },
    { ...spec, fields: [] }, { ...spec, fields: Array.from({ length: 9 }, (_, i) => ({ ...emailField, name: 'field' + i })) },
    { ...spec, fields: [emailField, { ...emailField, label: 'Segundo correo' }] },
    ...[{ name: '' }, { name: 'id con espacios' }, { name: 'x'.repeat(41) }, { name: 'constructor' },
      { name: 'elements' }, { name: 'cf-turnstile-response' }, { label: ' ' }, { label: 'x'.repeat(121) },
      { type: 'password' }, { type: 'file' }, { type: 'hidden' }, { type: 'submit' }, { required: 'true' },
      { id: 'injected-id' }, { onchange: 'handler' }].map(extra => ({ ...spec, fields: [{ ...emailField, ...extra }] })),
  ];
  for (const form of invalidSpecs) assert.equal(readAiPage(draft({ part: 'form', form }), 1), null, JSON.stringify(form));
  for (const child of [
    { ...subscription, children: [subscription] }, { ...subscription, item: 1 }, { ...subscription, tag: 'form' },
    { part: 'group', tag: 'form', children: [subscription] }, { part: 'group', children: [subscription], form: spec },
    { part: 'repeat', children: [group(subscription)] }, { part: 'action', form: spec },
  ]) assert.equal(readAiPage(draft(child), 1), null, JSON.stringify(child));
  assert.equal(readAiPlan({ ...plan, shell: { header: group(subscription), footer: null } }), null);
});
const visual = alt => ({ prompt: 'Photograph of ' + alt, alt });
const asset = name => ({ src: '/images/' + name + '.webp', size: 240 });
const studio = { ...plan, pages: [
  { name: 'Home', path: '/', sections: ['hero', 'gallery', 'process', 'faq'] },
  { name: 'Journal', path: '/journal/', sections: ['hero', 'spotlight', 'content'] },
] };
const printRun = { heading: 'First impression', body: 'Ink on Japanese paper.', visual: visual('A red woodcut') };
const edition = { heading: 'Bound edition', body: 'Linen stitched by hand.', visual: visual('A green cloth binding') };
const steps = [{ heading: 'Sketch', body: 'Draw the original.' }, { heading: 'Pull', body: 'Ink the block.' }];
const drafts = {
  '/': { description: 'The studio.', sections: [
    section('Prints in good company', { action: 'Open the journal', actionPath: '/journal/', visual: visual('A printing press') }),
    section('Selected editions', { action: 'See the process', items: [printRun, edition] }),
    section('In the workshop', { items: steps }),
    section('Questions', { items: [{ heading: 'Can I visit?', body: 'Visit during open studios.' }] }),
  ] },
  '/journal/': { description: 'The journal.', sections: [
    section('Field notes', { visual: visual('A stack of proofs') }),
    section('An edition in red', { visual: visual('The carver at work'), items: [edition] }),
    section('Binding by hand', { visual: visual('A brass needle') }),
  ] },
};
const images = {
  '/': { [aiVisualKey(0)]: asset('press'), [aiVisualKey(1, 0)]: asset('print'), [aiVisualKey(1, 1)]: asset('binding') },
  '/journal/': { [aiVisualKey(0)]: asset('proofs'), [aiVisualKey(1)]: asset('carver'), [aiVisualKey(2)]: asset('needle') },
};

function descendants(root, kind) {
  const children = node => [node, ...node.children.flatMap(children)];
  return children(root).filter(node => node.kind === kind);
}

test('gallery captions, process steps, disclosures and magazine stories retain their native editable structure', () => {
  const { pages } = aiSiteProject(studio, drafts, images);
  const [home, journal] = pages.map(page => page.nodes[0]);
  const figures = descendants(home, 'figure');
  assert.deepEqual(figures.map(figure => [figure.children[0].attrs.alt, figure.children[1].kind,
    descendants(figure, 'h3')[0].text, descendants(figure, 'p')[0].text]), [
    [printRun.visual.alt, 'figcaption', printRun.heading, printRun.body],
    [edition.visual.alt, 'figcaption', edition.heading, edition.body],
  ]);
  const [sequence] = descendants(home, 'ol');
  assert.deepEqual(sequence.children.map(item => [item.kind, descendants(item, 'h3')[0].text]), [['li', 'Sketch'], ['li', 'Pull']]);
  assert.equal(descendants(home, 'details')[0].children[0].kind, 'summary');
  assert.deepEqual(descendants(journal, 'img').map(image => [image.attrs.alt, image.attrs.loading]), [
    ['A stack of proofs', 'eager'], ['The carver at work', 'lazy'], ['A brass needle', 'lazy'],
  ]);
  const [cover, story, essay] = descendants(journal, 'section');
  assert(cover.classes.includes('ai-inner-hero'));
  assert.equal(descendants(story, 'article')[0].classes.includes('ai-spotlight'), true);
  assert.equal(descendants(essay, 'img')[0].classes.includes('ai-content-photo'), true);
  assert.deepEqual(pages.map(page => descendants(page.nodes[0], 'h1').length), [1, 1]);
});

test('text-only covers and missing photographs retain the body imagery, captions and hierarchy they actually have', () => {
  const textPlan = { ...studio, direction: { heroLayout: 'text' } };
  const partial = { '/': { [aiVisualKey(0)]: asset('ignored'), [aiVisualKey(1, 1)]: asset('binding') } };
  const [home] = aiSiteProject(textPlan, drafts, partial).pages;
  const [hero, gallery] = descendants(home.nodes[0], 'section');
  assert.equal(descendants(hero, 'img').length, 0);
  assert.deepEqual(descendants(gallery, 'img').map(image => [image.attrs.src, image.attrs.alt, image.attrs.loading]),
    [[asset('binding').src, edition.visual.alt, 'lazy']]);
  assert.deepEqual(descendants(gallery, 'h3').map(item => item.text), [printRun.heading, edition.heading]);
  const { pages } = aiSiteProject(studio, drafts, { '/': { [aiVisualKey(1, 0)]: { src: '', size: 0 } } });
  for (const page of pages) assert.equal(descendants(page.nodes[0], 'img').length, 0);
  assert.equal(descendants(pages[0].nodes[0], 'figure').length, 0);
  assert(descendants(pages[1].nodes[0], 'article').some(node => node.classes.includes('ai-spotlight-text')));
});

test('a page can navigate to a selected page or a real local section after a change to the outline', () => {
  const target = descendants(aiSiteProject(studio, drafts, images).pages[0].nodes[0], 'a').find(node => node.text === 'Open the journal');
  assert.equal(target.pageLink, 'generated-page-journal');
  assert.equal(target.attrs.href, '/journal/');
  const landing = { ...studio, pages: [studio.pages[0]] };
  const landingDraft = { ...drafts, '/': { ...drafts['/'], sections: [
    { ...drafts['/'].sections[0], action: 'See the editions', actionPath: '/selected-editions/' },
    ...drafts['/'].sections.slice(1),
  ] } };
  const [home] = aiSiteProject(landing, landingDraft, {}).pages;
  const sections = descendants(home.nodes[0], 'section');
  const anchors = descendants(home.nodes[0], 'a');
  const action = anchors.find(node => node.text === 'See the editions');
  assert.equal(action.attrs.href, '#' + sections[1].attrs.id);
  const [navigation] = descendants(home.nodes[0], 'nav');
  assert(navigation.children.some(anchor => anchor.text === 'Selected editions'));
  for (const anchor of anchors.filter(anchor => !anchor.pageLink)) {
    assert(sections.some(section => '#' + section.attrs.id === anchor.attrs.href));
  }
  const [withoutJournal] = aiSiteProject(landing, drafts, {}).pages;
  assert.equal(descendants(withoutJournal.nodes[0], 'a').some(anchor => anchor.text === 'Open the journal'), false);
});

test('legacy page artwork remains a cover while an explicit first editorial photograph can accompany a text direction', () => {
  const page = { name: 'Home', path: '/', sections: ['content', 'contact'] };
  const legacy = { description: '', visual: visual('Old cover'), sections: [section('Edition', { action: 'Visit' }), section('Visit the studio')] };
  const legacyImages = { '/': { [aiVisualKey(0)]: asset('old') } };
  const project = aiSiteProject({ ...plan, pages: [page] }, { '/': legacy }, legacyImages);
  const [photo] = descendants(project.pages[0].nodes[0], 'img');
  assert(photo.classes.includes('ai-illustration'));
  assert.equal(photo.attrs.alt, 'Old cover');
  assert.equal(photo.attrs.loading, 'eager');
  const [contact] = descendants(project.pages[0].nodes[0], 'section').slice(-1);
  assert.equal(descendants(project.pages[0].nodes[0], 'a').find(item => item.text === 'Visit').attrs.href, '#' + contact.attrs.id);
  const textPlan = { ...plan, direction: { heroLayout: 'text' }, pages: [page] };
  assert.equal(descendants(aiSiteProject(textPlan, { '/': legacy }, legacyImages).pages[0].nodes[0], 'img').length, 0);
  const withBodyImage = { ...legacy, sections: [section('Edition', { visual: visual('Printing tools') }), legacy.sections[1]] };
  const [bodyImage] = descendants(aiSiteProject(textPlan, { '/': withBodyImage }, legacyImages).pages[0].nodes[0], 'img');
  assert.equal(bodyImage.attrs.alt, 'Printing tools');
  assert.equal(bodyImage.attrs.loading, 'lazy');
  assert(!bodyImage.classes.includes('ai-illustration'));
});

async function compositionBrowser(t) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const { outputFiles } = await build({
    stdin: { resolveDir: root, contents: [
      "export { aiPagePreview, generatedSiteBackup } from './src/aiSiteProject';",
      "export { changeNode, createCore, readNode, readProject } from './src/core';",
      "export { sanitizeDocument, verifyBackup } from './src/workspace';",
      "export { buildSiteArchive } from './src/render';",
      "export { bindInertNavigation } from './src/inertPageDocument';",
      "export { artworkReference } from './src/aiClient';",
    ].join('\n') },
    bundle: true, write: false, format: 'iife', globalName: 'Forma', platform: 'browser', target: 'es2022',
    loader: { '.woff2': 'dataurl', '.txt': 'text', '.css': 'empty' },
    define: { 'import.meta.url': '"https://ai-site.example.test/fixture.js"' },
    plugins: [rawFiles],
  });
  const options = { executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true };
  let browser;
  try { browser = await chromium.launch(options); }
  catch (error) {
    if (options.executablePath || !String(error).includes("Executable doesn't exist")) throw error;
    browser = await chromium.launch({ ...options, channel: 'chrome' });
  }
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const origin = 'https://ai-site.example.test';
  const imagePath = fileURLToPath(new URL('../public/media/interior.webp', import.meta.url));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/images/')) return route.fulfill({ contentType: 'image/webp', path: imagePath });
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html></html>' });
  });
  await page.goto(origin);
  await page.addScriptTag({ content: outputFiles[0].text });
  return page;
}

test('authored navigation groups and separate calls to action share one mobile menu', async t => {
  const tab = await compositionBrowser(t);
  const outline = { name: 'Inicio', path: '/', sections: ['hero', 'content', 'contact'] };
  const item = (text, to) => ({ part: 'link', text, to });
  const header = { part: 'group', children: [{ part: 'brand' },
    { part: 'group', tag: 'nav', style: { display: 'grid', 'grid-template-columns': '1fr 1fr' },
      children: [item('El club', '#1'), item('Método', '#2')] }, item('Reservar', '#3')] };
  const product = { ...plan, language: 'es', pages: [outline], shell: { header, footer: null } };
  const draft = { description: '', sections: ['El club', 'Método', 'Reserva de clase'].map(title => section(title)) };
  await tab.evaluate(async ({ product, outline, draft }) => {
    const F = window.Forma, frame = document.createElement('iframe');
    frame.id = 'nav-review'; frame.width = '390'; frame.height = '600'; frame.sandbox.add('allow-same-origin');
    const ready = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
    frame.srcdoc = F.aiPagePreview(product, outline, draft); document.body.append(frame);
    await ready; F.bindInertNavigation(frame, ['/'], () => {});
  }, { product, outline, draft });
  const frame = tab.frameLocator('#nav-review'), nav = frame.locator('header[data-widget=navbar]');
  const menu = nav.getByRole('button', { name: 'Menú de navegación' }), links = nav.locator('[data-navigation] a');
  assert(!await links.first().isVisible());
  await menu.click();
  assert.deepEqual(await links.allTextContents(), ['El club', 'Método', 'Reservar']);
  const rows = await links.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
  assert(rows[0] < rows[1] && rows[1] < rows[2], 'Each mobile destination gets its own row.');
  await links.last().click();
  assert(!await links.first().isVisible());
  assert(await frame.locator('section').last().evaluate(node => node === node.ownerDocument.activeElement));
  await tab.locator('#nav-review').evaluate(el => { el.width = '1024'; });
  await links.first().waitFor();
  assert(!await menu.isVisible());
  assert.equal(await frame.locator('footer').count(), 0);
});

test('a generated carousel survives reopening and export with working controls and accessible card feedback', async t => {
  const outline = { name: 'Catálogo', path: '/', sections: [{ name: 'Piezas' }] };
  const product = { ...plan, language: 'es', direction: { motion: 'none' }, pages: [outline] };
  const item = { part: 'group', tag: 'article', hover: 'lift', children: [
    { part: 'heading' }, { part: 'body' }, { part: 'link', text: 'Volver al inicio', to: '/' },
  ] };
  const slides = { part: 'slider', slider: { name: 'Cerámica', previous: 'Pieza anterior', next: 'Pieza siguiente' }, children: [item] };
  const copy = { description: '', sections: [section('Piezas', {
    items: [{ heading: 'Cuenco', body: 'Gres torneado.' }, { heading: 'Florero', body: 'Esmalte mate.' }],
    layout: { part: 'group', children: [{ part: 'heading' }, slides] },
  })] };
  const tab = await compositionBrowser(t);
  const files = await tab.evaluate(async ({ product, copy }) => {
    const api = window.Forma, backup = api.generatedSiteBackup(product, { '/': copy }, {});
    api.verifyBackup(backup);
    const editor = api.createCore(undefined, api.sanitizeDocument(backup.data));
    try {
      const root = editor.Pages.get('generated-home').getMainComponent();
      const [next] = root.findType(node => 'data-slide-next' in node.getAttributes());
      api.changeNode(editor, next, api.readNode(editor, next, true), node => { node.text = 'Ver otra pieza'; });
      const { zip } = await api.buildSiteArchive(editor, api.readProject(editor));
      const paths = Object.keys(zip.files).filter(file => /\.(?:html|css|js)$/.test(file));
      return Object.fromEntries(await Promise.all(paths.map(async file => [file, await zip.file(file).async('string')])));
    } finally { editor.destroy(); }
  }, { product, copy });
  const origin = 'https://ai-site.example.test', types = { html: 'text/html', css: 'text/css', js: 'text/javascript' };
  for (const [file, body] of Object.entries(files)) {
    await tab.route(origin + '/' + (file === 'index.html' ? '' : file), route => route.fulfill({ body, contentType: types[file.split('.').pop()] }));
  }
  await tab.goto(origin);
  const slider = tab.getByRole('region', { name: 'Cerámica' });
  const position = slider.locator('[data-slide-status]');
  await position.getByText('1 / 2', { exact: true }).waitFor();
  assert.equal(await slider.getByRole('heading', { name: 'Cuenco' }).count(), 1);
  assert.equal(await slider.getByRole('heading', { name: 'Florero' }).count(), 0);
  await slider.getByRole('button', { name: 'Pieza anterior' }).click();
  await position.getByText('2 / 2', { exact: true }).waitFor();
  assert.equal(await slider.getByRole('heading', { name: 'Florero' }).count(), 1);
  await slider.getByRole('button', { name: 'Ver otra pieza' }).focus();
  await tab.keyboard.press('Enter');
  await position.getByText('1 / 2', { exact: true }).waitFor();
  await tab.keyboard.press('ArrowRight');
  await position.getByText('2 / 2', { exact: true }).waitFor();
  await tab.keyboard.press('ArrowLeft');
  await position.getByText('1 / 2', { exact: true }).waitFor();
  const card = slider.getByRole('article');
  assert.equal(await card.getAttribute('tabindex'),null,'The link inside the card supplies the keyboard stop.');
  const styleIs = (translate, outline) => tab.waitForFunction(({ translate, outline }) => {
    const style = getComputedStyle(document.querySelector('[data-slide]:not([hidden]) article'));
    return style.translate === translate && style.outlineStyle === outline;
  }, { translate, outline });
  await card.hover();
  await styleIs('0px -3px', 'solid');
  await tab.mouse.move(0, 0);
  await styleIs('none', 'none');
  await card.getByRole('link').focus();
  await styleIs('0px -3px', 'solid');
  await tab.emulateMedia({ reducedMotion: 'reduce' });
  await styleIs('none', 'solid');
  await tab.setViewportSize({ width: 390, height: 820 });
  const track = slider.locator('[data-slides]');
  await track.scrollIntoViewIfNeeded();
  const rect = await track.boundingBox(), y = Math.round(rect.y + rect.height / 2);
  const touch = await tab.context().newCDPSession(tab);
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(rect.x + rect.width * .72), y }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: Math.round(rect.x + rect.width * .28), y }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await position.getByText('2 / 2', { exact: true }).waitFor();
});

test('native forms remain editable, accessible and responsive from review through managed export', async t => {
  const outline = { name: 'Inicio', path: '/', sections: ['hero', 'content'] };
  const product = { ...plan, language: 'es', direction: { motion: 'none' }, pages: [outline] };
  const inquiry = { part: 'form', form: { name: 'Consulta', fields: [
    { type: 'text', name: 'subject', label: 'Asunto' }, emailField,
    { type: 'textarea', name: 'message', label: 'Mensaje', required: true },
  ], submitLabel: 'Enviar consulta' } };
  const withForm = (title, ...forms) => section(title, { layout: { part: 'group', children: [{ part: 'heading' }, ...forms] } });
  const copy = { description: '', sections: [withForm('Novedades', subscription, inquiry),
    withForm('Más boletines', { ...subscription, form: { ...subscription.form, name: 'Ediciones' } })] };
  const tab = await compositionBrowser(t);
  const origin = 'https://ai-site.example.test';
  const endpoint = origin + '/api/public/forms/print-studio';
  const { preview, published } = await tab.evaluate(async ({ product, outline, copy, endpoint }) => {
    const api = window.Forma, backup = api.generatedSiteBackup(product, { '/': copy }, {});
    const preview = api.aiPagePreview(product, outline, copy);
    const editor = api.createCore(undefined, api.sanitizeDocument(backup.data));
    try {
      const main = editor.Pages.get('generated-home').getMainComponent();
      const [submit] = main.findType(node => node.get('tagName') === 'button' && node.getAttributes().type === 'submit');
      if (submit) api.changeNode(editor, submit, api.readNode(editor, submit, true), node => { node.text = 'Quiero suscribirme'; });
      const managed = { apps: { forms: { captcha: 'none' } }, formEndpoint: endpoint };
      const { zip } = await api.buildSiteArchive(editor, api.readProject(editor), undefined, undefined, false, managed);
      const files = ['index.html', 'assets/estilos.css', 'assets/integraciones.js', 'assets/interacciones.js'];
      return { preview, published: Object.fromEntries(await Promise.all(files.map(async file => [file, await zip.file(file).async('string')]))) };
    } finally { editor.destroy(); }
  }, { product, outline, copy, endpoint });

  await tab.setContent(preview);
  const forms = tab.locator('main form');
  assert.equal(await forms.count(), 3);
  assert.equal(await forms.first().getByRole('button', { name: 'Suscribirme' }).count(), 1);
  assert.equal(await forms.first().getAttribute('action'), null);

  const mime = { html: 'text/html', css: 'text/css', js: 'application/javascript' };
  for (const [file, body] of Object.entries(published)) {
    await tab.route(origin + '/' + (file === 'index.html' ? '' : file), route => route.fulfill({ body, contentType: mime[file.split('.').pop()] }));
  }
  await tab.route(endpoint, route => route.fulfill({ json: { ok: true } }));
  await tab.goto(origin);
  assert.deepEqual(await forms.evaluateAll(forms => forms.map(form => [form.method, form.dataset.formName,
    form.getAttribute('action'), form.hasAttribute('data-forma-managed')])), [
    ['post', 'Boletín', endpoint, true], ['post', 'Consulta', endpoint, true], ['post', 'Ediciones', endpoint, true],
  ]);
  assert.equal(await forms.first().getByRole('button', { name: 'Quiero suscribirme' }).getAttribute('type'), 'submit');
  const fields = tab.locator('main input, main textarea');
  assert.deepEqual(await fields.evaluateAll(fields => fields.map(field => [field.name, field.type, field.required, field.labels[0]?.textContent])), [
    ['email', 'email', true, 'Correo electrónico'], ['subject', 'text', false, 'Asunto'],
    ['email', 'email', true, 'Correo electrónico'], ['message', 'textarea', true, 'Mensaje'],
    ['email', 'email', true, 'Correo electrónico'],
  ]);
  const ids = await fields.evaluateAll(fields => fields.map(field => field.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(await tab.getByRole('form', { name: 'Boletín' }).count(), 1);
  const signup = forms.first(), email = signup.getByLabel('Correo electrónico');
  for (const [value, valid] of [['', false], ['sin-arroba', false], ['lectora@example.test', true]]) {
    await email.fill(value);
    assert.equal(await signup.evaluate(form => form.checkValidity()), valid);
  }
  assert.deepEqual(await signup.evaluate(form => [...new FormData(form)]), [['email', 'lectora@example.test']]);
  const sent = tab.waitForRequest(request => request.url() === endpoint && request.method() === 'POST');
  await signup.getByRole('button').click();
  const payload = (await sent).postDataJSON();
  assert.deepEqual([payload.formName, payload.pagePath, payload.fields], ['Boletín', '/', { email: 'lectora@example.test' }]);
  await signup.getByRole('status').filter({ hasText: 'Mensaje recibido. Gracias.' }).waitFor();
  for (const [width, direction] of [[1200, 'row'], [360, 'column']]) {
    await tab.setViewportSize({ width, height: 800 });
    assert.equal(await signup.evaluate(form => getComputedStyle(form).flexDirection), direction);
    assert(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});

test('the reopened editor, responsive preview and exported archive preserve the same composition', async t => {
  const page = await compositionBrowser(t);
  const result = await page.evaluate(async ({ plan, drafts, images }) => {
    const api = window.Forma;
    const backup = api.generatedSiteBackup(plan, drafts, images);
    api.verifyBackup(backup);
    const editor = api.createCore(undefined, api.sanitizeDocument(backup.data));
    try {
      const home = editor.Pages.get('generated-home').getMainComponent();
      const caption = home.findType(component => component.get('tagName') === 'figcaption')[0].components().at(0);
      api.changeNode(editor, caption, api.readNode(editor, caption, true), node => { node.text = 'Edited print title'; });
      const { zip } = await api.buildSiteArchive(editor, api.readProject(editor));
      const html = new DOMParser().parseFromString(await zip.file('index.html').async('string'), 'text/html');
      return {
        names: backup.data.assets.map(asset => asset.name),
        imageFiles: Object.keys(zip.files).filter(path => /\/archivo-\d+\.webp$/.test(path)).length,
        fontFiles: Object.keys(zip.files).filter(path => /\/fonts\/.+\.woff2$/.test(path)).length,
        captions: [...html.querySelectorAll('figure > figcaption h3')].map(item => item.textContent),
        steps: [...html.querySelectorAll('ol > li h3')].map(item => item.textContent),
        link: html.querySelector('main a').getAttribute('href'),
        images: [...html.querySelectorAll('img')].map(image => [image.alt, image.loading, image.hasAttribute('data-forma-motion')]),
        previews: plan.pages.map(page => api.aiPagePreview(plan, page, drafts[page.path], images[page.path])),
      };
    } finally { editor.destroy(); }
  }, { plan: { ...studio, direction: { heroLayout: 'image-left', motion: 'fade', typography: 'book' } }, drafts, images });
  assert.deepEqual(result.names, ['Portada · Home.webp', 'Home · First impression.webp', 'Home · Bound edition.webp',
    'Portada · Journal.webp', 'Journal · An edition in red.webp', 'Journal · Binding by hand.webp']);
  assert.equal(result.imageFiles, 6);
  assert.equal(result.fontFiles, 3);
  assert.deepEqual(result.captions, ['Edited print title', 'Bound edition']);
  assert.deepEqual(result.steps, ['Sketch', 'Pull']);
  assert.equal(result.link, 'journal/index.html');
  assert.deepEqual(result.images, [['A printing press', 'eager', true], ['A red woodcut', 'lazy', false], ['A green cloth binding', 'lazy', false]]);

  const navigation = await page.evaluate(async source => {
    const frame = document.createElement('iframe');
    frame.sandbox.add('allow-same-origin');
    frame.height = '240';
    const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
    frame.srcdoc = source;
    document.body.append(frame);
    await loaded;
    const doc = frame.contentDocument, routes = [];
    window.Forma.bindInertNavigation(frame, ['/', '/journal/'], route => routes.push(route));
    const local = doc.querySelector('main a[href^="#generated-"]');
    local.click();
    const focused = doc.activeElement.id === local.getAttribute('href').slice(1);
    const scrolled = frame.contentWindow.scrollY > 0;
    doc.querySelector('main a[data-route="/journal/"]').click();
    const contained = [...doc.querySelectorAll('a[href]')].every(link => link.getAttribute('href').startsWith('#')) &&
      !doc.querySelector('script, iframe, object, embed');
    frame.remove();
    return { focused, scrolled, routes, contained };
  }, result.previews[0]);
  assert.deepEqual(navigation, { focused: true, scrolled: true, routes: ['/journal/'], contained: true });

  const width = locator => locator.evaluate(el => el.getBoundingClientRect().width);
  const columns = locator => locator.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  await page.setContent(result.previews[0]);
  const gallery = page.locator('.ai-gallery'), figures = gallery.locator('figure'), sequence = page.locator('.ai-process');
  assert.equal(await columns(gallery), 2);
  assert(await width(figures.first()) > await width(figures.last()) * 1.3);
  assert.equal(await columns(sequence), 2);
  for (const size of [390, 320]) {
    await page.setViewportSize({ width: size, height: 800 });
    assert.equal(await columns(gallery), 1);
    assert.equal(await columns(sequence), 1);
    assert.equal(await width(figures.first()), await width(figures.last()));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.setContent(result.previews[1]);
  const story = page.locator('.ai-spotlight'), storyPhoto = story.locator('img'), title = story.locator('h2');
  assert((await storyPhoto.boundingBox()).x < (await title.boundingBox()).x);
  await page.setViewportSize({ width: 390, height: 800 });
  assert.equal(await columns(story), 1);
  assert((await title.boundingBox()).y < (await storyPhoto.boundingBox()).y);
  assert((await storyPhoto.boundingBox()).y < (await story.locator('.ai-story-notes').boundingBox()).y);
});

test('authored responsive layouts keep the photo full bleed, two linked actions, the step grid and independent color bands through export', async t => {
  const tab = await compositionBrowser(t);
  const crop = await tab.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 400; canvas.height = 120;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ff0000'; ctx.fillRect(0, 0, 200, 120);
    ctx.fillStyle = '#0000ff'; ctx.fillRect(200, 0, 200, 120);
    const png = await new Promise(resolve => canvas.toBlob(resolve));
    const file = new File([png], 'reference.png', { type: 'image/png' });
    const full = canvas.toDataURL();
    const guide = await window.Forma.artworkReference(file, full, { referenceCrop: [50, 0, 100, 100] });
    const tile = new Image(); tile.src = guide; await tile.decode();
    ctx.drawImage(tile, 0, 0);
    return { width: tile.naturalWidth, height: tile.naturalHeight, blue: ctx.getImageData(40, 40, 1, 1).data[2],
      original: await window.Forma.artworkReference(file, full, {}) === full,
      omitted: await window.Forma.artworkReference(file, full, { useReference: false }) === undefined };
  });
  assert.deepEqual([crop.width, crop.height, crop.original, crop.omitted], [200, 120, true, true]);
  assert(crop.blue > 245);
  const group = (style, children, mobile) => ({ part: 'group', style, children, ...(mobile && { mobile }) });
  const header = group({ display: 'flex', 'justify-content': 'space-between', background: 'var(--forma-v-accent)', padding: '24px' },
    [{ part: 'brand' }, { part: 'nav' }], { 'flex-direction': 'column' });
  const page = { name: 'Home', path: '/', sections: ['hero', 'process', 'content'] };
  const product = { ...plan, name: 'Optical studio', direction: { heroLayout: 'overlay-right', motion: 'none', typography: 'sans',
    palette: { surface: '#ffffff', text: '#000000', accent: '#ffc200' } },
    designNotes: 'Full-width photography and four steps.', shell: { header, footer: group({ background: '#def0f8' }, [{ part: 'brand' }]) }, pages: [page] };
  const copy = { description: 'Made for your face.', sections: [
    section('Frames for you', { visual: visual('Custom glasses'), layout: group({ position: 'relative', 'min-height': '520px', display: 'grid',
      'align-items': 'center', padding: '5vw' }, [
      { part: 'image', style: { position: 'absolute', inset: '0', width: '100%', height: '100%', 'object-fit': 'cover' } },
      group({ position: 'relative', 'margin-left': 'auto', width: '37%' }, [
        { part: 'heading', style: { 'font-size': '3rem' } },
        group({ display: 'flex', gap: '10px' }, [{ part: 'link', text: 'How it works', to: '#2' },
          { part: 'link', text: 'Explore', to: '#3', style: { background: 'transparent', 'text-decoration': 'underline' } }]),
      ], { width: '100%', 'align-self': 'end' }),
    ]) }),
    section('Four steps', { items: ['Measure', 'Design', 'Make', 'Fit'].map(heading => ({ heading, body: '' })),
      layout: group({ padding: '4vw' }, [{ part: 'heading' }, { part: 'repeat', tag: 'ol',
        style: { display: 'grid', 'grid-template-columns': 'repeat(4, 1fr)' }, mobile: { 'grid-template-columns': 'repeat(2, 1fr)' },
        children: [{ part: 'group', tag: 'li', children: [{ part: 'heading' }] }] }]) }),
    section('Our studio', { layout: group({ background: '#dceef9', color: '#161616' }, [{ part: 'heading' }]) }),
  ] };
  const image = asset('editorial-cover');
  const result = await tab.evaluate(async ({ product, page, copy, image }) => {
    const api = window.Forma, images = { 'section-0': image };
    const preview = api.aiPagePreview(product, page, copy, images);
    const backup = api.generatedSiteBackup(product, { '/': copy }, { '/': images });
    const editor = api.createCore(undefined, api.sanitizeDocument(backup.data));
    try {
      const { zip } = await api.buildSiteArchive(editor, api.readProject(editor));
      const html = await zip.file('index.html').async('string'), css = await zip.file('assets/estilos.css').async('string');
      const doc = new DOMParser().parseFromString(html, 'text/html');
      doc.querySelector('link[rel="stylesheet"]').remove();
      const styles = doc.createElement('style'); styles.textContent = css; doc.head.append(styles);
      return { preview, exported: doc.documentElement.outerHTML };
    } finally { editor.destroy(); }
  }, { product, page, copy, image });
  for (const document of [result.preview, result.exported]) {
    await tab.setContent(document);
    for (const width of [1200, 390]) {
      await tab.setViewportSize({ width, height: 800 });
      const [photo, title] = await Promise.all([tab.locator('main img').boundingBox(), tab.locator('h1').boundingBox()]);
      assert.equal(photo.x, 0); assert.equal(photo.width, width);
      assert(title.y >= photo.y && title.y < photo.y + photo.height);
      assert(width === 390 ? title.x < width / 4 : title.x > width / 2);
      assert.equal(await tab.locator('header').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 194, 0)');
      assert.equal(await tab.locator('main section').last().evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(220, 238, 249)');
      assert.equal(await tab.locator('main ol').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), width === 390 ? 2 : 4);
      assert.equal(await tab.locator('main a').count(), 2);
      assert.equal(await tab.getByRole('link', { name: 'Explore', exact: true }).evaluate(el => getComputedStyle(el).borderTopWidth), '0px');
      assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth), width);
    }
  }
});
