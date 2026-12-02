import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, readSiteSnapshotRows, register, requireLocalSmoke, runId } from './cloud-client.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const proposalPrompt = 'Creá una variable de 24px, aplicala al hero solo en móvil y agregá la sección El taller antes del footer con una foto. Guardala como componente.';
const componentPrompt = 'Agregá una instancia del componente El taller después del footer.';
const invalidPrompt = 'Poné el título en Grid.';
const headingPrompt = 'Cambiá el título a H2 y escribí Madera a medida.';
const createMotionPrompt = 'Crea una animación Entrada de madera para el título seleccionado al hacer clic. Desplázalo 18 px y desvanece en 700 ms.';
const updateMotionPrompt = 'Haz que la animación Entrada de madera dure 1.2 segundos.';
const removeMotionPrompt = 'Elimina la interacción Entrada de madera del título seleccionado.';
const rejectedMotionPrompt = 'Propuesta de validación de una interacción ajena a la página.';
const editDesignPrompt = 'Actualiza Espaciado del hero a 32px, llámalo Ritmo y duplica el título. Mueve el original después del pie y renombra su capa Título final.';
const flipPrompt = 'Haz las cards de Categorías más grandes y redondeadas, reduce el gap y haz un flip al pasar el cursor para ver cada descripción por detrás.';
const typewriterPrompt = 'Agrega máquina de escribir al título de Categorías al hacer clic.';
const imagePrompt = 'Cambia la foto de Papel por una imagen nueva de un taller de encuadernación y agrega otra foto después de las tarjetas.';
const originalPhoto = '/media/plantillas/alisio-brujula.webp';
const reference = { name: 'referencia.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1HsAAAAASUVORK5CYII=', 'base64') };

async function waitForDesignRows(actor, site, match) {
  let rows;
  for (let attempt = 0; attempt < 50; attempt++) {
    rows = await readSiteSnapshotRows(actor, site);
    const resources = Object.fromEntries(rows.filter(row => row.value !== null).map(row => [row.key, JSON.parse(row.value)]));
    if (match(resources)) return resources;
    await new Promise(resolve => setTimeout(resolve, 140));
  }
  assert.fail('The design changes did not synchronize. Last observed revisions: ' + rows.map(row => row.key + '@' + row.rev).join(', '));
}

async function waitForEffect(read, valid, message) {
  const deadline = performance.now() + 3500;
  let current;
  do {
    current = await read();
    if (valid(current)) return;
    await new Promise(resolve => setTimeout(resolve, 16));
  } while (performance.now() < deadline);
  assert.fail(message + ' Last value ' + JSON.stringify(current));
}

export async function runSmoke() {
  await requireLocalSmoke();
  const owner = new Browser(), site = randomUUID(), endpoint = '/api/sites/' + site;
  await register(owner, 'design-ai-' + runId + '@example.test', randomBytes(24).toString('base64url'));
  await owner.request('/api/sites', { method: 'POST', status: 201, data: { id: site, workspaceId: owner.id, name: 'Taller de diseño' } });
  const home = { id: 'home', name: 'Inicio', frames: [{ component: { type: 'wrapper', formaPage: {
    id: 'home', name: 'Inicio', path: '/', seoTitle: '', description: '',
  }, components: [
    { tagName: 'main', attributes: { id: 'site-content' }, components: [{
      tagName: 'section', name: 'Hero', style: { 'min-height': '120px' }, attributes: { id: 'site-hero' }, components: [{ type: 'text', tagName: 'h1',
        attributes: { id: 'site-title' }, components: [{ type: 'textnode', content: 'Madera y luz' }] }],
    }, { tagName: 'section', name: 'Categorías', components: [
      { type: 'text', tagName: 'h2', attributes: { id: 'category-title' }, components: [{ type: 'textnode', content: 'Categorías' }] },
      { tagName: 'div', name: 'Tarjetas', attributes: { id: 'categories' },
        style: { display: 'grid', 'grid-template-columns': 'repeat(2, minmax(0,1fr))', gap: '24px' },
        components: ['paper', 'wood'].map((key, index) => ({ tagName: 'article', name: index ? 'Madera' : 'Papel',
          attributes: { id: 'category-' + key }, style: { padding: '12px', 'background-color': '#eee8da' }, components: [
            ...(!index ? [{ type: 'image', tagName: 'img', attributes: { id: 'category-photo', src: originalPhoto,
              alt: 'Foto original de papel', srcset: originalPhoto + ' 1x' }, style: { width: '100%', height: '100px', 'object-fit': 'cover' } }] : []),
            { type: 'text', tagName: 'h3', components: [{ type: 'textnode', content: index ? 'Madera' : 'Papel' }] },
            { type: 'text', tagName: 'p', name: 'Descripción', attributes: { id: key + '-description' },
              components: [{ type: 'textnode', content: index ? 'Piezas de madera tallada.' : 'Ediciones en papel artesanal.' }] },
          ] })) },
    ] }] },
    { tagName: 'footer', name: 'Pie de página', attributes: { id: 'site-footer' } },
  ] } }] };
  await owner.request(endpoint + '/sync', { method: 'POST', data: { id: randomUUID(), edits: [
    edit('pages', 0, ['home']), edit('page/home', 0, home), edit('design/styles', 0, []),
    edit('collections', 0, []), edit('settings', 0, { name: 'Taller de diseño', domain: '', hosting: 'static' }),
  ] } });

  const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addCookies([...owner.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/#/sitios/' + site + '/diseno');
    const canvas = page.frameLocator('iframe.gjs-frame:visible').first();
    await canvas.locator('#site-hero').click({ position: { x: 10, y: 105 } });
    await button(page, 'Abrir asistente de Forma').click();
    const chat = page.getByRole('dialog', { name: 'Asistente de Forma', exact: true });
    await button(chat, 'Editar diseño').click({ timeout: 4500 });
    const prompt = chat.getByRole('textbox', { name: 'Cambios de diseño' });
    const send = async text => { await prompt.fill(text); await prompt.press('Enter'); };
    const review = () => button(chat, 'Ver propuesta').click();
    const preview = page.getByRole('dialog', { name: 'Propuesta de diseño', exact: true });
    const workshop = scope => scope.getByRole('heading', { name: 'El taller', exact: true });

    await chat.locator('input[type=file]').setInputFiles(reference);
    await send(proposalPrompt);
    await review();
    assert.equal(await workshop(canvas).count(), 0);
    const designPreview = preview.frameLocator('iframe');
    await workshop(designPreview).waitFor();
    assert.equal(await designPreview.locator('#site-hero').evaluate(el => getComputedStyle(el).paddingTop), '0px');
    assert(await designPreview.getByRole('img', { name: 'Banco de trabajo de roble' }).evaluate(async img => {
      await img.decode(); return img.naturalWidth > 0;
    }));
    await button(preview, 'Móvil').click();
    await workshop(designPreview).waitFor();
    assert.equal(await designPreview.locator('#site-hero').evaluate(el => getComputedStyle(el).paddingTop), '24px');
    assert(await designPreview.locator('body').evaluate(body => body.scrollWidth <= innerWidth));
    if (process.env.FORMA_SMOKE_SCREENSHOTS === '1') {
      const folder = await mkdtemp(join(tmpdir(), 'forma-ai-design-'));
      await preview.screenshot({ path: join(folder, 'proposal-mobile.png') });
      await button(preview, 'Escritorio').click();
      await preview.screenshot({ path: join(folder, 'proposal-desktop.png') });
      console.log('Design assistant screenshots at ' + folder);
    }
    await button(preview, 'Aplicar cambios').click();
    await workshop(canvas).waitFor();
    assert(await workshop(canvas).evaluate(el => !!el.closest('section').nextElementSibling?.matches('#site-footer')));
    const hasWorkshop = rows => JSON.stringify(rows['page/home']).includes('El taller');
    const saved = await waitForDesignRows(owner, site, hasWorkshop);
    assert(JSON.stringify(saved['design/styles']).includes('var(--forma-v-'));
    assert(JSON.stringify(saved['design/symbols']).includes('El taller'));
    assert(JSON.stringify(saved['design/symbols']).includes('formaInteractions') || JSON.stringify(saved['page/home']).includes('formaInteractions'));
    assert(JSON.stringify(saved['design/assets']).includes('/assets/'));
    assert.equal(saved['design/site'].variableCollections[0].variables[0].name, 'Espaciado del hero');
    await button(chat, 'Cerrar asistente').click();
    await button(page, 'Deshacer').click();
    await workshop(canvas).waitFor({ state: 'detached' });
    const undone = await waitForDesignRows(owner, site, rows => !hasWorkshop(rows));
    assert(!JSON.stringify(undone['design/styles']).includes('var(--forma-v-'));
    assert(!undone['design/site']?.variableCollections?.[0]?.variables.length);
    assert((undone['design/assets'] ?? []).every(asset => asset.src === originalPhoto));
    assert(!undone['design/symbols']?.length);
    await button(page, 'Rehacer').click();
    await workshop(canvas).waitFor();
    const redone = await waitForDesignRows(owner, site, hasWorkshop);
    assert.equal(redone['design/site'].variableCollections[0].variables[0].id, saved['design/site'].variableCollections[0].variables[0].id);

    await button(page, 'Abrir asistente de Forma').click();
    await send(componentPrompt);
    await review();
    await button(preview, 'Aplicar cambios').click();
    await workshop(canvas).nth(1).waitFor();
    assert.equal(await workshop(canvas).count(), 2);
    assert(await workshop(canvas).last().evaluate(el => !!el.closest('section').previousElementSibling?.matches('#site-footer')));
    await button(chat, 'Cerrar asistente').click();
    await canvas.locator('#site-title').click();
    await button(page, 'Abrir asistente de Forma').click();
    await send(invalidPrompt);
    await chat.getByRole('alert').getByText(/Grid|contenedor|distribución/).waitFor();
    assert.equal(await button(chat, 'Ver propuesta').count(), 0);
    assert.notEqual(await canvas.locator('#site-title').evaluate(el => getComputedStyle(el).display), 'grid');

    await send(headingPrompt);
    await review();
    assert.equal(await preview.frameLocator('iframe').locator('#site-title').evaluate(el => el.tagName), 'H2');
    assert.equal(await canvas.locator('#site-title').evaluate(el => el.tagName), 'H1');
    await button(preview, 'Cerrar diálogo').click();
    await page.waitForFunction(() => document.body.innerText.includes('Sincronizado'));
    const latest = (await readSiteSnapshotRows(owner, site)).find(row => row.key === 'page/home');
    const changed = JSON.parse(latest.value);
    changed.frames[0].component.components[0].components[0].components[0].components[0].content = 'Actualizado por el equipo';
    await owner.request(endpoint + '/sync', { method: 'POST', data: { id: randomUUID(), edits: [edit(latest.key, latest.rev, changed)] } });
    await review();
    await button(preview, 'Aplicar cambios').click();
    await preview.getByRole('alert').getByText(/diseño cambió/).waitFor();
    await button(preview, 'Descartar').click();
    await canvas.getByRole('heading', { name: 'Actualizado por el equipo', exact: true }).waitFor();
    await send(headingPrompt);
    await review();
    await button(preview, 'Aplicar cambios').click();
    await canvas.getByRole('heading', { level: 2, name: 'Madera a medida', exact: true }).waitFor();

    await button(chat, 'Cerrar asistente').click();
    const title = canvas.locator('#site-title');
    await title.click();
    const inspector = page.getByRole('complementary', { name: 'Inspector de propiedades' });
    await button(inspector, 'Interacciones').click();
    await button(page, 'Abrir asistente de Forma').click();
    await send(createMotionPrompt);
    await Promise.race([
      button(chat, 'Ver propuesta').waitFor(),
      chat.getByRole('alert').waitFor().then(async () => assert.fail(await chat.getByRole('alert').innerText())),
    ]);
    await review();
    const previewTitle = preview.frameLocator('iframe').locator('#site-title');
    await previewTitle.waitFor();
    assert.equal(await inspector.getByRole('button', { name: /Entrada de madera/ }).count(), 0);
    assert.equal(await title.getAttribute('data-forma-motion'), null);
    assert(await previewTitle.getAttribute('data-forma-motion'));
    await previewTitle.click();
    await previewTitle.evaluate(el => new Promise((resolve, reject) => {
      const deadline = performance.now() + 500;
      function frame() {
        if (Number(getComputedStyle(el).opacity) < 0.99) resolve();
        else if (performance.now() > deadline) reject(new Error('The proposed click interaction did not play.'));
        else requestAnimationFrame(frame);
      }
      frame();
    }));
    await button(preview, 'Aplicar cambios').click();
    const storedMotions = rows => rows['page/home'].frames[0].component.components[0].components[0].components[0].formaInteractions ?? [];
    const savedMotion = await waitForDesignRows(owner, site, rows => storedMotions(rows).some(item => item.name === 'Entrada de madera'));
    const [interaction] = storedMotions(savedMotion);
    assert.equal(interaction.trigger, 'click');
    assert.deepEqual(interaction.actions.map(({ property, duration }) => [property, duration]), [['y', .7], ['opacity', .7]]);
    await button(chat, 'Cerrar asistente').click();
    await inspector.getByRole('button', { name: /Entrada de madera/ }).click();
    await page.getByRole('region', { name: 'Línea de tiempo de la interacción' }).waitFor();
    assert.equal(await inspector.getByRole('combobox', { name: 'Disparador' }).inputValue(), 'click');
    await button(page.getByRole('region', { name: 'Línea de tiempo de la interacción' }), 'Cerrar línea de tiempo').click();

    await button(page, 'Abrir asistente de Forma').click();
    await send(updateMotionPrompt);
    await review();
    await button(preview, 'Aplicar cambios').click();
    const updatedMotion = await waitForDesignRows(owner, site, rows => storedMotions(rows)[0]?.actions[0]?.duration === 1.2);
    assert.equal(storedMotions(updatedMotion)[0].id, interaction.id);
    assert.equal(storedMotions(updatedMotion)[0].trigger, 'click');
    await send(removeMotionPrompt);
    await review();
    await button(preview, 'Aplicar cambios').click();
    await waitForDesignRows(owner, site, rows => !storedMotions(rows).length);
    await button(chat, 'Cerrar asistente').click();
    await button(page, 'Deshacer').click();
    await waitForDesignRows(owner, site, rows => storedMotions(rows)[0]?.id === interaction.id);

    const beforeRejected = await readSiteSnapshotRows(owner, site);
    await button(page, 'Abrir asistente de Forma').click();
    await send(rejectedMotionPrompt);
    await chat.getByRole('alert').getByText('La IA devolvió cambios que Forma no puede aplicar.', { exact: false }).waitFor();
    assert.equal(await button(chat, 'Ver propuesta').count(), 0);
    assert.deepEqual(await readSiteSnapshotRows(owner, site), beforeRejected);
    await send(editDesignPrompt);
    await review();
    await button(preview, 'Aplicar cambios').click();
    await canvas.getByRole('heading', { level: 2, name: 'Madera a medida', exact: true }).nth(1).waitFor();
    assert(await canvas.locator('#site-footer + #site-title').isVisible());
    const edited = await waitForDesignRows(owner, site, rows => rows['design/site'].variableCollections[0].variables[0].name === 'Ritmo');
    assert.equal(edited['design/site'].variableCollections[0].variables[0].id, saved['design/site'].variableCollections[0].variables[0].id);
    assert.equal(edited['design/site'].variableCollections[0].variables[0].value, '32px');
    assert.equal(edited['page/home'].frames[0].component.components.find(node => node.attributes?.id === 'site-title')['custom-name'], 'Título final');

    await send(flipPrompt);
    await review();
    const effectFrame = preview.frameLocator('iframe'), paper = effectFrame.locator('#category-paper');
    await paper.locator('[data-forma-flip-face="front"] h3').waitFor();
    const rear = paper.locator('[data-forma-flip-face="back"]');
    assert.equal(await rear.textContent(), 'Ediciones en papel artesanal.');
    assert.equal(await paper.locator('[data-forma-flip-face="front"] p').count(), 0);
    assert.equal(await effectFrame.locator('#categories').evaluate(node => getComputedStyle(node).gap), '8px');
    assert.equal(await paper.evaluate(node => getComputedStyle(node).borderRadius), '20px');
    const rotor = paper.locator('[data-forma-flip-rotor]');
    const angle = () => rotor.evaluate(el => {
      const transform = getComputedStyle(el).transform;
      return transform === 'none' ? 1 : new DOMMatrix(transform).m11;
    });
    await paper.hover();
    await waitForEffect(angle, value => value < -.95, 'The card did not turn on hover.');
    await effectFrame.locator('#category-title').hover();
    await waitForEffect(angle, value => value > -.88 && value < .88, 'The reverse turn skipped its intermediate frames.');
    await waitForEffect(angle, value => value > .95, 'The card did not return to the front.');
    await paper.hover();
    await waitForEffect(angle, value => value > .15 && value < .78, 'The card did not start turning again.');
    const interrupted = await rotor.evaluate(el => {
      const angle = () => new DOMMatrix(getComputedStyle(el).transform).m11;
      const before = angle();
      el.parentElement.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
      return { before, after: angle() };
    });
    assert(Math.abs(interrupted.before - interrupted.after) < .08, 'Interrupting the turn must preserve the current angle.');
    await waitForEffect(angle, value => value > .95, 'The interrupted turn did not reverse.');
    await paper.focus();
    await waitForEffect(angle, value => value < -.95, 'The card did not turn on focus.');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await paper.locator('[data-forma-flip-rotor]:not([data-forma-flip-playing])').waitFor();
    assert.equal(await paper.getAttribute('data-forma-flip-ready'), null);
    assert.equal(await rear.evaluate(node => getComputedStyle(node).transform), 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await button(preview, 'Aplicar cambios').click();
    await canvas.locator('#category-wood [data-forma-flip-face="back"]').getByText('Piezas de madera tallada.').waitFor();

    await send(typewriterPrompt);
    await review();
    const typed = effectFrame.locator('#category-title');
    await typed.click();
    await waitForEffect(() => typed.evaluate(el => ({ text: el.textContent,
      hidden: [...el.querySelectorAll('[data-forma-typing-tail]')].map(part => part.textContent).join(''),
    })), state => state.hidden && state.text === 'Categorías', 'The typewriter did not render on click.');
    await button(preview, 'Aplicar cambios').click();
    await preview.waitFor({ state: 'hidden' });

    await send(imagePrompt);
    await review();
    const replacement = effectFrame.getByRole('img', { name: 'Taller de encuadernación' });
    await replacement.scrollIntoViewIfNeeded();
    assert(await replacement.evaluate(async el => { await el.decode(); return el.naturalWidth > 0 && !el.hasAttribute('srcset'); }));
    const insertedPhoto = effectFrame.locator('#categories + img');
    await insertedPhoto.scrollIntoViewIfNeeded();
    assert(await insertedPhoto.evaluate(async el => { await el.decode(); return el.naturalWidth > 0; }));
    assert.equal(await canvas.locator('#category-photo').getAttribute('alt'), 'Foto original de papel');
    await button(preview, 'Aplicar cambios').click();
    await canvas.getByRole('img', { name: 'Taller de encuadernación' }).waitFor();
    const final = await waitForDesignRows(owner, site, rows => JSON.stringify(rows['design/assets'] ?? []).includes('Taller de encuadernación'));
    assert(final['design/assets'].some(asset => asset.name.includes('Taller de encuadernación') && asset.src.includes('/assets/')));
    assert(final['design/assets'].some(asset => asset.name.includes('Hilo de encuadernación') && asset.src.includes('/assets/')));
    assert(JSON.stringify(final['page/home']).includes('"property":"typewriter"'));
    await button(chat, 'Cerrar asistente').click();
    await canvas.locator('#category-title').click();
    await button(page, 'Interacciones del sitio').click();
    await button(page, 'Preajustes').click();
    const presets = page.locator('.motion-preset');
    assert(await presets.count() >= 35, 'The native library offers effects across several groups.');
    await presets.filter({ hasText: 'Máquina de escribir' }).click();
    await page.getByRole('region', { name: 'Línea de tiempo de la interacción' }).waitFor();
    assert.deepEqual(errors, []);
    console.log('Design assistant verified with a local provider fixture, including flip cards, typewriter, the preset library and image replacement.');
  } finally {
    await browser.close();
  }
}
