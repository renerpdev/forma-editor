import { box, copy, image, rule, section, type SiteTemplate, wrap } from './structure';
import { band, buttonLink, eyebrow, grid, group, heading, inquiry, landingPage, photography, title } from './landing';
import { type Collection, element } from '../model';
import { recordPage } from '../collectionList';
import { page } from './structure';

const art = photography('grada', {
  salto: 'Jugador de básquet en el aire con la pelota',
  futbol: 'Balón de fútbol detenido en la red',
  basquet: 'Pelota de básquet sobre cancha exterior',
  motor: 'Auto de competición en pista',
  mesa: 'Paleta de tenis de mesa y pelota',
  atletismo: 'Velocista en los tacos de salida',
  ruta: 'Pelotón de ciclistas sobre la ruta',
  cancha: 'Futbolista pateando bajo los focos del estadio',
});

const stories = [
  [
    'la-ultima-curva',
    'La última curva',
    'Ciclismo',
    art.ruta,
    'El pelotón entró unido a la cuesta. Al doblar, el viento cruzado abrió una distancia que nadie pudo cerrar.',
    'La carrera se decidió lejos de la meta. En el repecho final, las gregarias adelantaron una rueda y le dieron a su capitana espacio para cambiar el ritmo. Del otro lado de la curva quedaban tres kilómetros de ruta abierta.',
  ],
  [
    'antes-del-silbato',
    'Antes del silbato',
    'Fútbol',
    art.cancha,
    'La cancha se prepara mucho antes de que se enciendan las tribunas.',
    'A las seis de la tarde las líneas todavía estaban frescas. El utilero colocó los últimos conos mientras las primeras familias llegaban al alambrado. Después de una semana de lluvia, el barrio volvía a jugar en casa.',
  ],
  [
    'una-decima',
    'La distancia de una décima',
    'Atletismo',
    art.atletismo,
    'La salida de la velocista y una carrera que duró apenas doce segundos.',
    'En los tacos, la pista parece más larga. Esta vez la primera zancada salió limpia. Su entrenadora esperó a que cruzara la línea para mirar el reloj: el mejor tiempo del año por una décima.',
  ],
] as const;
const collection: Collection = {
  id: 'sports-reports',
  name: 'Crónicas',
  fields: [
    { key: 'title', name: 'Título', type: 'text', required: true },
    { key: 'disciplina', name: 'Disciplina', type: 'text' },
    { key: 'image', name: 'Fotografía', type: 'image' },
    { key: 'alt', name: 'Texto alternativo', type: 'text' },
    { key: 'summary', name: 'Bajada', type: 'longtext' },
    { key: 'body', name: 'Crónica', type: 'longtext' },
  ],
  entries: stories.map(([slug, title, disciplina, photo, summary, body]) => ({
    id: slug,
    slug,
    values: { title, disciplina, image: photo.src, alt: photo.alt, summary, body },
  })),
};
const boundPhoto = () =>
  element('img', 'Foto de la crónica', { classes: ['photo', 'news-photo'], bindings: { src: 'image', alt: 'alt' } });
const newsList = () =>
  element('collection', 'Crónicas del CMS', {
    collectionId: collection.id,
    classes: ['grid-3'],
    children: [box('collection-item', 'Crónica', 'compact', [
      boundPhoto(),
      element('p', 'Disciplina', { classes: ['eyebrow'], bindings: { text: 'disciplina' } }),
      element('h3', 'Titular', { bindings: { text: 'title' } }),
      element('p', 'Bajada', { classes: ['body-text'], bindings: { text: 'summary' } }),
      element('a', 'Leer crónica', { text: 'Leer crónica', classes: ['read-story'], bindings: { href: recordPage } }),
    ])],
  });
const bulletin = () =>
  band(
    'boletin',
    'Boletín',
    [
      group('Edición semanal', 'stack', [eyebrow('Los domingos'), heading('El deporte en tu correo.')]),
      inquiry('grada-boletin', 'Boletín de Grada', 'Suscribirme', true),
    ],
    'two-columns',
    'news-gray',
  );

export const grada: SiteTemplate = {
  id: 'grada',
  name: 'Grada',
  category: 'Medio deportivo',
  description: 'Revista deportiva con portada, categorías, tabla de posiciones y crónicas editables en el CMS.',
  cover: art.salto,
  photos: Object.values(art),
  build(name) {
    return landingPage({
      name,
      description: 'Revista deportiva con portada, categorías, tabla de posiciones y crónicas editables en el CMS.',
      theme: {
        paper: '#f8f9fa',
        ink: '#15171a',
        muted: '#515963',
        line: '#dce1e5',
        accent: '#202428',
        onAccent: '#fff',
        display: 'black',
      },
      collections: [collection],
      collectionPages: [page('report', 'Crónica', '/cronicas/', 'Crónica deportiva de la redacción.', [
        band('portada', 'Crónica', [
          element('p', 'Disciplina', { classes: ['eyebrow'], bindings: { text: 'disciplina' } }),
          element('h1', 'Titular', { classes: ['hero-title'], bindings: { text: 'title' } }),
          boundPhoto(),
          element('p', 'Bajada', { bindings: { text: 'summary' } }),
          element('p', 'Texto', { classes: ['body-text'], bindings: { text: 'body' } }),
        ], 'stack'),
        band('edicion', 'Más crónicas', [heading('Más de la edición'), newsList()]),
        bulletin(),
      ], collection.id)],
      sections: [
        band('portada', 'Primera plana', [
          group('Primera noticia', 'lead-story', [
            image(art.salto, 'jump-photo', true),
            group('Titular principal', 'stack lead-type', [
              title('El salto que cambió la final.'),
              buttonLink('Leer la edición', 'edicion'),
            ]),
          ]),
          group('Hoy', 'compact top-news', [
            eyebrow('Hoy en la redacción'),
            image(art.atletismo, 'photo rail-img'),
            copy('h3', 'La distancia de una décima'),
            image(art.motor, 'photo rail-img'),
            copy('h3', 'El motor vuelve a la pista'),
          ]),
        ], 'news-hero'),
        band('categorias', 'Categorías', [
          heading('Categorías'),
          grid(
            'Disciplinas',
            4,
            ([['Fútbol', art.futbol], ['Básquet', art.basquet], ['Motor', art.motor], [
              'Tenis de mesa',
              art.mesa,
            ]] as const).map(([label, pic]) =>
              box('figure', label, 'category-tile', [copy('figcaption', label), image(pic, 'photo category-photo')])
            ),
          ),
        ]),
        band('edicion', 'Crónicas', [heading('La fecha en tres crónicas'), newsList()]),
        section('La foto de la fecha', 'stadium', [
          image(art.cancha, 'stadium-photo'),
          wrap([
            group('Al pie de la cancha', 'stack stadium-copy', [
              eyebrow('La foto de la fecha'),
              heading('El barrio juega en casa.'),
              copy('p', 'Césped húmedo y focos encendidos. Así volvió el fútbol de noche.'),
              buttonLink('Todas las crónicas', 'edicion'),
            ]),
          ]),
        ]),
        band('posiciones', 'Resultados y posiciones', [
          group('La semana', 'compact', [
            eyebrow('En la ruta'),
            heading('El pelotón marca su ritmo.'),
            image(art.ruta, 'photo rail-img'),
          ]),
          group('Clasificación', 'stack', [
            heading('Tabla de posiciones'),
            box('table', 'Posiciones del torneo', 'positions', [box('tbody', 'Clubes', '', [
              box('tr', 'Cabecera', '', [copy('th', 'Club'), copy('th', 'PJ'), copy('th', 'Pts')]),
              ...[['Club del Prado', '7', '16'], ['Unión Este', '7', '14'], ['Centro Atlético', '7', '12'], [
                'Ribera',
                '7',
                '10',
              ]].map((row) => box('tr', row[0], '', row.map((cell) => copy('td', cell)))),
            ])]),
          ]),
        ], 'two-columns'),
        bulletin(),
      ],
      styles: {
        'hero-title': rule({
          'text-transform': 'uppercase',
          'font-size': 'clamp(2.7rem,5.4vw,5.6rem)',
          'max-width': '10ch',
        }),
        'section-title': rule({ 'font-size': 'clamp(1.8rem,3.2vw,2.8rem)' }),
        'brand-name': rule({ 'font-family': 'Georgia,serif', 'font-style': 'italic' }),
        'news-hero': rule(
          { display: 'grid', 'grid-template-columns': 'minmax(0,3fr) minmax(160px,1fr)', gap: '24px' },
          { 'grid-template-columns': '1fr' },
        ),
        'lead-story': rule({
          position: 'relative',
          isolation: 'isolate',
          background: '#eef0f2',
          display: 'grid',
          'align-items': 'center',
          'min-height': 'clamp(350px,38vw,550px)',
          overflow: 'hidden',
          padding: 'clamp(16px,3vw,42px)',
        }),
        'jump-photo': rule({
          position: 'absolute',
          top: '0',
          right: '0',
          height: '100%',
          width: '73%',
          'object-fit': 'cover',
          'object-position': 'center',
          'z-index': '-1',
        }, { width: '100%', opacity: '.48' }),
        'lead-type': rule({ 'justify-items': 'start' }),
        'rail-img': rule({ 'aspect-ratio': '2.5', 'object-fit': 'cover' }),
        'top-news': rule({ 'font-size': '.85rem' }),
        'category-tile': rule({
          display: 'grid',
          gap: '8px',
          background: '#e7ebee',
          'text-align': 'center',
          padding: '10px',
          'font-weight': '700',
          'text-transform': 'uppercase',
        }),
        'category-photo': rule({ 'aspect-ratio': '1.35' }),
        'news-photo': rule({ 'aspect-ratio': '1.8', 'object-fit': 'cover' }),
        'read-story': rule({ color: '#21282d', 'font-weight': '700' }),
        stadium: rule({
          position: 'relative',
          isolation: 'isolate',
          color: '#fff',
          background: '#101317',
          padding: 'clamp(90px,13vw,185px) 0 50px',
        }),
        'stadium-photo': rule({
          position: 'absolute',
          inset: '0',
          width: '100%',
          height: '100%',
          'object-fit': 'cover',
          opacity: '.54',
          'z-index': '-1',
        }),
        'stadium-copy': rule({ 'max-width': '560px' }),
        'news-gray': rule({ background: '#e7ebef' }),
        positions: rule({
          width: '100%',
          'text-align': 'left',
          'border-spacing': '0 12px',
          'font-variant-numeric': 'tabular-nums',
        }),
      },
      navigation: [['#portada', 'Portada'], ['#edicion', 'Crónicas'], ['#boletin', 'Boletín']],
      footer: {
        tagline: 'Medio deportivo',
        description: 'Revista deportiva con portada, categorías, tabla de posiciones y crónicas editables en el CMS.',
        groups: [
          { title: 'Explorar', links: [['#portada', 'Portada'], ['#edicion', 'Crónicas'], ['#boletin', 'Boletín']] },
          { title: 'La redacción', lines: ['Periodismo deportivo independiente', 'Edición de fin de semana'] },
        ],
      },
    });
  },
};
