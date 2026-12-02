import { recordSlug } from '../collectionList';
import { encodeList } from '../cmsValues';
import type { Collection, ElementNode } from '../model';
import { nativeSiteForm } from '../siteFormFields';
import { withCardHover } from '../siteInteractiveComponents';
import { cmsList, cmsPhoto, cmsText, photoValues } from './cms';
import { group, photography } from './landing';
import { anchor, assembleTemplate, box, copy, image, page, rule, section, type ClassSheet, type SiteTemplate } from './structure';
import { fontStack } from './typefaces';

const art = photography('bravio', {
  marca: 'Logotipo de Bravío',
  damero: 'Franja de cuadros negros',
  mesa: 'Aperitivo dorado sobre mármol claro, entre sombras largas de copas al sol',
  'solsticio-destacado': 'Vaso de cristal tallado con aperitivo ámbar y hielo, iluminado sobre fondo negro',
  botanica: 'Copa de tallo fino con el aperitivo floral Botánica y una piel de limón',
  solsticio: 'Copa de Solsticio con espuma fina sobre una barra de mármol',
  candela: 'Vaso bajo con Candela, hielo y reflejos de cobre',
  barra: 'Una mano sostiene un aperitivo con hielo y piel de naranja bajo el sol',
});

const flavors: Collection = {
  id: 'bravio-flavors', name: 'Sabores',
  fields: [
    { key: 'title', name: 'Nombre', type: 'text', required: true },
    { key: 'notes', name: 'Notas de cata', type: 'longtext' },
    { key: 'image', name: 'Fotografía', type: 'image', required: true },
    { key: 'alt', name: 'Texto alternativo', type: 'text' },
    { key: 'featured', name: 'Mostrar en el lanzamiento de temporada', type: 'switch' },
    { key: 'featureImage', name: 'Fotografía de lanzamiento', type: 'image' },
    { key: 'featureAlt', name: 'Texto alternativo de lanzamiento', type: 'text' },
    { key: 'featureNote', name: 'Descripción del lanzamiento', type: 'longtext' },
  ],
  entries: ([
    ['botanica', 'Botánica', art.botanica, 'Floral y seco. Lavanda, manzanilla y un final de piel de limón.', art.botanica,
      'Flores maceradas en frío y un final seco de limón.'],
    ['solsticio', 'Solsticio', art.solsticio, 'Mandarina y pomelo rosado con un toque de naranja amarga.', art['solsticio-destacado'],
      'Pomelo rosado, mandarina y el filo de la naranja amarga.'],
    ['candela', 'Candela', art.candela, 'Intenso y especiado. Cardamomo, jengibre y un final cálido de canela.', art.candela,
      'Canela, cardamomo y jengibre. Servilo con hielo grande.'],
  ] as const).map(([slug, title, photo, notes, feature, featureNote]) => ({
    id: slug, slug,
    values: { title, notes, ...photoValues(photo), featured: String(slug === 'solsticio'),
      featureImage: feature.src, featureAlt: feature.alt, featureNote },
  })),
};

const stores: Collection = {
  id: 'bravio-stores', name: 'Puntos de venta',
  fields: [
    { key: 'title', name: 'Nombre del local', type: 'text', required: true },
    { key: 'zone', name: 'Barrio', type: 'text', required: true },
    { key: 'flavors', name: 'Sabores disponibles', type: 'references', collectionId: flavors.id },
  ],
  entries: [
    { id: 'despensa-jacinta', slug: 'despensa-jacinta', values: { title: 'Despensa Jacinta', zone: 'Parque Rodó', flavors: encodeList(['solsticio']) } },
    { id: 'almacen-del-patio', slug: 'almacen-del-patio', values: { title: 'Almacén del Patio', zone: 'Cordón', flavors: encodeList(['botanica', 'solsticio']) } },
    { id: 'bar-junco', slug: 'bar-junco', values: { title: 'Bar Junco', zone: 'Ciudad Vieja', flavors: encodeList(['botanica', 'candela']) } },
    { id: 'bazar-laurel', slug: 'bazar-laurel', values: { title: 'Bazar Laurel', zone: 'Barrio Sur', flavors: encodeList(['candela']) } },
  ],
};

function flavorFragment(node: ElementNode, prop: 'id' | 'href', prefix: string) {
  node.bindings = { ...node.bindings, [prop]: recordSlug };
  node.attrs['data-forma-fragment-prefix'] = prefix;
  if (prop === 'id') node.classes.push('anchor-target');
  return node;
}

function flavorCard() {
  return withCardHover(flavorFragment(box('article', 'Aperitivo', 'br-card', [
    group('Fotografía del sabor', 'br-card-art', [
      cmsPhoto('Fotografía del sabor', 'br-card-photo'), cmsText('h2', 'Nombre', 'title', 'br-card-title'),
    ]),
    cmsText('p', 'Notas de cata', 'notes', 'br-tasting'),
    flavorFragment(copy('a', 'Dónde probarlo', 'br-text-link'), 'href', 'venta-'),
  ]), 'id', 'sabor-'));
}

function stockists() {
  const storesForFlavor = flavorFragment(cmsList(stores, box('li', 'Local', '', [
    cmsText('span', 'Nombre del local', 'title'), copy('span', ' · '), cmsText('span', 'Barrio', 'zone'),
  ]), { classes: 'br-store-list', tag: 'ul', filter: { field: 'flavors', currentRecord: true } }), 'id', 'venta-');
  storesForFlavor.attrs.tabindex = '-1';
  const directory = box('details', 'Directorio de comercios', 'br-disclosure', [
    copy('summary', 'Ver puntos de venta', 'br-pill'),
    box('div', 'Directorio por sabor', 'br-directory', [
      copy('h3', 'Puntos de venta por sabor', 'br-panel-title'),
      copy('p', 'Directorio de ejemplo · Montevideo', 'br-help'),
      cmsList(flavors, box('details', 'Puntos de venta del sabor', 'br-stores', [
        cmsText('summary', 'Sabor', 'title', 'br-store-toggle'), storesForFlavor,
      ], { name: 'bravio-locales' }), { classes: 'br-repeat-contents' }),
    ], { id: 'directorio', tabindex: '-1' }),
  ]);
  const inquiry = box('details', 'Contacto comercial', 'br-disclosure', [
    copy('summary', 'Escribinos', 'br-pill'),
    box('div', 'Consulta a la marca', 'br-contact-panel', [
      copy('h3', 'Hablemos de aperitivos', 'br-panel-title'),
      nativeSiteForm('bravio-contacto', 'Consulta de aperitivos', [
        { type: 'text', name: 'nombre', label: 'Nombre', required: true },
        { type: 'email', name: 'correo', label: 'Correo electrónico', required: true },
        { type: 'select', name: 'motivo', label: 'Motivo', choices: ['Puntos de venta', 'Distribución', 'Otra consulta'], required: true },
        { type: 'select', name: 'sabor', label: 'Sabor', choices: ['Sin preferencia'], collectionId: flavors.id },
        { type: 'textarea', name: 'mensaje', label: 'Mensaje', required: true },
      ], 'Enviar consulta'),
    ], { id: 'contacto', tabindex: '-1' }),
  ]);
  return section('Dónde encontrar los aperitivos', 'br-stockists', [
    group('Puntos de venta y contacto', 'br-stockist-copy', [
      copy('h2', 'De nuestra barra a tu barrio. Encontrá tu próximo aperitivo sin alcohol en estos almacenes y bares.', 'br-heading'),
      group('Directorio y consultas', 'br-stockist-actions', [directory, inquiry]),
    ]),
    image(art.barra, 'br-stockist-photo'),
  ]);
}

function home(name: string) {
  return page('home', 'Inicio', '/', 'Tres aperitivos botánicos sin alcohol. Descubrí sus notas de cata y dónde probarlos en Montevideo.', [
    section('Portada', 'br-hero', [
      group('Presentación', 'br-hero-copy', [
        copy('h1', 'Todo el carácter de un buen aperitivo, en una copa sin alcohol.', 'hero-title br-heading'),
        anchor('Elegir sabor', 'sabores', 'br-pill br-solid'),
      ]),
      image(art.mesa, 'br-hero-photo', true),
    ]),
    section('La marca', 'br-manifesto', [
      copy('h2', name + ' nace para la hora del aperitivo. Cáscaras de cítricos, flores y especias maceradas en frío. Servilo con hielo, cortá una rodaja de naranja y quedate un rato más.', 'br-statement'),
      box('details', 'Historia de la marca', 'br-story', [
        copy('summary', 'Nuestra historia', 'br-pill'),
        copy('p', 'La primera receta salió de una sobremesa en Montevideo. Buscábamos el amargor de la naranja y el perfume de la flor de manzanilla. Probamos cáscaras frescas, infusiones largas y muchas proporciones de soda hasta dar con tres mezclas para servir bien frías.', 'br-story-text'),
      ]),
    ], { id: 'marca' }),
    section('Lanzamiento de temporada', '', [cmsList(flavors, group('Lanzamiento', 'br-feature', [
      cmsPhoto('Fotografía de lanzamiento', 'br-feature-photo', { src: 'featureImage', alt: 'featureAlt' }),
      group('Aperitivo destacado', 'br-feature-caption', [
        copy('p', 'Nuevo', 'br-edition'), cmsText('h2', 'Nombre', 'title', 'br-feature-name'),
        cmsText('p', 'Descripción del lanzamiento', 'featureNote', 'br-feature-note'),
      ]),
    ]), { filter: { field: 'featured', value: 'true' } })]),
    section('Carta de aperitivos', '', [cmsList(flavors, flavorCard(), { classes: 'br-catalog' })], { id: 'sabores', 'aria-label': 'Carta de aperitivos' }),
    section('Índice de sabores y locales', 'br-index', [
      cmsList(flavors, group('Enlace al sabor', 'br-repeat-contents', [
        flavorFragment(cmsText('a', 'Enlace al sabor', 'title', 'br-index-link'), 'href', 'sabor-'),
      ]), { classes: 'br-repeat-contents' }),
      anchor('Dónde probar', 'directorio', 'br-index-link br-index-last'),
    ], { 'aria-label': 'Índice de sabores y locales' }),
    stockists(),
  ]);
}

const ink = '#10100f';
const ochre = '#cd9e65';
const display = fontStack('narrow');
const sans = fontStack('sans');
const inset = 'clamp(24px,2.35vw,50px)';
const upper = { 'font-family': display, 'font-weight': '700', 'text-transform': 'uppercase' };
const oneColumn = 'minmax(0,1fr)';
const twoColumns = 'repeat(2,minmax(0,1fr))';
const checker = { 'background-image': 'url("' + art.damero.src + '")', 'background-size': '32px 32px', 'background-repeat': 'repeat-x', 'background-position': 'left bottom' };
const pill = { ...upper, display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', width: 'fit-content', 'max-width': '100%',
  'min-height': '47px', padding: '8px clamp(20px,2vw,35px)', 'border-radius': '50%', border: '1.5px solid currentColor',
  'font-size': 'clamp(1.02rem,1.52vw,1.45rem)', 'letter-spacing': '.035em', 'line-height': '1.08', 'text-decoration': 'none',
  'list-style': 'none', cursor: 'pointer', color: ink, background: 'transparent' };

const styles: ClassSheet = {
  'site-shell': rule({ background: '#fff', color: ink, 'font-family': display, 'font-weight': '700', 'line-height': '1.12' }),
  'page-width': rule({ width: '100%', 'max-width': 'none', 'padding-inline': '0' }),
  'site-header': { ...rule({ background: '#fff', ...checker, 'border-bottom': '0', 'padding-bottom': '32px' }),
    tablet: { 'background-size': '20px 20px', 'padding-bottom': '20px' } },
  'header-inner': { ...rule({ display: 'grid', 'grid-template-columns': 'minmax(0,1fr) minmax(0,.94fr)', 'align-items': 'center',
    gap: '5.3vw', padding: 'clamp(17px,1.7vw,32px) clamp(28px,3.8vw,68px) clamp(20px,2.3vw,40px) ' + inset, 'min-height': 'clamp(185px,19.1vw,320px)' },
    { padding: '20px 16px', 'min-height': '136px', gap: '16px' }),
    tablet: { 'grid-template-columns': oneColumn, 'align-content': 'space-between', gap: '28px', padding: '28px 30px', 'min-height': 'clamp(415px,57.4vw,520px)' } },
  'brand-name': rule({ display: 'block', width: '100%', 'line-height': '0' }),
  'header-brand-mark': rule({ display: 'block', width: '100%', 'max-height': 'none', height: 'auto' },
    { width: 'clamp(150px,45vw,230px)' }),
  'site-nav': { ...rule({ display: 'grid', width: '100%', 'align-self': 'stretch', 'align-content': 'space-between', gap: '18px',
    'padding-block': 'clamp(16px,3vw,55px) 0' }, { 'padding-block': '8px', gap: '0' }),
    tablet: { 'grid-row': '1', gap: '24px', 'padding-block': '0' } },
  'navbar-intro': { ...rule({ ...upper, margin: '0', 'font-size': 'clamp(1.25rem,2.15vw,2.6rem)', 'letter-spacing': '-.025em', 'line-height': '1.08' },
    { display: 'none' }), tablet: { 'text-align': 'center', 'font-size': '1.65rem' } },
  'navbar-links': rule({ display: 'flex', 'justify-content': 'space-between', gap: '12px', 'align-items': 'baseline', 'border-top': '1px solid #85837d', 'padding-top': '14px' },
    { 'border-top': '0', 'padding-top': '0' }),
  'nav-link': rule({ ...upper, 'font-size': 'clamp(1.02rem,1.55vw,1.55rem)', 'letter-spacing': '.055em', 'line-height': '1.15' }),
  'anchor-target': rule({ 'scroll-margin-top': '4.25rem' }, { 'scroll-margin-top': '4.25rem' }),
  'br-hero': { ...rule({ display: 'grid', position: 'relative', 'grid-template-columns': 'minmax(0,42.1875fr) minmax(0,57.8125fr)', 'min-height': 'clamp(450px,42.1875vw,750px)' },
    { display: 'flex', 'flex-direction': 'column', 'min-height': '0' }), tablet: { 'grid-template-columns': oneColumn, 'min-height': '540px' } },
  'br-hero-copy': { ...rule({ position: 'relative', 'z-index': '1', background: ochre, padding: inset, display: 'grid', 'align-content': 'start', 'justify-items': 'start',
    gap: 'clamp(44px,5vw,78px)' }, { width: '100%', 'min-height': '270px', padding: '24px 16px', gap: '38px' }),
    tablet: { 'grid-area': '1 / 1', 'align-self': 'start', width: '56%', 'min-height': '290px', padding: '25px', gap: '35px' } },
  'br-heading': rule({ ...upper, margin: '0', 'font-size': 'clamp(2rem,3.08vw,3.5rem)', 'line-height': '1.04',
    'letter-spacing': '-.038em', 'text-wrap': 'initial' }, { 'font-size': 'clamp(1.95rem,8.3vw,2.8rem)' }),
  'br-hero-photo': { ...rule({ display: 'block', width: '100%', height: '100%', 'min-height': '0', 'object-fit': 'cover', 'object-position': '54% center' },
    { position: 'static', height: 'auto', 'aspect-ratio': '1.42', 'object-position': '52% center' }), tablet: { 'grid-area': '1 / 1', position: 'absolute', inset: '0' } },
  'br-pill': rule(pill),
  'br-solid': rule({ background: ink, color: ochre, 'border-color': ink }),
  'br-manifesto': { ...rule({ padding: 'clamp(28px,2.5vw,50px) ' + inset + ' clamp(60px,7.4vw,115px)', display: 'grid',
    'align-content': 'space-between', gap: 'clamp(32px,4vw,65px)', 'min-height': 'clamp(410px,38.75vw,620px)' },
    { padding: '38px 16px 55px', gap: '45px', 'min-height': 'clamp(550px,184vw,705px)' }), tablet: { 'min-height': '500px' } },
  'br-statement': rule({ ...upper, 'font-size': 'clamp(2.6rem,4.2vw,5rem)', 'letter-spacing': '-.044em', 'line-height': '1.065', margin: '0' },
    { 'font-size': 'clamp(2.45rem,10.9vw,3.55rem)', 'line-height': '1.06' }),
  'br-story-text': rule({ 'font-family': sans, 'font-weight': '400', 'max-width': '64ch', 'font-size': '1.05rem', 'line-height': '1.55', 'margin-top': '20px' }),
  'br-feature': { ...rule({ display: 'grid', position: 'relative', isolation: 'isolate', 'min-height': 'clamp(620px,62.5vw,950px)', background: '#000', color: '#fff',
    'align-items': 'end', 'justify-items': 'center', padding: '60px ' + inset + ' clamp(60px,6.4vw,105px)', overflow: 'hidden' },
    { 'min-height': 'clamp(680px,213.4vw,800px)', padding: '60px 16px 68px' }), tablet: { 'min-height': '800px' } },
  'br-feature-photo': rule({ position: 'absolute', inset: '0', 'z-index': '-1', width: '100%', height: '100%', 'object-fit': 'cover', 'object-position': 'center' }),
  'br-feature-caption': rule({ display: 'grid', 'justify-items': 'center', 'text-align': 'center', width: 'fit-content', 'max-width': '100%', gap: '9px' }),
  'br-edition': rule({ ...upper, 'justify-self': 'start', border: '1px solid #fff', 'border-radius': '50%', padding: '4px 24px',
    'font-size': 'clamp(1.15rem,2.2vw,2rem)', 'line-height': '1.12' }, { position: 'absolute', top: '12%', 'justify-self': 'center' }),
  'br-feature-name': rule({ ...upper, 'font-size': 'clamp(5rem,10.9vw,12rem)', 'line-height': '.87', 'letter-spacing': '-.045em', margin: '0' },
    { 'font-size': 'clamp(4.1rem,18vw,6.8rem)' }),
  'br-feature-note': rule({ ...upper, 'max-width': '30ch', 'font-size': 'clamp(1.35rem,2.1vw,2.4rem)', 'line-height': '1.12' }),
  'br-catalog': { ...rule({ display: 'grid', 'grid-template-columns': twoColumns, gap: 'clamp(54px,5.4vw,96px) clamp(16px,1.55vw,30px)',
    'align-items': 'start', padding: inset + ' ' + inset + ' clamp(65px,6vw,100px)' }, { padding: '26px 16px 88px', gap: 'clamp(68px,21vw,92px)' }),
    tablet: { 'grid-template-columns': 'minmax(0,600px)', 'justify-content': 'center', gap: '92px', padding: '32px 24px 92px' } },
  'br-card': rule({ display: 'grid', 'min-width': '0', gap: 'clamp(13px,1.8vw,27px)', 'justify-items': 'start' }, { gap: '24px' }),
  'br-card-art': rule({ position: 'relative', width: '100%', overflow: 'hidden', background: '#10201b' }),
  'br-card-photo': rule({ display: 'block', width: '100%', 'aspect-ratio': '1', 'object-fit': 'cover' }),
  'br-card-title': rule({ ...upper, position: 'absolute', top: '4.6%', left: '4.8%', color: '#fff', margin: '0', 'font-size': 'clamp(1.8rem,3vw,3.2rem)', 'letter-spacing': '-.035em' }),
  'br-tasting': rule({ ...upper, 'font-size': 'clamp(1rem,1.42vw,1.5rem)', 'letter-spacing': '-.022em' }),
  'br-text-link': rule({ ...upper, display: 'inline-flex', 'align-items': 'center', 'min-height': '44px', color: ink, 'text-decoration': 'underline',
    'text-underline-offset': '.18em', 'text-decoration-thickness': '1px', 'font-size': 'clamp(1rem,1.42vw,1.45rem)' }),
  'br-index': { ...rule({ display: 'grid', 'align-content': 'center', 'justify-items': 'start', padding: 'clamp(28px,3.1vw,58px) ' + inset,
    'min-height': 'clamp(390px,42vw,620px)', background: ochre }, { 'min-height': 'clamp(365px,122vw,465px)', padding: '38px 16px' }),
    tablet: { 'min-height': '475px' } },
  'br-index-link': rule({ ...upper, color: '#603a13', 'text-decoration': 'none', 'letter-spacing': '-.052em', 'line-height': '.92',
    'font-size': 'clamp(4rem,10vw,12rem)' }, { 'font-size': 'clamp(3.15rem,16.8vw,5.9rem)' }),
  'br-index-last': rule({ color: ink }),
  'br-stockists': { ...rule({ display: 'grid', 'grid-template-columns': twoColumns, 'align-items': 'stretch' }), tablet: { 'grid-template-columns': oneColumn } },
  'br-stockist-copy': { ...rule({ padding: inset, display: 'flex', 'flex-direction': 'column', 'align-items': 'start', 'justify-content': 'space-between', gap: '38px' },
    { padding: '24px 16px', 'min-height': '220px', gap: '24px' }), tablet: { 'min-height': '230px', padding: '28px' } },
  'br-stockist-actions': rule({ display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'flex-start', gap: '10px', width: '100%' }),
  'br-disclosure': rule({ 'min-width': '0', 'max-width': '100%' }),
  'br-directory': rule({ display: 'grid', width: 'min(28rem,100%)', padding: '24px 0 6px', gap: '8px' }),
  'br-panel-title': rule({ ...upper, 'font-size': '1.7rem', 'line-height': '1.08' }),
  'br-help': rule({ 'font-family': sans, 'font-weight': '400', 'font-size': '.88rem', 'margin-bottom': '8px' }),
  'br-stores': rule({ 'border-top': '1px solid #aca59a' }),
  'br-repeat-contents': rule({ display: 'contents' }),
  'br-store-toggle': rule({ ...upper, 'font-size': '1.22rem', padding: '12px 0', cursor: 'pointer' }),
  'br-store-list': rule({ 'font-family': sans, 'font-weight': '400', 'font-size': '1rem', 'line-height': '1.5', margin: '0 0 16px', 'padding-inline-start': '22px' }),
  'br-contact-panel': rule({ display: 'grid', width: 'min(28rem,calc(100vw - 40px))', 'max-width': '100%', gap: '20px', padding: '24px 0 6px' }),
  'contact-form': rule({ 'font-family': sans, 'line-height': '1.35', gap: '12px', 'max-width': '550px' }),
  'form-input': rule({ background: '#fff', color: ink, border: '1px solid #838075', 'border-radius': '0', 'min-height': '44px' }),
  'site-cta': rule({ ...pill, background: ink, color: '#fff', 'border-color': ink }),
  'br-stockist-photo': { ...rule({ display: 'block', width: '100%', height: '100%', 'aspect-ratio': '1', 'object-fit': 'cover' }, { 'aspect-ratio': '1' }),
    tablet: { height: 'auto', 'aspect-ratio': '1.7', 'object-position': 'center 45%' } },
  'site-footer': { ...rule({ background: ochre, color: ink, ...checker, padding: '0 0 32px', 'border-top': '0' }), tablet: { 'background-size': '20px 20px', 'padding-bottom': '20px' } },
  'footer-inner': { ...rule({ 'grid-template-columns': oneColumn, gap: 'clamp(40px,6.4vw,110px)', padding: inset + ' ' + inset + ' 0' },
    { gap: '58px', padding: '30px 16px 0', 'min-height': '446px' }), tablet: { gap: '62px', 'align-content': 'space-between', 'min-height': '510px' } },
  'footer-groups': { ...rule({ 'grid-row': '1', 'grid-template-columns': twoColumns, gap: '22px' }),
    tablet: { 'grid-template-columns': oneColumn, 'justify-items': 'center', 'text-align': 'center', gap: '24px' } },
  'footer-group': rule({ gap: '10px' }),
  'footer-title': rule({ ...upper, 'font-size': '.8rem', 'letter-spacing': '.07em' }),
  'footer-list': rule({ gap: '7px' }),
  'footer-link': rule({ ...upper, 'text-decoration': 'none', 'font-size': 'clamp(1.05rem,1.65vw,1.8rem)' }),
  'footer-identity': { ...rule({ 'grid-row': '2' }), tablet: { 'justify-items': 'end' } },
  'footer-brand': rule({ display: 'block', 'line-height': '0' }),
  'footer-brand-mark': rule({ display: 'block', width: 'min(55vw,900px)', 'max-width': '100%', height: 'auto' }, { width: 'min(65vw,470px)' }),
  'br-imprint': { ...rule({ ...upper, 'font-size': '.86rem', padding: '18px ' + inset + ' 22px' }, { padding: '16px' }), tablet: { 'text-align': 'right' } },
};

export const bravio: SiteTemplate = {
  id: 'bravio', name: 'Bravío', category: 'Aperitivos sin alcohol',
  description: 'Landing de bebidas con tres sabores, notas de cata, directorio de puntos de venta y contacto comercial.',
  cover: art.mesa, photos: Object.values(art),
  build(name) {
    return assembleTemplate(name, {
      paper: '#fff', ink, muted: '#4a4236', line: ink, accent: ink, onAccent: '#fff', display: 'narrow',
      brandMark: art.marca, headerLogoOnly: true, footerLogoOnly: true, compactMasthead: true, navbarIntro: 'El aperitivo sin alcohol para la sobremesa.',
    }, styles, [home(name)], [['#marca', 'La marca'], ['#directorio', 'Puntos de venta'], ['#contacto', 'Contacto']], {
      description: '', tagline: 'Aperitivos botánicos sin alcohol',
      groups: [
        { title: 'La casa', links: [['#sabores', 'Carta de sabores'], ['#marca', 'Nuestra historia']] },
        { title: 'Contacto', links: [['#directorio', 'Puntos de venta'], ['#contacto', 'Escribile a la marca']] },
      ],
      closing: copy('p', name + ' · Aperitivos botánicos sin alcohol', 'br-imprint'),
    }, [flavors, stores]);
  },
};
