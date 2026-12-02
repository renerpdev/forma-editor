import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

test('the frame can resize across exactly the widths belonging to each enabled breakpoint', async () => {
  const { breakpointWidthRange, canvasWidthLimits, deviceForWidth, largeDevices } = await import('../shared/breakpoints.ts');
  for (let mask = 0; mask < 2 ** largeDevices.length; mask++) {
    const large = largeDevices.filter((_, index) => mask & (1 << index));
    const devices = ['mobile', 'landscape', 'tablet', 'desktop', ...large];
    let next = canvasWidthLimits.min;
    for (const device of devices) {
      const { min, max } = breakpointWidthRange(device, devices);
      assert.equal(min, next);
      assert.equal(deviceForWidth(min, large), device);
      assert.equal(deviceForWidth(max, large), device);
      next = max + 1;
    }
    assert.equal(next, canvasWidthLimits.max + 1);
  }
});

test('Forma resolves only the ancestors of the selected branch and keeps old width boundaries', async () => {
  const {
    breakpointMedia,
    cascadeDevices,
    largeDevices,
    deviceForMedia,
    deviceForWidth,
    validLargeBreakpoints,
  } = await import('../shared/breakpoints.ts');
  assert.deepEqual(cascadeDevices('mobile'), ['desktop', 'tablet', 'landscape', 'mobile']);
  assert.deepEqual(cascadeDevices('wide1920'), ['desktop', 'wide1280', 'wide1440', 'wide1920']);
  assert.deepEqual(cascadeDevices('desktop'), ['desktop']);
  assert.equal(breakpointMedia('desktop'), undefined);
  assert.equal(breakpointMedia('tablet'), '(max-width: 991px)');
  assert.equal(breakpointMedia('landscape'), '(max-width: 767px)');
  assert.equal(breakpointMedia('mobile'), '(max-width: 640px)');
  assert.equal(breakpointMedia('wide1920'), '(min-width: 1920px)');
  assert.equal(deviceForMedia('  (MIN-WIDTH:1280.0px)  '), 'wide1280');
  assert.equal(deviceForMedia('screen and (min-width: 1280px)'), undefined);
  assert.equal(deviceForMedia('(max-width: 1400px)'), undefined);
  for (
    const [width, device] of [
      [390, 'mobile'],
      [640, 'mobile'],
      [641, 'landscape'],
      [767, 'landscape'],
      [768, 'tablet'],
      [991, 'tablet'],
      [992, 'desktop'],
      [1279, 'desktop'],
      [1280, 'desktop'],
      [1440, 'desktop'],
      [1920, 'desktop'],
    ]
  ) assert.equal(deviceForWidth(width), device);
  assert.equal(deviceForWidth(1920, largeDevices), 'wide1920');
  assert.equal(deviceForWidth(1440, ['wide1920']), 'desktop');
  assert.equal(deviceForWidth(1920, ['wide1440']), 'wide1440');
  assert.equal(deviceForWidth(2000, ['wide1280', 'wide1920']), 'wide1920');
  assert.equal(deviceForWidth(1600, ['wide1280', 'wide1920']), 'wide1280');
  assert.equal(deviceForWidth(2000, []), 'desktop');
  for (const valid of [undefined, [], ['wide1440'], ['wide1920', 'wide1280'], { added: ['wide1440'] }, { added: [] }]) {
    assert(validLargeBreakpoints(valid));
  }
  for (const invalid of [null, {}, 'wide1280', ['mobile'], ['wide1440', 'wide1440'], new Array(1),
    { added: 'wide1440' }, { added: ['mobile'] }, { added: ['wide1280', 'wide1280'] }]) {
    assert(!validLargeBreakpoints(invalid));
  }
});

test('only explicitly added large sizes appear, including on documents written by the old picker', async () => {
  const { addedLargeDevices, largeDevices } = await import('../shared/breakpoints.ts');
  assert.deepEqual(addedLargeDevices(), []);
  assert.deepEqual(addedLargeDevices(['wide1440']), ['wide1440']);
  // Adding 1920 in the old picker also persisted its two implicit defaults.
  assert.deepEqual(addedLargeDevices([...largeDevices]), ['wide1920']);
  assert.deepEqual(addedLargeDevices({ added: [...largeDevices] }), [...largeDevices]);
});

test('the live GrapesJS iframe, inspector and exported ZIP agree after writing responsive styles in reverse order', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const require = createRequire(import.meta.url);
  const { outputFiles } = await build({
    stdin: {
      contents: `
      export {createCore, readNode, readProject, updateStyles, snapshot} from './src/core';
      export {verifyBackup, convertLegacy} from './src/workspace';
      export {resolveValue} from './src/model';
      export {cascade} from './src/StyleInputs';
      export {buildSiteArchive} from './src/render';
    `,
      resolveDir: root,
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'FormaBreakpoints',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    define: { 'import.meta.url': JSON.stringify('https://breakpoints.example.test/fixture.js') },
    plugins: [{
      name: 'test-raw-asset',
      setup(plugin) {
        plugin.onResolve(
          { filter: /\?raw$/ },
          (args) => ({ path: require.resolve(args.path.slice(0, -4)), namespace: 'raw-asset' }),
        );
        plugin.onLoad(
          { filter: /.*/, namespace: 'raw-asset' },
          async (args) => ({ contents: await readFile(args.path, 'utf8'), loader: 'text' }),
        );
      },
    }],
  });
  const launch = {
    executablePath: process.env.FORMA_CHROME_PATH || undefined,
    headless: true,
    args: ['--disable-dev-shm-usage'],
  };
  let browser;
  try {
    browser = await chromium.launch(launch);
  } catch (error) {
    if (launch.executablePath || !String(error).includes("Executable doesn't exist")) throw error;
    browser = await chromium.launch({ ...launch, channel: 'chrome' });
  }
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 2300, height: 800 } });
  await page.route('https://breakpoints.example.test/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><div id="editor" style="width:2200px;height:600px"></div>',
    }));
  await page.goto('https://breakpoints.example.test');
  await page.addScriptTag({ content: outputFiles[0].text });
  const result = await page.evaluate(async () => {
    const api = window.FormaBreakpoints;
    const editor = api.createCore(document.getElementById('editor'));
    await new Promise((resolve) => editor.on('load', resolve));
    const wrapper = editor.Pages.getAll()[0].getMainComponent();
    wrapper.set('formaSite', {
      name: 'Responsive test',
      domain: '',
      hosting: 'static',
      collections: [],
      largeBreakpoints: ['wide1440'],
    });
    wrapper.set('formaPage', {
      id: editor.Pages.getAll()[0].getId(),
      name: 'Inicio',
      path: '/',
      seoTitle: '',
      description: '',
    });
    const element = wrapper.append({
      tagName: 'div',
      classes: ['sample'],
      attributes: { id: 'probe' },
      components: 'Sample',
    })[0];
    const edited = ['wide1920', 'wide1440', 'wide1280', 'mobile', 'landscape', 'tablet', 'desktop'];
    for (const key of edited) {
      editor.Devices.select(key);
      if (key === 'wide1280') editor.Css.addRules('@media (max-width: 1400px){.custom{color:magenta}}');
      api.updateStyles(editor, element, 'sample', key, { '--class-probe': key });
      api.updateStyles(editor, element, '', key, { '--element-probe': key });
    }
    // These properties have gaps along their branches. Inheritance must never cross the base.
    api.updateStyles(editor, element, 'sample', 'tablet', { '--small-only': 't' });
    api.updateStyles(editor, element, 'sample', 'wide1280', { '--wide-only': 'w' });
    const order = ['mobile', 'landscape', 'tablet', 'desktop', 'wide1280', 'wide1440', 'wide1920'];
    const widths = [390, 720, 820, 1200, 1280, 1440, 1920];
    const frame = editor.Canvas.getFrameEl();
    const observe = async (target, width) => {
      target.style.width = width + 'px';
      target.style.maxWidth = 'none';
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const computed = target.contentWindow.getComputedStyle(target.contentDocument.querySelector('#probe'));
      return [
        target.contentWindow.innerWidth,
        ...['--element-probe', '--class-probe', '--small-only', '--wide-only']
          .map((name) => computed.getPropertyValue(name).trim()),
      ];
    };
    const media = [], live = [];
    for (const [i, key] of order.entries()) {
      editor.Devices.select(key);
      media.push(editor.getModel().getCurrentMedia());
      live.push(await observe(frame, widths[i]));
    }
    const snapshot = api.snapshot(editor);
    editor.loadProjectData(snapshot);
    const limit = performance.now() + 5000;
    while (!editor.Canvas.getFrameEl()?.contentDocument?.querySelector('#probe') && performance.now() < limit) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    const reloadedFrame = editor.Canvas.getFrameEl();
    const reopened = await observe(reloadedFrame, 1440);
    const liveNode = editor.Pages.getAll()[0].getMainComponent().components().at(0);
    api.updateStyles(editor, liveNode, 'sample', 'wide1440', { '--class-probe': '' });
    const reset = await observe(reloadedFrame, 1440);
    // Older hand-authored backups can use CSS-equivalent spacing.
    const variant = snapshot.styles.find((rule) =>
      rule.mediaText === '(min-width: 1440px)' && rule.style?.['--class-probe'] === 'wide1440'
    );
    variant.mediaText = '(min-width:1440px)';
    const loaded = api.createCore(undefined, snapshot);
    const project = api.readProject(loaded);
    const node = loaded.Pages.getAll()[0].getMainComponent().components().at(0);
    const elementRules = api.readNode(loaded, node, true).styles;
    const inspector = order.map((key) => [
      api.resolveValue(elementRules, key, '--element-probe'),
      ...['--class-probe', '--small-only', '--wide-only'].map((name) =>
        api.cascade(project.classes.sample, key).getPropertyValue(name).trim()
      ),
    ]);
    api.updateStyles(loaded, node, 'sample', 'wide1440', { '--imported-edit': 'preserved' });
    const importedRule = api.snapshot(loaded).styles.filter((rule) =>
      rule.style?.['--class-probe'] === 'wide1440' && rule.style?.['--imported-edit'] === 'preserved'
    );
    const conditions = ['landscape', 'wide1280', 'wide1440'];
    project.variableCollections = [{
      id: 'tokens', name: 'Escala', modes: conditions.map(condition => ({ id: condition, name: condition, condition })),
      variables: [{ id: 'density', name: 'Densidad', group: '', type: 'number', value: '1',
        overrides: { landscape: '2', wide1280: '3', wide1440: '4' } }],
    }];
    node.set('formaInteractions', ['landscape', 'wide1440'].map(device => ({
      id: device, name: device, trigger: 'event', eventName: 'forma:' + device, enabled: true, device, repeat: 0, alternate: false,
      actions: [{ id: 'fade', property: 'opacity', from: 0, to: 100, start: 0, duration: 0.2, ease: 'none' }],
    })));
    const { zip } = await api.buildSiteArchive(loaded, project);
    const css = await zip.file('assets/estilos.css').async('string');
    const published = document.createElement('iframe');
    const ready = new Promise((resolve) => published.onload = resolve);
    published.srcdoc = '<style>' + css + '</style><div id="probe" class="sample">Sample</div>';
    document.body.append(published);
    await ready;
    const exported = new DOMParser().parseFromString(await zip.file('index.html').async('string'), 'text/html');
    const doc = published.contentDocument;
    doc.head.append(doc.importNode(exported.querySelector('script[data-forma-secuencias]'), true));
    doc.getElementById('probe').dataset.formaMotion = exported.querySelector('[data-forma-motion]').dataset.formaMotion;
    let plays = 0;
    published.contentWindow.anime = {
      createTimeline: () => ({ add() {}, restart() { plays++; }, revert() {} }),
    };
    const player = doc.createElement('script');
    player.textContent = await zip.file('assets/animaciones.js').async('string');
    doc.head.append(player);
    const archived = [], variables = [], animations = [];
    for (const width of widths) {
      archived.push(await observe(published, width));
      variables.push(published.contentWindow.getComputedStyle(doc.documentElement).getPropertyValue('--forma-v-density').trim());
      animations.push(['landscape', 'wide1440'].map(device => {
        const previous = plays;
        doc.dispatchEvent(new Event('forma:' + device));
        return plays !== previous;
      }));
    }
    const legacy = api.convertLegacy({
      version: 1,
      name: 'Legacy',
      hosting: 'static',
      domain: '',
      collections: [],
      components: [],
      largeBreakpoints: [],
      classes: { carried: { desktop: { color: 'black' }, tablet: { color: 'purple' }, mobile: { color: 'red' } } },
      pages: [{ id: 'home', name: 'Inicio', path: '/', seoTitle: '', description: '', nodes: [] }],
    });
    api.verifyBackup(legacy);
    const legacyCore = api.createCore(undefined, legacy.data);
    const old = api.readProject(legacyCore);
    legacy.data.pages[0].frames[0].component.formaSite.largeBreakpoints = ['wide1280', 'wide1280'];
    let invalid = false;
    try {
      api.verifyBackup(legacy);
    } catch {
      invalid = true;
    }
    legacyCore.destroy();
    loaded.destroy();
    editor.destroy();
    return {
      live,
      reopened,
      reset,
      archived,
      variables,
      animations,
      media,
      inspector,
      css,
      imported: importedRule.length,
      enabled: project.largeBreakpoints,
      legacy: {
        enabled: old.largeBreakpoints,
        colors: [
          old.classes.carried.desktop.color,
          old.classes.carried.tablet.color,
          old.classes.carried.mobile.color,
        ],
        invalid,
      },
    };
  });
  const expected = [
    [390, 'mobile', 'mobile', 't', ''],
    [720, 'landscape', 'landscape', 't', ''],
    [820, 'tablet', 'tablet', 't', ''],
    [1200, 'desktop', 'desktop', '', ''],
    [1280, 'wide1280', 'wide1280', '', 'w'],
    [1440, 'wide1440', 'wide1440', '', 'w'],
    [1920, 'wide1920', 'wide1920', '', 'w'],
  ];
  assert.deepEqual(result.live, expected, 'The editable canvas must use the correct branch and CSS source order');
  assert.deepEqual(result.reopened, expected[5]);
  assert.deepEqual(result.reset, [1440, 'wide1440', 'wide1280', '', 'w']);
  assert.deepEqual(result.archived, expected, 'The ZIP stylesheet must render the same cascade as the canvas');
  assert.deepEqual(result.inspector, expected.map((row) => row.slice(1)));
  assert.equal(result.imported, 1, 'An edit should update the existing equivalent media rule');
  assert.deepEqual(result.media, [
    '(max-width: 640px)',
    '(max-width: 767px)',
    '(max-width: 991px)',
    '',
    '(min-width: 1280px)',
    '(min-width: 1440px)',
    '(min-width: 1920px)',
  ]);
  assert.deepEqual(result.enabled, ['wide1440']);
  assert.deepEqual(result.variables, ['2', '2', '1', '1', '3', '4', '4']);
  assert.deepEqual(result.animations, [[false,false],[true,false],[false,false],[false,false],[false,false],[false,true],[false,true]]);
  assert.deepEqual(result.legacy, { enabled: [], colors: ['black', 'purple', 'red'], invalid: true });
  assert.match(result.css, /@media\s*\(max-width:\s*1400px\)\s*\{\s*\.custom\s*\{/);
});
