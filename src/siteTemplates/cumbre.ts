import { box, copy, image, rule, section, type SiteTemplate, wrap } from './structure';
import {
  band,
  body,
  buttonLink,
  disclosure,
  eyebrow,
  group,
  heading,
  inquiry,
  landingPage,
  photography,
  title,
} from './landing';

const art = photography('cumbre', {
  cordillera: 'Cordillera envuelta en neblina con una persona diminuta sobre una loma verde',
  sendero: 'Caminante sobre un sendero angosto con montañas en el horizonte',
  mochila: 'Caminante con una mochila mirando un valle desde un mirador',
  brujula: 'Brújula en la mano de un caminante frente a un valle',
});

const chapters = [
  {
    id: 'nivel',
    number: '01',
    label: 'El punto de partida',
    name: '¿Qué caminante sos?',
    photo: art.sendero,
    lead:
      'El sendero empieza mucho antes del primer paso. Para elegir una ruta cuentan el desnivel, la distancia y las horas de luz que tendrás por delante.',
    detail:
      'Anotá distancia, desnivel y un horario de regreso que deje margen. Compará la ruta con tu salida anterior y consultá al personal local por las condiciones del día.',
  },
  {
    id: 'equipo',
    number: '02',
    label: 'Lo que llevás',
    name: 'Elegir lo que va en la mochila.',
    photo: art.mochila,
    lead:
      'Cada salida tiene su propio equilibrio entre abrigo, agua, comida y peso. Preparar la mochila es imaginar el recorrido de principio a fin.',
    detail:
      'Separá lo que querés tener a mano de aquello que usarás en una parada. Volvé a comprobar el pronóstico, la señalización y los requisitos locales antes de salir.',
  },
  {
    id: 'mapa',
    number: '03',
    label: 'Leer el paisaje',
    name: 'Entender el mapa y el tiempo.',
    photo: art.brujula,
    lead:
      'El mapa cuenta una historia de laderas, pasos y valles. Leerlo con calma antes de salir te ayuda a reconocer hitos cuando estás en camino.',
    detail:
      'Guardá una copia sin conexión, ubicá los cruces y acordá puntos de retorno con tus acompañantes. Al regresar, anotá qué tramos te llevaron más tiempo.',
  },
] as const;

export const cumbre: SiteTemplate = {
  id: 'cumbre',
  name: 'Cumbre',
  category: 'Guía de montaña',
  description: 'Guía editorial de senderismo con tres capítulos ilustrados, índice de lectura y cuaderno de campo.',
  cover: art.cordillera,
  photos: Object.values(art),
  build(name) {
    return landingPage({
      name,
      description: 'Guía editorial de senderismo con tres capítulos ilustrados, índice de lectura y cuaderno de campo.',
      theme: {
        paper: '#0b202a',
        ink: '#f4f2e8',
        muted: '#c8d6d6',
        line: '#344b51',
        accent: '#eac77b',
        onAccent: '#14252a',
        display: 'editorial',
      },
      sections: [
        section('Portada', 'summit-hero', [
          image(art.cordillera, 'summit-photo', true),
          wrap([
            group('Título de la guía', 'summit-title', [
              eyebrow('Cuaderno de montaña'),
              title('Hay un mundo más allá de la cumbre.'),
              buttonLink('Empezar la lectura ↓', 'nivel', 'chapter-link'),
            ]),
            box(
              'nav',
              'Índice de capítulos',
              'summit-index',
              chapters.map((item) => buttonLink(item.number, item.id, 'index-link')),
              { 'aria-label': 'Capítulos de la guía' },
            ),
          ]),
        ]),
        ...chapters.map((chapter, index) => {
          const text = group('Capítulo ' + chapter.number, 'chapter-text', [
            copy('span', chapter.number, 'chapter-number'),
            eyebrow(chapter.label),
            heading(chapter.name),
            body(chapter.lead),
            disclosure('Abrir el cuaderno', chapter.detail),
          ]);
          const photo = image(chapter.photo, 'photo chapter-photo');
          return band(
            chapter.id,
            chapter.name,
            index % 2 ? [photo, text] : [text, photo],
            'two-columns chapter-row' + (index % 2 ? ' chapter-even' : ''),
          );
        }),
        band(
          'cartas',
          'Cuaderno por correo',
          [
            group('Cartas de ruta', 'compact', [eyebrow('Cartas de ruta'), heading('La próxima página, por correo.')]),
            inquiry('cumbre-cartas', 'Cuaderno de montaña', 'Recibir las cartas', true),
          ],
          'two-columns',
          'field-notes',
        ),
      ],
      styles: {
        'site-header': rule({ background: '#1c363c', color: '#fff', 'border-bottom': 'none' }),
        'brand-name': rule({ 'font-size': '1.8rem', 'letter-spacing': '.06em', 'text-transform': 'uppercase' }),
        'site-nav': rule({ 'font-size': '.84rem' }),
        'summit-hero': rule({
          position: 'relative',
          isolation: 'isolate',
          'min-height': 'clamp(550px,78vh,840px)',
          display: 'grid',
          'align-items': 'start',
          'padding-top': 'clamp(88px,15vh,160px)',
          overflow: 'hidden',
          background: '#10242b',
        }),
        'summit-photo': rule({
          position: 'absolute',
          inset: '0',
          height: '100%',
          width: '100%',
          'object-fit': 'cover',
          'object-position': 'center 55%',
          'z-index': '-1',
          opacity: '.8',
          'mask-image': 'linear-gradient(to bottom, black 67%, transparent 100%)',
        }),
        'summit-title': rule({
          display: 'grid',
          gap: '20px',
          width: 'min(100%,730px)',
          'margin-inline': 'auto',
          'text-shadow': '0 1px 18px #10242bc9',
        }),
        'hero-title': rule({ 'font-size': 'clamp(3.1rem,6.5vw,6.4rem)', 'max-width': '17ch', 'line-height': '1.02' }),
        'summit-index': rule({
          position: 'absolute',
          right: '3.5%',
          top: '20%',
          display: 'grid',
          gap: '8px',
          'border-right': '1px solid #efe5c7',
          padding: '4px 10px',
        }, { position: 'static', display: 'flex', 'margin-top': '24px', border: '0', padding: '0' }),
        'index-link': rule({ color: '#fff', 'font-weight': '700', 'text-decoration': 'none' }),
        'chapter-link': rule({ color: '#fff4ce', 'font-weight': '700', 'text-decoration': 'none' }),
        eyebrow: rule({
          color: '#e9c777',
          'letter-spacing': '.18em',
          'font-size': '.74rem',
          'text-transform': 'uppercase',
          'font-weight': '700',
        }),
        'chapter-row': rule({
          'max-width': '1160px',
          'grid-template-columns': '1.2fr .8fr',
          gap: 'clamp(32px,8vw,125px)',
        }, { 'grid-template-columns': '1fr' }),
        'chapter-even': rule({ 'grid-template-columns': '.8fr 1.2fr' }, { 'grid-template-columns': '1fr' }),
        'chapter-text': rule({
          position: 'relative',
          isolation: 'isolate',
          display: 'grid',
          gap: '20px',
          'padding-top': '40px',
        }),
        'chapter-number': rule({
          position: 'absolute',
          top: '-26px',
          left: '-10px',
          'font-size': 'clamp(6rem,10vw,10rem)',
          'line-height': '1',
          'font-weight': '700',
          color: '#29414a',
          'z-index': '-1',
        }),
        'chapter-photo': rule({ 'aspect-ratio': '3/4', 'max-height': '540px', 'object-fit': 'cover' }),
        'section-title': rule({ 'font-size': 'clamp(2.2rem,4.4vw,4.4rem)' }),
        disclosure: rule({ 'border-top': '1px solid #354b4e', padding: '12px 0', color: '#edcf85' }),
        'field-notes': rule({ 'border-block': '1px solid #34484d' }),
        'site-footer': rule({ background: '#0b202a' }),
      },
      navigation: [['#nivel', 'El sendero'], ['#equipo', 'Equipo'], ['#mapa', 'Orientación'], ['#cartas', 'Cuaderno']],
      footer: {
        tagline: 'Guía de montaña',
        description:
          'Guía editorial de senderismo con tres capítulos ilustrados, índice de lectura y cuaderno de campo.',
        groups: [
          {
            title: 'Explorar',
            links: [['#nivel', 'El sendero'], ['#equipo', 'Equipo'], ['#mapa', 'Orientación'], ['#cartas', 'Cuaderno']],
          },
          { title: 'La guía', lines: ['Senderos · Equipo · Orientación', 'Edición independiente de montaña'] },
        ],
      },
    });
  },
};
