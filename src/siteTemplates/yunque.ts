import { nativeSiteForm } from '../siteFormFields';
import { nativeSiteSlider, withCardHover } from '../siteInteractiveComponents';
import { photos } from './media';
import { anchor, assembleTemplate, box, copy, image, page, rule, section, wrap, type SiteTemplate } from './structure';

const ink = '#101b1b';
const teal = '#008078';
const mint = '#30c9b5';
const offWhite = '#f8f7f2';
const plans = [
  { name: 'Base', price: '$ 2.400', frequency: '2 clases por semana', detail: 'Para arrancar o complementar otro deporte.' },
  { name: 'Ritmo', price: '$ 3.100', frequency: '3 clases por semana', detail: 'Para darle continuidad a la técnica y la fuerza.' },
  { name: 'Libre', price: '$ 3.800', frequency: 'Hasta 5 clases por semana', detail: 'Para combinar fuerza, motor y práctica libre.' },
];
const weeklySchedule = [
  ['Lunes, miércoles y viernes', '07:00 · 13:00 · 19:00', 'Fuerza'],
  ['Martes y jueves', '08:00 · 18:00 · 20:00', 'Motor y movilidad'],
  ['Sábado', '09:00 · 10:30', 'Técnica de barra'],
];

export const yunque: SiteTemplate = {
  id: 'yunque', name: 'Yunque', category: 'Entrenamiento',
  description: 'Club de fuerza de barrio con planes, horarios y reserva de la primera clase.',
  cover: photos.yunqueBar, photos: [photos.yunqueBar, photos.yunqueSquat, photos.yunqueRoom],
  build(name) {
    const home = page('home', 'Inicio', '/', 'Club de fuerza y entrenamiento funcional en Cordón, Montevideo. Conocé los planes y reservá una clase de prueba.', [
      section('Portada', 'yq-hero', [
        image(photos.yunqueBar, 'yq-backdrop yq-bar', true),
        wrap([box('div', 'Presentación', 'yq-hero-copy', [
          copy('p', 'Club de fuerza · Cordón, Montevideo', 'yq-hero-locality'),
          box('h1', 'Fuerza de barrio.', 'hero-title yq-title', [
            copy('span', 'Fuerza '), copy('span', 'de barrio.', 'yq-title-band'),
          ]),
          anchor('Probar una clase', 'reserva', 'yq-hero-cta'),
        ])]),
      ]),
      section('El club', 'yq-manifesto', [wrap([
        box('div', 'Cupos por clase', 'yq-stamp', [copy('span', '8', 'yq-stamp-size'), copy('span', 'por clase')]),
        copy('h2', 'Grupos chicos. Barras cargadas.', 'section-title yq-manifesto-title'),
        copy('p', 'Entrenamos en un antiguo taller de Cordón. Una barra para cada nivel y ocho lugares por turno para que el entrenador pueda seguir cada repetición.', 'yq-manifesto-body'),
      ], 'yq-centered')], { id: 'club' }),
      section('Primera clase', 'yq-trial', [
        image(photos.yunqueSquat, 'yq-backdrop yq-squat'),
        wrap([box('div', 'Invitación', 'yq-trial-copy', [
          copy('p', 'Tu primer entrenamiento', 'yq-eyebrow'),
          copy('h2', 'La primera clase va por casa.', 'section-title'),
          copy('p', 'Vení con ropa cómoda y agua. Te mostramos el box, probamos los movimientos básicos y elegimos las cargas para vos.', 'yq-trial-body'),
          anchor('Reservar mi lugar', 'reserva', 'site-cta'),
        ])]),
      ]),
      section('El método', 'yq-method section-space', [wrap([
        nativeSiteSlider(([
          [photos.yunqueRoom, 'La sala antes del primer turno.'],
          [photos.yunqueBar, 'Práctica de agarre con magnesio.'],
          [photos.yunqueSquat, 'Técnica de sentadilla con barra.'],
        ] as const).map(([picture, caption]) => box('figure', caption, 'yq-figure', [
          image(picture, 'yq-room'), copy('figcaption', caption, 'yq-caption'),
        ])), { name: 'Dentro del box', previous: 'Foto anterior', next: 'Foto siguiente' }),
        box('div', 'Cómo entrenamos', 'content-stack', [
          copy('p', 'El método', 'yq-label'),
          copy('h2', 'Una hora en el box.', 'section-title'),
          copy('p', 'Dejá el bolso junto al rack. Cada turno tiene tres momentos y una persona que te guía de principio a fin.', 'body-text'),
          box('ol', 'Momentos de la clase', 'yq-method-list', [
            ['10 min', 'Movilidad y entrada en calor'], ['30 min', 'Técnica y bloque de fuerza'], ['20 min', 'Acondicionamiento y vuelta a la calma'],
          ].map(([duration, activity]) => box('li', activity, 'yq-method-step', [copy('span', duration, 'yq-time'), copy('span', activity)]))),
        ]),
      ], 'yq-method-grid')], { id: 'metodo' }),
      section('Planes del club', 'yq-plans section-space', [
        image(photos.yunqueRoom, 'yq-backdrop yq-plans-photo'),
        wrap([
          copy('h2', 'Elegí tu ritmo.', 'section-title'),
          copy('p', 'Planes mensuales en pesos uruguayos. Todos incluyen seguimiento y acceso a los turnos de técnica.', 'yq-plan-intro'),
          box('div', 'Abonos mensuales', 'yq-plan-grid', plans.map(plan =>
            withCardHover(box('article', plan.name, 'yq-plan-card', [
              copy('h3', plan.name, 'yq-plan-name'),
              copy('p', plan.price, 'yq-price'),
              copy('p', plan.frequency, 'yq-frequency'),
              box('details', 'Detalles del plan ' + plan.name, 'yq-plan-detail', [
                copy('summary', 'Ver detalles', 'yq-plan-summary'), copy('p', plan.detail),
              ]),
            ])))),
          anchor('Ver horarios de clase', 'horarios', 'yq-outline-link'),
        ], 'yq-centered'),
      ], { id: 'planes' }),
      section('Horarios', 'section-space', [wrap([
        box('div', 'Encabezado de horarios', 'yq-session-head', [
          copy('h2', 'Los turnos de la semana.', 'section-title'),
          copy('p', 'Cada clase dura 60 minutos.', 'body-text'),
        ]),
        box('ul', 'Horarios semanales', 'yq-session-list', weeklySchedule.map(([days, time, activity]) =>
          box('li', days, 'yq-session', [copy('h3', days, 'yq-days'), copy('p', time, 'yq-session-time'), copy('p', activity, 'yq-session-kind')]))),
      ])], { id: 'horarios' }),
      section('Reserva de la primera clase', 'yq-book section-space', [wrap([
        box('div', 'Reserva', 'content-stack', [
          copy('p', 'Clase de prueba', 'yq-eyebrow'),
          copy('h2', 'Nos vemos en el rack.', 'section-title'),
          copy('p', 'Elegí un turno del horario y dejá tu correo. El equipo te escribe para confirmar tu lugar.', 'yq-trial-body'),
        ]),
        nativeSiteForm('yunque-prueba', 'Clase de prueba', [
          { type: 'text', name: 'nombre', label: 'Nombre', required: true },
          { type: 'email', name: 'correo', label: 'Correo electrónico', required: true },
          { type: 'text', name: 'turno', label: 'Día y hora que preferís', required: true },
        ], 'Solicitar mi clase'),
      ], 'two-columns')], { id: 'reserva' }),
    ]);
    return assembleTemplate(name, { paper: '#fff', ink, muted: '#455452', line: '#c3d1cd', accent: teal, onAccent: '#fff', display: 'black' }, {
      'site-header': rule({ background: '#fff', 'border-bottom': '1px solid #dbe2df' }),
      'header-inner': rule({ 'padding-block': '16px' }, { 'padding-block': '9px' }),
      'brand-name': rule({ 'text-transform': 'uppercase', color: ink, 'font-size': 'clamp(1.35rem, 2.7vw, 2.5rem)', 'border-left': '8px solid ' + teal, 'padding-left': '9px', 'line-height': '1' }),
      'site-nav': rule({ 'font-size': '.9rem' }),
      'nav-link': rule({ 'text-decoration': 'none', 'font-weight': '700' }),
      'yq-nav-reserve': rule({ 'border-bottom': '2px solid ' + teal }),
      'site-cta': rule({ 'border-radius': '0', 'min-height': '46px', 'font-size': '.96rem' }),
      'section-title': rule({ 'font-size': 'clamp(2.05rem, 4.1vw, 4.2rem)', 'line-height': '1.04' }),
      'yq-hero': rule({ position: 'relative', isolation: 'isolate', display: 'grid', 'align-items': 'center', 'min-height': 'clamp(440px, 48vw, 700px)', background: ink, color: '#fff', 'padding-block': '65px 105px' },
        { 'min-height': 'clamp(420px, 118vw, 540px)', 'align-items': 'end', 'padding-block': '85px 75px' }),
      'yq-backdrop': rule({ display: 'block', position: 'absolute', inset: '0', width: '100%', height: '100%', 'object-fit': 'cover', 'z-index': '-1' }),
      'yq-bar': rule({ 'object-position': 'center 55%' }, { 'object-position': '66% 52%', opacity: '.74' }),
      'yq-hero-copy': rule({ display: 'grid', 'justify-items': 'start', gap: '20px' }),
      'yq-hero-locality': rule({ 'font-size': '.86rem', 'font-weight': '700', 'letter-spacing': '.1em', 'text-transform': 'uppercase', 'text-shadow': '0 1px 4px #071211' }),
      'yq-title': rule({ display: 'grid', 'justify-items': 'start', gap: '3px', 'font-size': 'clamp(3.25rem, 7.3vw, 7.5rem)', 'letter-spacing': '-.055em', 'line-height': '.99', 'text-transform': 'uppercase', 'text-wrap': 'nowrap' },
        { 'font-size': 'clamp(2.65rem, 10.7vw, 4.9rem)' }),
      'yq-title-band': rule({ background: teal, padding: '0 .14em .09em .06em', 'margin-left': '-.06em' }),
      'yq-hero-cta': rule({ display: 'inline-flex', 'align-items': 'center', 'min-height': '44px', color: '#fff', 'text-underline-offset': '.32em', 'text-decoration-thickness': '2px', 'font-weight': '700' }),
      'yq-manifesto': rule({ position: 'relative', background: mint, color: ink, 'margin-top': '-45px', 'clip-path': 'polygon(0 0, 100% 44px, 100% 100%, 0 100%)', 'padding-block': '64px clamp(46px, 5vw, 84px)' }),
      'yq-centered': rule({ display: 'grid', 'justify-items': 'center', 'text-align': 'center', gap: '18px' }),
      'yq-stamp': rule({ display: 'grid', 'justify-items': 'center', 'align-content': 'center', width: '76px', height: '64px', 'clip-path': 'polygon(15% 0,85% 0,100% 50%,85% 100%,15% 100%,0 50%)', color: '#fff', background: ink, 'font-weight': '700', 'font-size': '.68rem', 'line-height': '1.1' }),
      'yq-stamp-size': rule({ 'font-size': '1.7rem' }),
      'yq-manifesto-title': rule({ 'max-width': '18ch' }),
      'yq-manifesto-body': rule({ 'max-width': '58ch', 'font-size': '1.07rem', 'line-height': '1.6' }),
      'yq-trial': rule({ position: 'relative', isolation: 'isolate', display: 'grid', 'align-items': 'center', 'min-height': 'clamp(470px, 49vw, 670px)', color: '#fff', background: '#080d0c',
        'padding-block': '72px 102px', 'clip-path': 'polygon(0 0,100% 0,100% 100%,0 calc(100% - 38px))' }, { 'min-height': '500px', 'align-items': 'end' }),
      'yq-squat': rule({ 'object-position': 'center 54%' }, { 'object-position': '68% center', opacity: '.48' }),
      'yq-trial-copy': rule({ 'max-width': 'min(37%, 470px)', display: 'grid', 'justify-items': 'start', gap: '19px' },
        { 'max-width': 'min(100%, 360px)', gap: '15px' }),
      'yq-eyebrow': rule({ color: '#53ddc9', 'font-size': '.82rem', 'text-transform': 'uppercase', 'letter-spacing': '.08em', 'font-weight': '700' }),
      'yq-trial-body': rule({ 'max-width': '42ch', 'font-size': '1.03rem', 'line-height': '1.65' }),
      'yq-method-grid': rule({ display: 'grid', 'grid-template-columns': 'minmax(0,.82fr) minmax(0,1.4fr)', 'align-items': 'center', gap: 'clamp(28px, 7vw, 120px)', 'max-width': '1220px' }, { 'grid-template-columns': '1fr' }),
      'yq-figure': rule({ margin: '0' }),
      'yq-room': rule({ display: 'block', width: '100%', height: 'clamp(290px, 33vw, 460px)', 'object-fit': 'cover' }, { height: '260px' }),
      'yq-caption': rule({ color: '#465653', 'margin-top': '8px', 'font-size': '.82rem' }),
      'yq-label': rule({ color: '#00675f', 'font-weight': '700', 'text-transform': 'uppercase', 'letter-spacing': '.07em', 'font-size': '.8rem' }),
      'yq-method-list': rule({ display: 'grid', width: '100%', margin: '0', padding: '0', 'list-style': 'none' }),
      'yq-method-step': rule({ display: 'grid', 'grid-template-columns': '5rem 1fr', gap: '12px', 'align-items': 'baseline', 'padding-block': '10px', 'border-top': '1px solid #bccbc6' }),
      'yq-time': rule({ color: '#00675f', 'font-weight': '700', 'font-variant-numeric': 'tabular-nums' }),
      'yq-plans': rule({ position: 'relative', isolation: 'isolate', color: '#fff', background: '#005e59', 'clip-path': 'polygon(0 0,100% 0,100% 100%,0 calc(100% - 32px))', 'padding-bottom': 'clamp(76px, 8vw, 122px)' }),
      'yq-plans-photo': rule({ opacity: '.13', 'object-position': 'center 55%' }),
      'yq-plan-intro': rule({ 'max-width': '56ch', 'line-height': '1.6' }),
      'yq-plan-grid': rule({ display: 'grid', width: '100%', 'max-width': '930px', 'grid-template-columns': 'repeat(3,minmax(0,1fr))', gap: '14px', 'margin-block': '12px' }, { 'grid-template-columns': '1fr', 'max-width': '420px' }),
      'yq-plan-card': rule({ display: 'grid', 'align-content': 'start', 'justify-items': 'center', gap: '8px', padding: '25px 16px', border: '1px solid #a5e4d9', background: '#005650' }),
      'yq-plan-name': rule({ 'font-size': '1.08rem', 'font-weight': '700' }),
      'yq-price': rule({ 'font-size': 'clamp(2.15rem, 3.5vw, 3.45rem)', 'font-weight': '700', 'line-height': '1.1', 'letter-spacing': '-.055em' }),
      'yq-frequency': rule({ 'font-weight': '700' }), 'yq-plan-detail': rule({ 'max-width': '25ch', 'font-size': '.92rem' }),
      'yq-plan-summary': rule({ cursor: 'pointer', 'text-decoration': 'underline', 'text-underline-offset': '.22em', 'padding-block': '8px' }),
      'yq-outline-link': rule({ display: 'inline-flex', 'align-items': 'center', 'min-height': '44px', padding: '8px 18px', border: '1px solid currentColor', color: '#fff', 'font-weight': '700', 'text-decoration': 'none' }),
      'yq-session-head': rule({ display: 'grid', gap: '12px', 'margin-bottom': '26px' }),
      'yq-session-list': rule({ padding: '0', margin: '0', 'list-style': 'none', 'border-bottom': '2px solid ' + ink }),
      'yq-session': rule({ display: 'grid', 'grid-template-columns': '1.15fr 1fr .8fr', gap: '12px', 'align-items': 'baseline', 'padding-block': '18px', 'border-top': '1px solid #abbdb7' }, { 'grid-template-columns': '1fr', gap: '3px' }),
      'yq-days': rule({ 'font-size': '1rem' }), 'yq-session-time': rule({ 'font-variant-numeric': 'tabular-nums', 'font-weight': '700' }),
      'yq-session-kind': rule({ color: '#39504b' }),
      'yq-book': rule({ color: '#fff', background: ink }),
      'form-input': rule({ background: '#172826', color: '#fff', border: '1px solid #8eaaa3' }),
      'site-footer': rule({ background: offWhite, 'border-top': '4px solid ' + teal }),
    }, [home], [['#metodo', 'Entrenamiento'], ['#planes', 'Planes'], ['#horarios', 'Horarios'], ['#reserva', 'Clase de prueba', 'yq-nav-reserve']], {
      tagline: 'Club de fuerza en Cordón',
      description: 'Entrenamiento funcional y fuerza en grupos de hasta ocho personas. Montevideo, Uruguay.',
      groups: [
        { title: 'El club', links: [['#club', 'Conocé el box'], ['#metodo', 'Cómo entrenamos']] },
        { title: 'Entrená', links: [['#horarios', 'Turnos'], ['#planes', 'Abonos mensuales'], ['#reserva', 'Reservar una clase']] },
        { title: 'Dónde estamos', lines: ['Cordón, Montevideo', 'Lunes a sábado'] },
      ],
    });
  },
};
