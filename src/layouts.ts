import { element, type ElementNode, type Kind } from './model';
import { nativeSiteNavbar } from './siteNavbar';

export interface SectionTemplate {
  id: string;
  label: string;
  build: () => ElementNode;
}

function box(name: string, parts: string, children: ElementNode[], kind: Kind = 'div') {
  return element(kind, name, { attrs: { 'data-layout-part': parts }, children });
}
function text(kind: Kind, name: string, value: string, parts: string) {
  return element(kind, name, { text: value, attrs: { 'data-layout-part': parts } });
}
function title(value: string, kind: 'h1' | 'h2' | 'h3' = 'h2') {
  return text(kind, 'Título', value, { h1: 'title', h2: 'heading', h3: 'subhead' }[kind]);
}
const copy = (value: string) => text('p', 'Párrafo', value, 'copy');
const small = (value: string) => text('p', 'Texto secundario', value, 'small');
function link(value: string, parts = 'nav-link') {
  return element('a', 'Enlace', { text: value, attrs: { href: '#', 'data-layout-part': parts } });
}
const action = (value = 'Comenzar') => link(value, 'action');

function image(name = 'Imagen', shape = '') {
  return element('img', name, { attrs: { alt: '', 'data-forma-layout-media': 'true', 'data-layout-part': ('media ' + shape).trim() } });
}
function section(children: ElementNode[], parts = '', kind: Kind = 'section') {
  return box('Sección', ('section ' + parts).trim(), [box('Contenido de la sección', 'wrap', children)], kind);
}
function intro(heading: string, description: string) {
  return box('Introducción', 'stack center lead tight', [title(heading), copy(description)]);
}
function bullets(items: string[]) {
  return box('Lista', 'bullets', items.map((item) => box('Elemento de lista', 'bullet', [text('span', 'Texto', item, 'small')], 'li')), 'ul');
}
function navigation(labels: string[]) {
  return box('Enlaces de navegación', 'row middle', labels.map((label) => link(label)), 'nav');
}
function navbar(variant: 'left' | 'center' | 'minimal') {
  const group = (labels: string[]) => box('Grupo de enlaces', 'row middle navbar-links', labels.map(label => link(label)));
  const items = variant === 'center' ? [group(['Inicio', 'Servicios']), group(['Artículos', 'Contacto'])]
    : variant === 'left' ? [group(['Inicio', 'Servicios', 'Artículos', 'Contacto']), action()]
    : ['Inicio', 'Acerca de', 'Contacto'].map(label => link(label));
  return nativeSiteNavbar({
    brand: [link('Nombre de marca', 'brand')], items,
    root: { attrs: { 'data-layout-part': 'section bar', 'data-navbar-layout': variant } },
    inner: { attrs: { 'data-layout-part': 'wrap row between' } },
    navigation: { attrs: { 'data-layout-part': 'row middle' } },
  });
}

function input(name: string, type: string, placeholder: string, label: string) {
  return element('input', label, { attrs: { name, type, placeholder, 'aria-label': label, required: 'true', 'data-layout-part': 'control' } });
}
function submit(value: string) {
  // A button in a form submits by default. Leave its appearance open to author classes.
  return element('button', 'Botón de envío', { text: value, attrs: { 'data-layout-part': 'action' } });
}
function subscribe() {
  return box('Formulario de suscripción', 'inline-form', [input('email', 'email', 'Tu correo electrónico', 'Correo electrónico'), submit('Suscribirme')], 'form');
}
function contact() {
  const field = (name: string, control: ElementNode) =>
    box('Campo de ' + name.toLowerCase(), 'field', [text('span', 'Etiqueta', name, 'small'), control], 'label');
  return box('Formulario de contacto', 'stack form', [
    field('Nombre', input('nombre', 'text', 'Tu nombre', 'Nombre')),
    field('Correo electrónico', input('email', 'email', 'nombre@example.com', 'Correo electrónico')),
    field('Mensaje', element('textarea', 'Mensaje', { attrs: { name: 'mensaje', rows: '4', placeholder: 'Escribe tu mensaje', 'aria-label': 'Mensaje', 'data-layout-part': 'control' } })),
    submit('Enviar mensaje'),
  ], 'form');
}

function hero(variant: 'left' | 'right' | 'stack' | 'text' | 'subscribe') {
  const centered = variant === 'stack' || variant === 'text';
  const content = box('Texto del hero', centered ? 'stack center lead' : 'stack', [
    title('Título principal de la página', 'h1'),
    copy('Presenta tu producto o servicio con una frase que explique qué ofrece y para quién es.'),
    variant === 'subscribe' ? subscribe() : action(),
  ]);
  const photo = image('Imagen principal');
  if (variant === 'text') return section([content]);
  if (variant === 'stack') return section([content, box('Imagen del hero', 'stacked-media', [photo])]);
  return section([box('Columnas del hero', 'split', variant === 'right' ? [photo, content] : [content, photo])]);
}

function post(row: boolean, item = 1) {
  return box('Artículo', row ? 'list-row lined' : 'stack', [
    image('Portada del artículo'),
    box('Contenido del artículo', 'stack tight', [small('Categoría'), title('Título del artículo ' + item, 'h3'),
      copy('Escribe una breve introducción al artículo.'), link('Leer artículo', 'text-link')]),
  ], 'article');
}
function blog(row: boolean) {
  return section([intro('Últimos artículos', 'Presenta las novedades de tu blog.'),
    box(row ? 'Lista de artículos' : 'Artículos en columnas', row ? 'list' : 'grid', [1, 2, 3].map((n) => post(row, n)))], 'white');
}
function cmsBlog() {
  const record = post(false);
  record.kind = 'collection-item';
  record.name = 'Plantilla de registro';
  const list = box('Lista CMS', 'grid', [record], 'collection');
  return section([intro('Artículos de la colección', 'Introduce el contenido de esta colección.'), list], 'white');
}
function services(rows: boolean) {
  const cards = [1, 2, 3].map((n) => {
    const heading = title('Nombre del servicio ' + n, 'h3');
    const description = copy('Describe el servicio y el beneficio que aporta.');
    return rows ? box('Servicio', 'split lined', [heading, description])
      : box('Servicio', 'stack card', [heading, description, link('Ver servicio', 'text-link')]);
  });
  return section([intro('Nuestros servicios', 'Resume cómo puedes ayudar a tus clientes.'), box('Servicios', rows ? 'list' : 'grid', cards)]);
}
function team(circles: boolean) {
  const profiles = [1, 2, 3].map(() => box('Perfil', circles ? 'stack center' : 'stack card', [
    image('Foto de perfil', circles ? 'avatar profile-photo' : ''),
    box('Datos del perfil', circles ? 'stack center tight' : 'stack tight', [
      title('Nombre y apellido', 'h3'), small('Cargo en la empresa'), copy('Añade una breve biografía.'),
    ]),
  ], 'article'));
  return section([intro('Nuestro equipo', 'Presenta a las personas detrás del proyecto.'), box('Perfiles', 'grid', profiles)]);
}
function logos(withQuote: boolean) {
  const marks = box('Marcas', 'logos', ['Marca A', 'Marca B', 'Marca C', 'Marca D'].map((name) => text('span', 'Nombre de marca', name, 'brand')));
  return section(withQuote ? [box('Cita y marcas', 'split', [text('blockquote', 'Cita', 'Una frase sobre la colaboración con estas marcas.', 'quote'), marks])]
    : [intro('Marcas que nos acompañan', 'Añade aquí tus clientes o colaboradores.'), marks], 'white');
}
function gallery(featured: boolean) {
  const images = Array.from({ length: featured ? 2 : 6 }, () => image('Imagen de galería'));
  const photos = featured ? box('Galería destacada', 'split', [image('Imagen destacada', 'square'), box('Fotos secundarias', 'list', images)])
    : box('Mosaico', 'grid gallery-grid', images);
  return section([intro('Galería', 'Presenta una selección de imágenes de tu proyecto.'), photos]);
}
function features() {
  return section([box('Imagen y ventajas', 'split', [image('Imagen de la sección'),
    box('Ventajas', 'stack wide-gap', [title('Características principales'),
      ...[1, 2, 3].map((n) => box('Característica', 'stack tight lined', [title('Característica ' + n, 'h3'), copy('Explica cómo funciona y qué aporta.')]))])])]);
}
function metrics() {
  return section([box('Indicadores', 'grid', ['00%', '00+', '00k'].map((value) => box('Indicador', 'stack center tight', [
    text('p', 'Valor', value, 'metric'), small('Nombre del indicador'),
  ])))], 'white');
}
function comparison() {
  const cell = (value: string, heading: boolean) => element(heading ? 'th' : 'td', heading ? 'Encabezado de columna' : 'Celda', {
    text: value, attrs: { 'data-layout-part': 'cell', ...(heading ? { scope: 'col' } : {}) },
  });
  const rows = [['Característica', 'Opción A', 'Opción B'], ['Característica 1', 'Detalle', 'Detalle'], ['Característica 2', 'Detalle', 'Detalle'], ['Característica 3', 'Detalle', 'Detalle']];
  const table = box('Tabla', 'table', [box('Filas', '', rows.map((row, i) =>
    box('Fila', '', row.map((value) => cell(value, i === 0)), 'tr')), 'tbody')], 'table');
  return section([intro('Comparativa', 'Compara las características de tus opciones.'), box('Contenedor de tabla', 'scroll-table', [table])]);
}
function pricing(single: boolean) {
  const plan = (name: string) => box('Plan', 'stack card', [title(name, 'h3'), text('p', 'Precio', '$00', 'metric'), small('Por mes'),
    bullets(['Beneficio del plan', 'Beneficio del plan', 'Beneficio del plan']), action('Elegir plan')], 'article');
  if (single) return section([box('Plan destacado', 'split', [box('Descripción', 'stack', [title('Elige tu plan'), copy('Explica qué incluye tu oferta y a quién está dirigida.')]), plan('Nombre del plan')])]);
  return section([intro('Planes y precios', 'Introduce las opciones disponibles.'), box('Planes', 'grid', ['Plan inicial', 'Plan estándar', 'Plan avanzado'].map(plan))]);
}
function byline() {
  return box('Autoría', 'row', [image('Foto del autor', 'avatar byline-photo'),
    box('Datos del autor', 'stack tight', [text('p', 'Nombre', 'Nombre y apellido', 'brand'), small('Cargo · Empresa')])]);
}
function testimonial(columns: boolean) {
  const quote = () => text('blockquote', 'Testimonio', 'Escribe aquí las palabras de una persona que haya trabajado contigo.', 'quote');
  if (columns) return section([intro('Testimonios', 'Comparte la experiencia de tus clientes.'), box('Testimonios', 'grid',
    [1, 2].map(() => box('Testimonio', 'stack card wide-gap', [quote(), byline()])))]);
  return section([box('Testimonio destacado', 'split white', [
    box('Cita y autor', 'stack pad wide-gap', [quote(), byline()]), image('Imagen del testimonio', 'portrait'),
  ])]);
}
function footer(variant: 'dark' | 'light' | 'subscribe') {
  const signature = box('Marca', 'stack tight', [link('Nombre de marca', 'brand'), small('Breve descripción del sitio.')]);
  const links = (name: string, items: string[]) => box(name, 'stack tight', [title(name, 'h3'), ...items.map((v) => link(v))], 'nav');
  const children = variant === 'subscribe'
    ? [box('Suscripción', 'split', [box('Boletín', 'stack tight', [title('Suscríbete al boletín'), copy('Describe qué recibirán tus suscriptores.')]), subscribe()]),
       box('Navegación', 'row between lined', [signature, navigation(['Inicio', 'Contacto'])])]
    : [box('Columnas del pie', 'grid', [signature, links('Explorar', ['Inicio', 'Servicios', 'Artículos']), links('Contacto', ['Escríbenos', 'Redes sociales'])])];
  children.push(small('© Nombre de marca'));
  return section([box('Contenido del pie', 'list wide-gap', children)], variant === 'dark' ? 'dark' : '', 'footer');
}

function template(id: string, label: string, create: () => ElementNode): SectionTemplate {
  return { id, label, build() { const root = create(); root.name = label; return root; } };
}

export const layoutGroups = [
  { name: 'Navegación', keywords: 'navigation navbar header menú', options: [
    template('nav-left', 'Encabezado', () => navbar('left')),
    template('nav-center', 'Marca centrada', () => navbar('center')),
    template('nav-minimal', 'Barra mínima', () => navbar('minimal')),
  ] },
  { name: 'Hero', keywords: 'portada cabecera banner', options: [
    template('hero-left', 'Texto e imagen', () => hero('left')),
    template('hero-right', 'Imagen a la izquierda', () => hero('right')),
    template('hero-stack', 'Hero apilado', () => hero('stack')),
    template('hero-text', 'Solo texto', () => hero('text')),
    template('hero-subscribe', 'Hero con suscripción', () => hero('subscribe')),
  ] },
  { name: 'Blog y listas', keywords: 'list listado posts artículos colección editorial', options: [
    template('blog-grid', 'Artículos en tarjetas', () => blog(false)),
    template('blog-list', 'Lista de artículos', () => blog(true)),
    template('blog-cms', 'Lista CMS', cmsBlog),
  ] },
  { name: 'Servicios', keywords: 'services oferta', options: [
    template('services-cards', 'Tarjetas de servicios', () => services(false)),
    template('services-list', 'Servicios en lista', () => services(true)),
  ] },
  { name: 'Formularios', keywords: 'form contacto email newsletter', options: [
    template('form-contact', 'Formulario', () => section([intro('Contacto', 'Invita a tus visitantes a escribirte.'), contact()], 'white')),
    template('form-split', 'Contacto dividido', () => section([box('Contacto', 'split', [box('Introducción', 'stack', [title('Hablemos'), copy('Añade aquí tus datos de contacto.')]), contact()])])),
    template('form-subscribe', 'Suscripción', () => section([box('Suscripción', 'stack center', [title('Recibe las novedades'), copy('Describe el contenido de tu boletín.'), subscribe()])])),
  ] },
  { name: 'Equipo', keywords: 'team perfiles personas avatares', options: [
    template('team-circles', 'Perfiles circulares', () => team(true)),
    template('team-cards', 'Equipo en tarjetas', () => team(false)),
  ] },
  { name: 'Logos', keywords: 'marcas clientes colaboradores', options: [
    template('logos-row', 'Fila de marcas', () => logos(false)),
    template('logos-quote', 'Marcas con cita', () => logos(true)),
  ] },
  { name: 'Galería', keywords: 'gallery fotos imágenes', options: [
    template('gallery-grid', 'Mosaico', () => gallery(false)),
    template('gallery-feature', 'Imagen destacada', () => gallery(true)),
  ] },
  { name: 'Características', keywords: 'features', options: [
    template('features-list', 'Lista de ventajas', features), template('features-metrics', 'Métricas', metrics),
    template('features-table', 'Tabla comparativa', comparison),
  ] },
  { name: 'Precios', keywords: 'pricing tarifas planes', options: [
    template('pricing-plans', 'Planes en columnas', () => pricing(false)), template('pricing-single', 'Plan destacado', () => pricing(true)),
  ] },
  { name: 'Testimonios', keywords: 'testimonial citas opinión reseñas', options: [
    template('quote-image', 'Cita con imagen', () => testimonial(false)), template('quote-cards', 'Citas en columnas', () => testimonial(true)),
  ] },
  { name: 'Pie de página', keywords: 'footer enlaces boletín', options: [
    template('footer-dark', 'Pie oscuro', () => footer('dark')), template('footer-light', 'Pie de página', () => footer('light')),
    template('footer-subscribe', 'Pie con suscripción', () => footer('subscribe')),
  ] },
];

const templates = new Map(layoutGroups.flatMap(({ options }) => options.map((item) => [item.id, item] as const)));
export const getLayout = (id: string) => templates.get(id);

const normalizeSearch = (value: string) => value.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function matchesLibrarySearch(query: string, ...labels: string[]) {
  const text = normalizeSearch(labels.join(' '));
  return normalizeSearch(query.trim()).split(/\s+/).every((term) => text.includes(term));
}
