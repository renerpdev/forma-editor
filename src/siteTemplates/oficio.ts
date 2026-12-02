import { box, copy, image, rule, section, type SiteTemplate } from './structure';
import {
  artworkCard,
  band,
  body,
  buttonLink,
  choiceForm,
  disclosure,
  eyebrow,
  grid,
  group,
  heading,
  landingPage,
  photography,
  slideShow,
  title,
} from './landing';

const art = photography('oficio', {
  cerradura: 'Profesional revisando la cerradura de una puerta',
  agua: 'Sanitario trabajando bajo un lavatorio',
  techo: 'Dos profesionales instalando un techo',
  tecnico: 'Técnico con gorra azul en su taller',
  visita: 'Especialista comprobando el trabajo en una vivienda',
  calefon: 'Herramientas y calefón en una lavandería',
  casa: 'Vivienda de techo azul durante una reforma',
  pintura: 'Rodillos y tarros de pintura azul',
});

const trades = [
  ['Sanitaria', 'Pérdidas, grifería y desagües.'],
  ['Electricidad', 'Revisión de instalaciones y luminarias.'],
  ['Carpintería', 'Puertas, bisagras y ajustes de muebles.'],
  ['Pintura', 'Preparación de superficies y terminaciones.'],
  ['Mantenimiento', 'Visitas periódicas para resolver pendientes.'],
  ['Instalaciones', 'Colocación y ajuste de equipamiento para el hogar.'],
];

export const oficio: SiteTemplate = {
  id: 'oficio',
  name: 'Oficio',
  category: 'Servicios para el hogar',
  description: 'Servicios para el hogar con catálogo de oficios, visitas, opiniones, guías y solicitud de presupuesto.',
  cover: art.cerradura,
  photos: Object.values(art),
  build(name) {
    return landingPage({
      name,
      description:
        'Servicios para el hogar con catálogo de oficios, visitas, opiniones, guías y solicitud de presupuesto.',
      theme: {
        paper: '#fff',
        ink: '#152442',
        muted: '#45546b',
        line: '#dbe6ef',
        accent: '#07739a',
        onAccent: '#fff',
        display: 'sans',
      },
      sections: [
        section('Portada de servicios', 'trade-hero', [
          image(art.cerradura, 'worker-left', true),
          group('Consulta inicial', 'center trade-intro', [
            eyebrow('Mantenimiento · Reparaciones · Mejoras'),
            title('¿Tu casa necesita una mano?'),
            copy('p', 'Coordinamos la visita y te contamos cuánto sale antes de empezar.'),
            buttonLink('Solicitar una visita', 'consulta', 'site-cta cyan-pill'),
          ]),
          image(art.agua, 'worker-right', true),
        ]),
        band('equipo', 'Quiénes somos', [
          group('Equipo profesional', 'stack', [
            eyebrow('Equipo local'),
            heading('Profesionales para lo que tu casa necesita.'),
            body(
              'Nos ocupamos del diagnóstico, los materiales y la coordinación. Un mismo contacto te acompaña durante toda la obra.',
            ),
          ]),
          image(art.techo, 'photo roof'),
        ], 'two-columns'),
        band('oficios', 'Servicios', [
          heading('Nuestros servicios'),
          grid(
            'Oficios',
            3,
            trades.map(([label, note]) =>
              box('article', label, 'trade-card', [
                copy('h3', label),
                body(note),
                buttonLink('Pedir presupuesto', 'consulta', 'trade-link'),
              ])
            ),
          ),
        ]),
        band(
          'garantia',
          'Compromisos',
          [
            group('Nuestro compromiso', 'stack', [
              eyebrow('Cuando recibís al equipo'),
              heading('Un servicio claro, de principio a fin.'),
            ]),
            grid(
              'Qué incluye',
              2,
              [
                ['Presupuesto por escrito', 'Sabés qué se va a hacer y qué materiales hacen falta.'],
                ['Un referente', 'Coordinás por un solo canal.'],
                ['Orden y cuidado', 'Acordamos cómo proteger el ambiente de trabajo.'],
                ['Revisión final', 'Practicamos una revisión con vos antes de cerrar.'],
              ].map(([label, note]) => group(label, 'compact', [copy('h3', label), copy('p', note)])),
            ),
          ],
          'stack',
          'navy',
        ),
        band('metodo', 'Cómo funciona', [
          image(art.tecnico, 'photo method-photo'),
          group('Pasos', 'stack', [
            heading('De la consulta a la solución.'),
            ...[
              '1. Contanos qué necesitás.',
              '2. Coordinamos la visita y el presupuesto.',
              '3. El equipo realiza y revisa el trabajo.',
            ].map((item) => copy('p', item, 'step-line')),
          ]),
        ], 'two-columns'),
        band('opiniones', 'Opiniones', [
          heading('Quienes nos abrieron la puerta'),
          slideShow(
            'Experiencias de hogares',
            [
              '“Nos explicaron los materiales antes de cambiar la grifería.” — Clara, Parque Rodó',
              '“Ajustaron puertas y estantes en la misma visita.” — Javier, La Blanqueada',
            ].map((quote) => copy('blockquote', quote, 'home-quote')),
          ),
        ], 'center'),
        band('guias', 'Guías para la casa', [
          heading('Notas del taller'),
          grid('Consejos del equipo', 3, [
            artworkCard(
              'Preparar una visita',
              art.calefon,
              'Mantenimiento',
              'Qué información ayuda a cotizar.',
              disclosure(
                'Leer guía',
                'Tomá una foto general y otra de cerca. Anotá desde cuándo ocurre el problema y qué horarios tenés disponibles.',
              ),
            ),
            artworkCard(
              'Planificar una reforma',
              art.casa,
              'Proyectos',
              'Poner en orden prioridades y tiempos.',
              disclosure(
                'Leer guía',
                'Separá lo indispensable de lo deseable y conversá sobre los plazos antes de elegir terminaciones.',
              ),
            ),
            artworkCard(
              'Elegir una terminación',
              art.pintura,
              'Materiales',
              'La luz del ambiente cambia el color.',
              disclosure(
                'Leer guía',
                'Probá dos muestras en una pared y observalas a distintas horas antes de confirmar el tono.',
              ),
            ),
          ]),
        ]),
        band('preguntas', 'Preguntas frecuentes', [
          heading('Preguntas frecuentes'),
          group('Respuestas', 'compact', [
            disclosure(
              '¿Cuándo se confirma el precio?',
              'Después de revisar el alcance y antes de iniciar el trabajo.',
            ),
            disclosure(
              '¿Qué barrios cubren?',
              'Montevideo y Ciudad de la Costa, según el oficio y la agenda disponible.',
            ),
          ]),
        ], 'two-columns'),
        band(
          'consulta',
          'Coordinar una visita',
          [
            group('Consulta', 'stack', [heading('¿Coordinamos una visita?'), image(art.visita, 'photo visit-photo')]),
            choiceForm(
              'oficio-visita',
              'Visita al hogar',
              'Oficio',
              trades.map((item) => item[0]),
              'Solicitar presupuesto',
            ),
          ],
          'two-columns',
          'navy',
        ),
      ],
      styles: {
        'site-header': rule({ background: '#152456', color: '#fff', 'border-bottom': '0' }),
        'brand-name': rule({ 'font-weight': '700', 'font-size': '1.65rem' }),
        'trade-hero': rule({
          background: '#152456',
          color: '#fff',
          display: 'grid',
          'grid-template-columns': 'minmax(0,.65fr) minmax(0,1.4fr) minmax(0,.65fr)',
          gap: 'clamp(12px,2vw,32px)',
          padding: '16px 2vw 46px',
          'align-items': 'stretch',
          'border-radius': '0 0 6% 6%',
        }, { 'grid-template-columns': '1fr 1fr', padding: '20px' }),
        'worker-left': rule({
          width: '100%',
          height: '100%',
          'min-height': '360px',
          'max-height': '530px',
          'object-fit': 'cover',
          'border-radius': '14px',
        }, { 'min-height': '0', height: '155px', 'grid-row': '2' }),
        'worker-right': rule({
          width: '100%',
          height: '100%',
          'min-height': '360px',
          'max-height': '530px',
          'object-fit': 'cover',
          'border-radius': '14px',
        }, { 'min-height': '0', height: '155px', 'grid-row': '2' }),
        'trade-intro': rule({ 'align-content': 'center', 'padding-block': '20px' }, {
          'grid-column': '1 / -1',
          'grid-row': '1',
        }),
        'hero-title': rule({ 'font-size': 'clamp(2.55rem,4.8vw,4.9rem)', 'font-weight': '700' }),
        'section-title': rule({ 'font-size': 'clamp(2rem,3.5vw,3.5rem)', 'font-weight': '700' }),
        eyebrow: rule({ color: 'inherit', 'font-size': '.83rem', 'letter-spacing': '.04em', 'font-weight': '700' }),
        'cyan-pill': rule({
          background: '#75e2fa',
          color: '#10234c',
          'border-radius': '80px',
          'justify-self': 'center',
        }),
        roof: rule({ 'aspect-ratio': '1.6', 'clip-path': 'polygon(0 23%,50% 0,100% 23%,100% 100%,0 100%)' }),
        'trade-card': rule({
          padding: '24px',
          'border-top': '3px solid #40b8d9',
          display: 'grid',
          gap: '12px',
          background: '#f4f9fc',
        }),
        'trade-link': rule({ color: '#115a86', 'font-weight': '700' }),
        navy: rule({ background: '#142552', color: '#fff' }),
        'method-photo': rule({ 'aspect-ratio': '1.55', 'border-radius': '20px' }),
        'step-line': rule({ 'border-top': '1px solid #dce6ee', padding: '12px 0' }),
        'home-quote': rule({ 'font-size': 'clamp(1.2rem,2.5vw,2rem)', 'max-width': '46ch' }),
        'visit-photo': rule({ 'aspect-ratio': '2.3', 'border-radius': '14px' }),
        'site-footer': rule({ background: '#0d6280', color: '#fff' }),
      },
      navigation: [['#oficios', 'Servicios'], ['#metodo', 'Cómo funciona'], ['#guias', 'Guías'], [
        '#consulta',
        'Pedir visita',
      ]],
      footer: {
        tagline: 'Servicios para el hogar',
        description:
          'Servicios para el hogar con catálogo de oficios, visitas, opiniones, guías y solicitud de presupuesto.',
        groups: [
          {
            title: 'Explorar',
            links: [['#oficios', 'Servicios'], ['#metodo', 'Cómo funciona'], ['#guias', 'Guías'], [
              '#consulta',
              'Pedir visita',
            ]],
          },
          { title: 'Atención', lines: ['Montevideo y Ciudad de la Costa', 'Lunes a sábado · 8 a 18 h'] },
        ],
      },
    });
  },
};
