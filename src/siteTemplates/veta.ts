import type { Collection } from '../model';
import { withCardHover } from '../siteInteractiveComponents';
import { cmsList, cmsPhoto, cmsText, photoValues, recordLink } from './cms';
import { assembleTemplate, box, copy, image, link, page, rule, section, wrap, type SiteTemplate } from './structure';
import { band, body, buttonLink, eyebrow, grid, group, heading, inquiry, landingStyles, metric, photography, title } from './landing';

const art = photography('veta', {
  salon: 'Un sofá de piedra y una biblioteca de madera frente al ventanal del salón',
  cocina: 'Isla de madera y taburetes de roble en una cocina luminosa',
  entrada: 'Espejo circular y una planta sobre una consola de entrada',
  comedor: 'Comedor de roble abierto hacia el jardín',
  hotel: 'Sala de lectura de un pequeño hotel con arcos de piedra',
  patio: 'Piscina de un patio privado entre paredes cubiertas de enredaderas',
});
const ochre = '#86602e';
const works = [
  {
    slug: 'casa-jacaranda', title: 'Casa Jacarandá', location: 'Carrasco', surface: '164 m²', photo: art.comedor, reference: art.cocina, featured: true,
    summary: 'Una única mesa de roble organiza la cocina, el comedor y las tardes largas junto al jardín.',
    story: 'La reforma abrió el comedor hacia el jardín y concentró el guardado en un solo frente. La mesa de roble se dibujó junto con la isla de cocina para dejar lugar al paso y seguir cocinando cuando hay gente sentada.',
  },
  {
    slug: 'posada-del-mercado', title: 'Posada del Mercado', location: 'Ciudad Vieja', surface: '310 m²', photo: art.hotel, reference: art.salon, featured: false,
    summary: 'Recuperamos los arcos originales y repartimos la luz con carpinterías de fresno y telas de lino.',
    story: 'La sala de lectura se organizó a partir de los vanos existentes. Las carpinterías de fresno dejan a la vista la piedra y agrupan los libros junto a los asientos. Las cortinas de lino filtran la luz de la tarde para que el espacio pueda usarse durante todo el día.',
  },
  {
    slug: 'patio-de-ana', title: 'El patio de Ana', location: 'La Floresta', surface: '78 m²', photo: art.patio, reference: art.entrada, featured: false,
    summary: 'Agua, sombra y vegetación vuelven habitable un patio de verano, desde el desayuno hasta la noche.',
    story: 'Conservamos las enredaderas y trazamos la piscina junto al muro para liberar el centro del patio. Un camino continuo une la salida de la casa con el agua. La sombra de la vegetación permite sentarse afuera incluso en las horas más calurosas.',
  },
];

const projects: Collection = {
  id: 'veta-projects',
  name: 'Proyectos',
  fields: [
    { key: 'title', name: 'Nombre del proyecto', type: 'text', required: true },
    { key: 'location', name: 'Ubicación', type: 'text', required: true },
    { key: 'surface', name: 'Superficie', type: 'text', required: true },
    { key: 'image', name: 'Foto de portada', type: 'image', required: true },
    { key: 'alt', name: 'Texto alternativo de portada', type: 'text', required: true },
    { key: 'summary', name: 'Resumen de la obra', type: 'longtext', required: true },
    { key: 'story', name: 'Historia de la obra', type: 'longtext', required: true },
    { key: 'galleryImage', name: 'Foto de referencia', type: 'image', required: true },
    { key: 'galleryAlt', name: 'Texto alternativo de referencia', type: 'text', required: true },
    { key: 'featured', name: 'Destacar en la columna principal', type: 'switch' },
  ],
  entries: works.map(({ slug, title, location, surface, photo, reference, summary, story, featured }) => ({
    id: slug,
    slug,
    values: {
      title, location, surface, ...photoValues(photo), summary, story, featured: String(featured),
      galleryImage: reference.src, galleryAlt: reference.alt,
    },
  })),
};

function projectMetadata() {
  return box('p', 'Ubicación y superficie', 'eyebrow', [
    cmsText('span', 'Ubicación', 'location'), copy('span', ' · '), cmsText('span', 'Superficie', 'surface'),
  ]);
}

function projectCard() {
  return withCardHover(box('article', 'Proyecto', 'compact', [
    cmsPhoto('Foto de portada', 'photo work-photo'),
    cmsText('h3', 'Nombre del proyecto', 'title', 'work-title'),
    projectMetadata(),
    box('details', 'Leer el proyecto', 'disclosure', [
      copy('summary', 'Leer el proyecto', 'summary-label'),
      cmsText('p', 'Resumen de la obra', 'summary', 'body-text disclosure-answer'),
    ]),
    recordLink('Ver proyecto completo', 'footer-link veta-project-link'),
  ]));
}

function projectPage() {
  return page('veta-project-page', 'Proyecto', '/proyectos/', 'Obras de arquitectura interior de Veta.', [
    section('Portada de la obra', 'veta-hero', [
      wrap([
        projectMetadata(),
        cmsText('h1', 'Nombre del proyecto', 'title', 'hero-title'),
        cmsText('p', 'Resumen de la obra', 'summary', 'body-text'),
      ], 'center'),
      cmsPhoto('Foto de portada', 'photo panorama', { eager: true }),
    ]),
    band('obra', 'Historia de la obra', [
      group('La obra', 'stack', [
        heading('Sobre la obra'),
        cmsText('p', 'Historia de la obra', 'story', 'body-text'),
        link('Volver al inicio', 'home', 'footer-link veta-project-link'),
      ]),
      box('figure', 'Referencia visual del estudio', 'compact veta-project-figure', [
        cmsPhoto('Foto de referencia', 'photo work-photo', {
          src: 'galleryImage', alt: 'galleryAlt',
        }),
        copy('figcaption', 'Referencia visual del estudio', 'eyebrow'),
      ]),
    ], 'two-columns'),
  ], projects.id);
}

export const veta: SiteTemplate = {
  id: 'veta', name: 'Veta', category: 'Interiorismo', description: 'Portfolio de interiorismo con una selección de obras, materiales y servicios de estudio.',
  cover: art.salon, photos: Object.values(art),
  build(name) {
    const home = page('home', 'Inicio', '/', 'Interiores para vivir despacio. Obras, servicios y consultas del estudio.', [
      section('Portada', 'veta-hero', [wrap([title('Donde el diseño se vuelve hogar.'), body('Arquitectura e interiorismo que se entienden con la luz, el lugar y tu manera de vivir.')], 'center'), image(art.salon, 'photo panorama', true)]),
      section('El oficio', 'credentials', [wrap([copy('span', 'Estudio independiente'), copy('span', 'Arquitectura interior'), copy('span', 'Diseño de mobiliario'), copy('span', 'Montevideo · Uruguay')], 'credit-row')]),
      band('estudio', 'Sobre el estudio', [group('Nuestra mirada', 'stack', [eyebrow('El estudio'), heading('Una casa pensada desde adentro.'), body('Empezamos por observar cómo entra la luz y cómo se usa cada ambiente. A partir de ahí dibujamos, elegimos los materiales y acompañamos la obra hasta el último detalle.')]), group('Dos interiores', 'paired', [image(art.cocina, 'photo interior-a'), image(art.entrada, 'photo interior-b')])], 'two-columns'),
      band('trayectoria', 'Trayectoria', [metric('15 años', 'de experiencia en obra'), metric('50+', 'casas y espacios terminados'), metric('10', 'oficios en colaboración')], 'grid-3 metrics'),
      band('servicios', 'Servicios', [eyebrow('Lo que hacemos'), heading('Tres maneras de dar forma a una idea.'), grid('Especialidades', 3, [
        ['Arquitectura interior', 'Distribución, iluminación y materiales, pensados como un conjunto.'], ['Reforma integral', 'Desde el primer plano hasta la coordinación de los oficios.'], ['Mobiliario a medida', 'Carpinterías y piezas únicas para espacios que piden otra escala.'],
      ].map(([label, text]) => box('article', label, 'service', [copy('h3', label, 'work-title'), body(text)])))]),
      band('obras', 'Obras recientes', [
        group('Columna izquierda', 'stack', [
          eyebrow('Obras recientes'), heading('Una selección de nuestros espacios.'),
          cmsList(projects, projectCard(), { classes: 'stack', filter: { field: 'featured', value: 'true' } }),
          buttonLink('Hablemos de tu casa', 'contacto'),
        ]),
        cmsList(projects, projectCard(), { classes: 'stack', filter: { field: 'featured', value: 'false' } }),
      ], 'two-columns works'),
      band('contacto', 'Contacto', [group('Contacto del estudio', 'stack', [eyebrow('Nuevos proyectos'), heading('¿Qué espacio tenés en mente?'), body('Contanos dónde está, qué te gustaría cambiar y cuándo imaginás empezar.')]), inquiry('veta-contacto', 'Consulta de interiorismo', 'Enviar consulta')], 'two-columns'),
    ]);
    return assembleTemplate(name, { paper: '#fff', ink: '#292621', muted: '#595650', line: '#dedad1', accent: ochre, onAccent: '#fff', display: 'editorial' }, {
      ...landingStyles(ochre),
      'site-header': rule({ 'border-bottom': '0', background: '#fff' }), 'brand-name': rule({ 'font-family': 'sans-serif', 'font-size': '1.45rem', 'letter-spacing': '.09em', 'text-transform': 'uppercase', 'font-weight': '700' }),
      'hero-title': rule({ 'font-size': 'clamp(2.9rem,6.8vw,6rem)' }), 'site-cta': rule({ 'border-radius': '0' }),
      'veta-hero': rule({ display: 'grid', gap: 'clamp(25px,4vw,64px)', 'padding-top': 'clamp(46px,7vw,110px)' }),
      panorama: rule({ height: 'clamp(240px,41vw,610px)', 'object-position': 'center 60%' }),
      credentials: rule({ background: '#292825', color: '#f0e6d6' }),
      'credit-row': rule({ display: 'flex', 'justify-content': 'space-around', 'flex-wrap': 'wrap', gap: '10px 24px', 'padding-block': '20px', 'font-family': 'Georgia, serif', 'font-size': '.94rem' }),
      paired: rule({ display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '12px', 'align-items': 'start' }),
      'interior-a': rule({ 'aspect-ratio': '3/4' }), 'interior-b': rule({ 'aspect-ratio': '3/4', 'margin-top': '20%' }),
      metrics: rule({ 'text-align': 'center', 'border-block': '1px solid #dedad1', 'padding-block': '26px' }),
      service: rule({ border: '1px solid #e4ded4', padding: 'clamp(20px,3vw,42px)', display: 'grid', gap: '14px' }),
      'work-title': rule({ 'font-family': 'Georgia, serif', 'font-size': 'clamp(1.5rem,2.2vw,2.2rem)', 'font-weight': '400', 'line-height': '1.1' }),
      works: rule({ 'align-items': 'start' }), 'work-photo': rule({ 'aspect-ratio': '4 / 3' }),
      'veta-project-figure': rule({ margin: '0' }),
      'veta-project-link': rule({ width: 'fit-content', color: ochre, 'font-size': '.94rem' }),
    }, [home, projectPage()], [['#estudio', 'Estudio'], ['#servicios', 'Servicios'], ['#obras', 'Obras'], ['#contacto', 'Contacto']], {
      tagline: 'Arquitectura e interiorismo', description: 'Estudio independiente de arquitectura interior en Montevideo.',
      groups: [{ title: 'Explorar', links: [['#estudio', 'El estudio'], ['#obras', 'Obras seleccionadas']] }, { title: 'Visitas con cita', lines: ['Cordón, Montevideo', 'Lunes a viernes · 09 a 18 h'], links: [['#contacto','Escribir al estudio']] }],
    }, [projects]);
  },
};
