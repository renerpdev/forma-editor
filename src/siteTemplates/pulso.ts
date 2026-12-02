import { element, type ElementNode } from '../model';
import { nativeSiteForm } from '../siteFormFields';
import { group, photography } from './landing';
import { assembleTemplate, box, copy, image, link, page, rule, section, type ClassSheet, type SiteTemplate } from './structure';
import type { Photo } from './media';
import { fontStack } from './typefaces';

const art = photography('pulso', {
  saltos: 'Dos atletas saltan a cajones de madera en una sala iluminada por ventanales',
  soga: 'Una atleta con la soga de entrenamiento al hombro junto a una pared de ladrillo',
  comunidad: 'Una atleta y sus compañeros practican con barra en una clase de fuerza',
  equipo: 'Dos compañeros descansan junto a una barra y chocan los puños al terminar la sesión',
  barra: 'Un atleta toma la barra para un peso muerto sobre el suelo de goma',
  press: 'Una atleta de espaldas entrena el press de hombros frente al rack',
  simbolo: 'Símbolo del club formado por tres discos de distinto tamaño',
});

const sessions = [
  {
    id: 'fuerza', name: 'Fuerza',
    hours: ['Lunes a viernes a las 06:00', 'Fines de semana y feriados a las 08:00'],
    description: 'Construí una base sólida con sentadillas, empujes y levantamientos. Cada bloque tiene una progresión y un peso para tu nivel.',
  },
  {
    id: 'resistencia', name: 'Resistencia',
    hours: ['Lunes a viernes a las 08:00', 'Fines de semana y feriados a las 10:00'],
    description: 'Combiná remo, carrera y trabajo por estaciones. Alternamos esfuerzos cortos con rondas largas para que encuentres tu ritmo.',
  },
  {
    id: 'grupo', name: 'Clases en grupo',
    hours: ['Todos los días, al comienzo de cada hora'],
    description: 'Un entrenamiento distinto cada día. El grupo comparte el desafío y cada persona lo adapta con la ayuda de quien guía la clase.',
    preferences: ['Por la mañana', 'Por la tarde'],
  },
];

interface Session {
  id: string;
  name: string;
  preferences?: readonly string[];
}
const personal: Session = { id: 'personal', name: 'Entrenamiento personal', preferences: ['Por la mañana', 'Por la tarde'] };

function bookingAction(session: Session, wide = false) {
  const form = nativeSiteForm('pulso-' + session.id, 'Reserva · ' + session.name, [
    { type: 'text', name: 'nombre', label: 'Nombre', required: true },
    { type: 'email', name: 'correo', label: 'Correo electrónico', required: true },
    { type: 'date', name: 'fecha', label: 'Fecha preferida', required: true, fromToday: true },
    ...(session.preferences ? [{
      type: 'select' as const, name: 'turno', label: 'Turno preferido', choices: session.preferences, required: true,
    }] : []),
  ], 'Enviar solicitud');
  return box('details', 'Solicitud de ' + session.name, wide ? 'pulso-booking pulso-booking-wide' : 'pulso-booking', [
    element('summary', 'Reservar ' + session.name, {
      text: 'Reservar mi lugar', classes: ['pulso-booking-toggle', ...(wide ? ['pulso-violet-button', 'pulso-wide-toggle'] : ['pulso-light-button'])],
      attrs: { 'aria-label': 'Reservar mi lugar · ' + session.name },
    }),
    group('Datos de la reserva', 'pulso-form-panel', [
      copy('h3', session.name, 'pulso-form-title'),
      copy('p', 'Te confirmamos el horario y el cupo por correo.', 'pulso-form-note'), form,
    ]),
  ], { name: 'pulso-reserva' });
}

function titleBand(first: string, accent = '', level: 'h1' | 'h2' = 'h1') {
  const name = first + (accent ? ' ' + accent : '');
  return section(name, level === 'h1' ? 'pulso-title-band' : 'pulso-title-band pulso-secondary-band', [
    box(level, name, level === 'h1' ? 'hero-title pulso-display' : 'pulso-display', [
      copy('span', first + (accent ? ' ' : '')), ...(accent ? [copy('span', accent, 'pulso-accent-type')] : []),
    ]),
  ]);
}

function photoPanel(asset: Photo, classes = '', eager = false) {
  return box('figure', asset.alt, 'pulso-photo-panel ' + classes, [image(asset, 'pulso-photo', eager)]);
}

function textPanel(heading: string, content: ElementNode[], classes = '') {
  return box('article', heading, 'pulso-text-panel ' + classes, [
    copy('h2', heading, 'pulso-heading'), group('Contenido', 'pulso-panel-body', content),
  ]);
}

function joinBlock(onViolet: boolean) {
  return section('Primera clase', 'pulso-callout ' + (onViolet ? 'pulso-violet' : 'pulso-light'), [
    copy('p', 'Tu primera clase', 'pulso-kicker'),
    copy('h2', 'Vení a entrenar con nosotros.', 'pulso-callout-title'),
    link('Reservar mi lugar', 'booking', 'pulso-link-button ' + (onViolet ? 'pulso-light-button' : 'pulso-violet-button')),
  ]);
}

function homePage() {
  const principles = [
    ['Técnica primero', 'Un entrenador sigue tus movimientos y te ayuda a corregir cada repetición.'],
    ['Un plan con rumbo', 'Los bloques de trabajo tienen objetivos que podés registrar y revisar.'],
    ['Gente que acompaña', 'Entrenamos en grupo. Cada quien llega con su ritmo y siempre hay alguien cerca.'],
  ];
  return page('home', 'Inicio', '/', 'Fuerza, resistencia y entrenamiento en grupo en un club de Montevideo.', [
    titleBand('Entrená fuerte.', 'Viví mejor.'),
    section('Entrenar en Pulso', 'pulso-grid pulso-wide-left', [
      photoPanel(art.saltos, '', true),
      textPanel('Para quienes dan todo.', [
        copy('p', 'Una barra, un plan y un equipo pendiente de vos. Acá se entrena para levantar más, moverse mejor y volver con ganas.'),
        link('Conocé el club', 'club', 'pulso-text-link'),
      ]),
    ]),
    section('La sala y el equipo', 'pulso-grid pulso-thirds', [
      textPanel('Guía experta', [copy('p', 'Te acompañamos desde el primer día. Adaptamos las cargas, cuidamos la técnica y celebramos cada avance con vos.')]),
      textPanel('Sala abierta', [copy('p', 'Racks, barras, remos y espacio para moverse. Entre clases, la sala queda abierta para que sigas tu propio programa.')]),
      photoPanel(art.soga, 'pulso-portrait pulso-mobile-first'),
    ]),
    titleBand('Un mismo', 'equipo.', 'h2'),
    section('La comunidad', 'pulso-grid pulso-community-row', [
      group('Qué vas a encontrar', 'pulso-principles', [
        copy('h2', 'Descubrí tu potencia.', 'pulso-heading pulso-principle-title'),
        ...principles.map(([label, description]) => group(label, 'pulso-principle', [
          copy('h3', label, 'pulso-small-heading'), copy('p', description),
        ])),
        link('Ver las clases', 'booking', 'pulso-text-link pulso-class-link'),
      ]),
      photoPanel(art.comunidad, 'pulso-mobile-first'),
    ]),
    joinBlock(true),
  ]);
}

function clubPage() {
  return page('club', 'El club', '/el-club/', 'Conocé la sala, los principios y el equipo de Pulso Club.', [
    titleBand('El club'),
    section('Nuestra visión', 'pulso-grid pulso-wide-left pulso-club-row', [
      textPanel('Ganamos fuerza cuando entrenamos juntos.', [
        copy('h3', 'Nuestra visión', 'pulso-small-heading'),
        copy('p', 'Queríamos un lugar donde aprender los movimientos básicos, preguntar sin apuro y compartir el esfuerzo. Así nació el club. Seguimos trabajando con esa misma idea en cada clase.'),
      ], 'pulso-violet pulso-vision'),
      photoPanel(art.equipo, 'pulso-mobile-first', true),
    ]),
    section('Sala abierta', 'pulso-grid pulso-wide-left pulso-club-row', [
      photoPanel(art.barra),
      textPanel('Sala abierta', [copy('p', 'Reservamos horas de sala libre para practicar lo que trabajaste en clase. Tenés espacio, material y un entrenador de referencia para consultar el siguiente paso.')]),
    ]),
    section('Nuestra sala', 'pulso-manifesto', [
      image(art.press, 'pulso-photo pulso-press'),
      copy('h2', 'Un espacio para volver a conectar con tu fuerza.', 'pulso-heading pulso-manifesto-text'),
    ]),
    joinBlock(false),
  ]);
}

function bookingPage() {
  return page('booking', 'Reservas', '/reservas/', 'Elegí una clase de fuerza, resistencia, entrenamiento en grupo o una sesión personal y solicitá tu lugar.', [
    titleBand('Reservá', 'tu clase.'),
    section('Clases y horarios', 'pulso-grid pulso-thirds pulso-sessions', sessions.map(session =>
      box('article', session.name, 'pulso-session', [
        copy('h2', session.name, 'pulso-heading'),
        box('ul', 'Horarios de ' + session.name, 'pulso-times', session.hours.map(hour => copy('li', hour, 'pulso-time'))),
        copy('p', session.description, 'pulso-session-description'),
        bookingAction(session, true),
      ], { 'aria-label': session.name }))),
    section(personal.name, 'pulso-callout pulso-violet pulso-personal', [
      copy('h2', personal.name, 'pulso-callout-title'),
      copy('p', 'Un plan hecho para tus objetivos y una sesión individual con un entrenador que te acompaña de principio a fin.', 'pulso-personal-copy'),
      bookingAction(personal),
    ]),
  ]);
}

const ink = '#0a0a0b';
const lavender = '#e9ecff';
const violet = '#808cfd';
const hairline = '1px solid ' + ink;
const mono = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const heavy = fontStack('condensed');
const sans = fontStack('sans');
const actionStyle = {
  display: 'inline-flex', 'justify-content': 'center', 'align-items': 'center', 'min-height': '42px', padding: '10px 18px',
  'font-family': mono, 'font-size': '.91rem', 'font-weight': '400', 'line-height': '1.2', 'text-transform': 'uppercase',
  color: ink, 'text-decoration': 'none', 'border-radius': '7px', border: '0', cursor: 'pointer',
};
const wideLeft = 'minmax(0, 2fr) minmax(0, 1fr)';
const equalHalves = 'repeat(2, minmax(0, 1fr))';
const oneColumn = { 'grid-template-columns': 'minmax(0, 1fr)' };

const styles: ClassSheet = {
  'site-shell': rule({ background: lavender, color: ink, 'font-size': 'clamp(1rem, 1.37vw, 1.2rem)', 'line-height': '1.35' }),
  'page-width': rule({ 'max-width': 'none', 'padding-inline': 'clamp(18px, 1.65vw, 34px)' }),
  'site-header': rule({ background: lavender, color: ink, 'border-bottom': hairline }),
  'header-inner': rule({ 'min-height': '80px', 'padding-block': '12px' }, { 'min-height': '64px', 'padding-block': '8px' }),
  'brand-name': rule({ display: 'inline-flex', 'align-items': 'center', gap: '6px', 'font-family': sans, 'font-weight': '700', 'font-size': '1.35rem', 'letter-spacing': '-.07em' }),
  'header-brand-mark': rule({ width: '43px', height: 'auto', 'flex-shrink': '0' }),
  'site-nav': rule({ gap: 'clamp(24px, 4.5vw, 76px)' }),
  'nav-link': rule({ 'font-family': mono, 'font-weight': '400', 'font-size': '.91rem', 'text-transform': 'uppercase' }),
  'pulso-nav-reserve': rule({ ...actionStyle, background: violet }),
  'pulso-title-band': rule({ padding: 'clamp(20px, 2.55vw, 42px) clamp(18px, 1.65vw, 34px)', background: '#fff', 'border-bottom': hairline },
    { padding: '18px 18px 20px' }),
  'pulso-display': rule({ 'font-family': heavy, 'font-size': 'clamp(2.2rem, calc(8.3vw - 5px), 9.55rem)', 'font-weight': '900', 'line-height': '.97',
    'letter-spacing': '-.023em', 'text-transform': 'uppercase', 'text-wrap': 'wrap', 'overflow-wrap': 'normal' },
    { 'font-size': 'clamp(2.1rem, 8.5vw, 3.9rem)', 'line-height': '1' }),
  'pulso-secondary-band': rule({ 'padding-block': 'clamp(15px,1.65vw,30px)' }),
  'pulso-accent-type': rule({ color: '#7985f5' }),
  'pulso-grid': rule({ display: 'grid', gap: '1px', background: ink, 'border-bottom': hairline, 'min-height': 'clamp(300px, 37.5vw, 620px)' },
    { 'min-height': '0' }),
  'pulso-wide-left': rule({ 'grid-template-columns': wideLeft }, oneColumn),
  'pulso-thirds': rule({ 'grid-template-columns': 'repeat(3,minmax(0,1fr))' }, oneColumn),
  'pulso-club-row': { tablet: { 'grid-template-columns': equalHalves, 'min-height': 'clamp(330px,47vw,440px)' }, landscape: { ...oneColumn, 'min-height': '0' } },
  'pulso-photo-panel': rule({ position: 'relative', margin: '0', overflow: 'hidden', 'min-width': '0', background: '#222729' },
    { 'aspect-ratio': '1.7' }),
  'pulso-photo': rule({ position: 'absolute', inset: '0', width: '100%', height: '100%', 'object-fit': 'cover' }),
  'pulso-portrait': rule({ 'min-height': '0' }, { 'aspect-ratio': '0.8' }),
  'pulso-vision': { landscape: { 'min-height': 'clamp(310px,90vw,380px)' } },
  'pulso-mobile-first': { landscape: { order: '-1' } },
  'pulso-text-panel': rule({ background: lavender, display: 'flex', 'flex-direction': 'column', 'justify-content': 'space-between',
    'align-items': 'flex-start', gap: '26px', padding: 'clamp(18px, 2vw, 32px)', 'min-width': '0' },
    { gap: '16px', padding: '22px 18px 26px' }),
  'pulso-heading': rule({ 'font-family': heavy, 'font-size': 'clamp(1.55rem, 3.35vw, 3.4rem)', 'font-weight': '800',
    'letter-spacing': '-.02em', 'line-height': '.99', 'text-transform': 'uppercase', 'overflow-wrap': 'normal' }),
  'pulso-panel-body': rule({ display: 'grid', gap: '12px', 'justify-items': 'start', 'max-width': '76ch' }),
  'pulso-text-link': rule({ ...actionStyle, padding: '10px 14px', 'border-radius': '0' }),
  'pulso-community-row': {
    ...rule({ 'grid-template-columns': 'minmax(0, 1fr) minmax(0, 2fr)', 'min-height': 'clamp(460px, 47vw, 720px)' },
      { ...oneColumn, 'min-height': '0' }),
    tablet: { 'grid-template-columns': equalHalves },
  },
  'pulso-principles': rule({ display: 'flex', 'flex-direction': 'column', background: lavender, 'min-width': '0' }),
  'pulso-principle-title': rule({ padding: 'clamp(24px, 3.5vw, 48px) clamp(18px,1.65vw,34px)' }),
  'pulso-principle': rule({ display: 'grid', gap: '6px', 'align-content': 'center', flex: '1', 'border-top': hairline, padding: '16px clamp(18px,1.65vw,34px)' }),
  'pulso-small-heading': rule({ 'font-family': heavy, 'font-weight': '800', 'font-size': 'clamp(1rem,1.5vw,1.35rem)', 'line-height': '1.1', 'letter-spacing': '-.018em', 'text-transform': 'uppercase' }),
  'pulso-class-link': rule({ 'justify-content': 'flex-start', 'border-top': hairline, padding: '20px clamp(18px,2.6vw,44px)', 'min-height': 'clamp(60px,8.6vw,115px)' }),
  'pulso-manifesto': { ...rule({ position: 'relative', isolation: 'isolate', display: 'flex', 'align-items': 'flex-end', overflow: 'hidden',
    background: '#131719', 'min-height': 'clamp(300px,37.5vw,650px)', padding: 'clamp(18px,1.65vw,34px)', 'border-bottom': hairline },
    { 'min-height': 'clamp(350px,110vw,510px)' }), tablet: { 'min-height': 'min(47vw,460px)' } },
  'pulso-press': rule({ 'z-index': '-1', 'object-position': '56% center' }),
  'pulso-manifesto-text': rule({ color: '#fff', 'max-width': '24ch', 'text-shadow': '0 1px 9px #101214' }),
  'pulso-callout': { ...rule({ display: 'grid', 'justify-items': 'center', 'align-content': 'center', gap: '17px',
    'text-align': 'center', padding: 'clamp(52px,7vw,100px) 18px', 'min-height': 'clamp(400px,37.5vw,590px)', 'border-bottom': hairline },
    { 'min-height': '400px' }), tablet: { 'min-height': 'clamp(410px,57vw,480px)' } },
  'pulso-personal': { landscape: { 'min-height': 'clamp(420px,137vw,540px)' } },
  'pulso-violet': rule({ background: violet }),
  'pulso-light': rule({ background: lavender }),
  'pulso-kicker': rule({ 'font-size': '1rem', 'text-transform': 'uppercase' }),
  'pulso-callout-title': rule({ 'font-family': heavy, 'font-size': 'clamp(2rem,3.9vw,4.25rem)', 'font-weight': '800',
    'text-transform': 'uppercase', 'letter-spacing': '-.025em', 'line-height': '1.05' },
    { 'font-size': 'clamp(2.45rem,10vw,3.5rem)', 'max-width': '17ch' }),
  'pulso-link-button': rule(actionStyle),
  'pulso-session': rule({ display: 'grid', 'grid-template-rows': 'minmax(64px,1fr) auto minmax(92px,1.2fr) auto', gap: '22px',
    padding: 'clamp(18px,2.35vw,38px)', background: lavender, 'min-width': '0' }, { 'min-height': 'clamp(375px,113vw,450px)' }),
  'pulso-sessions': rule({ 'align-items': 'stretch' }),
  'pulso-times': rule({ display: 'grid', gap: '12px', padding: '0', margin: '0', 'list-style': 'none' }),
  'pulso-time': rule({ 'border-bottom': hairline, 'padding-bottom': '9px' }),
  'pulso-session-description': rule({ 'max-width': '46ch' }),
  'pulso-booking': rule({ width: 'min(100%,460px)', 'text-align': 'left' }),
  'pulso-booking-wide': rule({ width: '100%' }),
  'pulso-booking-toggle': rule({ ...actionStyle, display: 'flex', width: 'fit-content', 'margin-inline': 'auto', 'list-style': 'none' }),
  'pulso-wide-toggle': rule({ width: '100%' }),
  'pulso-violet-button': rule({ background: violet }),
  'pulso-light-button': rule({ background: lavender }),
  'pulso-form-panel': rule({ background: '#fff', border: hairline, padding: '18px', 'margin-top': '12px',
    width: 'min(100%,460px)', display: 'grid', gap: '10px' }),
  'pulso-form-title': rule({ 'font-family': heavy, 'font-weight': '800', 'font-size': '1.18rem', 'text-transform': 'uppercase' }),
  'pulso-form-note': rule({ 'font-size': '.92rem' }),
  'contact-form': rule({ gap: '12px', 'text-align': 'left' }),
  'form-input': rule({ background: '#fff', color: ink, 'min-height': '42px' }),
  'site-cta': rule({ ...actionStyle, background: violet }),
  'pulso-personal-copy': rule({ 'max-width': '72ch' }),
  'site-footer': rule({ 'border-top': '0', padding: 'clamp(25px,2.1vw,38px) 0 14px' }),
  'footer-inner': { ...rule({ 'grid-template-columns': 'minmax(0,1fr)', gap: 'clamp(100px,11.4vw,160px)' }, { gap: '90px' }), tablet: { gap: '135px' } },
  'footer-identity': rule({ display: 'block' }),
  'footer-brand': rule({ display: 'flex', 'align-items': 'flex-start', 'justify-content': 'space-between', width: '100%',
    'font-family': sans, 'font-weight': '700', 'font-size': 'clamp(2.8rem,4.2vw,5.2rem)', 'letter-spacing': '-.075em' },
    { 'flex-direction': 'column', gap: '16px', 'font-size': 'clamp(2.8rem,13.8vw,4rem)' }),
  'footer-brand-mark': { ...rule({ width: 'clamp(148px,18vw,250px)', height: 'auto' }, { width: 'clamp(136px,40vw,175px)' }), tablet: { width: 'min(29vw,230px)' } },
  'footer-groups': rule({ 'grid-template-columns': '1fr 1fr max-content', gap: '26px' }, { 'grid-template-columns': '1fr', gap: '44px' }),
  'footer-title': rule({ 'font-family': heavy, 'font-weight': '800', 'font-size': 'clamp(1.1rem,1.55vw,1.35rem)', 'text-transform': 'uppercase', 'letter-spacing': '-.015em' }),
  'footer-list': rule({ gap: '4px', 'font-size': '.91rem', 'font-weight': '600' }),
  'footer-base': rule({ 'margin-top': '22px', 'padding-top': '12px', 'font-size': '.76rem' }),
};

export const pulso: SiteTemplate = {
  id: 'pulso', name: 'Pulso Club', category: 'Entrenamiento funcional',
  description: 'Gimnasio de fuerza con tres páginas, horarios de clases y formularios para solicitar una reserva.',
  cover: art.saltos, photos: Object.values(art),
  build(name) {
    return assembleTemplate(name, {
      paper: lavender, ink, muted: ink, line: ink, accent: violet, onAccent: ink, display: 'condensed', brandMark: art.simbolo,
    }, styles, [homePage(), clubPage(), bookingPage()], [
      ['home', 'Inicio'], ['club', 'El club'], ['booking', 'Reservar mi lugar', 'pulso-nav-reserve'],
    ], {
      description: '', tagline: 'Club de fuerza y movimiento',
      groups: [
        { title: 'Contacto', lines: ['Cordón, Montevideo'], links: [['booking', 'Consultar por una clase']] },
        { title: 'Horarios', lines: ['Lunes a viernes · 06:00–22:00', 'Sábados · 08:00–16:00', 'Domingos y feriados · 08:00–13:00'] },
        { title: 'El club', links: [['home', 'Inicio'], ['club', 'Quiénes somos'], ['booking', 'Clases y reservas']] },
      ],
    });
  },
};
