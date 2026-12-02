import { box, copy, image, rule, section, type SiteTemplate, wrap } from './structure';
import {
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

const art = photography('solana', {
  girasoles: 'Mujer con lentes de sol en un campo de girasoles bajo el cielo celeste',
  iris: 'Mujer con una montura redonda transparente',
  ambar: 'Hombre con montura panto de acetato',
  sombra: 'Mujer con lentes oscuros angulosos',
  cafe: 'Hombre con lentes en un café',
  medida: 'Rostro enmarcado para tomar medidas',
  diseno: 'Regla y lápiz para diseñar monturas',
  montura: 'Una montura de anteojos',
  ajuste: 'Estrella de ajuste final',
});

const process = [
  ['A tu medida', art.medida, 'Tomamos las medidas y conversamos sobre el uso que le vas a dar.'],
  ['Diseñado por vos', art.diseno, 'Combiná forma, color y terminación con el equipo del estudio.'],
  ['Hecho desde cero', art.montura, 'Trabajamos cada frente y cada patilla en pequeños lotes.'],
  ['El ajuste final', art.ajuste, 'Los probás en persona y afinamos el calce.'],
] as const;

export const solana: SiteTemplate = {
  id: 'solana',
  name: 'Solana',
  category: 'Óptica y producto',
  description: 'Óptica de autor con monturas a medida, guía de lentes, lookbook y citas de prueba.',
  cover: art.girasoles,
  photos: Object.values(art),
  build(name) {
    return landingPage({
      name,
      description: 'Óptica de autor con monturas a medida, guía de lentes, lookbook y citas de prueba.',
      theme: {
        paper: '#fff',
        ink: '#100e0c',
        muted: '#34332f',
        line: '#dfe8ea',
        accent: '#ffc400',
        onAccent: '#0b0a09',
        display: 'sans',
      },
      sections: [
        section('Campaña de verano', 'sun-hero', [
          image(art.girasoles, 'sun-backdrop', true),
          wrap([
            group('Campaña', 'campaign-copy', [
              eyebrow('Óptica de autor'),
              title('Anteojos que te quedan a vos.'),
              group('Explorar la colección', 'sun-actions', [
                buttonLink('Ver monturas', 'monturas', 'site-cta black-btn'),
                buttonLink('Elegir lentes', 'lentes', 'site-cta black-btn'),
              ]),
            ]),
          ]),
        ], { id: 'inicio' }),
        band('proceso', 'Cómo funciona', [
          eyebrow('Cómo funciona'),
          heading('Así hacemos tus próximos anteojos.'),
          grid(
            'Pasos del taller',
            4,
            process.map(([name, pic, note]) =>
              group(name, 'sun-step', [image(pic, 'sun-icon'), copy('h3', name), body(note)])
            ),
          ),
        ]),
        band(
          'monturas',
          'Estilo propio',
          [
            group('Collage de monturas', 'eyewear-wall', [
              image(art.iris, 'photo long-photo'),
              image(art.sombra, 'photo long-photo offset-photo'),
              image(art.ambar, 'round-inset'),
            ]),
            group('La colección', 'stack', [
              eyebrow('Diseñado por vos'),
              heading('Un estilo propio.'),
              body(
                'Partimos de una curva que te gusta y la llevamos a las proporciones de tu cara. Acetato miel, negro pulido o cristal: probá el color con luz natural.',
              ),
              image(art.cafe, 'circle-photo'),
            ]),
          ],
          'two-columns',
          'powder',
        ),
        band('lentes', 'Guía y visitas', [grid(
          'Elegí por dónde seguir',
          3,
          [
            ['Visitar el estudio', 'Probá monturas con el equipo de Palermo.', 'Reservar una prueba', 'prueba'],
            ['Explorar monturas', 'Formas suaves, rectangulares y redondas.', 'Ver la colección', 'monturas'],
            ['Elegir tus lentes', 'Conocé las opciones de sol y de uso diario.', 'Ver tipos', 'tipos'],
          ].map(([name, note, action, id]) =>
            box('article', name, 'yellow-tile', [
              copy('h3', name),
              body(note),
              buttonLink(action + ' →', id, 'sun-link'),
            ])
          ),
        )]),
        band('tipos', 'Tipos de lentes', [
          heading('Lentes para cada momento.'),
          group('Guía de lentes', 'compact', [
            disclosure(
              'Para el sol',
              'Distintos tonos y terminaciones para probar en el estudio. Traé la montura que usás hoy para comparar.',
            ),
            disclosure('Para todos los días', 'Coordiná una cita y traé tu indicación si necesitás graduación.'),
          ]),
        ], 'two-columns'),
        band(
          'lookbook',
          'Lookbook',
          [
            eyebrow('Historias del estudio'),
            heading('Así los llevan.'),
            slideShow(
              'Lookbook de Solana',
              ([
                ['Iris', art.iris, '“Quería algo transparente que tuviera personalidad.”'],
                ['Ámbar', art.ambar, '“El color miel cambia con la luz. Fue amor a primera prueba.”'],
                ['Café', art.cafe, '“Encontré una montura para leer, trabajar y salir.”'],
              ] as const).map(([name, pic, note]) =>
                group(name, 'look-card', [
                  image(pic, 'look-portrait'),
                  group('Relato', 'stack', [copy('blockquote', note), copy('p', name)]),
                ])
              ),
            ),
          ],
          'stack',
          'black-band',
        ),
        band('prueba', 'Citas del estudio', [
          group('Visitas', 'stack', [
            eyebrow('Palermo · Montevideo'),
            heading('Vení a probarte un par.'),
            body('Elegí el motivo de la visita. Te escribimos con los horarios del estudio.'),
          ]),
          choiceForm('solana-cita', 'Cita en la óptica', 'Quiero', [
            'Probar monturas',
            'Consultar lentes',
            'Ajustar una montura',
          ], 'Pedir una cita'),
        ], 'two-columns'),
      ],
      styles: {
        'site-header': rule({ background: '#ffc400', color: '#090909', 'border-bottom': '0' }),
        'brand-name': rule({
          'font-family': 'Georgia,serif',
          'font-style': 'italic',
          'font-weight': '700',
          'font-size': 'clamp(1.8rem,3vw,2.8rem)',
        }),
        'sun-hero': rule({
          position: 'relative',
          isolation: 'isolate',
          display: 'grid',
          'align-items': 'start',
          'padding-top': 'clamp(35px,6vw,85px)',
          'min-height': 'clamp(460px,54vw,750px)',
          background: '#c7e6e9',
        }, { 'padding-top': '0', 'min-height': '0' }),
        'sun-backdrop': rule({
          position: 'absolute',
          inset: '0',
          width: '100%',
          height: '100%',
          'object-fit': 'cover',
          'z-index': '-1',
        }, { position: 'static', height: '260px', 'object-position': '32% center' }),
        'campaign-copy': rule({ width: '45%', 'margin-left': 'auto', display: 'grid', gap: '18px' }, {
          width: '100%',
          padding: '24px 0 32px',
        }),
        'hero-title': rule({
          'font-size': 'clamp(2.7rem,5.5vw,5.6rem)',
          'font-weight': '700',
          'max-width': '12ch',
          'line-height': '1.02',
        }),
        'section-title': rule({ 'font-size': 'clamp(2rem,4vw,4rem)', 'font-weight': '700', 'max-width': '21ch' }),
        eyebrow: rule({
          color: 'inherit',
          'font-size': '.8rem',
          'font-weight': '700',
          'text-transform': 'uppercase',
          'letter-spacing': '.06em',
        }),
        'sun-actions': rule({ display: 'flex', gap: '10px', 'flex-wrap': 'wrap' }),
        'black-btn': rule({ background: '#0b0b0b', color: '#fff', 'border-radius': '6px' }),
        'sun-step': rule({
          display: 'grid',
          'align-content': 'start',
          'justify-items': 'center',
          'text-align': 'center',
          gap: '15px',
          'border-top': '3px dotted #dce9ea',
          'padding-top': '24px',
        }),
        'sun-icon': rule({ width: 'clamp(70px,8vw,110px)', 'aspect-ratio': '1', 'border-radius': '50%' }),
        powder: rule({ background: '#dfeef3' }),
        'eyewear-wall': rule({
          position: 'relative',
          display: 'grid',
          'grid-template-columns': '1fr 1fr',
          gap: '10px',
        }),
        'long-photo': rule({ 'aspect-ratio': '1/2.1', 'object-fit': 'cover' }),
        'offset-photo': rule({ 'margin-top': '22%' }),
        'round-inset': rule({
          position: 'absolute',
          right: '-3%',
          top: '12%',
          width: '41%',
          'aspect-ratio': '1',
          'object-fit': 'cover',
          'border-radius': '50%',
        }),
        'circle-photo': rule({
          width: 'min(80%,260px)',
          'aspect-ratio': '1',
          'object-fit': 'cover',
          'border-radius': '50%',
        }),
        'yellow-tile': rule({
          background: '#ffc400',
          'border-radius': '12px',
          padding: 'clamp(22px,4vw,54px)',
          display: 'grid',
          gap: '18px',
          'text-align': 'center',
          'align-content': 'space-between',
        }),
        'sun-link': rule({ color: '#111', 'font-weight': '700' }),
        'black-band': rule({ background: '#080808', color: '#fff' }),
        'look-card': rule({
          display: 'grid',
          'grid-template-columns': '.8fr 1.2fr',
          'align-items': 'center',
          gap: 'clamp(20px,4vw,60px)',
          color: '#141414',
          background: '#dcecf1',
          'border-left': 'clamp(8px,3vw,45px) solid #ffc400',
          padding: 'clamp(18px,4vw,50px)',
          'border-radius': '14px',
          'font-size': 'clamp(1.2rem,2.5vw,2.2rem)',
        }, { 'grid-template-columns': '1fr' }),
        'look-portrait': rule({
          width: 'min(100%,260px)',
          'aspect-ratio': '1',
          'object-fit': 'cover',
          'border-radius': '50%',
        }),
      },
      navigation: [['#monturas', 'Monturas'], ['#lentes', 'Lentes'], ['#proceso', 'El proceso'], [
        '#lookbook',
        'Lookbook',
      ], ['#prueba', 'Visitanos']],
      footer: {
        tagline: 'Óptica y producto',
        description: 'Óptica de autor con monturas a medida, guía de lentes, lookbook y citas de prueba.',
        groups: [
          {
            title: 'Explorar',
            links: [['#monturas', 'Monturas'], ['#lentes', 'Lentes'], ['#proceso', 'El proceso'], [
              '#lookbook',
              'Lookbook',
            ], ['#prueba', 'Visitanos']],
          },
          { title: 'Estudio y pruebas', lines: ['Palermo · Montevideo', 'Martes a sábado con cita previa'] },
        ],
      },
    });
  },
};
