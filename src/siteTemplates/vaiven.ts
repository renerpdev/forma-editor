import { element } from '../model';
import { nativeSiteForm } from '../siteFormFields';
import { group, photography } from './landing';
import type { Photo } from './media';
import { anchor, assembleTemplate, box, copy, image, page, rule, section, type ClassSheet, type SiteTemplate } from './structure';
import { fontStack } from './typefaces';

const art = photography('vaiven', {
  ensayo: 'Un grupo de bailarines ensaya una secuencia de hip hop en una sala con grandes ventanales',
  vision: 'Una bailarina de contemporánea extiende los brazos y arquea el torso sobre un fondo gris',
  clases: 'Dos bailarinas en silueta improvisan frente a una luz roja de escenario',
  ines: 'Retrato de Inés Vidal con el brazo en arco junto a su rostro',
  maia: 'Retrato de Maia Costa con el cabello en movimiento sobre un fondo claro',
});

const courses = [
  'Hip hop · martes y jueves a las 19:00',
  'Jazz · lunes y miércoles a las 18:00',
  'Danza contemporánea · lunes y viernes a las 19:30',
  'Improvisación de contacto · sábados a las 11:00',
];

function notices() {
  const items = [
    ['Contemporánea · inscripciones abiertas', 'clases'],
    ['Laboratorio de contacto · sábados a las 11', 'reserva'],
    ['Hip hop y jazz · grupos de iniciación', 'clases'],
  ] as const;
  return box('aside', 'Novedades del estudio', 'vv-notices', [
    box('ul', 'Avisos', 'vv-notice-track', items.map(([label, id]) => box('li', label, 'vv-notice', [
      anchor(label, id, 'vv-notice-link'),
    ])), { 'data-announcement-track': '', 'aria-label': 'Avisos del estudio' }),
    element('button', 'Pausar avisos', { text: 'Pausar', classes: ['vv-notice-control'], attrs: {
      type: 'button', hidden: '', 'data-announcement-pause': '', 'data-resume-label': 'Reanudar',
    } }),
  ], { 'data-announcement-strip': '', 'aria-label': 'Novedades del estudio' });
}

interface Feature {
  id: string; title: string; photo: Photo; heading: string; description: string; action: string; target: string;
}

function feature({ id, title, photo, heading, description, action, target }: Feature) {
  return section(title, 'vv-feature', [
    group('Fotografía y título', 'vv-feature-art', [
      image(photo, 'vv-cover-image'), copy('h2', title, 'vv-display vv-photo-title'),
    ]),
    group(heading, 'vv-feature-copy', [group('Presentación', 'vv-copy-inner', [
      copy('h3', heading, 'vv-subheading'), copy('p', description, 'vv-description'),
      anchor(action, target, 'vv-button vv-electric'),
    ])]),
  ], { id });
}

function portrait(name: string, role: string, photo: Photo, colorClass: string) {
  return box('figure', name, 'vv-profile', [
    image(photo, 'vv-profile-photo'),
    box('figcaption', 'Perfil de ' + name, 'vv-profile-caption ' + colorClass, [
      copy('h3', name, 'vv-profile-name'), copy('p', role),
    ]),
  ]);
}

function booking() {
  return section('Reservas de clase', 'vv-booking', [group('Vení a bailar', 'vv-booking-inner', [
    copy('h2', 'Tanto si venís a bailar por primera vez como si llevás años ensayando y querés llevar tu técnica más lejos, hay una clase para vos en nuestra sala.', 'vv-callout-heading'),
    box('details', 'Solicitud de una clase', 'vv-booking-details', [
      copy('summary', 'Reservá tu lugar', 'vv-button vv-aqua'),
      box('div', 'Formulario de reserva', 'vv-form-panel', [
        copy('h3', 'Tu próxima clase', 'vv-subheading'),
        copy('p', 'Elegí la disciplina y la fecha que preferís. El equipo te confirma el horario y el lugar por correo.'),
        nativeSiteForm('vaiven-reserva', 'Reserva de clase', [
          { type: 'text', name: 'nombre', label: 'Nombre', required: true },
          { type: 'email', name: 'correo', label: 'Correo electrónico', required: true },
          { type: 'select', name: 'clase', label: 'Clase y horario', choices: courses, required: true },
          { type: 'date', name: 'fecha', label: 'Fecha preferida', fromToday: true, required: true },
        ], 'Solicitar lugar'),
      ], { id: 'reserva', tabindex: '-1' }),
    ]),
  ])]);
}

function footerActions() {
  const contact = nativeSiteForm('vaiven-contacto', 'Mensaje al estudio', [
    { type: 'text', name: 'nombre', label: 'Nombre', required: true },
    { type: 'email', name: 'correo', label: 'Correo electrónico', required: true },
    { type: 'textarea', name: 'mensaje', label: 'Mensaje', required: true },
  ], 'Enviar mensaje');
  return group('Acciones del estudio', 'vv-footer-actions', [
    anchor('Conocé al equipo', 'fundadoras', 'vv-tile vv-blue'),
    box('details', 'Escribinos', 'vv-contact', [
      copy('summary', 'Escribinos', 'vv-tile vv-black'),
      box('div', 'Formulario de contacto', 'vv-contact-panel', [
        copy('h3', 'Escribile al estudio', 'vv-subheading'), contact,
      ], { id: 'contacto', tabindex: '-1' }),
    ]),
    anchor('Reservá tu clase', 'reserva', 'vv-tile vv-magenta'),
  ]);
}

function home() {
  return page('home', 'Inicio', '/', 'Estudio de danza en Cordón. Conocé las clases de hip hop, jazz, contemporánea y contacto, y reservá tu lugar.', [
    section('Portada', 'vv-hero', [
      image(art.ensayo, 'vv-cover-image vv-hero-image', true),
      group('Invitación a bailar', 'vv-hero-content', [
        box('h1', 'Encontrá tu ritmo.', 'hero-title vv-display', [
          copy('span', 'Encontrá tu ', 'vv-line'), copy('span', 'ritmo.', 'vv-line'),
        ]),
        anchor('Reservá tu lugar', 'reserva', 'vv-button vv-aqua'),
      ]),
    ]),
    notices(),
    feature({ id: 'estudio', title: 'Visión', photo: art.vision, heading: 'Quiénes somos',
      description: 'Compartimos una sala de danza en Cordón. Acá se encuentran quienes llegan por primera vez y quienes ya pisan escenario. Cada persona trae su historia a la clase y encuentra una forma propia de moverse, aun cuando partimos de la misma consigna.',
      action: 'Conocé al equipo', target: 'fundadoras' }),
    feature({ id: 'clases', title: 'Clases', photo: art.clases, heading: 'Nuestras clases',
      description: 'Trabajá el pulso en hip hop, el fraseo en jazz, el movimiento de piso en contemporánea o la escucha en contacto. Hay grupos de iniciación y talleres para quienes quieren profundizar su práctica.',
      action: 'Reservá tu lugar', target: 'reserva' }),
    section('Las fundadoras', 'vv-founders', [
      group('Las fundadoras', 'vv-founder-story', [
        copy('h2', 'Las fundadoras', 'vv-founders-heading'),
        box('figure', 'En palabras de Inés', 'vv-quote', [
          copy('blockquote', '“Cada cuerpo encuentra su manera de bailar.”', 'vv-quote-text'),
          copy('figcaption', '— Inés Vidal'),
        ]),
      ]),
      group('Docentes del estudio', 'vv-profiles', [
        portrait('Inés Vidal', 'Cofundadora y docente de contemporánea', art.ines, 'vv-magenta'),
        portrait('Maia Costa', 'Cofundadora y coordinadora de clases', art.maia, 'vv-aqua'),
      ]),
    ], { id: 'fundadoras' }),
    booking(),
  ]);
}

const blue = '#2041ff';
const electric = '#2100ff';
const mint = '#d1fbf9';
const magenta = '#d900ff';
const narrow = fontStack('narrow');
const sans = fontStack('sans');
const splitColumns = 'repeat(2, minmax(0,1fr))';
const singleColumn = { 'grid-template-columns': 'minmax(0,1fr)' };
const button = {
  display: 'inline-flex', 'justify-content': 'center', 'align-items': 'center', width: 'fit-content', 'max-width': '100%',
  'min-height': '48px', padding: '10px 26px', border: '0', 'border-radius': '0', 'font-family': sans, 'font-size': '.94rem',
  'font-weight': '400', 'line-height': '1.1', 'letter-spacing': '-.035em', 'text-decoration': 'none', 'list-style': 'none', cursor: 'pointer',
};

const styles: ClassSheet = {
  'site-shell': rule({ background: '#fff', color: '#0a0a0a', 'font-family': narrow, 'font-size': 'clamp(1.1rem,1.45vw,1.35rem)', 'line-height': '1.19' }),
  'page-width': rule({ width: '100%', 'max-width': 'none', 'padding-inline': '0' }),
  'site-header': rule({ background: '#060606', color: '#fff', 'border-bottom': '1px solid #555' }),
  'header-inner': rule({ 'min-height': '74px', 'padding-block': '0', 'padding-inline': '0 clamp(22px,2.4vw,44px)', gap: '10px' },
    { 'min-height': '49px', 'padding-block': '0', 'padding-inline': '4px 28px' }),
  'brand-name': rule({ 'font-family': sans, 'font-size': 'clamp(1.85rem,2.45vw,2.65rem)', 'font-weight': '400', 'letter-spacing': '-.05em' }),
  'site-nav': rule({ 'align-self': 'stretch', 'align-items': 'stretch', gap: '0' }),
  'nav-link': rule({ display: 'flex', 'align-items': 'center', padding: '0 clamp(20px,2.4vw,43px)', 'font-weight': '400',
    'font-size': 'clamp(1.03rem,1.48vw,1.36rem)', 'letter-spacing': '-.035em', 'border-right': '1px solid #555' },
    { padding: '8px 11px', 'border-right': '0' }),
  'vv-hero': rule({ position: 'relative', isolation: 'isolate', overflow: 'hidden', background: '#181818', color: '#fff' }),
  'vv-cover-image': rule({ position: 'absolute', inset: '0', width: '100%', height: '100%', 'object-fit': 'cover' }),
  'vv-hero-image': rule({ 'object-position': 'center', 'z-index': '-1' }, { 'object-position': '61% center' }),
  'vv-hero-content': {
    ...rule({ display: 'flex', 'flex-direction': 'column', 'align-items': 'flex-start', 'justify-content': 'space-between',
      gap: '32px', 'min-height': 'clamp(510px,44.9vw,750px)', padding: 'clamp(29px,2.45vw,54px) clamp(28px,2.4vw,48px) clamp(44px,4.95vw,84px)',
      background: 'linear-gradient(90deg,rgba(0,0,0,.28),rgba(0,0,0,.17) 72%)' },
      { 'min-height': 'clamp(460px,min(157.3vw,80svh),650px)', 'justify-content': 'flex-end', gap: '26px', padding: '34px 30px 64px' }),
    tablet: { 'min-height': 'clamp(420px,58.1vw,570px)' },
  },
  'vv-display': {
    ...rule({ 'font-size': 'clamp(6rem,10.4vw,11.3rem)', 'font-weight': '600', 'line-height': '.89', 'letter-spacing': '-.043em', 'text-wrap': 'wrap' },
      { 'font-size': 'clamp(3.45rem,17.1vw,6.8rem)' }), tablet: { 'font-size': 'clamp(5.5rem,12.4vw,7.4rem)' },
  },
  'vv-line': rule({ display: 'block' }),
  'vv-button': rule(button),
  'vv-aqua': rule({ background: mint, color: '#080909' }),
  'vv-electric': rule({ background: electric, color: '#fff' }),
  'vv-magenta': rule({ background: magenta, color: '#070007' }),
  'vv-blue': rule({ background: blue, color: '#fff' }),
  'vv-black': rule({ background: '#050505', color: '#fff' }),
  'vv-notices': rule({ display: 'flex', 'align-items': 'center', 'min-height': '50px', width: '100%', background: blue, color: '#fff' }),
  'vv-notice-track': rule({ flex: '1 1 0', 'min-width': '0', display: 'flex', 'align-items': 'center', 'justify-content': 'space-between',
    gap: 'clamp(28px,3.1vw,60px)', margin: '0', padding: '0 clamp(26px,3.15vw,52px)', 'list-style': 'none', 'overflow-x': 'auto',
    'scroll-padding-inline': 'clamp(26px,3.15vw,52px)', 'scrollbar-width': 'none' }),
  'vv-notice': rule({ flex: '0 0 auto' }),
  'vv-notice-link': rule({ display: 'inline-flex', 'align-items': 'center', 'min-height': '48px', color: '#fff',
    'font-weight': '600', 'font-size': 'clamp(1rem,1.18vw,1.32rem)', 'text-decoration': 'none', 'white-space': 'nowrap' }),
  'vv-notice-control': rule({ 'min-height': '44px', flex: '0 0 76px', border: '0', 'border-left': '1px solid #acb7ff', 'border-radius': '0',
    padding: '4px 10px', background: blue, color: '#fff', 'font-family': narrow, 'font-size': '.94rem', cursor: 'pointer' }),
  'vv-feature': rule({ display: 'grid', 'grid-template-columns': splitColumns, 'border-bottom': '1px solid #5a5a5a' }, singleColumn),
  'vv-feature-art': rule({ position: 'relative', isolation: 'isolate', margin: '0', 'aspect-ratio': '1', 'min-width': '0', overflow: 'hidden', background: '#212121' }),
  'vv-photo-title': rule({ position: 'relative', margin: '0', padding: 'clamp(28px,2.5vw,48px) clamp(28px,2.4vw,48px)', color: '#fff' }),
  'vv-feature-copy': {
    ...rule({ 'min-width': '0', display: 'grid', 'align-content': 'center', padding: 'clamp(48px,8.6vw,170px)', background: '#fff' },
      { 'min-height': 'clamp(345px,100vw,470px)', padding: '38px clamp(36px,12vw,64px)' }), tablet: { padding: 'clamp(32px,6vw,56px)' },
  },
  'vv-copy-inner': rule({ display: 'grid', 'justify-items': 'start', gap: 'clamp(22px,2.5vw,45px)' }),
  'vv-subheading': rule({ 'font-weight': '600', 'font-size': 'clamp(1.4rem,1.76vw,1.9rem)', 'letter-spacing': '-.026em', 'line-height': '1.1' }),
  'vv-description': rule({ 'max-width': '45ch', 'letter-spacing': '-.025em', 'line-height': '1.2' }),
  'vv-founders': rule({ display: 'grid', 'grid-template-columns': splitColumns, 'border-bottom': '1px solid #535353' }, singleColumn),
  'vv-founder-story': rule({ display: 'flex', 'flex-direction': 'column', 'justify-content': 'space-around', 'align-items': 'start',
    padding: '30px clamp(28px,2.4vw,48px)', gap: '28px', background: '#fff' },
    { 'min-height': 'clamp(345px,105vw,445px)', padding: '28px 30px' }),
  'vv-founders-heading': rule({ 'font-size': 'clamp(2.1rem,3vw,3.45rem)', 'line-height': '1.05', 'font-weight': '600', 'letter-spacing': '-.04em' }),
  'vv-quote': rule({ display: 'grid', margin: '0', gap: 'clamp(24px,3.1vw,48px)' }),
  'vv-quote-text': rule({ margin: '0', 'max-width': '24ch', 'font-size': 'clamp(1.65rem,2.45vw,2.8rem)', 'line-height': '1.12', 'letter-spacing': '-.04em' }),
  'vv-profiles': rule({ 'min-width': '0' }),
  'vv-profile': rule({ margin: '0' }),
  'vv-profile-photo': {
    ...rule({ display: 'block', width: '100%', 'aspect-ratio': '2.08', 'object-fit': 'cover' }, { 'aspect-ratio': '1.7' }),
    tablet: { 'aspect-ratio': '1.8' },
  },
  'vv-profile-caption': rule({ 'min-height': 'clamp(88px,7.2vw,112px)', padding: '14px 20px', display: 'grid', gap: '4px', 'align-content': 'center',
    'font-family': sans, 'font-size': 'clamp(1rem,1.35vw,1.22rem)' }),
  'vv-profile-name': rule({ 'font-size': 'clamp(1.4rem,1.9vw,2rem)', 'font-weight': '700', 'line-height': '1.05', 'letter-spacing': '-.02em' }),
  'vv-booking': {
    ...rule({ display: 'grid', 'align-content': 'center', 'min-height': 'clamp(440px,39vw,640px)', background: blue, color: '#fff',
      padding: 'clamp(74px,8vw,145px) 0' }, { 'min-height': 'clamp(440px,149vw,600px)', padding: '70px 0' }),
    tablet: { 'min-height': '460px' },
  },
  'vv-booking-inner': {
    ...rule({ width: 'min(75%,1160px)', 'margin-inline': 'auto', display: 'grid', 'justify-items': 'start', gap: '28px' },
      { width: 'calc(100% - 88px)' }), tablet: { width: '85%' },
  },
  'vv-callout-heading': rule({ 'font-size': 'clamp(2.1rem,3.07vw,3.65rem)', 'line-height': '1.08', 'font-weight': '600', 'letter-spacing': '-.025em' }),
  'vv-booking-details': rule({ width: 'min(100%,560px)' }),
  'vv-form-panel': rule({ margin: '16px 0 0', display: 'grid', gap: '14px', padding: 'clamp(17px,2.15vw,32px)', background: mint, color: '#080909' }),
  'contact-form': rule({ 'text-align': 'left', width: '100%', gap: '12px' }),
  'form-input': rule({ 'font-family': narrow, 'min-height': '44px', 'font-size': '1.05rem', color: '#090909', background: '#fff', border: '1px solid #626c70', 'border-radius': '0' }),
  'site-cta': rule({ ...button, background: electric, color: '#fff' }),
  'site-footer': rule({ padding: '0', background: mint, color: '#080909', 'border-top': '0' }),
  'footer-inner': {
    ...rule({ 'grid-template-columns': 'minmax(0,1fr) minmax(0,2fr)', gap: '32px', 'min-height': 'clamp(460px,40vw,620px)',
      padding: 'clamp(26px,2.4vw,48px)' }, { 'grid-template-columns': 'minmax(0,1fr)', gap: '40px', 'min-height': '600px', 'align-content': 'start', padding: '32px 30px' }),
    tablet: { 'min-height': '490px' },
  },
  'footer-brand': rule({ 'max-width': '6ch', 'font-family': narrow, 'font-weight': '600', 'font-size': 'clamp(5.5rem,9.9vw,10.8rem)', 'line-height': '.9', 'letter-spacing': '-.065em' },
    { 'max-width': '100%', 'font-size': 'clamp(3rem,13.5vw,5rem)' }),
  'footer-groups': rule({ 'grid-template-columns': splitColumns, gap: '32px' }, { 'grid-template-columns': '1fr', gap: '35px' }),
  'footer-title': rule({ 'font-family': narrow, 'font-size': '1.05rem', 'font-weight': '600' }),
  'footer-list': rule({ gap: '12px', 'font-size': '1.06rem' }),
  'vv-footer-actions': rule({ display: 'grid', 'grid-template-columns': 'repeat(3,minmax(0,1fr))' }, singleColumn),
  'vv-tile': rule({ display: 'block', 'list-style': 'none', 'min-height': 'clamp(170px,14.6vw,235px)',
    padding: 'clamp(24px,2.4vw,44px)', 'text-decoration': 'none', 'font-family': sans, 'font-size': 'clamp(1.25rem,1.85vw,2rem)', 'font-weight': '700', cursor: 'pointer' },
    { 'min-height': '186px', padding: '26px 30px' }),
  'vv-contact': rule({ 'min-width': '0', background: '#050505', color: '#fff' }),
  'vv-contact-panel': rule({ display: 'grid', gap: '16px', padding: '0 clamp(19px,2.4vw,44px) 34px' }),
};

export const vaiven: SiteTemplate = {
  id: 'vaiven', name: 'Vaivén Estudio', category: 'Estudio de danza',
  description: 'Landing de danza con novedades, disciplinas, fundadoras y formularios de reserva y contacto.',
  cover: art.ensayo, photos: Object.values(art),
  build(name) {
    return assembleTemplate(name, {
      paper: '#fff', ink: '#090909', muted: '#292929', line: '#555', accent: electric, onAccent: '#fff',
      display: 'narrow', navbarBrandPosition: 'end',
    }, styles, [home()], [['#clases', 'Clases'], ['#estudio', 'El estudio'], ['#visitanos', 'Cordón, Montevideo']], {
      id: 'visitanos', description: '', tagline: 'Estudio de danza en Montevideo',
      groups: [
        { title: 'Contacto', links: [['#contacto', 'Escribile al estudio'], ['#fundadoras', 'Conocé a las docentes'], ['#reserva', 'Reservas de clase']] },
        { title: 'Dónde estamos', lines: ['Cordón, Montevideo', 'Clases presenciales con reserva', 'Lunes a sábado'] },
      ],
      closing: footerActions(),
    });
  },
};
