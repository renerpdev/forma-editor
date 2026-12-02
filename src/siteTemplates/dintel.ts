import { box, copy, image, rule, section, type SiteTemplate, wrap } from './structure';
import {
  body,
  buttonLink,
  eyebrow,
  grid,
  group,
  heading,
  inquiry,
  landingPage,
  metric,
  photography,
  title,
} from './landing';

const art = photography('dintel', {
  edificio: 'Viviendas contemporáneas de estuco blanco y madera bajo un cielo claro',
  fachada: 'Fachada clásica con balcones vista desde una ventana',
  maqueta: 'Maqueta de arquitectura, planos y muestras sobre una mesa de estudio',
});

const voices = [
  [
    'Andrea y Juan',
    '“Pudimos revisar las decisiones a escala antes de empezar la obra. Hoy la casa funciona tal como la imaginamos.”',
  ],
  ['Lucía M.', '“La reforma recuperó la luz del patio sin perder el carácter del apartamento.”'],
  ['Pablo G.', '“Entendimos cada etapa y pudimos elegir con tiempo dónde invertir.”'],
  ['Florencia R.', '“Entrar por primera vez y reconocer nuestras propias ideas fue lo mejor.”'],
] as const;
const services = [
  ['01', 'Mobiliario a medida', 'Diseñamos piezas que parten del espacio, sus usos y los materiales que lo rodean.'],
  ['02', 'Interiores', 'Definimos recorridos, luz y terminaciones como partes de un mismo proyecto.'],
  ['03', 'Vivienda y reforma', 'Acompañamos la transformación de una casa desde el primer estudio hasta la entrega.'],
] as const;

export const dintel: SiteTemplate = {
  id: 'dintel',
  name: 'Dintel',
  category: 'Arquitectura residencial',
  description: 'Estudio de arquitectura residencial con una portada modular, voces de clientes y servicios por escala.',
  cover: art.edificio,
  photos: Object.values(art),
  build(name) {
    const contact = inquiry('dintel-consulta', 'Consulta de arquitectura', 'Contactar al estudio');
    contact.children.find(node => node.kind === 'button')?.classes.push('project-submit');
    return landingPage({
      name,
      description:
        'Estudio de arquitectura residencial con una portada modular, voces de clientes y servicios por escala.',
      theme: {
        paper: '#09122a',
        ink: '#edf1f6',
        muted: '#c7d2e3',
        line: '#26334b',
        accent: '#11213e',
        onAccent: '#fff',
        display: 'sans',
      },
      sections: [
        section('Portada modular', 'dintel-section', [
          wrap([
            group('Datos y presentación', 'tall-rail', [
              group('Trabajo construido', 'tile stat-tile', [
                metric('32.000 m²', 'de vivienda proyectada'),
                body('Diseñamos a escala de las personas que habitan cada lugar.'),
              ]),
              group('Introducción', 'tile intro-tile', [
                eyebrow('Introducción'),
                copy('h2', 'Una vivienda posible, confortable y duradera.', 'intro-title'),
                buttonLink('Conocer el estudio', 'estudio'),
              ]),
            ]),
            group('Proyecto de portada', 'tile main-tile', [
              title('Diseñamos el habitar del mañana.'),
              image(art.edificio, 'photo front-elevation', true),
            ]),
          ], 'dintel-grid'),
        ]),
        section('El estudio', 'dintel-section', [
          wrap([
            image(art.fachada, 'photo facade-strip'),
            group('La práctica del estudio', 'tile statement', [
              metric('18 años', 'de práctica independiente'),
              heading('Traemos al presente el espacio que imaginás.'),
              body(
                'Trabajamos desde el paisaje hasta el detalle. Una misma conversación reúne la estructura, la luz y las decisiones que se tocan todos los días.',
              ),
              buttonLink('Ver nuestros servicios', 'servicios'),
            ]),
          ], 'studio-grid'),
        ], { id: 'estudio' }),
        section('Voces de clientes', 'dintel-section', [
          wrap([
            group('Voces de clientes', 'tile', [
              group('Testimonios', 'quote-grid', [
                heading('Lo que dicen nuestros clientes.', 'quote-heading'),
                ...voices.map(([person, quote]) =>
                  box('figure', person, 'quote-tile', [copy('blockquote', quote), copy('figcaption', person)])
                ),
              ]),
            ]),
          ]),
        ], { id: 'clientes' }),
        section('Escalas de servicio', 'dintel-section', [
          wrap([
            group('Tres escalas', 'tile stack', [
              heading('Servicios'),
              grid(
                'Servicios',
                3,
                services.map(([number, label, note], index) =>
                  box('article', label, 'service-tile' + (index === 0 ? ' dark-tile' : ''), [
                    copy('span', number, 'service-index'),
                    copy('h3', label, 'intro-title'),
                    copy('p', note),
                  ])
                ),
              ),
            ]),
          ]),
        ], { id: 'servicios' }),
        section('Iniciar proyecto', 'dintel-section', [
          wrap([
            group('Inicio de proyecto', 'project-tile', [
              group('Nuevo proyecto', 'stack', [
                heading('Empecemos tu proyecto.'),
                body('Contanos dónde está, qué necesitás y qué etapa te gustaría iniciar.'),
                image(art.maqueta, 'photo model-shot'),
              ]),
              contact,
            ]),
          ]),
        ], { id: 'proyecto' }),
      ],
      styles: {
        'site-header': rule({ background: '#0b152a', color: '#fff', 'border-bottom': '0' }),
        'brand-name': rule({ 'font-size': '1.55rem', 'font-weight': '700' }),
        'page-width': rule({ 'max-width': '1480px', 'padding-inline': 'clamp(15px,3.5vw,65px)' }),
        'dintel-section': rule({ 'padding-block': 'clamp(8px,1.5vw,22px)' }),
        'dintel-grid': rule(
          { display: 'grid', 'grid-template-columns': '.72fr 1.65fr', gap: 'clamp(10px,1.6vw,26px)' },
          { 'grid-template-columns': '1fr' },
        ),
        'tall-rail': rule({ display: 'grid', 'grid-template-rows': '.75fr 1fr', gap: 'clamp(10px,1.6vw,26px)' }, {
          'grid-template-columns': '1fr 1fr',
          'grid-template-rows': '1fr',
          order: '2',
        }),
        tile: rule({
          background: '#f7f7f6',
          color: '#0a142c',
          padding: 'clamp(22px,3.5vw,60px)',
          'border-radius': 'clamp(20px,3.3vw,52px)',
        }),
        'stat-tile': rule({
          display: 'grid',
          gap: '12px',
          'align-content': 'center',
          'clip-path': 'polygon(0 0,100% 0,100% 80%,0 100%)',
          'padding-bottom': '55px',
        }, { 'clip-path': 'none', 'padding-bottom': '20px' }),
        'intro-tile': rule({ display: 'grid', gap: '16px', 'align-content': 'end' }),
        'intro-title': rule({ 'font-size': 'clamp(1.4rem,2.9vw,2.7rem)', 'font-weight': '400', 'line-height': '1.1' }),
        'main-tile': rule({ display: 'grid', gap: '18px', padding: 'clamp(18px,2.6vw,44px)' }),
        'hero-title': rule({
          'font-size': 'clamp(2.6rem,5.8vw,6.2rem)',
          'line-height': '1.01',
          'font-weight': '700',
          'letter-spacing': '-.065em',
        }),
        'front-elevation': rule({ 'aspect-ratio': '1.75', 'border-radius': 'clamp(13px,2.3vw,32px)' }),
        'body-text': rule({ color: 'inherit', 'line-height': '1.6' }),
        'studio-grid': rule(
          { display: 'grid', 'grid-template-columns': '.45fr 1.55fr', gap: 'clamp(10px,1.6vw,26px)' },
          { 'grid-template-columns': '1fr' },
        ),
        'facade-strip': rule(
          { height: '100%', 'max-height': '630px', 'border-radius': '28px', 'object-fit': 'cover' },
          { height: '210px' },
        ),
        statement: rule({
          display: 'grid',
          'align-content': 'center',
          'justify-items': 'start',
          gap: '22px',
          'min-height': 'clamp(370px,42vw,620px)',
        }),
        'section-title': rule({
          'font-size': 'clamp(2rem,4.5vw,4.5rem)',
          'font-weight': '700',
          'letter-spacing': '-.05em',
          'max-width': '21ch',
        }),
        'quote-heading': rule({ 'grid-column': 'span 2' }, { 'grid-column': 'auto' }),
        'project-submit': rule({ color: '#0b152a', background: '#fff' }),
        'quote-grid': rule({ display: 'grid', 'grid-template-columns': 'repeat(3,minmax(0,1fr))', gap: '15px' }, {
          'grid-template-columns': '1fr',
        }),
        'quote-tile': rule({
          display: 'grid',
          gap: '20px',
          padding: '22px',
          margin: '0',
          background: '#fff',
          'border-radius': '17px',
        }),
        'service-tile': rule({
          display: 'grid',
          gap: '22px',
          padding: 'clamp(18px,2.6vw,34px)',
          background: '#fff',
          'border-radius': '16px',
        }),
        'dark-tile': rule({ background: '#0a142c', color: '#fff' }),
        'service-index': rule({ 'text-align': 'right', 'font-size': '2.1rem' }),
        'project-tile': rule({
          display: 'grid',
          'grid-template-columns': '1.1fr 1fr',
          gap: '32px',
          padding: 'clamp(24px,5vw,72px)',
          background: '#162238',
          color: '#fff',
          'border-radius': '32px',
        }, { 'grid-template-columns': '1fr' }),
        'model-shot': rule({ 'aspect-ratio': '2.7', 'border-radius': '14px' }),
        'form-input': rule({ background: '#fff', color: '#0a142c' }),
        'contact-form': rule({ 'align-content': 'center' }),
        'site-footer': rule({ background: '#0b152a', color: '#edf1f6' }),
      },
      navigation: [['#estudio', 'Estudio'], ['#clientes', 'Clientes'], ['#servicios', 'Servicios'], [
        '#proyecto',
        'Contacto',
      ]],
      footer: {
        tagline: 'Arquitectura residencial',
        description:
          'Estudio de arquitectura residencial con una portada modular, voces de clientes y servicios por escala.',
        groups: [
          {
            title: 'Explorar',
            links: [['#estudio', 'Estudio'], ['#clientes', 'Clientes'], ['#servicios', 'Servicios'], [
              '#proyecto',
              'Contacto',
            ]],
          },
          { title: 'Estudio Dintel', lines: ['Arquitectura residencial · Montevideo', 'Entrevistas con cita previa'] },
        ],
      },
    });
  },
};
