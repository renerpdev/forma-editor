import type { Collection, ElementNode } from '../model';
import { withCardHover } from '../siteInteractiveComponents';
import { cmsList, cmsPhoto, cmsText, photoValues, recordLink } from './cms';
import type { Photo } from './media';
import { box, copy, image, link, page, rule, section, type SiteTemplate, wrap } from './structure';
import {
  band,
  body,
  buttonLink,
  datedChoiceForm,
  eyebrow,
  grid,
  group,
  heading,
  inquiry,
  landingPage,
  metric,
  photography,
  slideShow,
  title,
} from './landing';

const art = photography('atolon', {
  isla: 'Atolón turquesa con pasarela de madera y bungalows',
  villa: 'Villa de madera y piscina tropical',
  coral: 'Casa de coral con arcos y vegetación',
  bambu: 'Cabaña de bambú rodeada de vegetación',
  playa: 'Ecohotel frente a una playa de agua turquesa',
  arrecife: 'Buceo sobre un arrecife de coral',
  laguna: 'Barca de pescadores en una laguna azul',
  desayuno: 'Frutas tropicales servidas en una terraza',
});

const stays: Collection = {
  id: 'atolon-stays',
  name: 'Alojamientos',
  fields: [
    { key: 'title', name: 'Nombre', type: 'text', required: true },
    { key: 'image', name: 'Fotografía principal', type: 'image' },
    { key: 'alt', name: 'Texto alternativo principal', type: 'text' },
    { key: 'detailImage', name: 'Fotografía del entorno', type: 'image' },
    { key: 'detailAlt', name: 'Texto alternativo del entorno', type: 'text' },
    { key: 'price', name: 'Tarifa orientativa', type: 'text' },
    { key: 'summary', name: 'Descripción breve', type: 'longtext' },
    { key: 'body', name: 'Descripción del alojamiento', type: 'longtext' },
    { key: 'amenities', name: 'Instalaciones y servicios', type: 'longtext' },
  ],
  entries: ([
    [
      'villa-mangle', 'Villa Mangle', art.villa, art.isla,
      'Desde USD 165', 'Piscina privada y terraza de madera.',
      'La terraza conecta la piscina con el interior de la villa. Después de un chapuzón podés salir a recorrer la isla por la pasarela de madera.',
      'Piscina privada, terraza de madera y espacio exterior para descansar.',
    ],
    [
      'casa-coral', 'Casa Coral', art.coral, art.laguna,
      'Desde USD 128', 'Un patio blanco a pocos pasos del pueblo.',
      'Los arcos dan al patio, un lugar para descansar a la sombra después de recorrer el pueblo. Si salís temprano, podés acercarte al muelle a ver cómo vuelven las barcas.',
      'Patio interior y galería a la sombra.',
    ],
    [
      'refugio-bambu', 'Refugio Bambú', art.bambu, art.isla,
      'Desde USD 96', 'Silencio y senderos en el bosque costero.',
      'La cabaña queda entre la vegetación del bosque costero. Desde allí podés recorrer los senderos a pie y seguir hasta la pasarela sobre el agua.',
      'Cabaña de bambú y acceso a los senderos del bosque costero.',
    ],
    [
      'orilla-azul', 'Orilla Azul', art.playa, art.arrecife,
      'Desde USD 185', 'Habitaciones frente a la barrera de coral.',
      'La playa queda frente al alojamiento. Si querés conocer el arrecife, consultá por una salida con guía y el mejor horario según la marea.',
      'Acceso directo a la playa y habitaciones frente al mar.',
    ],
  ] satisfies [string, string, Photo, Photo, string, string, string, string][]).map(([slug, title, photo, detail, price, summary, body, amenities]) => ({
    id: slug, slug,
    values: { title, ...photoValues(photo), detailImage: detail.src, detailAlt: detail.alt, price, summary, body, amenities },
  })),
};

const diary: Collection = {
  id: 'atolon-diary',
  name: 'Diario de viaje',
  fields: [
    { key: 'title', name: 'Título', type: 'text', required: true },
    { key: 'category', name: 'Tema', type: 'text' },
    { key: 'image', name: 'Fotografía', type: 'image' },
    { key: 'alt', name: 'Texto alternativo', type: 'text' },
    { key: 'summary', name: 'Descripción breve', type: 'longtext' },
    { key: 'body', name: 'Crónica', type: 'longtext' },
  ],
  entries: ([
    [
      'el-arrecife-al-amanecer', 'El arrecife al amanecer', art.arrecife,
      'Mar abierto', 'Cómo acompañar el ritmo de la laguna.',
      'Salimos con la primera luz. El agua calma dejó ver el coral desde la barca, antes de bajar con el guía.\n\nEl guía esperó a que cambiara la corriente para elegir dónde entrar. Una vez en el agua, nos señaló un grupo de peces pequeños que se movía entre las sombras del arrecife. Al volver, el sol ya iluminaba toda la laguna.',
    ],
    [
      'una-vuelta-por-el-muelle', 'Una vuelta por el muelle', art.laguna,
      'Vida local', 'Un paseo para mirar cómo vuelve la pesca.',
      'Las barcas llegan de a una. Cerca del muelle, las cocinas arman la carta del mediodía con la pesca de esa mañana.\n\nNos quedamos un rato mirando cómo recogían las redes. Después seguimos a pie por la costa y volvimos al mediodía, cuando ya habían escrito los platos del día en la pizarra.',
    ],
    [
      'desayuno-bajo-las-palmeras', 'Desayuno bajo las palmeras', art.desayuno,
      'Sabores', 'Fruta fresca, pan y una mañana sin reloj.',
      'La mesa se arma temprano en la terraza. Hay papaya, coco recién abierto y pan tibio del pueblo.\n\nEsa mañana desayunamos a la sombra mientras se secaban las tablas de la terraza. Cuando llegó el último café, las primeras personas ya iban camino a la playa.',
    ],
  ] satisfies [string, string, Photo, string, string, string][]).map(([slug, title, photo, category, summary, body]) => ({
    id: slug, slug,
    values: { title, ...photoValues(photo), category, summary, body },
  })),
};

function stayRequest() {
  return datedChoiceForm('atolon-estadia', 'Solicitud de estadía', 'Alojamiento', [],
    'Consultar disponibilidad', ['Llegada', 'Salida'], stays.id);
}

function collectionCard(name: string, note: ElementNode, actions: ElementNode[]) {
  return withCardHover(box('article', name, 'art-card', [
    cmsPhoto('Fotografía', 'photo card-image'),
    group(name, 'compact card-copy', [
      note,
      cmsText('h3', 'Título', 'title', 'card-title'),
      cmsText('p', 'Descripción breve', 'summary', 'body-text'),
      ...actions,
    ]),
  ]));
}

const stayPage = () => page('atolon-stay', 'Alojamiento', '/alojamientos/', 'Alojamiento en la isla.', [
  band('portada', 'Alojamiento', [
    eyebrow('Alojamientos'),
    cmsText('h1', 'Nombre', 'title', 'hero-title'),
    cmsText('p', 'Descripción breve', 'summary', 'body-text'),
    grid('Fotografías del alojamiento', 2, [
      cmsPhoto('Fotografía principal', 'photo stay-photo', { eager: true }),
      cmsPhoto('Fotografía del entorno', 'photo stay-photo', { src: 'detailImage', alt: 'detailAlt' }),
    ]),
    cmsText('p', 'Descripción del alojamiento', 'body', 'body-text'),
    group('Instalaciones y servicios', 'compact', [
      heading('Instalaciones y servicios'),
      cmsText('p', 'Instalaciones y servicios', 'amenities', 'body-text'),
    ]),
    group('Tarifa orientativa', 'compact', [
      heading('Tarifa orientativa'),
      cmsText('p', 'Tarifa', 'price', 'body-text'),
      body('El anfitrión confirma el precio y la disponibilidad para tus fechas.'),
    ]),
    buttonLink('Consultar estadía', 'reservas'),
  ]),
  band('reservas', 'Solicitud de estadía', [
    heading('Consultá por tu estadía'),
    stayRequest(),
    link('Volver al inicio', 'home', 'detail-link'),
  ], 'stack', 'pale'),
], stays.id);

const diaryPage = () => page('atolon-story', 'Crónica', '/diario/', 'Crónica del diario de viaje de Atolón.', [
  band('portada', 'Crónica', [
    cmsText('p', 'Tema', 'category', 'eyebrow'),
    cmsText('h1', 'Título', 'title', 'hero-title'),
    cmsText('p', 'Descripción breve', 'summary', 'body-text'),
    cmsPhoto('Fotografía', 'photo diary-photo', { eager: true }),
    cmsText('p', 'Crónica', 'body', 'body-text'),
    link('Volver al inicio', 'home', 'detail-link'),
  ]),
], diary.id);

export const atolon: SiteTemplate = {
  id: 'atolon',
  name: 'Atolón',
  category: 'Alojamientos',
  description: 'Selección de alojamientos tropicales con consulta de estadía, guías y relatos de viajeros.',
  cover: art.isla,
  photos: Object.values(art),
  build(name) {
    return landingPage({
      name,
      description: 'Selección de alojamientos tropicales con consulta de estadía, guías y relatos de viajeros.',
      theme: {
        paper: '#fff',
        ink: '#16282b',
        muted: '#435d63',
        line: '#dbe9e9',
        accent: '#007990',
        onAccent: '#fff',
        display: 'sans',
      },
      collections: [stays, diary],
      collectionPages: [stayPage(), diaryPage()],
      sections: [
        section('Portada y consulta', 'island-hero', [
          image(art.isla, 'photo island-view', true),
          wrap([
            group('Buscar una estadía', 'booking-box', [
              title('¡Buen día, isla!'),
              body('Elegí dónde despertar en tu próxima escapada al océano.'),
              stayRequest(),
            ]),
          ]),
        ], { id: 'reservas' }),
        band('ventajas', 'Por qué elegirnos', [
          heading('¿Por qué viajar con Atolón?'),
          grid('Ventajas', 3, [
            metric('Directo', 'Hablá con el anfitrión'),
            metric('Local', 'Guías que viven en la isla'),
            metric('A tu ritmo', 'Estadías flexibles'),
          ]),
        ], 'center'),
        band('alojamientos', 'Alojamientos', [
          heading('Dónde quedarse'),
          cmsList(stays, collectionCard('Alojamiento', cmsText('p', 'Tarifa orientativa', 'price', 'eyebrow'), [
            buttonLink('Consultar estadía', 'reservas'),
            recordLink('Ver alojamiento', 'detail-link'),
          ]), { classes: 'grid-4' }),
        ]),
        section('Explorar el arrecife', 'reef-banner', [
          image(art.arrecife, 'reef-photo'),
          wrap([
            group('Experiencias', 'stack banner-copy', [
              eyebrow('Diario de la isla'),
              heading('Explorá el arrecife.'),
              copy(
                'p',
                'Una salida en grupo chico hacia el borde de la laguna. El guía local elige el punto de inmersión según la marea.',
              ),
              buttonLink('Ver las crónicas', 'diario'),
            ]),
          ]),
        ], { id: 'explorar' }),
        band('diario', 'Diario de viaje', [
          heading('Notas desde la isla'),
          cmsList(diary, collectionCard('Crónica', cmsText('p', 'Tema', 'category', 'eyebrow'), [
            recordLink('Leer crónica', 'disclosure summary-label story-link'),
          ]), { classes: 'grid-3' }),
        ]),
        band(
          'viajeros',
          'Experiencias',
          [
            heading('Postales de viajeros'),
            slideShow(
              'Cartas desde la isla',
              [
                '“La pasarela a primera hora fue mi lugar favorito.” — Marina',
                '“Nos quedamos dos noches más para volver a salir al arrecife.” — Julián',
              ].map((quote) => copy('blockquote', quote, 'island-quote')),
            ),
          ],
          'stack',
          'pale',
        ),
        band('boletin', 'Novedades', [
          image(art.playa, 'photo letter-image'),
          group('Cartas de viaje', 'stack', [
            heading('Noticias para tu próxima escapada'),
            inquiry('atolon-boletin', 'Cartas de la isla', 'Suscribirme', true),
          ]),
        ], 'two-columns'),
      ],
      styles: {
        'site-header': rule({ background: '#036e91', color: '#fff', 'border-bottom': '0' }),
        'brand-name': rule({ 'font-weight': '700', 'text-transform': 'uppercase', 'font-size': '1.45rem' }),
        'hero-title': rule({ color: '#007eaa', 'font-size': 'clamp(2.3rem,4vw,4.2rem)', 'font-weight': '700' }),
        'section-title': rule({ 'font-size': 'clamp(1.9rem,3.4vw,3.1rem)', 'font-weight': '700' }),
        'island-view': rule({ height: 'clamp(280px,42vw,620px)' }),
        'booking-box': rule({
          position: 'relative',
          'max-width': '1100px',
          'margin-inline': 'auto',
          'margin-top': '-75px',
          background: '#fff',
          padding: 'clamp(20px,3vw,40px)',
          'border-radius': '22px',
          'box-shadow': '0 12px 34px #15556420',
          display: 'grid',
          gap: '8px',
        }),
        'booking-fields': rule({
          'grid-template-columns': 'repeat(4,minmax(0,1fr)) auto',
          'align-items': 'end',
          gap: '12px',
          'max-width': 'none',
        }, { 'grid-template-columns': '1fr 1fr' }),
        'form-input': rule({ 'font-size': '.9rem' }),
        'card-image': rule({ 'aspect-ratio': '1.38', 'border-radius': '12px' }),
        'card-copy': rule({ padding: '15px 0' }),
        'detail-link': rule({ color: '#007990', 'justify-self': 'start', 'font-weight': '700' }),
        'story-link': rule({ color: 'inherit', 'padding-block': '10px', 'text-decoration': 'none' }),
        'stay-photo': rule({ 'aspect-ratio': '1.55', 'border-radius': '12px' }),
        'diary-photo': rule({ 'aspect-ratio': '2.2', 'border-radius': '12px', 'max-height': '540px' }),
        'reef-banner': rule({
          position: 'relative',
          isolation: 'isolate',
          overflow: 'hidden',
          background: '#08393e',
          color: '#fff',
          padding: 'clamp(48px,8vw,110px) 0',
        }),
        'reef-photo': rule({
          position: 'absolute',
          inset: '0',
          width: '100%',
          height: '100%',
          'object-fit': 'cover',
          opacity: '.42',
          'z-index': '-1',
        }),
        'banner-copy': rule({ 'max-width': '43ch' }),
        eyebrow: rule({ color: 'inherit', 'font-weight': '700', 'font-size': '.83rem' }),
        pale: rule({ background: '#ebf7f8' }),
        'island-quote': rule({
          'font-size': 'clamp(1.2rem,2.2vw,2.2rem)',
          padding: '25px',
          background: '#fff',
          'border-radius': '14px',
        }),
        'letter-image': rule({ 'aspect-ratio': '1.8', 'border-radius': '18px' }),
        'site-footer': rule({ background: '#101a1f', color: '#f2faf9' }),
      },
      navigation: [['#alojamientos', 'Alojamientos'], ['#explorar', 'La isla'], ['#diario', 'Diario'], [
        '#boletin',
        'Novedades',
      ]],
      footer: {
        tagline: 'Alojamientos',
        description: 'Selección de alojamientos tropicales con consulta de estadía, guías y relatos de viajeros.',
        groups: [
          {
            title: 'Explorar',
            links: [['#alojamientos', 'Alojamientos'], ['#explorar', 'La isla'], ['#diario', 'Diario'], [
              '#boletin',
              'Novedades',
            ]],
          },
          {
            title: 'Atención al viajero',
            lines: ['Cada anfitrión confirma sus fechas y condiciones.', 'Consultas por correo.'],
          },
        ],
      },
    });
  },
};
