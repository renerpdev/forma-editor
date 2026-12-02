import { recordPage, recordSlug } from '../collectionList';
import { element, type Collection } from '../model';
import { nativeSiteForm } from '../siteFormFields';
import { cmsList, cmsPhoto, cmsText, photoValues, recordLink } from './cms';
import { photos, type Photo } from './media';
import { anchor, assembleTemplate, box, copy, image, link, page, rule, section, wrap, type SiteTemplate } from './structure';
import { fontStack } from './typefaces';

const navy = '#1c2047';
const muted = '#575a71';
const cream = '#fff0d9';
const gold = '#ffb827';
const coral = '#d9684f';
const sea = '#247688';
const cardShadow = '0 25px 45px -24px rgba(35, 33, 62, .28)';

const services = [
  { title: 'Rutas a medida', illustration: photos.alisioCompass, detail: 'Ordenamos las paradas según tus intereses y los días que tenés.' },
  { title: 'Conexiones', illustration: photos.alisioPlane, detail: 'Buscamos el tramo que más conviene hacer en tren, en avión o por mar.', featured: true },
  { title: 'Dónde dormir', illustration: photos.alisioKey, detail: 'Elegimos una base cerca de los barrios que querés recorrer a pie.' },
  { title: 'Planes locales', illustration: photos.alisioTickets, detail: 'Sumamos mercados, paseos y mesas de barrio al recorrido.' },
];

const destinationSeeds = [
  { id: 'roma', city: 'Roma', country: 'Italia', price: 'US$ 720', duration: '4 días', photo: photos.alisioRome,
    route: 'Recorré el Coliseo y el centro histórico en dos jornadas. Cruzá el Tíber para caminar por Trastevere y dejá la última mañana para el mercado de Testaccio.' },
  { id: 'londres', city: 'Londres', country: 'Reino Unido', price: 'US$ 1.140', duration: '5 días', photo: photos.alisioLondon,
    route: 'Empezá en Westminster y seguí el Támesis a pie por la orilla sur. Reservá un día para los museos de South Kensington y otro para recorrer los mercados del este.' },
  { id: 'helsinki', city: 'Helsinki', country: 'Finlandia', price: 'US$ 590', duration: '3 días', photo: photos.alisioHelsinki,
    route: 'Bajá de la plaza del Senado al mercado del puerto. Tomá el ferry a Suomenlinna al día siguiente y dedicá la última jornada a los talleres y tiendas de diseño.' },
];

const destinations: Collection = {
  id: 'alisio-destinations',
  name: 'Destinos',
  fields: [
    { key: 'title', name: 'Ciudad', type: 'text', required: true },
    { key: 'country', name: 'País', type: 'text', required: true },
    { key: 'price', name: 'Tarifa de ejemplo', type: 'text', required: true },
    { key: 'duration', name: 'Duración', type: 'text', required: true },
    { key: 'image', name: 'Foto de portada', type: 'image', required: true },
    { key: 'alt', name: 'Texto alternativo de portada', type: 'text', required: true },
    { key: 'itinerary', name: 'Itinerario', type: 'longtext', required: true },
    { key: 'featured', name: 'Mostrar en portada', type: 'switch' },
  ],
  entries: destinationSeeds.map(({ id, city, country, price, duration, photo, route }) => ({
    id,
    slug: id,
    values: { title: city, country, price, duration, ...photoValues(photo), itinerary: route, featured: 'true' },
  })),
};

function destinationCard() {
  return {
    ...box('article', 'Destino', 'alisio-destination anchor-target', [
      cmsPhoto('Foto de portada', 'alisio-destination-photo'),
      box('div', 'Ficha del destino', 'alisio-destination-copy', [
        box('div', 'Ciudad y tarifa', 'alisio-destination-heading', [
          box('h3', 'Ciudad y país', 'alisio-item-title', [
            cmsText('span', 'Ciudad', 'title'), copy('span', ', '), cmsText('span', 'País', 'country'),
          ]),
          cmsText('p', 'Tarifa de ejemplo', 'price', 'alisio-price'),
        ]),
        box('details', 'Ruta sugerida', 'alisio-disclosure', [
          box('summary', 'Ver recorrido', 'alisio-disclosure-summary', [
            cmsText('span', 'Duración', 'duration'), copy('span', ' · Ver recorrido'),
          ]),
          cmsText('p', 'Itinerario', 'itinerary', 'alisio-route-note'),
        ]),
        recordLink('Ver ficha del destino', 'footer-link alisio-detail-link'),
      ]),
    ]),
    bindings: { id: recordSlug },
  };
}

function destinationPage() {
  return page('alisio-destination-page', 'Destino', '/destinos/', 'Rutas sugeridas por Alisio.', [
    section('Ficha del destino', 'alisio-section-space', [wrap([
      box('div', 'Información del destino', 'alisio-hero-copy', [
        cmsText('p', 'País', 'country', 'alisio-kicker alisio-hero-kicker'),
        cmsText('h1', 'Ciudad', 'title', 'hero-title alisio-headline'),
        box('div', 'Duración y tarifa', 'alisio-actions', [
          cmsText('p', 'Duración', 'duration', 'alisio-item-title'),
          cmsText('p', 'Tarifa de ejemplo', 'price', 'alisio-price'),
        ]),
        copy('h2', 'Recorrido sugerido', 'alisio-item-title'),
        cmsText('p', 'Itinerario', 'itinerary', 'alisio-hero-intro'),
        copy('p', 'Tarifa de ejemplo por persona, sin vuelos internacionales.', 'alisio-price'),
        link('Volver al inicio', 'home', 'site-cta alisio-primary-action'),
      ]),
      cmsPhoto('Foto de portada', 'alisio-destination-photo alisio-detail-photo', { eager: true }),
    ], 'alisio-plan-grid')]),
  ], destinations.id);
}

const steps = [
  { title: 'Elegí qué te mueve', detail: 'Anotá qué querés ver, cuántos días tenés y cuánto querés caminar.', tone: 'gold' },
  { title: 'Uní las paradas', detail: 'Marcá los traslados en el mapa y dejá tiempo entre uno y otro.', tone: 'coral' },
  { title: 'Prepará tu salida', detail: 'Reuní direcciones, horarios y reservas en una guía que puedas llevar a mano.', tone: 'sea' },
];

const travelModes = [
  ['A pie', '↗'], ['En tren', '⇄'], ['En ferry', '≈'], ['En avión', '✈︎'],
];

function mark(name: string, symbol: string, classes: string) {
  return element('span', name, { text: symbol, classes: classes.split(' '), attrs: { 'aria-hidden': 'true' } });
}

function ornament(asset: Photo, classes: string) {
  const node = image(asset, classes);
  node.attrs.alt = '';
  node.attrs['aria-hidden'] = 'true';
  return node;
}

function sectionHeading(kicker: string, title: string) {
  return box('div', title, 'alisio-section-heading', [
    copy('p', kicker, 'alisio-kicker'), copy('h2', title, 'section-title'),
  ]);
}

export const alisio: SiteTemplate = {
  id: 'alisio', name: 'Alisio', category: 'Agencia de viajes', cover: photos.alisioTraveler,
  description: 'Agencia de viajes a medida con destinos, recorridos desplegables y suscripción a cartas de viaje.',
  photos: [photos.alisioTraveler, photos.alisioRome, photos.alisioLondon, photos.alisioHelsinki, photos.alisioGreece, photos.alisioPortrait,
    ...services.map(service => service.illustration)],
  build(name) {
    const home = page('home', 'Inicio', '/', 'Explorá rutas a pie por Roma, Londres y Helsinki y un itinerario de una semana por Grecia.', [
      section('Portada de la agencia', 'alisio-hero', [
        box('div', 'Curva color arena', 'alisio-hero-curve', [], { 'aria-hidden': 'true' }),
        wrap([
          box('div', 'Presentación de la agencia', 'alisio-hero-copy', [
            copy('p', 'Agencia de viajes a medida', 'alisio-kicker alisio-hero-kicker'),
            copy('h1', 'Viajá lejos. Volvé con historias.', 'hero-title alisio-headline'),
            copy('p', 'Armamos rutas con tiempo para caminar sin mapa, comer donde comen los vecinos y quedarte un rato más donde te guste.', 'alisio-hero-intro'),
            box('div', 'Empezar a explorar', 'alisio-actions', [
              anchor('Explorar destinos', 'destinos', 'site-cta alisio-primary-action'),
              box('a', 'Cómo funciona', 'alisio-secondary-action', [
                mark('Flecha hacia los pasos', '↘', 'alisio-action-icon'), copy('span', 'Cómo funciona'),
              ], { href: '#pasos' }),
            ]),
          ]),
          box('div', 'Viajera con su equipaje', 'alisio-hero-stage', [
            ornament(photos.alisioPlane, 'alisio-plane alisio-plane-near'),
            ornament(photos.alisioPlane, 'alisio-plane alisio-plane-far'),
            image(photos.alisioTraveler, 'alisio-traveler', true),
          ]),
        ], 'alisio-hero-grid'),
      ]),
      section('Servicios de la agencia', 'alisio-section-space', [wrap([
        sectionHeading('Nuestros servicios', 'El viaje, detalle a detalle.'),
        box('div', 'Cuatro servicios para el viaje', 'alisio-service-grid', services.map(service =>
          box('article', service.title, 'alisio-service', [
            ...(service.featured ? [box('div', 'Detalle coral', 'alisio-service-tab', [], { 'aria-hidden': 'true' })] : []),
            box('div', service.title, service.featured ? 'alisio-service-body alisio-featured-service' : 'alisio-service-body', [
              box('div', 'Ilustración de ' + service.title, 'alisio-service-emblem', [
                box('div', 'Acento arena', 'alisio-icon-tile', [], { 'aria-hidden': 'true' }),
                ornament(service.illustration, 'alisio-service-mark'),
              ]),
              box('div', 'Descripción del servicio', 'alisio-service-copy', [
                copy('h3', service.title, 'alisio-item-title'), copy('p', service.detail, 'alisio-service-description'),
              ]),
            ]),
          ]))),
      ])], { id: 'servicios' }),
      section('Destinos sugeridos', 'alisio-section-space', [wrap([
        sectionHeading('Rutas sugeridas', 'Tres ciudades para empezar.'),
        cmsList(destinations, destinationCard(), {
          classes: 'alisio-destination-grid', filter: { field: 'featured', value: 'true' },
        }),
        copy('p', 'Tarifas de ejemplo por persona, sin vuelos internacionales.', 'alisio-price-note'),
      ])], { id: 'destinos' }),
      section('Planificación del viaje', 'alisio-section-space', [wrap([
        box('div', 'Cómo preparar el recorrido', 'alisio-plan-copy', [
          copy('p', 'Paso a paso', 'alisio-kicker'), copy('h2', 'Tu próximo viaje en tres pasos.', 'section-title alisio-plan-title'),
          box('ol', 'Pasos para preparar el viaje', 'alisio-steps', steps.map((step, index) =>
            box('li', step.title, 'alisio-step', [
              mark('Paso ' + (index + 1), String(index + 1).padStart(2, '0'), 'alisio-step-number alisio-step-' + step.tone),
              box('div', 'Instrucciones', 'alisio-step-copy', [
                copy('h3', step.title, 'alisio-item-title'), copy('p', step.detail, 'alisio-step-detail'),
              ]),
            ])), { role: 'list' }),
        ]),
        box('article', 'Itinerario sugerido por Grecia', 'alisio-trip', [
          box('div', 'Vista de Santorini', 'alisio-trip-media', [
            image(photos.alisioGreece, 'alisio-trip-photo'),
            box('div', 'Conexión entre las paradas', 'alisio-trip-ticket', [
              mark('Olas', '≈', 'alisio-ticket-mark'),
              box('div', 'Tramo por mar', 'alisio-ticket-copy', [
                copy('span', 'Tramo en ferry', 'alisio-ticket-caption'), copy('span', 'Pireo → Santorini', 'alisio-ticket-route'),
              ]),
            ]),
          ]),
          box('div', 'Ficha de Grecia', 'alisio-trip-body', [
            copy('h3', 'Una semana en Grecia', 'alisio-item-title alisio-trip-title'),
            copy('p', '7 días sugeridos · Atenas y Santorini', 'alisio-trip-meta'),
            box('details', 'Etapas del viaje por Grecia', 'alisio-disclosure', [
              copy('summary', 'Abrir el itinerario', 'alisio-disclosure-summary'),
              box('ul', 'Días del itinerario', 'alisio-days', [
                copy('li', 'Días 1 a 3. Caminá por Plaka y reservá una mañana para la Acrópolis.'),
                copy('li', 'Día 4. Salí desde el puerto del Pireo y cruzá en ferry a Santorini.'),
                copy('li', 'Días 5 a 7. Visitá Fira, recorré los pueblos y dejá una tarde para el mar.'),
              ]),
            ]),
          ]),
        ], { id: 'grecia' }),
      ], 'alisio-plan-grid')], { id: 'pasos' }),
      section('Postal de una viajera', 'alisio-section-space', [wrap([
        box('div', 'Historias de viaje', 'alisio-postcard-heading', [
          copy('p', 'Diario de viaje', 'alisio-kicker'), copy('h2', 'Una postal de vuelta.', 'section-title'),
        ]),
        box('figure', 'Testimonio de muestra', 'alisio-quote-card', [
          image(photos.alisioPortrait, 'alisio-portrait'),
          copy('blockquote', '«La mejor tarde fue la que dejamos libre. Cruzamos el Tíber sin mirar el reloj y terminamos cenando en la misma plaza donde habíamos parado a tomar café.»', 'alisio-quote'),
          box('figcaption', 'Autora del relato de ejemplo', 'alisio-quote-author', [
            copy('p', 'Lucía, de viaje por Roma', 'alisio-item-title'), copy('p', 'Testimonio de muestra', 'alisio-quote-caption'),
          ]),
        ]),
      ], 'alisio-postcard-grid')], { id: 'postal' }),
      section('Formas de moverse', 'alisio-modes-section', [wrap([
        box('ul', 'Formas de viajar', 'alisio-modes', travelModes.map(([label, symbol]) =>
          box('li', label, 'alisio-mode', [mark('Motivo de transporte', symbol, 'alisio-mode-mark'), copy('span', label)])), { role: 'list' }),
      ])], { id: 'formas-de-viajar', 'aria-label': 'Formas de viajar' }),
      section('Suscripción a las cartas de viaje', 'alisio-letter-section', [wrap([
        box('div', 'Cartas de viaje por correo', 'alisio-letter-panel', [
          mark('Carta de viaje', '↗', 'alisio-letter-stamp'),
          copy('h2', 'Recibí rutas e ideas para tu próximo viaje.', 'section-title alisio-letter-title'),
          nativeSiteForm('alisio-newsletter', 'Cartas de Alisio', [
            { type: 'email', name: 'correo', label: 'Tu correo electrónico', required: true },
          ], 'Suscribirme'),
        ]),
      ])], { id: 'boletin' }),
    ]);

    return assembleTemplate(name, { paper: '#ffffff', ink: navy, muted, line: '#e8e6eb', accent: '#b84632', onAccent: '#ffffff', display: 'editorial' }, {
      'page-width': rule({ width: '82%', 'max-width': '1220px', 'padding-inline': '0' }, { width: '100%', 'padding-inline': 'clamp(18px, 5.4vw, 40px)' }),
      'site-header': rule({ background: 'linear-gradient(90deg, #fff 51%, ' + cream + ' 51%)', 'border-bottom': '0' }, { background: '#fff', 'border-bottom': '1px solid #f1edf0' }),
      'header-inner': rule({ gap: '12px 26px', 'padding-block': 'clamp(18px, 2.1vw, 31px)' }, { gap: '4px 18px', 'padding-block': '10px' }),
      'brand-name': rule({ 'font-family': fontStack('sans'), 'font-size': 'clamp(2.1rem, 3vw, 2.85rem)', 'font-weight': '700', 'letter-spacing': '-.085em', color: navy,
        'padding-right': '13px', 'background-image': 'radial-gradient(circle, ' + gold + ' 42%, transparent 48%)', 'background-repeat': 'no-repeat', 'background-position': 'right .12em', 'background-size': '13px 13px' }),
      'site-nav': rule({ gap: '6px clamp(24px, 3.5vw, 54px)', 'font-size': '.99rem' }, { gap: '4px 14px', 'font-size': '.84rem' }),
      'nav-link': rule({ display: 'inline-flex', 'align-items': 'center', 'min-height': '34px', 'font-weight': '500', color: navy }),
      'alisio-nav-action': rule({ padding: '2px 16px', border: '1px solid ' + navy, 'border-radius': '6px', 'font-weight': '700' }, { padding: '1px 10px' }),
      'section-title': rule({ color: navy, 'font-size': 'clamp(2.2rem, 4.05vw, 3.9rem)', 'line-height': '1.08', 'letter-spacing': '-.045em' }, { 'font-size': 'clamp(2rem, 7.5vw, 3rem)' }),
      'site-cta': rule({ 'min-height': '50px', padding: '12px 23px', 'border-radius': '8px', 'line-height': '1.3' }),
      'alisio-kicker': rule({ 'font-size': 'clamp(.82rem, 1.1vw, .98rem)', 'font-weight': '700', 'line-height': '1.4', color: muted }),
      'alisio-hero': rule({ position: 'relative', isolation: 'isolate', overflow: 'hidden' }),
      'alisio-hero-curve': rule({ position: 'absolute', top: '-18%', right: '0', width: '49%', height: '105%', 'border-radius': '0 0 0 84% / 0 0 0 60%', background: cream, 'pointer-events': 'none' },
        { top: 'auto', bottom: '3%', width: '82%', height: '43%', 'border-radius': '55% 0 0 76% / 26% 0 0 54%' }),
      'alisio-hero-grid': rule({ position: 'relative', display: 'grid', 'grid-template-columns': 'minmax(0, 1fr) minmax(0, 1fr)', 'align-items': 'center' },
        { 'grid-template-columns': 'minmax(0, 1fr)' }),
      'alisio-hero-copy': rule({ position: 'relative', 'z-index': '2', display: 'grid', 'justify-items': 'start', 'align-content': 'center', gap: 'clamp(17px, 1.65vw, 26px)',
        'min-width': '0', 'padding-block': 'clamp(24px, 4vw, 64px)' }, { gap: '16px', 'padding-block': 'clamp(32px, 6vw, 46px) 8px' }),
      'alisio-hero-kicker': rule({ 'text-transform': 'uppercase', color: '#ae4534', 'letter-spacing': '.045em' }),
      'alisio-headline': rule({ color: navy, 'font-size': 'clamp(3.3rem, 6.1vw, 6.1rem)', 'line-height': '1', 'letter-spacing': '-.052em', 'max-width': '12ch',
        'background-image': 'linear-gradient(178deg, transparent 21%, #da714f 28%, #e67a58 49%, transparent 65%)', 'background-repeat': 'no-repeat', 'background-position': '2em .88em', 'background-size': '2.4em .11em' },
        { 'font-size': 'clamp(2.8rem, 9.5vw, 4.25rem)', 'max-width': '100%' }),
      'alisio-hero-intro': rule({ 'max-width': '39ch', 'font-size': 'clamp(1rem, 1.25vw, 1.15rem)', 'line-height': '1.65', color: muted }),
      'alisio-actions': rule({ display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '12px clamp(15px, 2.6vw, 38px)', 'margin-top': '5px' }, { gap: '10px 15px' }),
      'alisio-primary-action': rule({ color: '#342509', background: gold, 'box-shadow': '0 10px 21px -9px rgba(221, 145, 12, .65)' }, { padding: '10px 15px' }),
      'alisio-secondary-action': rule({ display: 'inline-flex', 'align-items': 'center', 'min-height': '44px', gap: '11px', 'text-decoration': 'none', color: muted, 'font-weight': '700', 'font-size': '.95rem' },
        { gap: '7px', 'font-size': '.86rem' }),
      'alisio-action-icon': rule({ display: 'grid', 'place-items': 'center', width: '44px', height: '44px', 'border-radius': '50%', background: coral, color: navy, 'font-size': '1.36rem',
        'font-family': 'Arial, sans-serif', 'box-shadow': '0 9px 19px -9px rgba(189, 77, 50, .7)' }, { width: '35px', height: '35px' }),
      'alisio-hero-stage': rule({ position: 'relative', 'min-width': '0', height: 'clamp(420px, 51vw, 750px)' },
        { width: '100%', height: 'clamp(255px, 78vw, 410px)' }),
      'alisio-traveler': rule({ position: 'absolute', width: '115%', 'max-width': 'none', height: '100%', left: '-8%', bottom: '0', 'object-fit': 'contain', 'object-position': 'center bottom' },
        { left: '0', width: '100%' }),
      'alisio-plane': rule({ position: 'absolute', height: 'auto', 'pointer-events': 'none' }),
      'alisio-plane-near': rule({ top: '18%', left: '0', width: 'clamp(48px, 6.1vw, 84px)', transform: 'rotate(-8deg)' }, { left: '4%', width: '45px' }),
      'alisio-plane-far': rule({ top: '24%', right: '-3%', width: 'clamp(32px, 4.6vw, 62px)', transform: 'rotate(-16deg)' }, { top: '22%', right: '1%', width: '32px' }),
      'alisio-section-space': rule({ 'padding-block': 'clamp(60px, 6.9vw, 108px)' }, { 'padding-block': 'clamp(40px, 7vw, 60px)' }),
      'alisio-section-heading': rule({ display: 'grid', gap: '10px', 'text-align': 'center', 'margin-bottom': 'clamp(32px, 4.4vw, 70px)' }, { gap: '6px', 'margin-bottom': '26px' }),
      'alisio-service-grid': { ...rule({ display: 'grid', 'grid-template-columns': 'repeat(4, minmax(0, 1fr))', gap: 'clamp(12px, 2vw, 31px)' },
        { 'grid-template-columns': 'repeat(2, minmax(0, 1fr))', gap: '16px' }), mobile: { 'grid-template-columns': 'minmax(0, 1fr)', gap: '10px' } },
      'alisio-service': rule({ position: 'relative', 'min-width': '0' }),
      'alisio-service-body': { ...rule({ position: 'relative', display: 'grid', 'justify-items': 'center', 'align-content': 'start', gap: '22px', height: '100%',
        'text-align': 'center', padding: 'clamp(23px, 2.8vw, 42px) clamp(10px, 1.5vw, 22px)', 'border-radius': '27px' }),
        mobile: { 'grid-template-columns': '48px minmax(0, 1fr)', 'justify-items': 'start', 'align-items': 'center', gap: '16px', 'text-align': 'left', padding: '17px 14px', 'border-radius': '17px' } },
      'alisio-service-tab': rule({ position: 'absolute', left: '-7%', bottom: '-9%', width: '39%', height: '36%', 'border-radius': '25px 0 9px 0', background: coral },
        { left: '-3px', bottom: '-5px', width: '55px', height: '43px', 'border-radius': '15px 0 6px 0' }),
      'alisio-featured-service': rule({ background: '#fff', 'box-shadow': cardShadow }),
      'alisio-service-emblem': rule({ position: 'relative', width: '76px', height: '68px' }, { width: '48px', height: '46px' }),
      'alisio-icon-tile': rule({ position: 'absolute', right: '0', bottom: '0', width: '52%', height: '56%', 'border-radius': '12px 4px 11px 3px', background: cream }),
      'alisio-service-mark': rule({ position: 'relative', width: '88%', height: '94%', 'object-fit': 'contain' }),
      'alisio-service-copy': rule({ display: 'grid', gap: '8px' }),
      'alisio-item-title': rule({ color: navy, 'font-family': fontStack('sans'), 'font-size': 'clamp(1.04rem, 1.45vw, 1.26rem)', 'font-weight': '700', 'letter-spacing': '-.025em', 'line-height': '1.32' }),
      'alisio-service-description': rule({ 'max-width': '25ch', 'font-size': '.98rem', 'line-height': '1.55', color: muted }, { 'max-width': 'none' }),
      'alisio-destination-grid': rule({ display: 'grid', 'grid-template-columns': 'repeat(3, minmax(0, 1fr))', 'align-items': 'start', gap: 'clamp(20px, 3.3vw, 48px)', 'max-width': '1080px', 'margin-inline': 'auto' },
        { 'grid-template-columns': 'minmax(0, 1fr)', 'max-width': '440px', gap: '23px' }),
      'alisio-destination': rule({ 'min-width': '0', overflow: 'hidden', background: '#fff', 'border-radius': '23px', 'box-shadow': cardShadow }),
      'alisio-destination-photo': rule({ width: '100%', 'aspect-ratio': '1 / 1.02', 'object-fit': 'cover' }, { 'aspect-ratio': '4 / 3' }),
      'alisio-detail-photo': rule({ 'border-radius': '23px' }),
      'alisio-detail-link': rule({ width: 'fit-content', 'font-size': '.88rem', 'line-height': '1.4', 'padding-block': '4px' }),
      'alisio-destination-copy': rule({ display: 'grid', gap: '3px', padding: 'clamp(14px, 1.7vw, 24px)' }),
      'alisio-destination-heading': rule({ display: 'flex', 'align-items': 'baseline', 'justify-content': 'space-between', 'flex-wrap': 'wrap', gap: '4px 12px' }),
      'alisio-price': rule({ color: muted, 'font-size': '.93rem', 'font-variant-numeric': 'tabular-nums' }),
      'alisio-price-note': rule({ color: muted, 'font-size': '.84rem', 'line-height': '1.45', 'text-align': 'center', 'margin-top': '22px' }),
      'alisio-disclosure': rule({ color: navy }),
      'alisio-disclosure-summary': rule({ cursor: 'pointer', 'width': 'fit-content', 'max-width': '100%', padding: '9px 2px 9px 0', 'font-size': '.93rem', 'font-weight': '700' }),
      'alisio-route-note': rule({ color: muted, 'font-size': '.96rem', 'line-height': '1.6', 'padding-block': '2px 7px' }),
      'alisio-plan-grid': rule({ display: 'grid', 'grid-template-columns': 'minmax(0, 1.04fr) minmax(0, .96fr)', 'align-items': 'center', gap: 'clamp(30px, 7vw, 110px)', 'max-width': '1120px' },
        { 'grid-template-columns': 'minmax(0, 1fr)', gap: '37px' }),
      'alisio-plan-copy': rule({ display: 'grid', gap: '10px' }),
      'alisio-plan-title': rule({ 'max-width': '14.5ch' }),
      'alisio-steps': rule({ display: 'grid', gap: 'clamp(16px, 2.5vw, 34px)', 'list-style': 'none', margin: '14px 0 0', padding: '0' }),
      'alisio-step': rule({ display: 'grid', 'grid-template-columns': '46px minmax(0, 1fr)', 'align-items': 'start', gap: '16px' }),
      'alisio-step-number': rule({ display: 'grid', 'place-items': 'center', width: '46px', height: '46px', 'border-radius': '12px', 'font-size': '.98rem', 'font-weight': '700', 'font-variant-numeric': 'tabular-nums' }),
      'alisio-step-gold': rule({ background: '#f6bf39', color: navy }), 'alisio-step-coral': rule({ background: '#fa9277', color: navy }), 'alisio-step-sea': rule({ background: '#23697a', color: '#fff' }),
      'alisio-step-copy': rule({ display: 'grid', gap: '3px' }),
      'alisio-step-detail': rule({ 'max-width': '39ch', color: muted, 'line-height': '1.55' }),
      'alisio-trip': rule({ 'justify-self': 'center', width: '91%', 'max-width': '395px', 'min-width': '0', background: '#fff', padding: 'clamp(15px, 1.7vw, 24px)', 'border-radius': '23px',
        'box-shadow': '18px -18px 55px -26px rgba(103, 181, 212, .5), ' + cardShadow }, { width: '100%' }),
      'alisio-trip-media': rule({ position: 'relative' }),
      'alisio-trip-photo': rule({ width: '100%', 'aspect-ratio': '1.8', 'object-fit': 'cover', 'border-radius': '16px' }),
      'alisio-trip-ticket': rule({ position: 'absolute', right: '-14%', bottom: '-11px', display: 'flex', 'align-items': 'center', gap: '9px', 'max-width': '100%',
        padding: '8px 12px', background: '#fff', 'border-radius': '12px', 'box-shadow': '0 10px 25px rgba(43, 48, 72, .16)' }, { right: '7px' }),
      'alisio-ticket-mark': rule({ display: 'grid', 'place-items': 'center', width: '32px', height: '32px', 'border-radius': '50%', background: '#e2eff0', color: sea, 'font-size': '1.55rem', 'line-height': '1' }),
      'alisio-ticket-copy': rule({ display: 'grid' }),
      'alisio-ticket-caption': rule({ color: muted, 'font-size': '.73rem' }), 'alisio-ticket-route': rule({ 'font-size': '.84rem', 'font-weight': '700' }),
      'alisio-trip-body': rule({ display: 'grid', gap: '4px', 'margin-top': '22px' }),
      'alisio-trip-title': rule({ 'font-size': '1.23rem' }),
      'alisio-trip-meta': rule({ color: muted, 'font-size': '.94rem' }),
      'alisio-days': rule({ display: 'grid', gap: '8px', color: muted, margin: '0', padding: '4px 0 8px 18px', 'font-size': '.94rem' }),
      'alisio-postcard-grid': rule({ display: 'grid', 'grid-template-columns': 'minmax(0, .86fr) minmax(0, 1.14fr)', 'align-items': 'start', gap: 'clamp(35px, 7vw, 110px)', 'max-width': '1090px' },
        { 'grid-template-columns': 'minmax(0, 1fr)', gap: '42px' }),
      'alisio-postcard-heading': rule({ display: 'grid', gap: '9px', 'max-width': '330px' }),
      'alisio-quote-card': rule({ position: 'relative', margin: '0 19px 19px 18px', padding: 'clamp(29px, 3.2vw, 47px)', display: 'grid', gap: '22px', 'border-radius': '12px', background: '#fff',
        'box-shadow': '17px 17px 0 -1px #fff, 17px 17px 0 0 #e9e7ec, 0 24px 54px -22px rgba(34, 34, 62, .23)' }, { padding: '32px 20px 22px', gap: '15px' }),
      'alisio-portrait': rule({ position: 'absolute', top: '-24px', left: '-23px', width: '65px', height: '65px', 'border-radius': '50%', border: '3px solid white', 'object-fit': 'cover' },
        { top: '-21px', left: '-14px', width: '48px', height: '48px' }),
      'alisio-quote': rule({ margin: '0', color: muted, 'font-size': 'clamp(1.02rem, 1.35vw, 1.16rem)', 'line-height': '1.7' }),
      'alisio-quote-author': rule({ display: 'grid', gap: '3px' }), 'alisio-quote-caption': rule({ color: muted, 'font-size': '.86rem' }),
      'alisio-modes-section': rule({ 'padding-block': 'clamp(28px, 4.5vw, 68px)' }),
      'alisio-modes': rule({ margin: '0', padding: '0', 'list-style': 'none', display: 'grid', 'grid-template-columns': 'repeat(4, minmax(0, 1fr))', gap: '12px', 'align-items': 'center' },
        { 'grid-template-columns': 'repeat(2, minmax(0, 1fr))', gap: '17px' }),
      'alisio-mode': rule({ display: 'flex', 'justify-content': 'center', 'align-items': 'center', gap: '8px', 'font-family': fontStack('editorial'), 'font-size': 'clamp(1.25rem, 2.3vw, 2.1rem)',
        'letter-spacing': '-.045em', color: '#494c60' }),
      'alisio-mode-mark': rule({ 'font-family': 'Arial, sans-serif', 'font-size': '1.15em', color: sea }),
      'alisio-letter-section': rule({ 'padding-block': 'clamp(46px, 6.8vw, 102px)' }, { 'padding-block': '38px' }),
      'alisio-letter-panel': rule({ position: 'relative', display: 'grid', 'justify-items': 'center', gap: 'clamp(22px, 3.3vw, 46px)',
        padding: 'clamp(38px, 5.7vw, 86px) clamp(20px, 5.5vw, 78px)', background: '#f5f3fb',
        'background-image': 'repeating-radial-gradient(circle at 0% 100%, transparent 0 12px, #e8e4f2 13px 14px, transparent 15px 23px), repeating-radial-gradient(circle at 100% 0%, transparent 0 12px, #e8e4f2 13px 14px, transparent 15px 23px)',
        'background-position': 'left bottom, right top', 'background-size': '15% 42%, 13% 37%', 'background-repeat': 'no-repeat', 'border-radius': 'clamp(45px, 8vw, 115px) 17px 17px 17px' },
        { padding: '37px 20px 27px', 'border-radius': '40px 13px 13px 13px', 'background-size': '13% 23%, 12% 21%' }),
      'alisio-letter-stamp': rule({ position: 'absolute', right: '-10px', top: '-13px', display: 'grid', 'place-items': 'center', width: '55px', height: '55px',
        'border-radius': '50%', color: '#fff', background: '#6554b8', 'font-family': 'Arial, sans-serif', 'font-size': '1.85rem' }, { width: '40px', height: '40px', right: '-5px', 'font-size': '1.4rem' }),
      'alisio-letter-title': rule({ 'max-width': '27ch', 'text-align': 'center', 'font-family': fontStack('sans'), 'font-weight': '700', 'letter-spacing': '-.034em', color: '#4e506a',
        'font-size': 'clamp(1.65rem, 2.75vw, 2.65rem)', 'line-height': '1.28' }, { 'font-size': 'clamp(1.45rem, 5.7vw, 2rem)' }),
      'contact-form': rule({ 'max-width': '565px', 'grid-template-columns': 'minmax(0, 1fr) auto', 'align-items': 'end', gap: '13px' },
        { 'grid-template-columns': 'minmax(0, 1fr)', gap: '12px' }),
      'form-field': rule({ color: navy }), 'form-input': rule({ height: '50px', border: '1px solid #c4c1d1', 'border-radius': '7px', background: '#fff', 'font-size': '1rem', 'font-weight': '400' }),
      'site-footer': rule({ 'border-top': '0', 'padding-block': 'clamp(38px, 5.4vw, 84px) 24px' }),
      'footer-inner': rule({ 'grid-template-columns': 'minmax(0, .8fr) minmax(0, 1.75fr)', gap: 'clamp(30px, 5vw, 78px)' }, { 'grid-template-columns': 'minmax(0, 1fr)' }),
      'footer-brand': rule({ 'font-family': fontStack('sans'), 'font-weight': '700', 'font-size': 'clamp(2.4rem, 3.6vw, 3.6rem)', 'letter-spacing': '-.08em' }),
      'footer-description': rule({ color: muted, 'max-width': '29ch' }), 'footer-groups': rule({ gap: '22px' }),
      'footer-link': rule({ color: muted, 'text-decoration': 'underline', 'text-decoration-color': '#d2d0dc' }),
      'footer-base': rule({ color: muted, 'border-color': '#ebe9ee' }),
    }, [home, destinationPage()], [['#destinos', 'Destinos'], ['#servicios', 'Servicios'], ['#pasos', 'Cómo viajar'], ['#boletin', 'Boletín', 'alisio-nav-action']], {
      tagline: 'Viajes a medida',
      description: 'Ideas para recorrer el mundo a pie, por aire y por mar. Elegí el punto de partida y armá tu propio camino.',
      groups: [
        {
          title: 'Los destinos',
          list: cmsList(destinations, box('li', 'Destino', '', [
            { ...cmsText('a', 'Destino', 'title', 'footer-link'), bindings: { text: 'title', href: recordPage } },
          ]), { tag: 'ul', classes: 'footer-list' }),
        },
        { title: 'Tu viaje', links: [['#servicios', 'Nuestros servicios'], ['#pasos', 'Planificar en tres pasos'], ['#grecia', 'Una semana en Grecia']] },
        { title: 'Cuaderno de ruta', links: [['#postal', 'Postales de viaje'], ['#formas-de-viajar', 'Formas de viajar'], ['#boletin', 'Cartas por correo']] },
      ],
    }, [destinations]);
  },
};
