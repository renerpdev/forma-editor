import { element, makeBlock, type ElementNode, type Kind, type Project, type Rules } from './model';
import { nativeSiteNavbar } from './siteNavbar';

const demo = (kind: Kind, key: string, name: string, data: Partial<ElementNode> = {}) =>
  element(kind, name, { id: key, ...data });
const text = (kind: Kind, key: string, name: string, value: string, classes: string[] = []) =>
  demo(kind, key, name, { text: value, classes });
const link = (key: string, label: string, pageLink: string, classes: string[] = []) =>
  demo('a', key, label, { text: label, pageLink, classes });
const instance = (key: string, name: string, componentId: string) =>
  demo('instance', key, name, { componentId });

const header = nativeSiteNavbar({
  root: { id: 'north-header', name: 'Encabezado', classes: ['studio-header'] },
  inner: { classes: ['studio-header-inner'] },
  navigation: { id: 'header-menu', name: 'Navegación', classes: ['studio-nav'] },
  brand: [link('brand', 'norte.', 'home', ['studio-logo'])],
  items: [
    link('nav-home', 'Inicio', 'home'),
    link('nav-blog', 'Blog', 'blog'),
    link('nav-contact', 'Contacto', 'contact', ['studio-nav-contact']),
  ],
});

const footer = demo('footer', 'north-footer', 'Pie de página', {
  classes: ['studio-footer'],
  children: [
    link('footer-brand', 'norte.', 'home', ['studio-logo']),
    text('p', 'copyright', 'Copyright', '© Estudio Norte · Arquitectura e interiores'),
    link('footer-contact', 'Ponte en contacto', 'contact'),
  ],
});

const collectionList = (key: string) => demo('collection', key, 'Artículos del CMS', {
  collectionId: 'articles', bindings: { title: 'title', description: 'summary', image: 'image' },
});
const hero = demo('section', 'hero', 'Sección hero', {
  classes: ['hero'],
  children: [
    demo('div', 'hero-copy', 'Contenido', {
      classes: ['hero-copy'],
      children: [
        text('p', 'hero-eyebrow', 'Etiqueta', 'ARQUITECTURA E INTERIORES', ['studio-eyebrow']),
        text('h1', 'hero-title', 'Título principal', 'Diseñamos espacios para vivir.', ['hero-title']),
        text('p', 'hero-description', 'Descripción', 'Espacios honestos y duraderos, pensados para las personas que los habitan.', ['hero-description']),
        link('hero-cta', 'Conoce el estudio', 'contact', ['studio-cta']),
      ],
    }),
    demo('img', 'hero-photo', 'Imagen hero', {
      classes: ['hero-photo'], attrs: { src: '/media/architecture.webp', alt: 'Interior contemporáneo con madera, cristal y luz natural' },
    }),
  ],
});

const classes: Record<string, Rules> = {
  'studio-header': {
    desktop: { padding: '20px 48px', background: '#ffffff', 'border-bottom': '1px solid #eae9e4' },
    tablet: { padding: '18px 32px' },
    mobile: { padding: '14px 20px' },
  },
  'studio-header-inner': { desktop: { padding: '0', gap: '24px' }, mobile: { gap: '12px' } },
  'studio-logo': { desktop: { color: '#171c19', 'font-size': '36px', 'font-weight': '750', 'letter-spacing': '-0.095em', 'line-height': '1', 'text-decoration': 'none' } },
  'studio-nav': {
    desktop: { display: 'flex', 'align-items': 'center', gap: '30px', 'font-size': '16px', 'font-weight': '500' },
    mobile: { 'flex-basis': '100%', 'align-items': 'stretch', 'flex-direction': 'column', gap: '10px' },
  },
  'studio-nav-contact': { desktop: { 'border-radius': '4px', border: '1px solid #d0d5ce', padding: '8px 14px' } },
  hero: {
    desktop: { display: 'grid', 'grid-template-columns': '1fr 1fr', 'align-items': 'stretch', 'min-height': '560px', background: '#f5f4ef' },
    tablet: { 'min-height': '480px' },
    mobile: { 'grid-template-columns': '1fr', 'min-height': '0' },
  },
  'hero-copy': {
    desktop: { display: 'flex', 'flex-direction': 'column', 'justify-content': 'center', 'align-items': 'flex-start', gap: '24px', padding: '64px 56px' },
    tablet: { padding: '40px 32px', gap: '20px' },
    mobile: { padding: '38px 24px' },
  },
  'studio-eyebrow': { desktop: { 'font-size': '13px', 'font-weight': '750', 'letter-spacing': '0.16em', color: '#54614e' } },
  'hero-title': {
    desktop: { 'font-family': 'Georgia, serif', 'font-size': '76px', 'font-weight': '400', 'letter-spacing': '-0.065em', 'line-height': '0.99', color: '#1c241d', 'max-width': '508px' },
    tablet: { 'font-size': '60px' },
    mobile: { 'font-size': '54px' },
  },
  'hero-description': { desktop: { 'max-width': '345px', 'font-size': '19px', color: '#555951' }, mobile: { 'font-size': '16px' } },
  'hero-photo': {
    desktop: { width: '100%', height: '100%', 'min-height': '100%', 'object-fit': 'cover', 'object-position': '57% center', display: 'block' },
    mobile: { height: '280px', 'min-height': '0' },
  },
  'studio-cta': { desktop: { display: 'inline-flex', 'align-items': 'center', padding: '13px 20px', background: '#283c30', color: '#ffffff', 'text-decoration': 'none', 'border-radius': '4px', 'font-weight': '620', 'font-size': '15px' } },
  'studio-section': { desktop: { display: 'grid', gap: '22px', padding: '52px 48px' }, tablet: { padding: '36px 32px' }, mobile: { padding: '32px 20px' } },
  'section-title': { desktop: { 'font-family': 'Georgia, serif', 'font-size': '48px', 'letter-spacing': '-0.05em', 'font-weight': '400', 'line-height': '1.05' }, mobile: { 'font-size': '38px' } },
  'studio-footer': {
    desktop: { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', gap: '16px', padding: '28px 48px', background: '#f5f4ef', 'font-size': '15px' },
    mobile: { 'align-items': 'flex-start', 'flex-direction': 'column', padding: '28px 20px' },
  },
  'story-image': { desktop: { width: '100%', 'max-height': '500px', 'object-fit': 'cover', 'border-radius': '4px' } },
  'story-copy': { desktop: { 'font-size': '19px', 'max-width': '65ch', 'white-space': 'pre-line' }, mobile: { 'font-size': '16px' } },
};

export const initialProject: Project = {
  name: 'Estudio Norte', version: 1, domain: '', hosting: 'static', classes,
  components: [
    { id: 'header-component', name: 'Encabezado principal', root: header, fields: [{ nodeId: 'brand', prop: 'text', label: 'Marca' }] },
    { id: 'footer-component', name: 'Pie de página', root: footer, fields: [{ nodeId: 'copyright', prop: 'text', label: 'Copyright' }] },
  ],
  pages: [
    {
      id: 'home', name: 'Inicio', path: '/', seoTitle: 'Estudio Norte — Arquitectura e interiores',
      description: 'Estudio de arquitectura e interiores. Espacios honestos y duraderos.',
      nodes: [
        instance('home-header', 'Encabezado principal', 'header-component'),
        demo('main', 'home-main', 'Contenido principal', { children: [
          hero,
          demo('section', 'home-stories', 'Últimos artículos', {
            classes: ['studio-section'],
            children: [text('p', 'journal-label', 'Etiqueta', 'EL DIARIO', ['studio-eyebrow']),
              text('h2', 'journal-title', 'Título de la sección', 'Ideas que habitan', ['section-title']), collectionList('home-collection')],
          }),
        ] }),
        instance('home-footer', 'Pie de página', 'footer-component'),
      ],
    },
    {
      id: 'blog', name: 'Blog', path: '/blog/', seoTitle: 'Diario — Estudio Norte',
      description: 'Notas sobre arquitectura, luz y materiales.',
      nodes: [
        instance('blog-header', 'Encabezado principal', 'header-component'),
        demo('main', 'blog-main', 'Diario', { classes: ['studio-section'], children: [
          text('p', 'blog-eyebrow', 'Etiqueta', 'ESTUDIO NORTE', ['studio-eyebrow']),
          text('h1', 'blog-title', 'Título principal', 'El diario', ['section-title']),
          text('p', 'blog-intro', 'Descripción', 'Notas sobre arquitectura, luz y materiales.', ['hero-description']),
          collectionList('blog-collection'),
        ] }),
        instance('blog-footer', 'Pie de página', 'footer-component'),
      ],
    },
    {
      id: 'contact', name: 'Contacto', path: '/contacto/', seoTitle: 'Contacto — Estudio Norte',
      description: 'Hablemos de tu próximo proyecto.',
      nodes: [
        instance('contact-header', 'Encabezado principal', 'header-component'),
        demo('main', 'contact-main', 'Contacto', { classes: ['studio-section'], children: [
          text('h1', 'contact-title', 'Título principal', 'Hablemos de tu proyecto.', ['section-title']),
          text('p', 'contact-desc', 'Descripción', 'Cuéntanos qué tienes en mente.', ['hero-description']),
          makeBlock('form'),
        ] }),
        instance('contact-footer', 'Pie de página', 'footer-component'),
      ],
    },
    {
      id: 'article', name: 'Artículo', path: '/blog/', seoTitle: 'Diario — Estudio Norte',
      description: '', collectionId: 'articles',
      nodes: [
        instance('story-header', 'Encabezado principal', 'header-component'),
        demo('article', 'story-main', 'Artículo', { classes: ['studio-section'], children: [
          link('story-back', 'Volver al diario', 'blog'),
          demo('h1', 'story-title', 'Título del artículo', {
            text: 'Título del artículo', classes: ['section-title'], bindings: { text: 'title' },
          }),
          demo('img', 'story-photo', 'Portada del artículo', { classes: ['story-image'], bindings: { src: 'image', alt: 'title' } }),
          demo('p', 'story-content', 'Contenido del artículo', {
            text: 'Contenido del artículo', classes: ['story-copy'], bindings: { text: 'body' },
          }),
        ] }),
        instance('story-footer', 'Pie de página', 'footer-component'),
      ],
    },
  ],
  collections: [
    {
      id: 'articles', name: 'Artículos',
      fields: [
        { key: 'title', name: 'Título', type: 'text' },
        { key: 'summary', name: 'Resumen', type: 'longtext' },
        { key: 'image', name: 'Portada', type: 'image' },
        { key: 'body', name: 'Contenido', type: 'longtext' },
      ],
      entries: [
        { id: 'light', slug: 'la-luz-como-material', values: {
          title: 'La luz como material',
          summary: 'Cómo cambia un espacio cuando diseñamos a partir de la luz natural.',
          image: '/media/architecture.webp',
          body: 'La luz natural transforma un espacio a lo largo del día. Observar de dónde viene, en qué superficies se refleja y cuándo llega nos ayuda a decidir dónde abrir una ventana y cómo elegir los materiales.\n\nEn este proyecto, el espacio se abre al jardín para seguir el recorrido del sol.',
        } },
        { id: 'materials', slug: 'materiales-que-envejecen-bien', values: {
          title: 'Materiales que envejecen bien',
          summary: 'Madera, piedra y acabados que ganan carácter con el uso.',
          image: '/media/interior.webp',
          body: 'Un material honesto admite el paso del tiempo. La madera se oscurece, la piedra cambia con el roce y los textiles guardan las huellas del uso. Elegirlos pensando en su mantenimiento hace que una casa siga siendo habitable durante años.',
        } },
      ],
    },
  ],
};
