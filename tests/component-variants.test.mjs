import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

test('native symbol variants inherit Base and stay scoped through nested instances, snapshots and export', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url);
  const { outputFiles } = await build({
    stdin: {
      resolveDir: root,
      contents: `
      export * from './src/componentVariants';
      export {changeNode,createCore,exposeField,readNode,readProject,snapshot,updateStyles} from './src/core';
      export {buildSiteArchive,componentPreviewDocument} from './src/render';
      export {parseBackup} from './src/workspace';
      export {split,assemble} from './shared/documents';
    `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'VariantFixture',
    platform: 'browser',
    jsx: 'automatic',
    target: 'es2022',
    define: { 'import.meta.url': JSON.stringify('https://variants.example.test/fixture.js') },
    plugins: [{
      name: 'raw-asset',
      setup(p) {
        p.onResolve(
          { filter: /\?raw$/ },
          (args) => ({ path: require.resolve(args.path.slice(0, -4)), namespace: 'raw' }),
        );
        p.onLoad(
          { filter: /.*/, namespace: 'raw' },
          async (args) => ({ contents: await readFile(args.path, 'utf8'), loader: 'text' }),
        );
      },
    }],
  });
  const args = {
    executablePath: process.env.FORMA_CHROME_PATH || undefined,
    headless: true,
    args: ['--disable-dev-shm-usage'],
  };
  let browser;
  try {
    browser = await chromium.launch(args);
  } catch (e) {
    if (args.executablePath || !String(e).includes("Executable doesn't exist")) throw e;
    browser = await chromium.launch({ ...args, channel: 'chrome' });
  }
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1500, height: 840 } });
  await page.route(
    'https://variants.example.test/**',
    (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><div id="editor" style="width:1400px;height:600px"></div>',
      }),
  );
  await page.goto('https://variants.example.test');
  await page.addScriptTag({ content: outputFiles[0].text });
  const result = await page.evaluate(async () => {
    const api = window.VariantFixture;
    const editor = api.createCore(document.getElementById('editor'));
    await new Promise((resolve) => editor.on('load', resolve));
    const page = editor.Pages.getSelected(), root = page.getMainComponent();
    root.set('formaSite', { name: 'Variants', domain: '', hosting: 'static', collections: [] });
    root.set('formaPage', { id: page.getId(), name: 'Home', path: '/', seoTitle: '', description: '' });
    const inner1 = root.append({
      tagName: 'aside',
      name: 'Badge',
      components: [{ tagName: 'span', components: 'Label' }],
    })[0];
    const inner = editor.Components.addSymbol(inner1);
    const first = root.append({
      tagName: 'article',
      name: 'Card',
      components: [{ tagName: 'h2', classes: ['headline'], components: 'Hello' }],
    })[0];
    first.append(editor.Components.addSymbol(inner));
    const main = editor.Components.addSymbol(first);
    const title = main.components().at(0), innerTitle = inner.components().at(0);
    api.updateStyles(editor, title, '', 'desktop', { '--state': 'base', padding: '8px' });
    api.updateStyles(editor, innerTitle, '', 'desktop', { '--state': 'inner-base' });
    const dark = api.addComponentVariant(editor, main, 'Oscura'),
      red = api.addComponentVariant(editor, inner, 'Oscura');
    api.updateVariantStyles(editor, main, title, dark.id, 'desktop', { '--state': 'dark', color: 'red' });
    api.updateVariantStyles(editor, main, title, dark.id, 'mobile', { '--state': 'small' });
    api.updateVariantStyles(editor, inner, innerTitle, red.id, 'desktop', { '--state': 'inner-red' });
    const second = root.append(editor.Components.addSymbol(main))[0];
    api.setInstanceVariant(editor, first, dark.id);
    api.setInstanceVariant(editor, second.components().at(1), red.id);
    api.exposeField(inner, innerTitle, 'text', true);
    const field = inner.get('formaFields')[0];
    api.changeNode(editor, inner1, api.readNode(editor, inner1, true), (node) => {
      node.values[field.nodeId + ':text'] = 'Personalized badge';
    });
    const pause = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    let frame = editor.Canvas.getFrameEl();
    async function measure(docFrame, width) {
      docFrame.style.width = width + 'px';
      docFrame.style.maxWidth = 'none';
      await pause();
      return [...docFrame.contentDocument.querySelectorAll('article')].map((article) => {
        const own = docFrame.contentWindow.getComputedStyle(article.querySelector('h2'));
        const inner = docFrame.contentWindow.getComputedStyle(article.querySelector('aside span'));
        return [
          own.getPropertyValue('--state').trim(),
          own.paddingTop,
          inner.getPropertyValue('--state').trim(),
        ];
      });
    }
    const live = await measure(frame, 1200), mobile = await measure(frame, 390);
    const disallowed = api.variantTarget(editor, main, first.components().at(1).components().at(0));
    const empty = api.variantRules(editor, main, title, dark.id).tablet ?? {};
    const own = api.variantRules(editor, main, first.components().at(0), dark.id).desktop;
    const before = api.snapshot(editor);
    const preview = api.componentPreviewDocument(
      editor,
      api.readProject(editor),
      { page: api.readProject(editor).pages[0], path: '/' },
      main,
      dark.id,
    );
    const previewUnchanged = JSON.stringify(before) === JSON.stringify(api.snapshot(editor));
    const show = async (markup) => {
      const f = document.createElement('iframe');
      f.sandbox = 'allow-same-origin';
      const ready = new Promise((r) => f.onload = r);
      f.srcdoc = markup;
      document.body.append(f);
      await ready;
      return f;
    };
    const previewFrame = await show(preview), previewStyle = await measure(previewFrame, 1200);
    const restored = api.parseBackup(
      JSON.stringify(
        api.assemble(
          api.split({ format: 'forma-project', version: 2, savedAt: new Date().toISOString(), data: before }),
        ),
      ),
    );
    const loaded = api.createCore(undefined, restored.data);
    const loadedRoot = loaded.Pages.getAll()[0].getMainComponent();
    const selections = [
      api.instanceVariant(loaded, loadedRoot.components().at(1)),
      api.instanceVariant(loaded, loadedRoot.components().at(2)),
      api.instanceVariant(loaded, loadedRoot.components().at(2).components().at(1)),
    ];
    const { zip } = await api.buildSiteArchive(loaded, api.readProject(loaded));
    const css = await zip.file('assets/estilos.css').async('string'),
      html = await zip.file('index.html').async('string');
    const archived = await show(
      html.replace('<link rel="stylesheet" href="assets/estilos.css">', '<style>' + css + '</style>'),
    );
    const exported = await measure(archived, 1200), exportedMobile = await measure(archived, 390);
    const fieldTexts = [...archived.contentDocument.querySelectorAll('aside span')].map((n) => n.textContent);
    const reopenedMain = loaded.Components.getSymbols().find(m => m.getId() === main.getId());
    api.removeComponentVariant(loaded,reopenedMain,dark.id);
    const orphanAfterImport = JSON.stringify(api.snapshot(loaded)).includes(dark.id);
    const mainSizes = [main.components().length];
    const temporary = editor.Pages.add({
      id: 'component-gallery',
      skipFromStorage: true,
      frames: [{ refComponent: main }],
    }, { select: true });
    await pause();
    editor.Canvas.getFrameEl().style.width = '1200px';
    editor.Canvas.getFrameEl().style.maxWidth = 'none';
    await pause();
    const temporaryFrame = temporary.getMainFrame();
    const fingerprint = JSON.stringify(api.snapshot(editor));
    const stop = api.projectVariant(editor, main, dark.id);
    await pause();
    const liveMain = title.getEl(temporaryFrame);
    const projected = liveMain?.ownerDocument.defaultView.getComputedStyle(liveMain).getPropertyValue('--state')
      .trim();
    const temporaryCount = api.readProject(editor).pages.length;
    const cleanProjection = fingerprint === JSON.stringify(api.snapshot(editor));
    stop();
    const baseProjection = liveMain?.ownerDocument.defaultView.getComputedStyle(liveMain).getPropertyValue(
      '--state',
    ).trim();
    editor.Pages.select(page);
    editor.Pages.remove(temporary);
    await pause();
    frame = editor.Canvas.getFrameEl();
    mainSizes.push(main.components().length);
    editor.UndoManager.clear();
    api.setInstanceVariant(editor, first, '');
    await pause();
    editor.UndoManager.undo();
    await pause();
    const undoChoice = api.instanceVariant(editor, first);
    editor.UndoManager.redo();
    await pause();
    const redoChoice = api.instanceVariant(editor, first);
    api.setInstanceVariant(editor, first, dark.id);
    title.setId('renamed-native-title');
    const stable = api.variantRules(editor, main, title, dark.id).desktop?.['--state'];
    api.updateVariantStyles(editor, main, title, dark.id, 'mobile', { '--state': '' });
    const reset = await measure(frame, 390);
    api.renameComponentVariant(editor, main, dark.id, 'Noche');
    const renamed = api.componentVariants(main);
    await pause();
    editor.UndoManager.clear();
    api.removeComponentVariant(editor, main, dark.id);
    const removed = [
      api.instanceVariant(editor, first),
      api.componentVariants(main).length,
      api.instanceVariant(editor, second.components().at(1)),
    ];
    const baseAgain = await measure(frame, 1200);
    editor.UndoManager.undo();
    await pause();
    const restoredRemoval = {
      catalog: api.componentVariants(main),
      choice: api.instanceVariant(editor, first),
      style: api.variantRules(editor, main, title, dark.id).desktop?.['--state'],
    };
    editor.UndoManager.redo();
    await pause();
    const global = editor.Css.getRule('.headline')?.getStyle() ?? {};
    const count = api.readProject(editor).pages.length;
    const saved = JSON.stringify(api.snapshot(editor));
    mainSizes.push(main.components().length);
    const slots = api.createCore();
    const surface = slots.getWrapper();
    const standalone = surface.append({ tagName: 'aside', components: 'Badge' })[0];
    const badge = slots.Components.addSymbol(standalone);
    const nestedVariant = api.addComponentVariant(slots, badge, 'Destacada').id;
    const a = surface.append({ tagName: 'article' })[0];
    a.append(slots.Components.addSymbol(badge));
    a.append(slots.Components.addSymbol(badge));
    const card = slots.Components.addSymbol(a);
    const b = surface.append(slots.Components.addSymbol(card))[0];
    const c = surface.append(slots.Components.addSymbol(card))[0];
    const firstSlot = card.components().at(0), secondSlot = card.components().at(1);
    const nestedChoices = (parent) =>
      parent.components().models.map((node) => api.instanceVariant(slots, node));
    api.setInstanceVariant(slots, firstSlot, nestedVariant);
    const inherited = [
      nestedChoices(a),
      nestedChoices(b),
      nestedChoices(c),
      api.instanceVariant(slots, standalone),
    ];
    api.setInstanceVariant(slots, b.components().at(0), '');
    api.setInstanceVariant(slots, firstSlot, '');
    api.setInstanceVariant(slots, firstSlot, nestedVariant);
    const later = surface.append(slots.Components.addSymbol(card))[0];
    const afterOverride = [nestedChoices(a), nestedChoices(b), nestedChoices(later)];
    api.setInstanceVariant(slots, secondSlot, nestedVariant);
    const bothSlots = [
      nestedChoices(a),
      nestedChoices(b),
      nestedChoices(later),
      api.instanceVariant(slots, standalone),
    ];
    api.setInstanceVariant(slots, a.components().at(1), '', a);
    const fromContext = [
      nestedChoices(a),
      nestedChoices(b),
      nestedChoices(later),
      api.instanceVariant(slots, b.components().at(0), b),
      api.instanceVariant(slots, b.components().at(0)),
    ];
    slots.destroy();
    editor.destroy();
    loaded.destroy();
    return {
      live,
      mobile,
      exported,
      exportedMobile,
      previewStyle,
      previewUnchanged,
      disallowed: !!disallowed,
      empty,
      own,
      selections,
      fieldTexts,
      temporaryCount,
      projected,
      baseProjection,
      cleanProjection,
      undoChoice,
      redoChoice,
      stable,
      inherited,
      afterOverride,
      bothSlots,
      fromContext,
      nestedVariant,
      mainSizes,
      reset,
      renamed,
      removed,
      baseAgain,
      restoredRemoval,
      global,
      count,
      oldSelector: saved.includes(dark.id),
      orphanAfterImport,
      dark: dark.id,
      red: red.id,
    };
  });
  const base = ['base', '8px', 'inner-red'],
    dark = ['dark', '8px', 'inner-base'],
    small = ['small', '8px', 'inner-base'];
  assert.deepEqual(result.live, [dark, base]);
  assert.deepEqual(result.mobile, [small, base]);
  assert.deepEqual(result.exported, result.live);
  assert.deepEqual(result.exportedMobile, result.mobile);
  assert.deepEqual(result.previewStyle, [dark]);
  assert(result.previewUnchanged);
  assert(!result.disallowed);
  assert.deepEqual(result.empty, {});
  assert.equal(result.own['--state'], 'dark');
  assert.deepEqual(result.selections, [result.dark, '', result.red]);
  assert.deepEqual(result.fieldTexts, ['Personalized badge', 'Label', 'Label']);
  assert.equal(result.temporaryCount, 1);
  assert.equal(result.projected, 'dark');
  assert.equal(result.baseProjection, 'base');
  assert(result.cleanProjection);
  assert.equal(result.undoChoice, result.dark);
  assert.equal(result.redoChoice, '');
  assert.equal(result.stable, 'dark');
  assert.deepEqual(result.reset, [dark, base]);
  assert.deepEqual(result.renamed, [{ id: result.dark, name: 'Noche' }]);
  assert.deepEqual(result.removed, ['', 0, result.red]);
  assert.deepEqual(result.baseAgain, [['base', '8px', 'inner-base'], base]);
  assert.deepEqual(result.restoredRemoval, {
    catalog: [{ id: result.dark, name: 'Noche' }],
    choice: result.dark,
    style: 'dark',
  });
  assert.deepEqual(result.global, {});
  assert.equal(result.count, 1);
  assert.equal(result.oldSelector, false);
  assert.equal(result.orphanAfterImport,false);
  assert.deepEqual(result.mainSizes, [2, 2, 2]);
  const v = result.nestedVariant;
  assert.deepEqual(result.inherited, [[v, ''], [v, ''], [v, ''], '']);
  assert.deepEqual(result.afterOverride, [[v, ''], ['', ''], [v, '']]);
  assert.deepEqual(result.bothSlots, [[v, v], ['', v], [v, v], '']);
  assert.deepEqual(result.fromContext, [[v, ''], ['', ''], [v, ''], v, '']);
});

test('server composition retains nested variant choices but stores the catalog and anchors only on definitions', async (t) => {
  const { createTestHarness, unstable_splitSqlQuery } = await import('wrangler');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const harness = createTestHarness({
    root,
    workers: [{
      config: {
        name: 'forma-variant-compose-test',
        main: 'cloud/worker.ts',
        compatibility_date: '2026-11-01',
        compatibility_flags: ['nodejs_compat'],
        d1_databases: [{ binding: 'DB', database_name: 'variant-test', database_id: randomUUID() }],
        vars: { APP_ORIGIN: 'http://localhost', VERCEL_TOKEN: '' },
      },
    }],
  });
  t.after(() => harness.close());
  await harness.listen();
  const { DB: db } = await harness.getWorker().getEnv(),
    migrations = new URL('../migrations/', import.meta.url);
  for (const name of (await readdir(migrations)).filter((x) => x.endsWith('.sql')).sort()) {
    const sql = await readFile(new URL(name, migrations), 'utf8');
    await db.batch(unstable_splitSqlQuery(sql).map((s) => db.prepare(s)));
  }
  const { outputFiles } = await build({
    stdin: { resolveDir: root, contents: "export {composePage} from './cloud/composePage';" },
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    bundle: true,
    write: false,
  });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', outputFiles[0].text)(
    mod,
    mod.exports,
    createRequire(import.meta.url),
  );
  const catalog = [{ id: 'compact', name: 'Compacta' }];
  const badge = {
    tagName: 'aside',
    attributes: { id: 'badge' },
    __symbols: ['slot'],
    formaVariants: catalog,
    formaVariantKey: 'badge',
  };
  const card = {
    tagName: 'article',
    attributes: { id: 'card' },
    __symbols: [],
    formaVariants: [{ id: 'dark', name: 'Oscura' }],
    formaVariantKey: 'card',
    components: [{
      tagName: 'aside',
      attributes: { id: 'slot' },
      __symbol: 'badge',
      formaVariants: catalog,
      formaVariantKey: 'badge',
      formaVariantSlot: 'slot-one',
      formaSlotVariant: 'compact',
    }],
  };
  await db.batch([
    db.prepare(
      "INSERT INTO user VALUES('owner','Owner','owner@example.test',1,NULL,1,1),('market','Market','market@example.test',1,NULL,1,1)",
    ),
    db.prepare("INSERT INTO workspaces(id,owner,name,created) VALUES('space','owner','Demo',1)"),
    db.prepare("INSERT INTO workspace_members VALUES('space','market','marketer')"),
    db.prepare("INSERT INTO sites(id,workspace_id,name,created,updated) VALUES('site','space','Site',1,1)"),
    db.prepare(
      "INSERT INTO resources VALUES('site','pages','[\"home\"]',0),('site','design/styles','[]',0),('site','design/symbols',?,0)",
    )
      .bind(JSON.stringify([badge, card])),
  ]);
  const request = new Request('http://localhost/api/sites/site/pages/compose', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requestId: 'create',
      pageId: 'campaign',
      name: 'Campaña',
      path: '/campana/',
      symbolIds: ['card'],
    }),
  });
  const response = await mod.exports.composePage(
    request,
    db,
    { id: 'market', name: 'Market', email: 'market@example.test', emailVerified: true },
    'site',
    'marketer',
  );
  assert.equal(response.status, 200);
  const value = (key) =>
    db.prepare('SELECT value FROM resources WHERE site_id=? AND key=?').bind('site', key).first('value');
  const copy = JSON.parse(await value('page/campaign')).frames[0].component.components[0];
  assert.equal(copy.__symbol, 'card');
  assert.equal(copy.components[0].__symbol, 'badge');
  assert.equal(copy.components[0].formaVariantSlot, 'slot-one');
  assert.equal(copy.components[0].formaSlotVariant, 'compact');
  for (const replica of [copy, copy.components[0]]) {
    assert(!Object.hasOwn(replica, 'formaVariants'));
    assert(!Object.hasOwn(replica, 'formaVariantKey'));
  }
  assert.deepEqual(JSON.parse(await value('design/symbols'))[0].formaVariants, catalog);
});
