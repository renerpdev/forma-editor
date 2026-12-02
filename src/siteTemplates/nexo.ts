import { box, copy, image, rule, type SiteTemplate } from './structure';
import {
  artworkCard,
  band,
  body,
  buttonLink,
  disclosure,
  eyebrow,
  grid,
  group,
  heading,
  inquiry,
  landingPage,
  metric,
  photography,
  slideShow,
} from './landing';

const art = photography('nexo', {
  comunidad: 'Una persona organiza su comunidad frente a un monitor verde',
  socios: 'Dos personas configuran una ficha de socio',
  movil: 'Una mujer junto a un móvil ilustrado con un escudo',
  reunion: 'Reunión de una asociación en una sala luminosa',
  cuaderno: 'Cuaderno de planificación junto a una computadora',
  taller: 'Equipo preparando un encuentro cultural',
});

export const nexo: SiteTemplate = {
  id: 'nexo',
  name: 'Nexo',
  category: 'Software para comunidades',
  description:
    'Presentación de software para asociaciones con ejemplos de uso, indicadores, recursos y solicitud de demo.',
  cover: art.comunidad,
  photos: Object.values(art),
  build(name) {
    return landingPage({
      name,
      description:
        'Presentación de software para asociaciones con ejemplos de uso, indicadores, recursos y solicitud de demo.',
      theme: {
        paper: '#fff',
        ink: '#263538',
        muted: '#476071',
        line: '#dbe4df',
        accent: '#246c35',
        onAccent: '#fff',
        display: 'sans',
      },
      sections: [
        band(
          'inicio',
          'Presentación',
          [
            group('Propuesta', 'stack', [
              box('h1', 'Una comunidad, un solo lugar.', 'hero-title', [
                copy('span', 'Una comunidad, '),
                copy('span', 'un solo lugar.', 'green'),
              ]),
              body('La gestión diaria de asociaciones, clubes y cooperativas en una plataforma compartida.'),
              buttonLink('Conocer la plataforma', 'plataforma'),
            ]),
            image(art.comunidad, 'photo vector', true),
          ],
          'two-columns',
          'mist',
        ),
        band('red', 'La red de organizaciones', [
          eyebrow('Organizaciones de la red'),
          group('Entidades', 'network', [
            ...['Ronda Club', 'Colectivo Sur', 'Trama', 'Biblioteca Oeste', 'Círculo 12'].map((label) =>
              copy('span', label)
            ),
          ]),
        ], 'center'),
        band('comunidad', 'Para quién', [
          heading('Para quienes hacen comunidad'),
          body('Una misma herramienta para distintas formas de organizarse.'),
          grid(
            'Organizaciones',
            3,
            [['Asociaciones', 'Padrón, cuotas y asambleas en el mismo espacio.'], [
              'Redes profesionales',
              'Inscripciones, encuentros y contactos actualizados.',
            ], ['Clubes y cooperativas', 'Actividades y comunicaciones para cada grupo.']].map(([label, note]) =>
              group(label, 'audience', [copy('h3', label), body(note)])
            ),
          ),
        ], 'center'),
        band('plataforma', 'Gestión de socios', [
          image(art.socios, 'photo vector'),
          group('El padrón', 'stack', [
            heading('La historia de cada socio, a mano.'),
            body(
              'Reuní inscripciones, renovaciones y actividades en una ficha que puede consultar todo el equipo autorizado.',
            ),
            buttonLink('Solicitar una demo', 'demo'),
          ]),
        ], 'two-columns'),
        band(
          'indicadores',
          'Indicadores de comunidad',
          [
            heading('Una red que crece cada mes.'),
            grid('Indicadores de ejemplo', 2, [
              metric('124', 'organizaciones'),
              metric('2.480', 'miembros activos'),
              metric('86', 'encuentros este mes'),
              metric('340', 'altas en la temporada'),
            ]),
          ],
          'two-columns',
          'mist',
        ),
        band('movil', 'Acceso móvil', [
          image(art.movil, 'photo vector'),
          group('Desde el teléfono', 'stack', [
            heading('Tu comunidad también sale del escritorio.'),
            body(
              'Cada persona consulta su agenda, encuentra los avisos y recibe el enlace a la próxima actividad desde el teléfono.',
            ),
            buttonLink('Ver recursos', 'recursos'),
          ]),
        ], 'two-columns'),
        band(
          'experiencias',
          'Experiencias',
          [
            heading('Desde la comunidad'),
            slideShow(
              'Voces de la red',
              [
                '“La comisión entrante encontró los contactos y las actas en su sitio desde el primer día.” — Laura, Colectivo Sur',
                '“Cada taller abre su propia inscripción y el equipo puede verlas juntas.” — Jimena, Biblioteca Oeste',
              ].map((text) => copy('blockquote', text, 'network-quote')),
            ),
          ],
          'two-columns',
          'mist',
        ),
        band('recursos', 'Biblioteca', [
          heading('Ideas para gestionar mejor'),
          grid('Guías', 3, [
            artworkCard(
              'Convocar una asamblea',
              art.reunion,
              'Guía práctica',
              'Llegá a la reunión con una agenda clara.',
              disclosure(
                'Leer guía',
                'Compartí los objetivos, habilitá preguntas al inicio y reservá los últimos minutos para repartir tareas.',
              ),
            ),
            artworkCard(
              'El padrón al día',
              art.cuaderno,
              'Organización',
              'Una rutina breve para cada mes.',
              disclosure(
                'Leer guía',
                'Revisá altas y bajas con una persona referente, actualizá los contactos y dejá por escrito la fecha de revisión.',
              ),
            ),
            artworkCard(
              'Encuentros que convocan',
              art.taller,
              'Actividades',
              'De la invitación a la bienvenida.',
              disclosure(
                'Leer guía',
                'Abrí las inscripciones por turnos, confirmá el aforo y prepará una bienvenida para quienes llegan por primera vez.',
              ),
            ),
          ]),
        ]),
        band(
          'demo',
          'Demostración',
          [heading('Conocé Nexo con tu equipo.'), inquiry('nexo-demo', 'Solicitud de demo', 'Solicitar una demo')],
          'two-columns',
          'mist',
        ),
      ],
      styles: {
        'hero-title': rule({ 'font-weight': '700', 'font-size': 'clamp(2.7rem,5.7vw,5.8rem)' }),
        green: rule({ display: 'block', color: '#378246' }),
        'section-title': rule({ 'font-size': 'clamp(1.9rem,3.4vw,3.1rem)', 'font-weight': '700' }),
        network: rule({
          display: 'flex',
          'justify-content': 'center',
          'flex-wrap': 'wrap',
          gap: '24px 48px',
          'font-weight': '700',
          color: '#456051',
        }),
        'network-quote': rule({ 'font-size': 'clamp(1.25rem,2vw,2rem)', 'line-height': '1.35' }),
        mist: rule({ background: '#f1f6f7' }),
        vector: rule({ 'aspect-ratio': '1.36', 'object-fit': 'contain' }),
        audience: rule({
          padding: 'clamp(20px,3vw,40px)',
          display: 'grid',
          gap: '12px',
          'border-radius': '10px',
          'box-shadow': '0 4px 15px #142d2010',
          'border-top': '4px solid #83b58a',
        }),
        'brand-name': rule({
          'font-weight': '700',
          'font-size': '1.85rem',
          'border-left': '9px solid #44934a',
          'padding-left': '8px',
        }),
        'card-copy': rule({
          position: 'relative',
          background: '#f6f8f8',
          'margin': '-24px 12px 0',
          'border-radius': '10px',
          padding: '18px',
          'box-shadow': '0 4px 12px #243b3517',
        }),
        'card-image': rule({ 'border-radius': '10px', 'aspect-ratio': '1.6' }),
        'metric-value': rule({ 'font-size': 'clamp(1.6rem,3vw,3rem)', 'line-height': '1.1', color: '#2b763c', 'font-weight': '700' }),
        'site-footer': rule({ background: '#233037', color: '#fff' }),
      },
      navigation: [['#comunidad', 'Comunidad'], ['#plataforma', 'Plataforma'], ['#recursos', 'Recursos'], [
        '#demo',
        'Agendar demo',
      ]],
      footer: {
        tagline: 'Software para comunidades',
        description:
          'Presentación de software para asociaciones con ejemplos de uso, indicadores, recursos y solicitud de demo.',
        groups: [
          {
            title: 'Explorar',
            links: [['#comunidad', 'Comunidad'], ['#plataforma', 'Plataforma'], ['#recursos', 'Recursos'], [
              '#demo',
              'Agendar demo',
            ]],
          },
          { title: 'Para equipos de comunidad', lines: ['Altas de socios · Eventos · Cuotas', 'Atención en español'] },
        ],
      },
    });
  },
};
