import { element, type ElementNode } from '../model';
import { nativeSiteForm } from '../siteFormFields';
import { nativeSiteSlider } from '../siteInteractiveComponents';
import { group, photography } from './landing';
import type { Photo } from './media';
import { anchor, assembleTemplate, box, copy, image, page, rule, section, type ClassSheet, type SiteTemplate } from './structure';

const art = photography('arce-solis', {
  entrevista: 'Una abogada escucha a una clienta frente al ventanal del estudio en Montevideo',
  biblioteca: 'Bustos de mármol y volúmenes de derecho en los estantes de una biblioteca histórica',
  sala: 'Mesas de lectura y lámparas de pantalla clara frente a los ventanales de una sala de madera',
  simbolo: 'Emblema del estudio inspirado en un folio abierto',
  flecha: 'Flecha de navegación del carrusel',
});

const practiceAreas = [
  ['Creación de empresas', 'Acompañamos la puesta en marcha de nuevos proyectos y la organización de sus primeras relaciones comerciales.'],
  ['Contratos comerciales', 'Revisamos y redactamos acuerdos con clientes, proveedores y colaboradores.'],
  ['Fusiones y adquisiciones', 'Trabajamos con los equipos que preparan una compra, una venta o la integración de dos empresas.'],
  ['Protección patrimonial', 'Conversamos sobre los bienes y proyectos que querés cuidar y estudiamos alternativas para organizarlos.'],
  ['Derecho laboral', 'Asesoramos en las relaciones de trabajo y acompañamos a las partes en instancias de negociación.'],
  ['Gobierno corporativo', 'Ayudamos a ordenar cómo se toman, documentan y comunican las decisiones de una organización.'],
  ['Conflictos entre socios', 'Analizamos los acuerdos existentes y acompañamos el diálogo cuando surgen diferencias entre socios.'],
] as const;
const additionalAreas = [
  ['Sucesiones', 'Orientamos a las familias que necesitan organizar una sucesión y coordinar sus próximos pasos.'],
  ['Mediación', 'Preparamos y acompañamos encuentros de negociación para quienes buscan llegar a un acuerdo.'],
] as const;

const testimonials = [
  { person: 'Mariana G.', role: 'Empresa familiar', quote: 'Antes de renovar el acuerdo con nuestro principal proveedor, queríamos entender bien lo que estábamos firmando. Revisamos cada punto juntos y nos llevamos respuestas claras para conversar en familia.' },
  { person: 'Tomás R.', role: 'Socio fundador', quote: 'Llegamos con una idea y muchas preguntas sobre cómo empezar. Nos ayudaron a poner por escrito lo que ya habíamos conversado entre socios y a decidir qué hacía falta resolver primero.' },
  { person: 'Elena B.', role: 'Profesional independiente', quote: 'Me escucharon con tiempo. Cuando volví a casa tenía un resumen de la reunión y sabía a quién llamar si aparecía una duda. Ese seguimiento hizo la diferencia para mí.' },
  { person: 'Martín A.', role: 'Director de operaciones', quote: 'Nuestro equipo necesitaba ordenar años de acuerdos. Trabajamos con la misma abogada durante todo el proceso y cada reunión terminó con tareas y responsables definidos.' },
];

function practiceList(areas: readonly (readonly [string, string])[], label: string) {
  return box('ul', label, 'legal-area-list', areas.map(([name, description]) =>
    box('li', name, '', [box('details', name, 'legal-area', [
      copy('summary', name, 'legal-area-title'), copy('p', description, 'legal-area-note'),
    ], { name: 'legal-area' })])));
}

function panorama(asset: Photo) {
  return box('figure', asset.alt, 'legal-panorama', [image(asset, 'legal-panorama-image')]);
}

function testimonialsSlider() {
  function arrow(previous: boolean) {
    const icon = image(art.flecha, previous ? 'legal-arrow legal-arrow-back' : 'legal-arrow');
    icon.attrs.alt = '';
    icon.attrs['aria-hidden'] = 'true';
    return icon;
  }
  const slider = nativeSiteSlider(
    testimonials.map(({ person, role, quote }) => box('figure', 'Testimonio de ' + person, 'legal-quote', [
      copy('blockquote', '“' + quote + '”', 'legal-quote-text'),
      copy('figcaption', '— ' + person + ', ' + role, 'legal-quote-author'),
    ])),
    { name: 'Testimonios de clientes', previous: 'Testimonio anterior', next: 'Testimonio siguiente' },
    { paginationLabel: 'Elegir testimonio', previousIcon: arrow(true), nextIcon: arrow(false) },
  );
  slider.classes.push('legal-slider');
  return slider;
}

function consultation(): ElementNode {
  const form = nativeSiteForm('primera-consulta', 'Primera consulta jurídica', [
    { type: 'text', name: 'nombre', label: 'Nombre', required: true },
    { type: 'email', name: 'correo', label: 'Correo electrónico', required: true },
    { type: 'select', name: 'area', label: 'Área de interés', required: true,
      choices: ['Quiero orientación', ...[...practiceAreas, ...additionalAreas].map(([name]) => name)] },
    { type: 'date', name: 'fecha', label: 'Fecha preferida (opcional)', fromToday: true },
  ], 'Enviar solicitud');
  return section('Primera consulta', 'legal-contact', [
    copy('p', 'Podemos recibirte en el estudio o conversar por videollamada. Coordinemos una primera reunión.', 'legal-contact-intro'),
    box('details', 'Solicitud de consulta', 'legal-consultation', [
      copy('summary', 'Agendar una consulta', 'legal-pill legal-consult-toggle'),
      box('div', 'Formulario de consulta', 'legal-form-panel', [
        copy('h2', 'Tu primera consulta', 'section-title'),
        copy('p', 'Dejanos tus datos de contacto y el área que te interesa. El equipo te escribirá para confirmar la reunión.', 'legal-form-intro'),
        form,
      ], { id: 'consulta', tabindex: '-1' }),
    ]),
  ]);
}

function home(name: string) {
  return page('home', 'Inicio', '/', 'Estudio jurídico en Montevideo. Conocé las áreas de práctica y coordiná una primera consulta.', [
    section('Portada', 'legal-hero', [
      image(art.entrevista, 'legal-hero-photo', true),
      group('Presentación del estudio', 'legal-cover', [
        copy('h1', name, 'hero-title'),
        group('Nuestro enfoque', 'legal-cover-notes', [
          copy('p', 'Una voz clara para decisiones importantes.', 'legal-cover-lead'),
          copy('p', 'Asesoramos a personas y empresas desde nuestro estudio en Montevideo.', 'legal-cover-location'),
        ]),
      ]),
    ]),
    section('El estudio', 'legal-introduction', [
      group('Bienvenida', 'legal-reading legal-intro-body', [
        copy('h2', 'Conocé ' + name, 'section-title'),
        group('Quiénes somos', 'legal-columns', [
          copy('p', 'Trabajamos con personas, familias y empresas que necesitan tomar decisiones importantes. Antes de abrir una carpeta, nos sentamos a escuchar qué pasó, qué te preocupa y qué querés cuidar. Puede ser el comienzo de una sociedad, un contrato que llegó para firmar o una diferencia que lleva tiempo sin resolverse. Esa conversación orienta nuestro trabajo.'),
          copy('p', 'Cada asunto tiene una persona de referencia que conoce su historia. Leemos los documentos con vos, conversamos sobre las alternativas y dejamos por escrito los próximos pasos. Si hay que negociar, preparamos juntos la reunión. Si el asunto continúa, te mantenemos al tanto de las novedades. Desde la primera conversación hasta el cierre, sabés a quién llamar y qué está pasando con tu consulta.'),
        ]),
        anchor('Agendar una consulta', 'consulta', 'legal-pill legal-first-cta'),
      ]),
    ], { id: 'estudio' }),
    panorama(art.biblioteca),
    section('Servicios jurídicos', 'legal-services', [
      group('Áreas del estudio', 'legal-services-inner', [
        copy('h2', 'Qué ofrecemos', 'section-title'),
        group('Especialidades', 'legal-practices', [
          practiceList(practiceAreas, 'Áreas de práctica'),
          box('details', 'Más áreas de práctica', 'legal-more', [
            copy('summary', '+ Más áreas', 'legal-area-title legal-more-title'),
            practiceList(additionalAreas, 'Otras áreas de práctica'),
          ]),
          anchor('Consultar por un servicio', 'consulta', 'legal-pill legal-pill-light'),
        ]),
      ]),
    ], { id: 'servicios' }),
    section('Experiencias de clientes', 'legal-testimonials', [
      copy('h2', 'En palabras de nuestros clientes', 'section-title'),
      copy('p', 'Estos testimonios de ejemplo cuentan cómo se vive una primera consulta, qué dudas llegan a la mesa y cómo continúa el trabajo con el equipo.', 'legal-testimonials-intro'),
      testimonialsSlider(),
    ], { id: 'testimonios' }),
    consultation(),
    panorama(art.sala),
  ]);
}

const forest = '#0d1f08';
const cream = '#f7f4eb';
const ink = '#171512';
const burgundy = '#30120f';
const readingWidth = {
  desktop: { width: 'min(76.25%, 1120px)', 'margin-inline': 'auto' },
  tablet: { width: 'calc(100% - 128px)' },
  landscape: { width: 'calc(100% - 56px)' },
};
const pill = {
  display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', 'justify-self': 'start',
  width: 'fit-content', 'max-width': '100%', 'min-height': '58px', padding: '14px 25px',
  border: '0', 'border-radius': '100px', background: burgundy, color: '#fff',
  'font-size': '1.06rem', 'font-weight': '400', 'line-height': '1.25', 'letter-spacing': '-.025em',
  'text-decoration': 'none', cursor: 'pointer',
};

const styles: ClassSheet = {
  'site-shell': rule({ 'font-size': 'clamp(1.125rem,1.42vw,1.24rem)', 'line-height': '1.36', 'letter-spacing': '-.025em' }),
  'site-header': rule({ background: forest, color: cream, 'border-bottom': '0' }),
  'header-inner': rule({ 'max-width': 'none', 'min-height': '64px', 'padding-block': '0', 'padding-inline': 'clamp(24px,4vw,76px)' },
    { 'padding-block': '0' }),
  'brand-name': rule({ display: 'inline-flex', 'align-items': 'center', width: '44px', 'min-height': '44px' }),
  'header-brand-mark': rule({ width: '32px', height: 'auto', filter: 'invert(1)' }),
  'site-nav': rule({ gap: '38px' }),
  'nav-link': rule({ 'font-weight': '400', 'font-size': '.84rem', 'letter-spacing': '-.02em' }),
  'legal-hero': rule({ position: 'relative', isolation: 'isolate', overflow: 'hidden', background: '#273028', color: '#fff' }),
  'legal-hero-photo': rule({ position: 'absolute', inset: '0', width: '100%', height: '100%', 'object-fit': 'cover', 'object-position': 'center 46%', 'z-index': '-1' },
    { 'object-position': '51% 44%' }),
  'legal-cover': {
    ...rule({ display: 'grid', 'align-content': 'end', gap: 'clamp(55px,5.8vw,90px)', 'min-height': 'clamp(650px,57.5vw,880px)',
      padding: '75px clamp(24px,4vw,76px) clamp(55px,5.45vw,90px)',
      background: 'linear-gradient(180deg, rgba(14,20,15,.30), rgba(15,18,14,.36) 48%, rgba(12,17,12,.69))' },
      { 'min-height': 'clamp(392px,104.5vw,530px)', padding: '54px 24px 64px', gap: 'clamp(45px,16.6vw,72px)' }),
    tablet: { 'min-height': '736px' },
  },
  'hero-title': rule({ 'font-size': 'clamp(3.2rem,10.3vw,11.4rem)', 'line-height': '.99', 'font-weight': '400', 'letter-spacing': '-.052em', 'text-wrap': 'wrap' },
    { 'font-size': 'clamp(2.2rem,11.4vw,5.2rem)' }),
  'legal-cover-notes': {
    ...rule({ display: 'flex', 'justify-content': 'space-between', 'align-items': 'start', gap: '36px' }),
    tablet: { display: 'grid', 'justify-content': 'start', gap: '15px' },
  },
  'legal-cover-lead': {
    ...rule({ 'max-width': '64%', 'font-size': 'clamp(1.5rem,2.42vw,2.55rem)', 'letter-spacing': '-.052em', 'line-height': '1.1' },
      { 'font-size': '1.38rem' }), tablet: { 'max-width': '100%', 'font-size': '2rem' },
  },
  'legal-cover-location': { ...rule({ 'max-width': 'min(35%,370px)' }), tablet: { 'max-width': '370px' } },
  'legal-reading': readingWidth,
  'section-title': rule({ 'font-size': 'clamp(2rem,2.48vw,2.45rem)', 'font-weight': '400', 'line-height': '1.13', 'letter-spacing': '-.05em' },
    { 'font-size': '1.38rem' }),
  'legal-introduction': {
    ...rule({ background: cream, padding: 'clamp(104px,10.6vw,165px) 0 clamp(125px,13.8vw,205px)' },
      { padding: '50px 0 80px' }), tablet: { padding: '136px 0 176px' },
  },
  'legal-intro-body': rule({ display: 'grid', gap: 'clamp(54px,4.4vw,65px)' }, { gap: '42px' }),
  'legal-columns': rule({ display: 'grid', 'grid-template-columns': 'repeat(2,minmax(0,1fr))', gap: 'clamp(28px,4vw,64px)' },
    { 'grid-template-columns': 'minmax(0,1fr)', gap: '28px' }),
  'legal-pill': rule(pill),
  'legal-first-cta': { landscape: { width: '100%' } },
  'legal-pill-light': rule({ background: '#fff', color: ink, 'margin-top': 'clamp(42px,4.6vw,74px)' }),
  'legal-panorama': rule({ margin: '0', width: '100%', overflow: 'hidden' }),
  'legal-panorama-image': {
    ...rule({ width: '100%', height: 'clamp(400px,48.85vw,780px)', 'object-fit': 'cover' }, { height: 'clamp(250px,74.7vw,380px)' }),
    tablet: { height: 'clamp(400px,60vw,560px)' },
  },
  'legal-services': {
    ...rule({ background: forest, color: cream, padding: 'clamp(78px,7.4vw,128px) 0 clamp(76px,8vw,132px)' },
      { padding: '60px 0' }), tablet: { padding: '96px 0 108px' },
  },
  'legal-services-inner': {
    ...rule({ width: 'min(84.1%,1260px)', 'margin-left': 'max(11.875%,calc((100% - 1120px) / 2))',
      display: 'grid', 'grid-template-columns': 'minmax(0,24%) minmax(0,1fr)', gap: 'clamp(18px,1.4vw,28px)', 'align-items': 'start' },
      { width: 'calc(100% - 56px)', 'margin-inline': 'auto', 'grid-template-columns': 'minmax(0,1fr)', gap: '24px' }),
    tablet: { width: 'calc(100% - 128px)', 'margin-inline': 'auto', 'grid-template-columns': 'minmax(0,1fr)', gap: '42px' },
  },
  'legal-practices': rule({ 'min-width': '0' }),
  'legal-area-list': rule({ margin: '0', padding: '0', 'list-style': 'none' }),
  'legal-area-title': {
    ...rule({ display: 'block', 'list-style': 'none', 'font-size': 'clamp(2.8rem,5.83vw,5.6rem)', 'font-weight': '400',
      'line-height': '.99', 'letter-spacing': '-.057em', cursor: 'pointer' },
      { 'font-size': 'clamp(1.9rem,9.07vw,3.5rem)', 'line-height': '1.14' }), tablet: { 'font-size': 'clamp(3.6rem,8.15vw,4.65rem)' },
  },
  'legal-area-note': rule({ 'max-width': '53ch', padding: '15px 0 22px', 'font-size': '1.04rem', 'line-height': '1.5', color: '#dce4d4' }),
  'legal-more-title': rule({ color: '#a5ab83' }),
  'legal-testimonials': {
    ...rule({ display: 'grid', 'justify-items': 'center', background: '#fff', padding: 'clamp(82px,9vw,150px) 24px 0', 'text-align': 'center' },
      { padding: '76px 28px 0' }), tablet: { padding: '116px 24px 0' },
  },
  'legal-testimonials-intro': rule({ 'max-width': '46ch', 'margin-top': '28px' }),
  'legal-slider': {
    ...rule({ 'margin-top': 'clamp(44px,4.6vw,72px)', width: 'min(100%,738px)', 'min-width': '0',
      background: '#f6f6f6', color: ink, padding: '13px 12px 20px' }, { width: '100%', padding: '12px 0 18px' }),
    tablet: { width: 'min(738px,calc(100vw - 168px))' },
  },
  'legal-quote': rule({ display: 'grid', 'align-content': 'center', gap: '30px', margin: '0', padding: '12px clamp(10px,4vw,52px) 0', 'min-height': 'clamp(320px,26vw,386px)' },
    { padding: '8px 22px', gap: '24px', 'min-height': '385px' }),
  'legal-quote-text': rule({ margin: '0', 'font-size': 'clamp(1.9rem,2.49vw,2.45rem)', 'line-height': '1.13', 'letter-spacing': '-.047em' }, { 'font-size': '1.38rem' }),
  'legal-quote-author': rule({ 'font-size': 'clamp(1.75rem,2.4vw,2.3rem)', 'line-height': '1.16', 'letter-spacing': '-.045em' }, { 'font-size': '1.35rem' }),
  'legal-arrow': rule({ display: 'block', width: '24px', height: '24px' }),
  'legal-arrow-back': rule({ transform: 'rotate(180deg)' }),
  'legal-contact': {
    ...rule({ display: 'grid', 'justify-items': 'center', gap: 'clamp(38px,4vw,62px)', padding: 'clamp(44px,4.3vw,68px) 24px clamp(86px,9vw,150px)',
      background: '#fff', 'text-align': 'center' }, { padding: '42px 28px 70px', gap: '35px' }),
    tablet: { padding: '60px 24px 130px', gap: '56px' },
  },
  'legal-contact-intro': rule({ 'max-width': '45ch' }),
  'legal-consultation': rule({ width: 'min(100%,550px)' }),
  'legal-consult-toggle': rule({ 'list-style': 'none', 'margin-inline': 'auto' }),
  'legal-form-panel': rule({ background: cream, color: ink, padding: 'clamp(21px,3.2vw,42px)', 'text-align': 'left', 'margin-top': '20px' }),
  'legal-form-intro': rule({ 'margin-block': '14px 24px' }),
  'contact-form': rule({ gap: '16px' }),
  'form-input': rule({ background: '#fff', border: '1px solid #a6aa9b', 'min-height': '44px' }),
  'site-cta': rule(pill),
  'site-footer': {
    ...rule({ 'border-top': '0', background: cream, padding: 'clamp(54px,5vw,84px) max(11.875%,calc((100% - 1120px) / 2)) clamp(44px,4.5vw,70px)' },
      { 'padding-inline': '28px' }), tablet: { 'padding-inline': '64px' },
  },
  'page-width': rule({ width: '100%', 'max-width': 'none', 'padding-inline': '0' }),
  'footer-inner': rule({ 'grid-template-columns': 'minmax(0,1fr)', gap: 'clamp(45px,5vw,74px)' }, { gap: '36px' }),
  'footer-identity': rule({ gap: 'clamp(38px,5.4vw,76px)' }, { gap: '24px' }),
  'footer-brand': rule({ width: '100%', display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '12px',
    'font-size': 'clamp(2.1rem,3.7vw,3.9rem)', 'font-weight': '400', 'letter-spacing': '-.06em' }, { 'flex-direction': 'column', 'align-items': 'start' }),
  'footer-brand-mark': rule({ width: '50px', height: 'auto' }, { width: '38px' }),
  'footer-description': rule({ 'max-width': 'none', 'font-size': '1.08rem' }),
  'footer-groups': rule({ 'grid-template-columns': 'repeat(3,minmax(0,1fr))', gap: '28px' }, { 'grid-template-columns': 'minmax(0,1fr)', gap: '22px' }),
  'footer-title': rule({ 'font-size': '.92rem', 'font-weight': '700' }),
  'footer-list': rule({ 'font-size': '.92rem', gap: '5px' }),
  'footer-base': rule({ 'border-top': '0', 'margin-top': 'clamp(45px,6vw,92px)', 'padding-top': '0' }),
};

export const arceSolis: SiteTemplate = {
  id: 'arce-solis', name: 'Arce & Solís Legal', category: 'Estudio jurídico',
  description: 'Estudio jurídico con áreas de práctica desplegables, testimonios de muestra y solicitud de primera consulta.',
  cover: art.entrevista, photos: Object.values(art),
  build(name) {
    return assembleTemplate(name, { paper: cream, ink, muted: ink, line: '#c5c2b5', accent: burgundy, onAccent: '#fff',
      display: 'sans', brandMark: art.simbolo, headerLogoOnly: true }, styles, [home(name)], [
      ['#servicios', 'Servicios'], ['#consulta', 'Agendar una consulta'],
    ], {
      description: 'Una voz clara para decisiones importantes.', tagline: 'Estudio jurídico en Montevideo',
      groups: [
        { title: 'Consultas', links: [['#consulta', 'Solicitar entrevista']] },
        { title: 'Atención', lines: ['Montevideo, Uruguay', 'Presencial y por videollamada'] },
        { title: 'El estudio', links: [['#estudio', 'Presentación'], ['#servicios', 'Áreas de práctica'], ['#testimonios', 'Testimonios']] },
      ],
    });
  },
};
