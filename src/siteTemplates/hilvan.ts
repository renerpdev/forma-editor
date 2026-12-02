import { type Collection, element, type ElementNode, id, type Kind } from '../model';
import { recordId, recordPage } from '../collectionList';
import { nativeSiteForm } from '../siteFormFields';
import { nativeSiteNavbar } from '../siteNavbar';
import { group } from './landing';
import { art, productCollection, reviewCollection, storeCollection, storyCollection } from './hilvanData';
import { hilvanStyles } from './hilvanStyles';
import { assembleTemplate, box, copy, image, link, page, section, type SiteTemplate } from './structure';

type Attributes = Record<string, string>;
const bound = (kind: Kind, key: string, classes = '', attrs: Attributes = {}) =>
  element(kind, key, { classes: classes.split(' ').filter(Boolean), attrs, bindings: { text: key } });
const photo = (key: string, alt = '', classes = '', attrs: Attributes = {}) =>
  element('img', key, {
    classes: classes.split(' ').filter(Boolean),
    attrs: { loading: 'lazy', alt, ...attrs },
    bindings: { src: key, ...(key === 'image' && { alt: 'alt' }) },
  });
const action = (text: string, attrs: Attributes, classes = 'hv-text-action') =>
  element('button', text, { text, classes: classes.split(' '), attrs: { type: 'button', ...attrs } });
const textNode = (text: string, attrs: Attributes, classes = '') => ({ ...copy('span', text, classes), attrs });
const heading = (text: string, classes = '') => copy('h2', text, 'hv-heading ' + classes);
const list = (collection: Collection, label: string, classes: string, child: ElementNode, attrs: Attributes = {}) =>
  element('collection', label, {
    collectionId: collection.id,
    classes: classes.split(' '),
    attrs,
    children: [box('collection-item', 'Registro', 'hv-record', [child])],
  });
const entryLink = (label: string, children: ElementNode[], classes: string, attrs: Attributes = {}) =>
  element('a', label, {
    classes: classes.split(' '),
    attrs,
    bindings: { href: recordPage, 'aria-label': 'title' },
    children,
  });
function catalogLink(label: string, preset = '', classes = 'hv-text-link') {
  const node = link(label, 'catalog', classes);
  node.attrs['data-shop-preset'] = preset;
  return node;
}
const skuBinding = { name: 'data-shop-sku', value: '', valueField: recordId };

function productCard(index = false) {
  const node = box('div', 'Ficha de producto', 'hv-card', [
    entryLink(
      'Ver producto',
      [
        box('div', 'Foto de producto', 'hv-card-art', [
          photo('image', '', 'hv-card-photo'),
          ...(index
            ? [photo('alternate', 'Segundo color del producto', '', { 'data-shop-variant-image': '', hidden: '' })]
            : []),
          textNode('', { 'data-shop-sale': '', hidden: '' }, 'hv-sale'),
        ]),
        group('Nombre y precio', 'hv-card-line', [
          bound('h3', 'title', 'hv-card-title', { 'data-shop-title': '' }),
          bound('span', 'price', 'hv-price', { 'data-shop-money': '' }),
        ]),
        bound('p', 'colors', 'hv-muted hv-card-colors'),
      ],
      'hv-card-link',
      { 'data-shop-product': '' },
    ),
  ]);
  node.customAttributes = [skuBinding];
  if (index) {
    node.attrs['data-shop-record'] = '';
    for (const field of ['category', 'price', 'previous', 'stock', 'sizes', 'colors']) {
      node.customAttributes.push({ name: 'data-shop-' + field, value: '', valueField: field });
    }
  }
  return node;
}
const productList = (label: string, classes: string, attrs: Attributes = {}) =>
  list(productCollection, label, classes, productCard(), attrs);
function storyCard() {
  const card = entryLink('Leer historia', [
    photo('image', '', 'hv-story-photo'),
    bound('h3', 'title', 'hv-story-title'),
    bound('p', 'section', 'hv-muted'),
  ], 'hv-story-card');
  card.customAttributes = [{ name: 'data-shop-story', value: '', valueField: recordId }];
  return card;
}
function rack(title: string, attrs: Attributes = {}) {
  function step(next: boolean) {
    const label = next ? 'Productos siguientes' : 'Productos anteriores';
    const icon = image(art.flecha, 'hv-chev' + (next ? '' : ' hv-chev-back'));
    icon.attrs.alt = '';
    icon.attrs['aria-hidden'] = 'true';
    return box('button', label, 'hv-rail-step ' + (next ? 'hv-next' : 'hv-prev'), [icon], {
      type: 'button',
      'data-shop-rail-step': next ? '1' : '-1',
      'aria-label': label,
    });
  }
  return section(title, 'hv-rack hv-gutter', [
    heading(title),
    box('div', title, 'hv-rail-box', [
      step(false),
      productList(title, 'hv-rail', { 'data-shop-rail': '', ...attrs }),
      step(true),
    ]),
  ]);
}
const shopAction = (label: string, icon: 'lupa' | 'bolsa', panel: string) => {
  const mark = image(art[icon], 'hv-tool-icon');
  mark.attrs.alt = '';
  mark.attrs['aria-hidden'] = 'true';
  return box('button', label, 'hv-tool', [
    mark,
    ...(panel === 'bag' ? [textNode('0', { 'data-shop-count': '' }, 'hv-bag-count')] : []),
  ], { type: 'button', 'aria-label': label, 'aria-haspopup': 'dialog', 'data-shop-open': panel });
};
const menuButton = (label: string, panel: string) =>
  action(label, { 'data-shop-open': panel, 'aria-haspopup': 'dialog' }, 'hv-nav-link');
const categories = ['Abrigos', 'Denim', 'Remeras', 'Pantalones', 'Punto', 'Camisas'];
function header(name: string) {
  const node = nativeSiteNavbar({
    brand: [link(name, 'home', 'hv-brand')],
    items: [
      catalogLink('Tienda', '', 'hv-nav-link'),
      link('La marca', 'about', 'hv-nav-link'),
      link('Diario', 'journal', 'hv-nav-link'),
      link('Locales', 'stores', 'hv-nav-link'),
    ],
    root: { classes: ['site-header'] },
    inner: { classes: ['hv-navrow'] },
    navigation: { classes: ['hv-nav'] },
  });
  node.children[0].children[0].classes.push('hv-masthead');
  node.children[0].children[1].classes.push('hv-menu-toggle');
  node.children[0].children.push(group('Herramientas de tienda', 'hv-tools', [
    shopAction('Buscar productos', 'lupa', 'search'),
    shopAction('Abrir bolsa', 'bolsa', 'bag'),
  ]));
  node.children.unshift(group('Información de la tienda', 'hv-announcement', [
    copy('p', 'Colección de invierno · Edición Sur'),
    copy('span', 'UYU · Uruguay', 'hv-currency'),
  ]));
  node.children.push(box('div', 'Secciones de compra', 'hv-subnav', [
    menuButton('Explorar colección', 'menu'),
    catalogLink('Ver novedades', '', 'hv-nav-link'),
    ...['Punto', 'Abrigos', 'Denim', 'Accesorios'].map((value) => catalogLink(value, value, 'hv-nav-link')),
    catalogLink('Sale', '@sale', 'hv-nav-link hv-red'),
  ]));
  return node;
}
function panel(title: string, type: string, contents: ElementNode[]) {
  return box('dialog', title, 'hv-dialog hv-' + type + '-dialog', [
    group('Cabecera de ' + title, 'hv-panel-bar', [
      heading(title, 'hv-panel-heading'),
      action('Cerrar', { 'data-shop-close': '', 'aria-label': 'Cerrar ' + title.toLocaleLowerCase('es') }, 'hv-close'),
    ]),
    ...contents,
  ], { 'data-shop-panel': type, 'aria-label': title, 'data-lenis-prevent': '' });
}
function panels() {
  return [
    panel('Explorar colección', 'menu', [group('Menú de colecciones', 'hv-mega', [
      group('Comprar por categoría', 'hv-menu-column', [
        copy('h3', 'Categorías', 'hv-kicker'),
        ...categories.map((c) => catalogLink(c, c)),
      ]),
      group('Más de la casa', 'hv-menu-column', [
        copy('h3', 'La edición', 'hv-kicker'),
        catalogLink('Todas las prendas'),
        catalogLink('Últimos precios', '@sale'),
        link('Historias del estudio', 'journal'),
        link('Conocé los locales', 'stores'),
      ]),
      imageStory('La edición de invierno', art.campana, catalogLink('Ver colección', '', 'hv-overlay-link')),
      imageStory('Entre tejidos', art.tejidos, link('Leer el diario', 'journal', 'hv-overlay-link')),
    ])]),
    panel('Buscar en la tienda', 'search', [
      element('input', 'Buscar', {
        classes: ['hv-search-input'],
        attrs: {
          type: 'search',
          placeholder: 'Buscar prendas, colores o categorías',
          'aria-label': 'Buscar prendas',
          'data-shop-query': '',
        },
      }),
      box('p', 'Resultados de búsqueda', 'hv-search-status', [], { 'data-shop-results': '', role: 'status' }),
      list(productCollection, 'Productos del buscador', 'hv-search-grid', productCard(true), { 'data-shop-index': '' }),
    ]),
    panel('Tu bolsa', 'bag', [
      box('div', 'Contenido de la bolsa', 'hv-bag-list', [], { 'data-shop-cart-lines': '' }),
      box('div', 'Sugerencia de la colección', 'hv-suggestion', [], { 'data-shop-suggestion': '' }),
      box('div', 'Resumen de compra', 'hv-total-box', [
        group('Subtotal', 'hv-between', [
          copy('span', 'Subtotal', 'hv-subtotal-label'),
          textNode('', { 'data-shop-subtotal': '' }),
        ]),
        copy('p', 'Precios en pesos uruguayos.', 'hv-muted'),
        action('Revisar pedido', { 'data-shop-review': '' }, 'hv-black-button'),
      ], { 'data-shop-total-box': '' }),
      box('div', 'Revisión del pedido', 'hv-review-box', [
        copy('h3', 'Revisá tu pedido', 'hv-heading'),
        copy('p', 'Compra de demostración en este navegador. Podés revisar los artículos y el total antes de confirmar.'),
        box('ul', 'Artículos del pedido', 'hv-order-list', [], { 'data-shop-order-items': '' }),
        textNode('', { 'data-shop-order-total': '' }, 'hv-subtotal-label'),
        action('Confirmar pedido de prueba', { 'data-shop-confirm': '' }, 'hv-black-button'),
        action('Volver a la bolsa', { 'data-shop-back': '' }),
      ], { hidden: '', 'data-shop-review-box': '' }),
      box('p', 'Estado de la bolsa', 'hv-bag-status', [], { 'data-shop-feedback': '', role: 'status' }),
    ]),
  ];
}
function imageStory(title: string, pic: typeof art.campana, cta: ElementNode) {
  return group(title, 'hv-cover-tile', [
    image(pic, 'hv-tile-image'),
    group('Acción editorial', 'hv-tile-overlay', [copy('h3', title), cta]),
  ]);
}
function services() {
  return section('Servicios de la tienda', 'hv-services hv-gutter', [
    ...([['envio', 'Envíos en Uruguay', 'Consultá la cobertura antes de comprar.'], [
      'cuidado',
      'Cuidado de las prendas',
      'Composición y cuidados en cada ficha.',
    ], ['local', 'Vení a probarte', 'Conocé nuestros espacios en Montevideo.']] as const).map(([icon, title, desc]) =>
      group(title, 'hv-service', [image(art[icon], 'hv-service-icon'), copy('h3', title), copy('p', desc)])
    ),
  ]);
}
function home(name: string) {
  const photos = [art.sobrecamisa, art.jean, art.camiseta, art.pantalon, art.jersey, art.camisa];
  return page('home', 'Inicio', '/', 'Prendas para usar una y otra vez. Descubrí la colección de invierno.', [
    section('Campaña de invierno', 'hv-hero', [
      image(art.campana, 'hv-hero-photo', true),
      group('Campaña', 'hv-hero-copy', [
        copy('h1', 'Tu invierno, en capas', 'hero-title hv-hero-title'),
        copy('p', 'Abrigos de lana y punto suave para acompañar los días más fríos.'),
        catalogLink('Ver colección', '', 'hv-white-button'),
      ]),
    ]),
    section('Categorías', 'hv-category-section hv-gutter', [
      heading('Comprar por categoría'),
      group(
        'Categorías de la colección',
        'hv-categories',
        categories.map((category, i) => ({
          ...catalogLink(category, category, 'hv-category'),
          text: undefined,
          children: [image(photos[i], 'hv-card-photo'), copy('span', category)],
        })),
      ),
    ]),
    section('Ediciones de la casa', 'hv-trio hv-gutter', [
      imageStory('Recién llegados', art.archivo, catalogLink('Ver novedades', '', 'hv-white-button')),
      imageStory('Punto de encuentro', art.capas, catalogLink('Descubrir el punto', 'Punto', 'hv-white-button')),
      imageStory('El abrigo de la semana', art.sobrecamisa, catalogLink('Elegir abrigo', 'Abrigos', 'hv-white-button')),
    ]),
    section('Origen y materiales', 'hv-banner-wrap hv-gutter', [group('Nuestra manera de hacer', 'hv-banner', [
      image(art.paisaje, 'hv-banner-photo'),
      group('El estudio', 'hv-banner-content', [
        heading('Una colección empieza mucho antes del corte.'),
        link('Conocer la marca', 'about', 'hv-white-button'),
      ]),
    ])]),
    rack('Los favoritos de ' + name),
    section('Notas del probador', 'hv-fit-story hv-gutter', [
      group('La elección del estudio', 'hv-fit-copy', [
        copy('p', 'Desde el probador', 'hv-kicker'),
        heading('“Una camisa con el peso justo para salir sin abrigo.”'),
        copy('p', 'La elección de nuestro equipo de diseño.'),
        catalogLink('Ver sobrecamisas', 'Abrigos'),
      ]),
      image(art['sobrecamisa-frente'], 'hv-fit-photo'),
    ]),
    section('Lecturas de temporada', 'hv-duo hv-gutter', [
      group('Tejidos', 'hv-editorial-card', [
        heading('La guía del tejido'),
        image(art.tejidos, 'hv-story-photo'),
        link('Leer el diario', 'journal'),
      ]),
      group('Materiales', 'hv-editorial-card', [
        heading('De dónde viene el algodón'),
        image(art.algodon, 'hv-story-photo'),
        link('Nuestros materiales', 'about'),
      ]),
    ]),
    rack('Así se lleva la colección'),
    services(),
  ]);
}
function catalog() {
  return page('catalog', 'Tienda', '/tienda/', 'Catálogo de indumentaria con filtros por categoría, color y talle.', [
    section('Catálogo', 'hv-listing hv-gutter', [
      box('details', 'Filtros de productos', 'hv-filters', [
        copy('summary', 'Filtrar productos', 'hv-filter-heading'),
        box('div', 'Opciones del catálogo', 'hv-filter-fields', [], { 'data-shop-filters': '' }),
        action('Limpiar filtros', { 'data-shop-clear': '' }),
      ], { open: '' }),
      group('Productos', 'hv-listing-main', [
        copy('span', 'Tienda / Colección', 'hv-muted'),
        copy('h1', 'Prendas y accesorios', 'hero-title hv-page-title'),
        group('Orden y cantidad', 'hv-listing-tools', [
          textNode('', { 'data-shop-found': '', role: 'status' }),
          box('label', 'Ordenar productos', 'hv-sort', [
            copy('span', 'Ordenar'),
            element('select', 'Ordenar', {
              attrs: { 'data-shop-sort': '', 'aria-label': 'Ordenar productos' },
              children: [
                ['featured', 'Destacados'],
                ['low', 'Menor precio'],
                ['high', 'Mayor precio'],
                ['name', 'Nombre'],
              ].map(([value, label]) => element('option', label, { text: label, attrs: { value } })),
            }),
          ]),
        ]),
        productList('Catálogo de productos', 'hv-product-grid', { 'data-shop-listing': '' }),
        box('p', 'Sin resultados', 'hv-empty', [copy('span', 'No encontramos prendas con esos filtros.')], {
          hidden: '',
          'data-shop-no-results': '',
        }),
      ]),
    ]),
  ]);
}
function productDetail() {
  const gallery = [
    photo('image', '', 'hv-gallery-photo', { 'data-shop-main-photo': '' }),
    ...['Prenda en plano', 'Vista frontal', 'Detalle del tejido', 'Detalle del puño', 'Vista posterior'].map((alt, i) =>
      photo('view' + (i + 1), alt, 'hv-gallery-photo')
    ),
    photo('alternate', 'Vista de la variante de color', 'hv-gallery-photo', { 'data-shop-alternate': '', hidden: '' }),
  ];
  const body = section('Ficha de producto', 'hv-product-detail hv-gutter', [
    group('Galería de producto', 'hv-gallery', gallery),
    group('Información para comprar', 'hv-product-info', [
      link('Tienda / Colección', 'catalog', 'hv-muted'),
      bound('h1', 'title', 'hero-title hv-page-title'),
      group('Precio', 'hv-prices', [
        bound('span', 'previous', 'hv-previous', { 'data-shop-was': '' }),
        bound('span', 'price', 'hv-current', { 'data-shop-money': '' }),
      ]),
      element('a', 'Ver reseñas', {
        text: 'Ver reseñas',
        classes: ['hv-text-link'],
        attrs: { href: '#resenas', 'data-shop-rating-link': '' },
      }),
      group('Color del producto', 'hv-choice-group', [
        copy('h2', 'Color', 'hv-choice-title'),
        bound('p', 'colors', 'hv-options', { 'data-shop-colors': '', role: 'group', 'aria-label': 'Color' }),
      ]),
      group('Talle del producto', 'hv-choice-group', [
        copy('h2', 'Talle', 'hv-choice-title'),
        bound('p', 'sizes', 'hv-options', { 'data-shop-sizes': '', role: 'group', 'aria-label': 'Talle' }),
      ]),
      box('details', 'Guía de talles', 'hv-details', [
        copy('summary', 'Guía de talles'),
        copy(
          'p',
          'Elegí el talle habitual. Podés probar la prenda en nuestros locales. Los números corresponden al talle de etiqueta y las letras van de menor a mayor.',
        ),
      ]),
      action('Agregar a la bolsa', { 'data-shop-add': '' }, 'hv-black-button'),
      box('p', 'Estado de la selección', 'hv-status', [], { role: 'status', 'data-shop-selection': '' }),
      group('Detalles de la prenda', 'hv-info-block', [heading('La prenda'), bound('p', 'description', 'hv-description')]),
      box('details', 'Composición y cuidados', 'hv-details', [
        copy('summary', 'Composición y cuidados'),
        bound('p', 'material', 'hv-description'),
      ], { open: '' }),
      box('details', 'Entrega y cambios', 'hv-details', [
        copy('summary', 'Entrega y cambios'),
        copy('p', 'Podés consultar medidas y disponibilidad en los locales antes de elegir tu prenda.'),
        link('Ver locales', 'stores'),
      ]),
    ]),
  ], { 'data-shop-detail': '' });
  body.customAttributes = [skuBinding];
  return page('product', 'Producto', '/productos/', 'Ficha de la colección con fotos, colores, talles y cuidados.', [
    body,
    rack('También te puede gustar', { 'data-shop-related': '' }),
    reviews(),
    section('Cómo elegir tu prenda', 'hv-product-note', [
      heading('Antes de elegir'),
      copy(
        'p',
        'Compará las medidas de una prenda que uses seguido y revisá la composición. Un mismo talle puede sentirse distinto según la trama y el corte.',
      ),
      link('Conocer el estudio', 'about'),
    ]),
  ], productCollection.id);
}
function reviews() {
  const review = box('div', 'Reseña', 'hv-review', [
    element('a', 'Producto reseñado', {
      attrs: { hidden: '', 'data-shop-reviewed-product': '' },
      bindings: { href: 'product' },
    }),
    group('Firma', 'hv-review-author', [bound('p', 'author', 'hv-choice-title'), bound('p', 'date', 'hv-muted')]),
    group('Opinión', 'hv-review-content', [
      bound('span', 'rating', 'hv-kicker', { 'data-shop-score': '' }),
      bound('h3', 'title', 'hv-choice-title'),
      bound('p', 'body', 'hv-description'),
    ]),
  ]);
  review.customAttributes = [{ name: 'data-shop-date', value: '', valueField: 'date' }];
  function select(label: string, attribute: string, choices: string[][]) {
    return box('label', label, 'hv-sort', [
      copy('span', label),
      element('select', label, {
        attrs: { [attribute]: '', 'aria-label': label },
        children: choices.map(([value, title]) => element('option', title, { text: title, attrs: { value } })),
      }),
    ]);
  }
  return section('Reseñas del producto', 'hv-reviews', [
    heading('Reseñas de la prenda'),
    copy('p', 'Opiniones de ejemplo de la colección.', 'hv-muted'),
    box('div', 'Valoración media', 'hv-rating', [], { 'data-shop-rating': '' }),
    box('div', 'Filtros de reseñas', 'hv-listing-tools', [
      select('Puntuación', 'data-shop-review-score', [
        ['all', 'Todas'],
        ...['5', '4', '3', '2', '1'].map((n) => [n, n + ' de 5']),
      ]),
      select('Orden de reseñas', 'data-shop-review-sort', [['recent', 'Más recientes'], ['high', 'Mejor puntuación'], [
        'low',
        'Menor puntuación',
      ]]),
    ], { 'data-shop-review-tools': '' }),
    list(reviewCollection, 'Reseñas del CMS', 'hv-review-list', review, { 'data-shop-reviews': '' }),
    box('p', 'Resultado', 'hv-muted', [], { 'data-shop-review-status': '', role: 'status' }),
  ], { id: 'resenas' });
}
function about(name: string) {
  return page('about', 'La marca', '/la-marca/', 'El taller, las telas y la mirada detrás de la colección.', [
    section('El estudio', 'hv-about-cover', [
      image(art.taller, 'hv-about-photo', true),
      group('Introducción', 'hv-about-overlay', [
        copy('h1', 'Creemos en vestir con intención.', 'hero-title'),
        copy('p', name + ' · Estudio de indumentaria'),
      ]),
    ]),
    section('Manifiesto', 'hv-manifesto', [
      heading('Prendas elegidas con tiempo.'),
      copy(
        'p',
        'Diseñamos en Montevideo para quienes vuelven a las mismas prendas una y otra vez. Elegimos fibras por su tacto, cortamos patrones que dejan moverse y probamos cada pieza en el taller antes de sumarla a la colección.',
      ),
    ]),
    section('El taller', 'hv-about-split', [
      image(art.costurera, 'hv-about-square'),
      group('El proceso', 'hv-story-copy', [
        heading('Personas detrás de cada costura'),
        copy(
          'p',
          'La primera muestra pasa por varias manos. Ajustamos el patrón, movemos un bolsillo y probamos el tejido a la luz del día. Cada decisión deja una huella en la prenda terminada.',
        ),
      ]),
    ]),
    section('El telar', 'hv-wide-art', [image(art.urdimbre, 'hv-wide-photo')]),
    section('Los materiales', 'hv-about-split', [
      group('Los materiales', 'hv-story-copy', [
        heading('Diseñadas para durar'),
        copy(
          'p',
          'Nos gustan el algodón con cuerpo y la lana que abriga sin pesar. En cada ficha compartimos la composición y la forma de cuidar el tejido.',
        ),
      ]),
      image(art.tejidos, 'hv-about-square'),
    ]),
    section('La mesa de corte', 'hv-wide-art', [image(art.patron, 'hv-wide-photo')]),
    section('Del patrón al perchero', 'hv-about-split', [
      image(art['sobrecamisa-detalle'], 'hv-about-square'),
      group('Una prenda por dentro', 'hv-story-copy', [
        heading('El precio, a la vista'),
        copy(
          'p',
          'En cada ficha encontrás el precio en pesos uruguayos, los materiales y los cuidados. Si una pieza está en oferta, también vas a ver el importe anterior.',
        ),
        catalogLink('Recorrer la tienda'),
      ]),
    ]),
    section('Colección', 'hv-manifesto', [
      heading('Del taller a tu guardarropa.'),
      catalogLink('Explorar la colección', '', 'hv-black-button'),
    ]),
    services(),
  ]);
}
function journal() {
  return page('journal', 'Diario', '/diario/', 'Historias de estilo, materiales y vida en el taller.', [
    section('El diario', 'hv-journal-intro hv-gutter', [
      copy('h1', 'El cuaderno', 'hero-title hv-journal-name'),
      copy('p', 'Ideas de estilo, conversaciones sobre materiales y notas desde nuestro taller en Montevideo.'),
    ]),
    section('Lo último', 'hv-journal-grid hv-gutter', [
      heading('Lo último'),
      list(storyCollection, 'Historias del CMS', 'hv-story-grid', storyCard()),
    ]),
    section('En el estudio', 'hv-journal-grid hv-gutter', [
      heading('Dentro del estudio'),
      group('Procesos', 'hv-story-grid', [
        group('Mesa de corte', 'hv-editorial-card', [image(art.patron, 'hv-story-photo'), link('La marca', 'about')]),
        group('Tejidos', 'hv-editorial-card', [
          image(art.urdimbre, 'hv-story-photo'),
          catalogLink('Explorar el punto', 'Punto'),
        ]),
        group('Nuestros espacios', 'hv-editorial-card', [
          image(art.tienda, 'hv-story-photo'),
          link('Conocé los locales', 'stores'),
        ]),
      ]),
    ]),
    section('Cartas del estudio', 'hv-journal-band', [
      heading('Las próximas historias, en tu correo.'),
      element('a', 'Recibir el cuaderno', {
        text: 'Suscribirme a las cartas',
        attrs: { href: '#boletin' },
        classes: ['hv-white-button'],
      }),
    ]),
  ]);
}
function story() {
  const article = page('story', 'Historia', '/historias/', 'Una lectura del cuaderno de la marca.', [
    section('Portada de la historia', 'hv-about-cover', [
      photo('image', '', 'hv-about-photo'),
      group('Artículo', 'hv-about-overlay hv-story-overlay', [
        bound('p', 'section', 'hv-kicker'),
        bound('h1', 'title', 'hero-title'),
      ]),
    ]),
    section('Artículo', 'hv-article', [
      bound('p', 'intro', 'hv-lede'),
      element('img', 'Primera foto editorial', {
        attrs: { loading: 'lazy' },
        classes: ['hv-article-image'],
        bindings: { src: 'inset', alt: 'insetAlt' },
      }),
      bound('p', 'paragraph', 'hv-description'),
      element('img', 'Segunda foto editorial', {
        attrs: { loading: 'lazy' },
        classes: ['hv-article-image'],
        bindings: { src: 'second', alt: 'secondAlt' },
      }),
      bound('h2', 'subhead', 'hv-heading'),
      bound('p', 'ending', 'hv-description'),
    ]),
    rack('Piezas de la colección'),
    section('Otras historias', 'hv-journal-grid hv-gutter', [
      heading('Seguir leyendo'),
      list(storyCollection, 'Otras lecturas', 'hv-story-grid', storyCard(), { 'data-shop-other-stories': '' }),
    ]),
  ], storyCollection.id);
  article.nodes[0].customAttributes = [{ name: 'data-shop-current-story', value: '', valueField: recordId }];
  return article;
}
function stores() {
  return page('stores', 'Locales', '/locales/', 'Los espacios de la tienda y sus horarios.', [
    section('Encabezado de locales', 'hv-stores-intro', [
      copy('h1', 'Nuestros locales', 'hero-title hv-page-title'),
      copy('p', 'Espacios de muestra para conocer la colección en Montevideo y la costa.'),
    ]),
    section('Locales de la colección', 'hv-gutter', [
      list(
        storeCollection,
        'Directorio de locales',
        'hv-stores-grid',
        group('Local', 'hv-store', [
          photo('image', '', 'hv-store-photo'),
          bound('p', 'zone', 'hv-kicker'),
          bound('h2', 'title', 'hv-heading'),
          box('details', 'Horarios de atención', 'hv-details', [copy('summary', 'Ver horarios'), bound('p', 'hours')]),
        ]),
      ),
    ]),
  ]);
}
export const hilvan: SiteTemplate = {
  id: 'hilvan',
  name: 'Hilván',
  category: 'Tienda de moda',
  description: 'Tienda con productos y diario en el CMS, búsqueda, filtros por variante y bolsa de compras local.',
  cover: art.campana,
  photos: Object.values(art),
  build(name) {
    const project = assembleTemplate(
      name,
      { paper: '#fff', ink: '#222', muted: '#605e5b', line: '#ddd', accent: '#202020', onAccent: '#fff', display: 'sans' },
      hilvanStyles,
      [home(name), catalog(), productDetail(), about(name), journal(), story(), stores()],
      [],
      {
        tagline: 'Estudio de indumentaria en Montevideo',
        description: 'Prendas de uso diario, diseñadas en Montevideo.',
        groups: [
          { title: 'Comprar', links: [['catalog', 'Tienda'], ['#boletin', 'Novedades']] },
          { title: 'El estudio', links: [['about', 'La marca'], ['journal', 'Diario']] },
          { title: 'Visitanos', links: [['stores', 'Locales'], ['about', 'Nuestro taller']] },
          { title: 'Ayuda', links: [['stores', 'Horarios'], ['catalog', 'Consultar un producto']] },
        ],
        closing: box('div', 'Novedades de la tienda', 'hv-newsletter', [
          copy('h2', 'Cartas del estudio', 'hv-choice-title'),
          nativeSiteForm('hilvan-boletin', 'Cartas del estudio', [{
            type: 'email',
            name: 'correo',
            label: 'Correo electrónico',
            required: true,
          }], 'Suscribirme'),
        ], { id: 'boletin' }),
      },
      [productCollection, storyCollection, reviewCollection, storeCollection],
    );
    project.components[0].root = header(name);
    const scope = id();
    for (const p of project.pages) {
      const root = p.nodes[0];
      root.attrs['data-shop-id'] = scope;
      root.children.push(...panels());
    }
    return project;
  },
};
