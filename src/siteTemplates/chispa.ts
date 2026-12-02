import { box, copy, image, rule, type SiteTemplate } from './structure';
import {
  band,
  body,
  buttonLink,
  disclosure,
  grid,
  group,
  heading,
  inquiry,
  landingPage,
  photography,
  slideShow,
  title,
} from './landing';

const art = photography('chispa', {
  megafono: 'Megáfono ilustrado entre órbitas negras y verdes',
  lupa: 'Ilustración de una lupa de búsqueda',
  cursor: 'Cursor sobre un anuncio digital',
  social: 'Conversaciones y mensajes de redes',
  correo: 'Un sobre en órbita',
  editorial: 'Piezas de un proyecto editorial',
  datos: 'Ilustración de un gráfico de analítica',
  ines: 'Retrato de Inés en negro y verde lima',
  leo: 'Retrato de Leo',
  vera: 'Retrato de Vera',
});

const services = [
  ['Búsqueda orgánica', art.lupa, 'Auditoría técnica y un plan editorial para preguntas reales.'],
  ['Publicidad digital', art.cursor, 'Campañas de captación con pruebas de mensajes y audiencias.'],
  ['Redes sociales', art.social, 'Calendarios, comunidades y contenidos pensados para cada canal.'],
  ['Email marketing', art.correo, 'Boletines y recorridos de bienvenida con personalidad.'],
  ['Contenido editorial', art.editorial, 'Guiones, artículos y piezas para construir una voz reconocible.'],
  ['Datos y medición', art.datos, 'Objetivos claros y tableros que el equipo pueda interpretar.'],
] as const;
const stages = [
  ['01 · Conversación', 'Entendemos la marca, el público y el objetivo.'],
  ['02 · Investigación', 'Mapeamos oportunidades y priorizamos canales.'],
  ['03 · Implementación', 'Diseñamos las piezas y publicamos la primera campaña.'],
  ['04 · Optimización', 'Ajustamos el mensaje según las señales que aparecen.'],
  ['05 · Resultados', 'Revisamos el aprendizaje y el siguiente experimento.'],
];

export const chispa: SiteTemplate = {
  id: 'chispa',
  name: 'Chispa',
  category: 'Marketing digital',
  description: 'Agencia de marketing con un catálogo ilustrado, procesos desplegables, equipo y casos.',
  cover: art.megafono,
  photos: Object.values(art),
  build(name) {
    return landingPage({
      name,
      description: 'Agencia de marketing con un catálogo ilustrado, procesos desplegables, equipo y casos.',
      theme: {
        paper: '#ffffff',
        ink: '#191922',
        muted: '#484854',
        line: '#22222b',
        accent: '#b8fa61',
        onAccent: '#182514',
        display: 'sans',
      },
      sections: [
        band('inicio', 'Portada', [
          group('Propuesta', 'stack', [
            title('Hacemos que tu marca se escuche.'),
            body('Estrategia, creatividad y datos para que tu próximo lanzamiento encuentre a su gente.'),
            buttonLink('Reservar una conversación', 'contacto'),
          ]),
          image(art.megafono, 'photo megaphone', true),
        ], 'two-columns'),
        band('alianzas', 'Marcas colaboradoras', [
          ...['Norte', 'Órbita', 'Nido Estudio', 'Patio', 'Ocho'].map((label) => copy('span', label)),
        ], 'wordmarks'),
        band('servicios', 'Servicios', [
          heading('Servicios'),
          grid(
            'Áreas de trabajo',
            2,
            services.map(([label, artwork, note], i) =>
              box('article', label, 'service-box tone-' + (i % 3), [
                group('Disciplina', 'compact', [
                  copy('h3', label, 'service-title'),
                  disclosure('Ver el servicio', note),
                ]),
                image(artwork, 'photo service-art'),
              ])
            ),
          ),
        ]),
        band('casos', 'Casos de estudio', [
          heading('Casos de estudio'),
          group(
            'Tres proyectos',
            'grid-3 case-strip',
            [['Barrio Café', 'Una guía local de cafeterías pasó de búsquedas de marca a consultas por barrio.'], [
              'Taller Dos',
              'Reunimos la tienda y el contenido editorial en una única campaña.',
            ], ['Nube Sur', 'Una bienvenida por correo acercó a quienes probaban el producto al equipo.']].map((
              [label, note],
            ) =>
              group(label, 'compact', [
                copy('h3', label),
                copy('p', note),
                buttonLink('Hablemos de tu marca', 'contacto', 'case-link'),
              ])
            ),
          ),
        ]),
        band('proceso', 'Nuestro proceso', [
          heading('Así trabajamos'),
          group('Etapas del proyecto', 'compact', stages.map(([label, note]) => disclosure(label, note))),
        ]),
        band('equipo', 'Equipo', [
          heading('Equipo'),
          grid(
            'Especialistas',
            3,
            ([['Inés Vidal', art.ines, 'Estrategia'], ['Leo Díaz', art.leo, 'Dirección creativa'], [
              'Vera Sosa',
              art.vera,
              'Análisis y medios',
            ]] as const).map(([label, photo, role]) =>
              box('article', label, 'person', [image(photo, 'portrait'), copy('h3', label), copy('p', role)])
            ),
          ),
        ]),
        band('voces', 'Testimonios', [
          heading('En palabras de nuestros clientes'),
          slideShow(
            'Experiencias de clientes',
            [
              '“Entendieron por qué viene la gente al café antes de hablar de anuncios.” — Ana, Barrio Café',
              '“El primer informe tenía tres decisiones concretas para tomar esa semana.” — Pablo, Taller Dos',
            ].map((note) => copy('blockquote', note, 'quote-box')),
          ),
        ]),
        band(
          'contacto',
          'Contacto',
          [
            group('Nueva propuesta', 'stack', [
              heading('Empecemos por una charla.'),
              body('Contanos el desafío y el canal donde te gustaría empezar.'),
            ]),
            inquiry('chispa-propuesta', 'Propuesta de marketing', 'Enviar mensaje'),
          ],
          'two-columns',
          'contact-band',
        ),
      ],
      styles: {
        'brand-name': rule({ 'font-weight': '700', 'letter-spacing': '-.06em' }),
        'hero-title': rule({ 'font-size': 'clamp(3rem,5.8vw,5.6rem)', 'font-weight': '700', 'max-width': '13ch' }),
        'section-title': rule({
          width: 'fit-content',
          background: '#b8fa61',
          padding: '3px 10px',
          'border-radius': '6px',
          'font-size': 'clamp(1.9rem,3.6vw,3.1rem)',
          'font-weight': '700',
        }),
        megaphone: rule({ 'max-height': '420px', 'object-fit': 'contain' }),
        wordmarks: rule({
          display: 'flex',
          'justify-content': 'space-between',
          'flex-wrap': 'wrap',
          gap: '18px',
          'font-weight': '700',
          'font-size': 'clamp(1.15rem,2.3vw,2rem)',
        }),
        'service-box': rule({
          border: '2px solid #191922',
          'box-shadow': '0 5px #191922',
          'border-radius': '28px',
          display: 'grid',
          'grid-template-columns': '1.15fr .85fr',
          padding: 'clamp(18px,3vw,40px)',
          'align-items': 'center',
          gap: '15px',
        }),
        'service-title': rule({ 'font-size': 'clamp(1.3rem,2.4vw,2.2rem)', 'line-height': '1.13' }),
        'tone-0': rule({ background: '#f4f4f4' }),
        'tone-1': rule({ background: '#b8fa61' }),
        'tone-2': rule({ background: '#1b1b25', color: '#fff' }),
        'service-art': rule({ 'aspect-ratio': '1', 'object-fit': 'contain', 'border-radius': '20px' }),
        'disclosure-answer': rule({ color: 'inherit' }),
        'case-strip': rule({
          background: '#191922',
          color: '#fff',
          padding: 'clamp(24px,4vw,54px)',
          'border-radius': '24px',
        }),
        'case-link': rule({ color: '#b8fa61' }),
        disclosure: rule({
          padding: '18px',
          'border-radius': '18px',
          border: '1px solid currentColor',
          'box-shadow': '0 3px currentColor',
        }),
        person: rule({
          border: '1px solid #191922',
          'border-radius': '25px',
          padding: '22px',
          'box-shadow': '0 4px #191922',
        }),
        portrait: rule({ width: '88px', height: '88px', 'object-fit': 'cover', 'border-radius': '50%' }),
        'quote-box': rule({
          background: '#191922',
          color: '#fff',
          padding: 'clamp(32px,6vw,82px)',
          'border-radius': '26px',
          'font-size': 'clamp(1.2rem,2.5vw,2rem)',
        }),
        'contact-band': rule({ background: '#f3f3f3' }),
        'site-cta': rule({ background: '#191922', color: '#fff', 'border-radius': '10px' }),
        'site-footer': rule({ background: '#191922', color: '#fff' }),
      },
      navigation: [['#servicios', 'Servicios'], ['#casos', 'Casos'], ['#proceso', 'Proceso'], ['#equipo', 'Equipo'], [
        '#contacto',
        'Pedir propuesta',
      ]],
      footer: {
        tagline: 'Marketing digital',
        description: 'Agencia de marketing con un catálogo ilustrado, procesos desplegables, equipo y casos.',
        groups: [
          {
            title: 'Explorar',
            links: [['#servicios', 'Servicios'], ['#casos', 'Casos'], ['#proceso', 'Proceso'], ['#equipo', 'Equipo'], [
              '#contacto',
              'Pedir propuesta',
            ]],
          },
          { title: 'Estudio de marketing', lines: ['Estrategia · Creatividad · Medición', 'Montevideo, Uruguay'] },
        ],
      },
    });
  },
};
