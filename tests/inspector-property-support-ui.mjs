import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { Browser, edit, origin, register, requireLocalSmoke } from './cloud-client.mjs';
import { button, eventually, expectStyles, group, setValue, withExportedPage } from './layout-inspector.mjs';
import { launchPublishedBrowser } from './published-app-checks.mjs';

const originalColumns = '24px 36px';
const editedColumns = '41px 53px';
const otherColumns = '13px 21px';
const textbox = (scope, name) => scope.getByRole('textbox', { name, exact: true });

function sample(tagName, id, options = {}) {
  return { tagName, name: id, ...options, attributes: { id, ...options.attributes } };
}

async function seed(owner, site) {
  const name = 'Inspector property support';
  await owner.request('/api/sites', { method: 'POST', status: 201, data: { id: site, workspaceId: owner.id, name } });
  const src = '/layouts/geometria.svg';
  const components = [
    sample('section', 'flex-parent', { components: [
      sample('img', 'photo', { type: 'image', classes: ['shared-columns'], src, attributes: { src, alt: 'Geometry' } }),
    ] }),
    sample('div', 'gallery', { classes: ['shared-columns'], components: [
      sample('span', 'caption', { type: 'text', components: [{ type: 'textnode', content: 'Caption' }] }),
    ] }),
    sample('div', 'other-grid'),
    sample('input', 'field', { attributes: { type: 'date', placeholder: 'Legacy hint' } }),
    sample('studio-badge', 'badge', { type: 'forma-custom-element' }),
  ];
  const elementRule = (id, style) => ({ selectors: [{ name: id, type: 2 }], style });
  const resources = {
    settings: { name, domain: '', hosting: 'static' }, pages: ['home'], collections: [],
    'page/home': { id: 'home', name: 'Inicio', frames: [{ component: { type: 'wrapper', components,
      formaPage: { id: 'home', name: 'Inicio', path: '/', seoTitle: '', description: '' } } }] },
    'design/styles': [
      elementRule('flex-parent', { display: 'flex' }),
      elementRule('photo', { 'grid-template-columns': '71px', opacity: '0.75' }),
      elementRule('gallery', { display: 'grid' }),
      { selectors: ['shared-columns'], style: { 'grid-template-columns': originalColumns } },
      elementRule('other-grid', { display: 'grid', 'grid-template-columns': otherColumns }),
    ],
  };
  await owner.request('/api/sites/' + site + '/sync', { method: 'POST', data: {
    id: randomUUID(), edits: Object.entries(resources).map(([key, value]) => edit(key, 0, value)),
  } });
}

async function expectBlocked(action, property) {
  assert(await action.isDisabled(), 'The incompatible proposal for ' + property + ' must disable its submit button');
  const hasReason = await action.evaluate(control => (control.getAttribute('aria-describedby') ?? '').split(/\s+/).some(id => {
    const hint = control.ownerDocument.getElementById(id);
    return hint?.checkVisibility() && hint.textContent.trim();
  }));
  assert(hasReason, 'The disabled button must reference a visible explanation for ' + property);
}

async function checkSavedPage(scope) {
  await expectStyles(scope.locator('#photo'), { flexGrow: '2', opacity: '0.75' });
  await expectStyles(scope.locator('#gallery'), { gridTemplateColumns: editedColumns });
  await expectStyles(scope.locator('#other-grid'), { gridTemplateColumns: otherColumns });
  await expectStyles(scope.locator('#caption'), { gridColumnStart: '2', gridColumnEnd: '3' });
  await scope.locator('#field[type="checkbox"][checked][required]:not([placeholder])').waitFor({ state: 'attached' });
  await scope.locator('#gallery[data-purpose="catalog"]:not([poster])').waitFor({ state: 'attached' });
  await scope.locator('studio-badge#badge[tone="neutral"]').waitFor({ state: 'attached' });
}

async function checkD1(owner, site) {
  await eventually(async () => {
    const { rows } = await owner.json('/api/sites/' + site + '/sync?since=0');
    const read = key => JSON.parse(rows.find(row => row.key === key).value);
    const styles = read('design/styles').map(rule => rule.style);
    const page = read('page/home').frames[0].component;
    const attrs = id => page.components.find(component => component.attributes?.id === id)?.attributes ?? {};
    const field = attrs('field'), gallery = attrs('gallery');
    return {
      tracks: styles.map(style => style['grid-template-columns']).filter(Boolean).sort(),
      flexItem: styles.some(style => style['flex-grow'] === '2' && style.opacity === '0.75'),
      gridItem: styles.some(style => style['grid-column'] === '2 / 3'),
      invalidItem: styles.some(style => style['flex-grow'] === '8' || style['grid-column'] === '8 / 9'),
      field: { type: field.type, checked: 'checked' in field, required: 'required' in field, placeholder: 'placeholder' in field },
      gallery: { purpose: gallery['data-purpose'], poster: 'poster' in gallery },
      badge: attrs('badge').tone,
    };
  }, { tracks: [editedColumns, otherColumns].sort(), flexItem: true, gridItem: true, invalidItem: false,
    field: { type: 'checkbox', checked: true, required: true, placeholder: false },
    gallery: { purpose: 'catalog', poster: false }, badge: 'neutral' },
  'Local D1 must contain just the accepted edits and preserve unrelated rules');
}

export async function runSmoke() {
  await requireLocalSmoke();
  const site = randomUUID(), owner = new Browser();
  await register(owner, 'property-support-' + site + '@example.test', randomBytes(24).toString('base64url'));
  await seed(owner, site);
  const browser = await launchPublishedBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 950 }, acceptDownloads: true, serviceWorkers: 'block' });
    await context.addCookies([...owner.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(8500);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/#/sitios/' + site + '/diseno');
    const frame = page.frameLocator('iframe.gjs-frame:visible').first();
    const inspector = page.getByRole('complementary', { name: 'Inspector de propiedades' });
    const tree = group(page, 'Estructura de la página'), targets = group(inspector, 'Destino de los estilos');
    async function select(id) {
      if (!await tree.isVisible()) await button(page, 'Navegador').click();
      await button(tree, id).click();
      await inspector.locator('.element-heading').getByText(id, { exact: true }).waitFor();
    }
    const prop = textbox(inspector, 'Propiedad CSS'), value = textbox(inspector, 'Valor CSS');
    const add = button(inspector, 'Añadir propiedad');
    async function openProperties() {
      if (!await prop.isVisible()) await inspector.getByText('Propiedades personalizadas', { exact: true }).click();
    }
    async function propose(property, css, allowed) {
      await openProperties();
      await prop.fill(property);
      await value.fill(css);
      if (allowed) {
        await add.click();
      } else {
        await expectBlocked(add, property);
        await value.press('Enter');
      }
    }

    await select('photo');
    await button(inspector, 'Estilos').click();
    await button(targets, '.shared-columns').click();
    await propose('grid-template-columns', '99px', false);
    await expectStyles(frame.locator('#gallery'), { gridTemplateColumns: originalColumns });
    await button(targets, 'Elemento').click();
    await openProperties();
    const tracks = textbox(inspector, 'grid-template-columns');
    assert.equal(await tracks.inputValue(), '71px');
    assert(await tracks.isDisabled(), 'An old declaration on the image can only be reset');
    await button(inspector, 'Restablecer grid-template-columns').click();
    await tracks.waitFor({ state: 'detached' });
    await propose('grid-column', '8 / 9', false);
    await propose('flex-grow', '2', true);
    await expectStyles(frame.locator('#photo'), { flexGrow: '2', opacity: '0.75' });

    await select('caption');
    await propose('flex-grow', '8', false);
    await propose('grid-column', '2 / 3', true);
    await expectStyles(frame.locator('#caption'), { gridColumnStart: '2', gridColumnEnd: '3' });
    await select('gallery');
    await button(targets, '.shared-columns').click();
    await openProperties();
    assert.equal(await tracks.inputValue(), originalColumns, 'Resetting the image must preserve the shared grid tracks');
    await setValue(tracks, editedColumns);
    await expectStyles(frame.locator('#gallery'), { gridTemplateColumns: editedColumns });
    await expectStyles(frame.locator('#other-grid'), { gridTemplateColumns: otherColumns });

    await select('field');
    await button(inspector, 'Ajustes').click();
    const type = inspector.getByRole('combobox', { name: 'Tipo de campo', exact: true });
    const placeholder = textbox(inspector, 'Marcador de posición');
    assert.equal(await type.inputValue(), 'date');
    assert(await placeholder.isDisabled(), 'A date input cannot edit its placeholder');
    assert.equal(await placeholder.inputValue(), 'Legacy hint');
    const savedHint = inspector.getByRole('listitem').filter({ hasText: 'Legacy hint' });
    await savedHint.hover();
    await button(savedHint, 'Quitar atributo placeholder').click();
    await frame.locator('#field:not([placeholder])').waitFor();
    await type.selectOption('checkbox');
    const canvasField = frame.locator('#field[type="checkbox"]');
    await canvasField.waitFor();
    assert(await placeholder.isDisabled(), 'A checkbox cannot edit its placeholder');
    for (const [label, attribute] of [['Marcado inicialmente', 'checked'], ['Campo obligatorio', 'required']]) {
      const control = inspector.getByRole('checkbox', { name: label, exact: true });
      const state = async () => ({
        inspectorChecked: await control.isChecked(),
        ...await canvasField.evaluate((input, name) => ({
          fieldHasAttribute: input.hasAttribute(name), fieldProperty: input[name],
        }), attribute),
      });
      await eventually(state, { inspectorChecked: false, fieldHasAttribute: false, fieldProperty: false },
        attribute + ' must start unset in the inspector and on the canvas');
      await control.click();
      await eventually(state, { inspectorChecked: true, fieldHasAttribute: true, fieldProperty: true },
        attribute + ' must propagate from the inspector to the canvas after one click');
    }

    await select('gallery');
    const form = inspector.getByRole('form', { name: 'Editar atributo personalizado' });
    const attr = textbox(form, 'Nombre del atributo'), literal = textbox(form, 'Valor del atributo');
    const save = button(form, 'Guardar atributo');
    await button(inspector, 'Añadir atributo').click();
    await attr.fill('poster');
    await literal.fill('cover.png');
    await expectBlocked(save, 'poster');
    await literal.press('Enter');
    assert.equal(await frame.locator('#gallery').getAttribute('poster'), null);
    await attr.fill('data-purpose');
    await literal.fill('catalog');
    await save.click();
    await frame.locator('#gallery[data-purpose="catalog"]').waitFor();
    await select('badge');
    await button(inspector, 'Añadir atributo').click();
    await attr.fill('tone');
    await literal.fill('neutral');
    await save.click();

    await checkD1(owner, site);
    await page.reload();
    await checkSavedPage(frame);
    await withExportedPage(browser, page, checkSavedPage);
    assert.deepEqual(errors, []);
    console.log('Verified inspector property support, scoped legacy resets and native attributes in D1, the reloaded editor and the exported ZIP.');
  } finally { await browser.close(); }
}
