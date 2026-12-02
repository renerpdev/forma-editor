import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import JSZip from 'jszip';
import { Browser, edit, origin, readSiteSnapshotRows, register, requireLocalSmoke, runId } from './cloud-client.mjs';
import { fashionExample, verifyStorefrontCopy, verifyStorefrontSample } from './storefront-ui.mjs';

const examples = [
  { name: 'Alisio', category: 'Agencia de viajes', photos: 10, titles: {
    '/': 'Viajá lejos. Volvé con historias.', '/destinos/roma/': 'Roma', '/destinos/londres/': 'Londres', '/destinos/helsinki/': 'Helsinki',
  } },
  { name: 'Yunque', category: 'Entrenamiento', photos: 3, titles: { '/': 'Fuerza de barrio.' } },
  { name: 'Veta', category: 'Interiorismo', photos: 6, titles: {
    '/': 'Donde el diseño se vuelve hogar.', '/proyectos/casa-jacaranda/': 'Casa Jacarandá',
    '/proyectos/posada-del-mercado/': 'Posada del Mercado', '/proyectos/patio-de-ana/': 'El patio de Ana',
  } },
  { name: 'Prisma', category: 'Estudio digital', photos: 5, titles: { '/': 'Diseño digital que deja huella.' } },
  { name: 'Brasa', category: 'Comida y delivery', photos: 8, titles: { '/': '¿Qué se come hoy?' } },
  { name: 'Chispa', category: 'Marketing digital', photos: 10, titles: { '/': 'Hacemos que tu marca se escuche.' } },
  { name: 'Atolón', category: 'Alojamientos', photos: 8, titles: {
    '/': '¡Buen día, isla!', '/alojamientos/villa-mangle/': 'Villa Mangle', '/alojamientos/casa-coral/': 'Casa Coral',
    '/alojamientos/refugio-bambu/': 'Refugio Bambú', '/alojamientos/orilla-azul/': 'Orilla Azul',
    '/diario/el-arrecife-al-amanecer/': 'El arrecife al amanecer', '/diario/una-vuelta-por-el-muelle/': 'Una vuelta por el muelle',
    '/diario/desayuno-bajo-las-palmeras/': 'Desayuno bajo las palmeras',
  } },
  { name: 'Grada', category: 'Medio deportivo', photos: 8, titles: { '/': 'El salto que cambió la final.', '/cronicas/la-ultima-curva/': 'La última curva', '/cronicas/antes-del-silbato/': 'Antes del silbato', '/cronicas/una-decima/': 'La distancia de una décima' } },
  { name: 'Nexo', category: 'Software para comunidades', photos: 6, titles: { '/': 'Una comunidad, un solo lugar.' } },
  { name: 'Faro', category: 'Alquiler de autos', photos: 8, titles: { '/': 'Tu próximo viaje empieza acá.' } },
  { name: 'Trufa', category: 'Cuidado de mascotas', photos: 13, titles: { '/': 'Todo para tu mejor compañero.' } },
  { name: 'Oficio', category: 'Servicios para el hogar', photos: 8, titles: { '/': '¿Tu casa necesita una mano?' } },
  { name: 'Albor', category: 'Centro médico', photos: 7, titles: { '/': 'Encontrá tu especialista.' } },
  { name: 'Cumbre', category: 'Guía de montaña', photos: 4, titles: { '/': 'Hay un mundo más allá de la cumbre.' } },
  { name: 'Solana', category: 'Óptica y producto', photos: 9, titles: { '/': 'Anteojos que te quedan a vos.' } },
  { name: 'Dintel', category: 'Arquitectura residencial', photos: 3, titles: { '/': 'Diseñamos el habitar del mañana.' } },
  { name: 'Pulso Club', category: 'Entrenamiento funcional', photos: 7, titles: {
    '/': 'Entrená fuerte. Viví mejor.', '/el-club/': 'El club', '/reservas/': 'Reservá tu clase.',
  } },
  { name: 'Arce & Solís Legal', category: 'Estudio jurídico', photos: 5, siteNameHeading: true, titles: { '/': 'Arce & Solís Legal' } },
  { name: 'Vaivén Estudio', category: 'Estudio de danza', photos: 5, titles: { '/': 'Encontrá tu ritmo.' } },
  { name: 'Bravío', category: 'Aperitivos sin alcohol', photos: 8, titles: { '/': 'Todo el carácter de un buen aperitivo, en una copa sin alcohol.' } },
  fashionExample,
];
const cmsSeeds = {
  Alisio: { 'alisio-destinations': ['Destinos', 3] },
  Veta: { 'veta-projects': ['Proyectos', 3] },
  Brasa: { 'brasa-dishes': ['Platos', 8], 'brasa-kitchens': ['Cocinas', 3] },
  Bravío: { 'bravio-flavors': ['Sabores', 3], 'bravio-stores': ['Puntos de venta', 4] },
  Atolón: { 'atolon-stays': ['Alojamientos', 4], 'atolon-diary': ['Diario de viaje', 3] },
};
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog', { name: 'Crear sitio desde una plantilla', exact: true });

async function tabFor(browser, actor) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 930 }, locale: 'es-UY' });
  await context.addCookies([...actor.cookies].filter(([, value]) => value).map(([name, value]) => ({ name, value, url: origin })));
  const page = await context.newPage();
  page.setDefaultTimeout(18_000);
  return page;
}

async function chooser(page, dashboard) {
  await page.goto(dashboard);
  await button(page, 'Más opciones de nuevo sitio').click();
  await page.getByRole('menuitem', { name: 'Usar una plantilla', exact: true }).click();
  await dialog(page).getByRole('radio', { name: 'Alisio · Agencia de viajes' }).waitFor();
  return dialog(page);
}
async function choose(picker, example) {
  const choice = picker.locator('.template-choice').filter({ has: picker.page().getByRole('radio', { name: example.name + ' · ' + example.category }) });
  await choice.click();
  assert(await choice.locator('img').evaluate(async img => { await img.decode(); return img.naturalWidth === 256 && /\/vista-[\w-]+\.webp$/.test(img.src); }));
  const frame = picker.frameLocator('iframe[title="Vista previa de ' + example.name + '"]');
  await frame.getByRole('heading', { level: 1, name: example.titles['/'], exact: true }).waitFor();
  return frame;
}
async function inspectDocument(frame) {
  return frame.locator('body').evaluate(async body => {
    const doc = body.ownerDocument;
    const images = [...doc.images];
    await Promise.all(images.map(image => { image.loading = 'eager'; return image.decode(); }));
    await doc.fonts.ready;
    const splitWords = [];
    const walker = doc.createTreeWalker(body.querySelector('h1'), NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      for (const match of walker.currentNode.textContent.matchAll(/[\p{L}\p{N}]+/gu)) {
        const range = doc.createRange();
        range.setStart(walker.currentNode, match.index);
        range.setEnd(walker.currentNode, match.index + match[0].length);
        if (range.getClientRects().length > 1) splitWords.push(match[0]);
      }
    }
    const themedSubmit = [...doc.querySelectorAll('button[type=submit].site-cta')].every(button => {
      const reference = doc.createElement('a');
      reference.className = button.className;
      button.after(reference);
      const matches = getComputedStyle(button).backgroundColor === getComputedStyle(reference).backgroundColor;
      reference.remove();
      return matches;
    });
    return { width: doc.documentElement.clientWidth, scroll: doc.documentElement.scrollWidth, headings: doc.querySelectorAll('h1').length, themedSubmit,
      images: images.length, usefulImages: images.every(image => image.naturalWidth > 1 && new URL(image.src).pathname.endsWith('.webp') &&
        (image.alt.trim() || (image.getAttribute('alt') === '' && image.getAttribute('aria-hidden') === 'true'))),
      fonts: doc.fonts.size, splitWords };
  });
}

async function verifyHome(frame, name) {
  const header = frame.locator('header[data-widget="navbar"]');
  async function scrollTo(y, hidden) {
    await header.evaluate((el, top) => {
      el.ownerDocument.activeElement?.blur?.();
      el.ownerDocument.defaultView.scrollTo({ top, behavior: 'instant' });
    }, y);
    const end = Date.now() + 4500;
    do {
      const ready = await header.evaluate((el, hide) => {
        const rect = el.getBoundingClientRect();
        return hide ? el.hasAttribute('data-navbar-hidden') && rect.bottom <= 1 :
          !el.hasAttribute('data-navbar-hidden') && Math.abs(rect.top) <= 1;
      }, hidden);
      if (ready) return;
      await pause(35);
    } while (Date.now() < end);
    assert.fail(name + ' navbar at scroll position ' + y);
  }
  await scrollTo(0, false);
  await scrollTo(700, true);
  await scrollTo(350, false);
  await scrollTo(0, false);
  const result = await frame.locator('body').evaluate(body => {
    const doc = body.ownerDocument, footer = body.querySelector('footer');
    const sections = [...body.querySelectorAll('main section')];
    const missing = [...body.querySelectorAll('a[href^="#"]:not([href="#"])')]
      .map(link => link.hash.slice(1)).filter(id => !doc.getElementById(id));
    return { missing, sections: sections.length, photos: new Set([...doc.images].map(image => image.src)).size,
      footerGroups: footer.querySelectorAll('h2').length, footerHeight: footer.getBoundingClientRect().height };
  });
  assert.deepEqual(result.missing, [], name + ' has broken section links');
  assert(result.sections >= 5 && result.photos >= 3, name + ' home content: ' + JSON.stringify(result));
  assert(result.footerGroups >= 2 && result.footerHeight >= 180, name + ' footer: ' + JSON.stringify(result));
}

async function verifyMobileNavbar(frame, titles) {
  const header = frame.locator('header'), toggle = header.getByRole('button', { name: 'Menú de navegación' });
  const panel = header.locator('[data-navigation]');
  assert(!await panel.isVisible());
  await toggle.click();
  assert(await panel.isVisible());
  await toggle.press('Escape');
  assert(!await panel.isVisible());
  await toggle.click();
  const fragment = panel.locator('a[href^="#"]:not([href="#"])').first();
  if (await fragment.count()) {
    const target = await fragment.getAttribute('href');
    await fragment.click();
    assert(!await panel.isVisible());
    assert(await frame.locator(target).evaluate(el => el.getBoundingClientRect().top >= -1 && el.ownerDocument.activeElement === el));
  } else {
    const link = panel.locator('a[data-route]:not([data-route="/"])').first();
    const target = await link.getAttribute('data-route');
    assert(Object.hasOwn(titles, target));
    await link.click();
    await frame.getByRole('heading', { name: titles[target], level: 1, exact: true }).waitFor();
    assert(!await panel.isVisible());
    await header.locator('[data-navbar-brand] a[data-route="/"]').click();
    await frame.getByRole('heading', { name: titles['/'], level: 1, exact: true }).waitFor();
  }
  await frame.locator('body').evaluate(body => body.ownerDocument.defaultView.scrollTo(0, 0));
}

async function verifyPulsoReservations(frame) {
  await frame.getByRole('link', { name: 'Conocé el club', exact: true }).click();
  await frame.getByRole('heading', { name: 'El club', level: 1, exact: true }).waitFor();
  await frame.locator('main').getByRole('link', { name: 'Reservar mi lugar', exact: true }).click();
  await frame.getByRole('heading', { name: 'Reservá tu clase.', level: 1, exact: true }).waitFor();
  for (const name of ['Fuerza', 'Resistencia', 'Clases en grupo', 'Entrenamiento personal']) {
    const form = frame.locator('form[data-form-name="Reserva · ' + name + '"]');
    await frame.getByLabel('Reservar mi lugar · ' + name, { exact: true }).press('Enter');
    assert.equal(await frame.locator('details[open]').count(), 1);
    const date = form.getByLabel('Fecha preferida', { exact: true });
    await date.waitFor();
    assert.match(await date.getAttribute('min'), /^\d{4}-\d{2}-\d{2}$/);
    assert(await form.getByRole('button', { name: 'Enviar solicitud' }).isDisabled());
  }
  await frame.locator('footer').getByRole('link', { name: 'Volver al inicio', exact: true }).click();
  await frame.getByRole('heading', { name: 'Entrená fuerte. Viví mejor.', level: 1, exact: true }).waitFor();
}

async function verifyLawLanding(frame) {
  const contract = frame.locator('#servicios details').filter({ hasText: 'Revisamos y redactamos acuerdos' });
  await contract.locator('summary').press('Enter');
  assert(await contract.evaluate(details => details.open));
  await contract.locator('summary').press('Enter');
  const more = frame.locator('details.legal-more');
  await more.locator(':scope > summary').click();
  await more.getByText('Mediación', { exact: true }).waitFor();
  await more.locator(':scope > summary').click();

  const slider = frame.getByRole('region', { name: 'Testimonios de clientes' });
  const dots = slider.getByRole('group', { name: 'Elegir testimonio' }).getByRole('button');
  assert.equal(await dots.count(), 4);
  await dots.nth(2).click();
  assert.equal(await dots.nth(2).getAttribute('aria-current'), 'true');
  await slider.getByText('— Elena B., Profesional independiente', { exact: true }).waitFor();
  await dots.nth(2).press('End');
  assert(await dots.nth(3).evaluate(dot => dot.ownerDocument.activeElement === dot));
  await button(slider, 'Testimonio siguiente').click();
  assert.equal(await slider.locator('[data-slide-status]').innerText(), '1 / 4');
  await button(slider, 'Testimonio anterior').click();
  assert.equal(await dots.nth(3).getAttribute('aria-current'), 'true');
  await dots.first().click();

  const form = frame.locator('form[data-form-name="Primera consulta jurídica"]');
  assert(!await form.isVisible());
  await frame.locator('#estudio').getByRole('link', { name: 'Agendar una consulta' }).click();
  await form.waitFor();
  assert(await form.getByLabel('Área de interés').isDisabled());
  await frame.locator('summary.legal-consult-toggle').click();
  assert(!await form.isVisible());
  await frame.locator('body').evaluate(body => body.ownerDocument.defaultView.scrollTo({ top: 0, behavior: 'instant' }));
}

async function verifyDanceStudio(frame) {
  const header = frame.locator('header');
  const brand = header.locator('[data-navbar-brand]');
  assert(await brand.evaluate(el => el === el.parentElement.lastElementChild), 'The dance studio wordmark closes the navbar.');
  assert.equal(await frame.locator('#fundadoras figure.vv-profile').count(), 2);
  const notices = frame.getByRole('complementary', { name: 'Novedades del estudio' });
  const canAdvance = await notices.evaluate(strip => !strip.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches &&
    strip.querySelector('ul').scrollWidth > strip.clientWidth + 1);
  if (canAdvance) {
    await button(notices, 'Pausar').click();
    await button(notices, 'Reanudar').click();
  } else {
    assert(!await notices.locator('[data-announcement-pause]').isVisible());
  }

  const reservation = frame.locator('form[data-form-name="Reserva de clase"]');
  const contact = frame.locator('form[data-form-name="Mensaje al estudio"]');
  assert(!await reservation.isVisible() && !await contact.isVisible());
  await frame.locator('.vv-hero').getByRole('link', { name: 'Reservá tu lugar' }).click();
  await reservation.waitFor();
  assert.equal(await reservation.getByLabel('Clase y horario').locator('option').count(), 4);
  assert(await reservation.getByRole('button', { name: 'Solicitar lugar' }).isDisabled());
  await frame.locator('.vv-booking-details > summary').click();
  assert(!await reservation.isVisible());

  await frame.locator('footer').getByRole('link', { name: 'Escribile al estudio' }).click();
  await contact.waitFor();
  assert(await contact.getByLabel('Mensaje', { exact: true }).isDisabled());
  await frame.locator('.vv-contact > summary').click();
  assert(!await contact.isVisible());
  await frame.locator('body').evaluate(body => body.ownerDocument.defaultView.scrollTo({ top: 0, behavior: 'instant' }));
}

async function verifyAperitifLanding(frame) {
  const header = frame.locator('header');
  const geometry = () => header.evaluate(node => {
    const win = node.ownerDocument.defaultView;
    return { position: win.getComputedStyle(node).position, height: node.offsetHeight, top: node.getBoundingClientRect().top,
      logo: node.querySelector('[data-navbar-brand] img').getBoundingClientRect().width,
      start: node.ownerDocument.querySelector('main').getBoundingClientRect().top + win.scrollY };
  });
  const scroll = top => header.evaluate((node, y) => {
    node.ownerDocument.activeElement?.blur?.();
    node.ownerDocument.defaultView.scrollTo({top: y, behavior:'instant'});
  }, top);
  await scroll(0);
  await frame.locator('header:not([data-navbar-compact]):not([data-navbar-hidden])').waitFor({state:'attached'});
  const expanded = await geometry();
  assert.equal(expanded.position, 'static');
  await scroll(expanded.height - 46);
  await frame.locator('header[data-navbar-compact]:not([data-navbar-hidden])').waitFor({state:'attached'});
  const leaving = await geometry();
  assert.equal(leaving.position, 'static');
  assert(leaving.height <= 64 && leaving.top < 0 && leaving.top + leaving.height > 0, 'The small row should scroll out in flow.');
  await scroll(expanded.height + 350);
  await frame.locator('header[data-navbar-compact][data-navbar-hidden]').waitFor({state:'attached'});
  await scroll(expanded.height + 240);
  await frame.locator('header[data-navbar-compact]:not([data-navbar-hidden])').waitFor({state:'attached'});
  const small = await geometry();
  assert.equal(small.position, 'sticky');
  assert(small.height <= 64 && small.logo <= expanded.logo * .55, 'The compact row and wordmark should shrink together.');
  assert(Math.abs(small.start - expanded.start) <= 1, 'Changing header size must preserve the position of the hero.');
  await scroll(15);
  await frame.locator('header:not([data-navbar-compact])').waitFor({state:'attached'});
  const restored = await geometry();
  assert.equal(restored.position, 'static');
  assert(Math.abs(restored.top + 15) <= 1 && restored.height === expanded.height && restored.logo === expanded.logo,
    'Returning to the masthead during a reveal should immediately restore its in-flow geometry: ' + JSON.stringify({ expanded, restored }));
  await scroll(0);
  const story = frame.locator('#marca details');
  await story.locator('summary').press('Enter');
  assert(await story.locator('p').isVisible());
  await story.locator('summary').press('Enter');
  const cards = frame.locator('#sabores article');
  assert.equal(await cards.count(), 3);
  for (const [index, id] of ['botanica', 'solsticio', 'candela'].entries()) {
    await frame.locator('.br-index a[href="#sabor-' + id + '"]').click();
    await cards.nth(index).getByRole('link').press('Enter');
    const shops = frame.locator('#venta-' + id);
    await shops.waitFor();
    assert.equal(await shops.getByRole('listitem').count(), 2);
    assert.equal(await frame.locator('#directorio details[open]').count(), 1);
  }
  const directory = frame.locator('.br-disclosure').first();
  await directory.locator(':scope > summary').press('Enter');
  assert(!await directory.evaluate(details => details.open));
  const contactLink = frame.locator('footer').getByRole('link', { name: 'Escribile a la marca' });
  await contactLink.evaluate(link => link.scrollIntoView({block:'center', behavior:'instant'}));
  const contactBounds = await contactLink.boundingBox();
  assert(contactBounds && contactBounds.width > 0 && contactBounds.height > 0);
  await contactLink.page().mouse.click(contactBounds.x + contactBounds.width / 2, contactBounds.y + contactBounds.height / 2);
  const form = frame.locator('form[data-form-name="Consulta de aperitivos"]');
  await form.waitFor();
  assert.equal(await form.getByLabel('Sabor', { exact: true }).locator('option').count(), 4);
  assert(await form.getByRole('button', { name: 'Enviar consulta' }).isDisabled());
  await frame.locator('.br-disclosure').last().locator(':scope > summary').press('Enter');
  await frame.locator('body').evaluate(body => body.ownerDocument.defaultView.scrollTo({ top: 0, behavior: 'instant' }));
}

async function verifyGymLanding(frame) {
  const gallery = frame.getByRole('region', { name: 'Dentro del box' });
  const status = gallery.locator('[data-slide-status]');
  await button(gallery, 'Foto siguiente').click();
  assert.equal(await status.innerText(), '2 / 3');
  await button(gallery, 'Foto anterior').press('Enter');
  assert.equal(await status.innerText(), '1 / 3');
  const card = frame.locator('[data-card-hover]').first(), disclosure = card.locator('summary');
  await disclosure.focus();
  assert(await card.evaluate(node => getComputedStyle(node).outlineStyle === 'solid'));
  await disclosure.press('Enter');
  assert(await card.locator('details').evaluate(node => node.open));
  await disclosure.press('Enter');
  assert(await frame.locator('form button[type=submit]').isDisabled());
  await frame.locator('body').evaluate(body => body.ownerDocument.defaultView.scrollTo(0, 0));
}

async function verifyTravelLanding(frame) {
  const layout = await frame.locator('main').evaluate(main => {
    const title = main.querySelector('h1').getBoundingClientRect(), traveler = main.querySelector('.alisio-traveler').getBoundingClientRect();
    const form = main.querySelector('#boletin form');
    const email = form.querySelector('input[type=email]');
    return {
      structure: [...main.querySelectorAll(':scope > section[id]')].map(section => section.id),
      services: main.querySelectorAll('#servicios article').length, destinations: main.querySelectorAll('#destinos article img').length,
      steps: main.querySelectorAll('#pasos ol li').length, quote: !!main.querySelector('#postal blockquote'),
      subscription: [form.dataset.formName, email.name, email.required, email.labels.length],
      composition: main.ownerDocument.documentElement.clientWidth < 768 ? title.bottom <= traveler.top : title.x < traveler.x,
    };
  });
  assert.deepEqual(layout, {
    structure: ['servicios', 'destinos', 'pasos', 'postal', 'formas-de-viajar', 'boletin'],
    services: 4, destinations: 3, steps: 3, quote: true, subscription: ['Cartas de Alisio', 'correo', true, 1], composition: true,
  });
  const disclosure = frame.locator('#roma details');
  await disclosure.locator('summary').click();
  assert(await disclosure.evaluate(el => el.open), 'The Rome itinerary should open from the card.');
  await disclosure.locator('summary').click();
  await frame.locator('body').evaluate(body => body.ownerDocument.defaultView.scrollTo(0, 0));
}

async function verifyCmsLinks(frame, example) {
  const links = {
    Alisio: ['/destinos/roma/'], Veta: ['/proyectos/posada-del-mercado/'],
    Atolón: ['/alojamientos/villa-mangle/', '/diario/el-arrecife-al-amanecer/'],
  };
  for (const route of links[example.name] ?? []) {
    const target = frame.locator(`main a[data-route="${route}"]`).first();
    await target.press('Enter');
    await frame.getByRole('heading', { level: 1, name: example.titles[route], exact: true }).waitFor();
    const back = frame.locator('header a[data-route="/"][data-route-fragment]').first();
    const fragment = await back.getAttribute('data-route-fragment');
    await back.press('Enter');
    await frame.getByRole('heading', { level: 1, name: example.titles['/'], exact: true }).waitFor();
    await frame.locator('#' + fragment + ':focus').waitFor();
  }
}

async function verifyBrasaMenu(frame) {
  assert.equal(await frame.locator('#ofertas .art-card').count(), 4);
  assert.equal(await frame.locator('#especiales .special').count(), 2);
  assert.equal(await frame.locator('#cocinas .art-card').count(), 3);
  const tabs = frame.getByRole('tablist', { name: 'Categorías de comida' });
  for (const category of ['Al pan', 'Al horno', 'Vegetal', 'Todos']) {
    await tabs.getByRole('tab', { name: category, exact: true }).click();
    assert.equal(await frame.locator('#carta .art-card:visible').count(), category === 'Todos' ? 6 : 2);
  }
  assert.equal(await frame.getByLabel('Plato', { exact: true }).locator('option').count(), 8);
}

async function synced(owner, site, example) {
  const end = Date.now() + 30_000;
  let lastState = 'site metadata pending';
  while (Date.now() < end) {
    const metadata = await owner.json('/api/sites/' + site, { status: [200, 404] });
    if (metadata.id) {
      const rows = await readSiteSnapshotRows(owner, site);
      const docs = Object.fromEntries(rows.filter(row => row.value != null).map(row => [row.key, { ...row, data: JSON.parse(row.value) }]));
      lastState = Object.keys(docs).length + ' documents, ' + (docs['design/assets']?.data.length ?? 0) + '/' + example.photos + ' assets';
      if (docs['design/assets']?.data.length === example.photos && docs.settings?.data.fonts?.length) return { docs, metadata };
    }
    await pause(180);
  }
  throw new Error('Template did not synchronize: ' + example.name + ' (' + lastState + ')');
}

async function create(page, owner, picker, example, name, offline = false) {
  await picker.getByRole('textbox', { name: 'Nombre del sitio' }).fill(name);
  if (offline) {
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.evaluate(async () => { await (await fetch('/google-mark.webp')).arrayBuffer(); });
    await page.context().setOffline(true);
  }
  try {
    if (offline) {
      const types = await page.evaluate(() => Promise.all(['/google-mark.png', '/media/plantillas/alisio-roma.webp']
        .map(async url => (await fetch(url)).headers.get('Content-Type'))));
      assert.deepEqual(types, ['image/webp', 'image/webp']);
    }
    await button(picker, 'Crear sitio').click();
    await page.waitForURL(/#\/sitios\/[\w-]+\/diseno$/);
    await page.frameLocator('iframe.gjs-frame:visible').first().getByRole('heading', { level: 1, name: example.titles['/'], exact: true }).waitFor();
  } finally { if (offline) await page.context().setOffline(false); }
  const id = new URL(page.url()).hash.split('/')[2];
  return { id, ...await synced(owner, id, example) };
}

async function verifyCmsUpdates(page, owner, site, example) {
  const brasa = example.name === 'Brasa';
  if (!brasa && example.name !== 'Bravío') return;
  const collection = brasa ? 'Platos' : 'Puntos de venta';
  const entry = brasa ? 'Doble cheddar' : 'Despensa Jacinta';
  const key = brasa ? 'entry/brasa-dishes/doble-cheddar' : 'entry/bravio-stores/despensa-jacinta';
  await page.goto(origin + '/#/sitios/' + site.id + '/cms');
  await page.getByRole('navigation', { name: 'Lista de colecciones' }).getByRole('button', { name: new RegExp('^' + collection) }).click();
  await button(page.getByRole('table', { name: collection }), entry).click();
  if (brasa) {
    await page.getByRole('textbox', { name: 'Nombre del plato', exact: true }).fill('Cheddar ahumado');
    await page.getByLabel('Categoría', { exact: true }).selectOption('Vegetal');
  } else {
    await page.getByLabel('Sabores disponibles', { exact: true }).selectOption('candela');
  }
  await button(page, 'Guardar registro').click();
  const expected = brasa ? 'Cheddar ahumado' : '["candela"]';
  const field = brasa ? 'title' : 'flavors';
  const deadline = Date.now() + 20000;
  let value;
  while (Date.now() < deadline && value !== expected) {
    const rows = await readSiteSnapshotRows(owner, site.id);
    const record = rows.find(row => row.key === key && row.value);
    value = record && JSON.parse(record.value).values[field];
    if (value !== expected) await pause(150);
  }
  assert.equal(value, expected, example.name + ' CMS change');
  await page.goto(origin + '/#/sitios/' + site.id + '/diseno');
  await page.frameLocator('iframe.gjs-frame:visible').first().getByRole('heading', { level: 1, name: example.titles['/'] }).waitFor();
  await button(page, 'Vista previa').click();
  const frame = page.frameLocator('iframe[title="Vista previa de la página"]');
  if (brasa) {
    await frame.locator('#ofertas').getByRole('heading', { name: expected, exact: true }).waitFor();
    await frame.getByRole('tab', { name: 'Vegetal', exact: true }).press('Enter');
    await frame.locator('#carta').getByRole('heading', { name: expected, exact: true }).waitFor();
    assert.equal(await frame.getByLabel('Plato', { exact: true }).locator('option').filter({ hasText: expected }).count(), 1);
  } else {
    await frame.locator('#sabores #sabor-candela').getByRole('link', { name: 'Dónde probarlo' }).press('Enter');
    await frame.locator('#venta-candela').getByText('Despensa Jacinta', { exact: true }).waitFor();
    assert.equal(await frame.locator('#venta-solsticio').getByText('Despensa Jacinta', { exact: true }).count(), 0);
  }
  await button(page, 'Salir de vista previa').click();
}

async function verifyZip(page, example) {
  const download = page.waitForEvent('download');
  await button(page, 'Menú de Forma').click();
  await page.getByRole('menuitem', { name: 'Exportar ZIP', exact: true }).click();
  const zip = await JSZip.loadAsync(await readFile(await (await download).path()));
  const names = Object.keys(zip.files);
  assert.equal(names.filter(name => /^assets\/archivo-\d+\.webp$/.test(name)).length, example.photos);
  assert(names.some(name => name.endsWith('.woff2')));
  assert(names.some(name => name.endsWith('-LICENSE.txt')));
  assert(zip.file('assets/animaciones.js'));
  let forms = 0;
  for (const [route, title] of Object.entries(example.titles)) {
    const file = route.slice(1) + 'index.html';
    const html = await zip.file(file).async('string');
    const heading = await page.evaluate(markup => new DOMParser().parseFromString(markup, 'text/html')
      .querySelector('main h1')?.textContent.trim(), html);
    assert.equal(heading, title, 'Unexpected heading in ' + file);
    assert(!html.includes('/media/plantillas/') && !html.includes('/api/sites/'), 'Private or template media remained in ' + file);
    const form = await page.evaluate(markup => {
      const doc = new DOMParser().parseFromString(markup, 'text/html');
      return [...doc.forms].map(form => ({
        method: form.getAttribute('method'), named: !!form.getAttribute('data-form-name'),
        fields: [...form.querySelectorAll('input,textarea,select')].every(input => input.name && input.labels?.length && !input.disabled),
        submit: !!form.querySelector('button[type=submit]'),
      }));
    }, html);
    for (const item of form) {
      assert.deepEqual(item, { method: 'post', named: true, fields: true, submit: true });
      forms++;
    }
    const brokenFragments = await page.evaluate(markup => {
      const doc = new DOMParser().parseFromString(markup, 'text/html');
      return [...doc.querySelectorAll('a[href^="#"]')].map(link => link.getAttribute('href').slice(1))
        .filter(fragment => fragment && !doc.getElementById(fragment));
    }, html);
    assert.deepEqual(brokenFragments, [], 'Broken section links in ' + file);
    const targets = await page.evaluate(markup => [...new DOMParser().parseFromString(markup, 'text/html').querySelectorAll('a[href], img[src]')]
      .map(el => el.getAttribute(el.tagName === 'IMG' ? 'src' : 'href')), html);
    for (const target of targets) {
      const url = new URL(target, 'https://template.example/' + file);
      if (url.origin === 'https://template.example') assert(zip.file(decodeURIComponent(url.pathname.slice(1))), file + ' → ' + target);
    }
  }
  assert(forms > 0, 'Missing inquiry form in ' + example.name);
}

async function verifyLegacyAssetUrls() {
  for (const path of ['/google-mark.png', '/media/architecture.jpg', '/media/interior.jpg']) {
    const current = path.replace(/\.(?:jpg|png)$/, '.webp');
    const images = await Promise.all([path, current].map(async pathname => {
      const response = await fetch(origin + pathname, { redirect: 'error' });
      assert.equal(response.status, 200, pathname);
      assert.equal(response.headers.get('Content-Type'), 'image/webp', pathname);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', pathname);
      return bytes;
    }));
    assert(images[0].equals(images[1]), 'Saved image URL and its replacement differ: ' + path);
  }
}

export async function runSmoke({ config } = {}) {
  assert(config && process.env.FORMA_SMOKE_ORIGIN, 'Use the isolated template smoke runner.');
  await requireLocalSmoke();
  await verifyLegacyAssetUrls();
  const owner = new Browser(), guest = new Browser(), guestEmail = 'template-guest-' + runId + '@example.test';
  await register(owner, 'template-owner-' + runId + '@example.test', randomBytes(24).toString('base64url'));
  await register(guest, guestEmail, randomBytes(24).toString('base64url'));
  const space = await owner.json('/api/workspaces', { method: 'POST', status: 201, data: { name: 'Estudio de prueba' } });
  const folder = randomUUID(), spacePath = '/api/workspaces/' + space.id;
  await owner.request(spacePath + '/folders', { method: 'POST', status: 201, data: { id: folder, name: 'Muestras' } });
  await owner.request(spacePath + '/invites', { method: 'POST', data: { email: guestEmail, role: 'designer' } });
  const invite = await guest.mailbox(guestEmail, 'Invitación');
  await guest.request('/api/invitations/accept', { method: 'POST', data: { token: new URLSearchParams(invite.hash.slice(1)).get('invitacion') } });
  await guest.request('/api/sites', { method: 'POST', status: 403, data: { id: randomUUID(), name: 'Muestra', workspaceId: space.id, folderId: folder } });
  const browser = await chromium.launch({ executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true });
  try {
    const dashboard = origin + '/#/espacios/' + space.id + '/sitios/carpeta/' + folder;
    const guestTab = await tabFor(browser, guest);
    await guestTab.goto(dashboard);
    await guestTab.getByRole('heading', { name: 'Muestras', exact: true }).waitFor();
    assert.equal(await button(guestTab, 'Más opciones de nuevo sitio').count(), 0);
    const page = await tabFor(browser, owner), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const screenshots = process.env.FORMA_SMOKE_SCREENSHOTS === '1' ? await mkdtemp(join(tmpdir(), 'forma-site-templates-')) : '';
    let picker = await chooser(page, dashboard);
    assert.equal(await picker.getByRole('radio').count(), examples.length);
    for (const example of examples) {
      console.log('Previewing ' + example.name);
      const frame = await choose(picker, example);
      const select = picker.getByRole('combobox', { name: 'Página de muestra' });
      const multipage = Object.keys(example.titles).length > 1;
      if (multipage) {
        assert.equal(await select.inputValue(), '/');
        assert.equal(await select.locator('option').count(), Object.keys(example.titles).length);
      } else {
        assert.equal(await select.count(), 0);
        await picker.getByText(cmsSeeds[example.name] ? /^1 página · CMS de / : /^1 página$/).waitFor();
      }
      for (const [route, title] of Object.entries(example.titles)) {
        if (multipage) await select.selectOption(route);
        await frame.getByRole('heading', { name: title, level: 1, exact: true }).waitFor();
        const doc = await inspectDocument(frame);
        assert.equal(doc.headings, 1);
        assert(doc.themedSubmit, example.name + ' form uses its template palette');
        assert(doc.fonts > 0 && doc.usefulImages && doc.scroll <= doc.width + 2, example.name + ' ' + route + ': ' + JSON.stringify(doc));
        if (example.name === 'Atolón' && route.startsWith('/alojamientos/')) {
          const stay = frame.getByLabel('Alojamiento', { exact: true });
          assert.equal(await stay.locator('option').count(), 4);
          assert.equal(await stay.inputValue(), title);
        }
        if (route === '/') {
          await verifyHome(frame, example.name);
          if (example.name === 'Alisio') await verifyTravelLanding(frame);
          else if (example.name === 'Yunque') await verifyGymLanding(frame);
          else if (example.name === 'Pulso Club') await verifyPulsoReservations(frame);
          else if (example.name === 'Arce & Solís Legal') await verifyLawLanding(frame);
          else if (example.name === 'Vaivén Estudio') await verifyDanceStudio(frame);
          else if (example.name === 'Bravío') await verifyAperitifLanding(frame);
          else if (example.name === 'Brasa') await verifyBrasaMenu(frame);
          await verifyCmsLinks(frame, example);
          if (screenshots) await picker.screenshot({ path: join(screenshots, example.name + '.png') });
        }
      }
      if (multipage) await select.selectOption('/');
      if (example === fashionExample) await verifyStorefrontSample(frame, select);
      await page.setViewportSize({ width: 390, height: 820 });
      await page.waitForFunction(() => {
        const doc = document.querySelector('.template-frame iframe')?.contentDocument;
        const list = document.querySelector('.template-list')?.getBoundingClientRect();
        const selected = document.querySelector('.template-choice:has(input:checked)')?.getBoundingClientRect();
        return !!doc && doc.documentElement.clientWidth > 0 && doc.documentElement.clientWidth < 400 &&
          !!selected && !!list && selected.left >= list.left - 1 && selected.right <= list.right + 1;
      });
      const mobile = await inspectDocument(frame);
      assert(mobile.scroll <= mobile.width + 2, example.name + ' mobile: ' + JSON.stringify(mobile));
      assert.deepEqual(mobile.splitWords, [], 'A heading breaks a word on mobile in ' + example.name);
      await verifyHome(frame, example.name + ' mobile');
      await verifyMobileNavbar(frame, example.titles);
      if (example.name === 'Alisio') await verifyTravelLanding(frame);
      else if (example.name === 'Yunque') await verifyGymLanding(frame);
      else if (example.name === 'Pulso Club') await verifyPulsoReservations(frame);
      else if (example.name === 'Arce & Solís Legal') await verifyLawLanding(frame);
      else if (example.name === 'Vaivén Estudio') await verifyDanceStudio(frame);
      else if (example.name === 'Bravío') await verifyAperitifLanding(frame);
      if (screenshots) await picker.screenshot({ path: join(screenshots, example.name + '-mobile.png') });
      await page.setViewportSize({ width: 1440, height: 930 });
    }
    await button(picker, 'Cancelar').click();
    assert.equal((await owner.json(spacePath)).sites.length, 0);
    const copies = new Map();
    for (const example of examples) {
      console.log('Creating and exporting ' + example.name);
      picker = await chooser(page, dashboard);
      await choose(picker, example);
      const name = example.name + ' local';
      if (example.name === 'Alisio') {
        const source = '**/media/plantillas/alisio-viajera.webp';
        // Exercise a missing bundled photo at the exact point where the user commits the copy.
        await page.context().route(source, request => request.fulfill({ status: 503, body: 'Unavailable' }));
        try {
          await button(picker, 'Crear sitio').click();
          await picker.getByRole('alert').waitFor();
          assert.equal((await owner.json(spacePath)).sites.length, 0);
        } finally { await page.context().unroute(source); }
      }
      const copy = example.siteNameHeading ? { ...example, titles: { ...example.titles, '/': name } } : example;
      const site = await create(page, owner, picker, copy, name);
      assert.equal(site.metadata.name, name);
      assert.equal(site.metadata.folderId, folder);
      assert.equal(site.metadata.workspaceId, space.id);
      const assets = site.docs['design/assets'].data;
      for (const [collection, [name, count]] of Object.entries(cmsSeeds[example.name] ?? {})) {
        assert.equal(site.docs['schema/' + collection].data.name, name);
        const entries = site.docs['entries/' + collection].data;
        assert.equal(entries.length, count, example.name + ' ' + name);
        for (const id of entries) assert(site.docs[`entry/${collection}/${id}`].data.values.title);
      }
      for (const asset of assets) {
        assert(asset.name && asset.src.startsWith('/api/sites/' + site.id + '/assets/'));
        const response = await owner.request(asset.src);
        assert.equal(response.headers.get('Content-Type'), 'image/webp');
      }
      assert(site.docs.settings.data.fonts.every(font => font.license?.text && font.faces.every(face =>
        face.files.every(file => file.src.startsWith('/api/sites/' + site.id + '/assets/')))));
      await verifyCmsUpdates(page, owner, site, example);
      await verifyZip(page, copy);
      if (example === fashionExample) await verifyStorefrontCopy(page, owner, site);
      copies.set(example.name, site);
    }
    picker = await chooser(page, dashboard);
    await choose(picker, examples[0]);
    const duplicate = await create(page, owner, picker, examples[0], 'Segundo viaje', true);
    const first = copies.get('Alisio'), settings = duplicate.docs.settings;
    assert.notEqual(first.id, duplicate.id);
    await owner.request('/api/sites/' + duplicate.id + '/sync', { method: 'POST', data: { id: randomUUID(), edits: [
      edit('settings', settings.rev, { ...settings.data, language: 'en' }),
    ] } });
    assert.equal((await synced(owner, duplicate.id, examples[0])).docs.settings.data.language, 'en');
    assert.equal((await synced(owner, first.id, examples[0])).docs.settings.data.language, 'es-UY');
    assert.equal((await owner.json(spacePath)).sites.length, examples.length + 1);
    assert.deepEqual(errors, []);
    if (screenshots) console.log('Template previews: ' + screenshots);
    console.log('Verified all editable templates, mobile and scroll navigation, carousel, card focus, disclosures, forms, ZIP assets, independent offline copies and workspace permissions.');
  } finally { await browser.close(); }
}
