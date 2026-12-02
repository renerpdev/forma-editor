import type { Collection, Entry } from '../model';
import { nativeSiteForm } from '../siteFormFields';
import { withCardHover } from '../siteInteractiveComponents';
import { cmsList, cmsPhoto, cmsText, photoValues } from './cms';
import { box, copy, image, section, wrap, rule, type SiteTemplate } from './structure';
import { landingPage, photography, band, body, buttonLink, grid, group, heading, metric, title, tabSet } from './landing';

const art = photography("brasa", {
  mesa: "Cuenco negro con arroz, huevo y vegetales sobre fondo mango",
  burger: "Hamburguesa con cheddar en pan de papa",
  pizza: "Pizza de tomate, albahaca y mozzarella",
  sandwich: "Sándwich de pollo y hojas verdes",
  tacos: "Tacos de verduras con lima",
  ensalada: "Bowl de hojas, granos y aguacate",
  pollo: "Pollo dorado al horno con limón",
  empanadas: "Bandeja de empanadas al horno",
});

const categories = ['Al pan', 'Al horno', 'Vegetal'];
const specialPlacements = ['Primera fila', 'Segunda fila'];

const dishes: Collection = {
  id: 'brasa-dishes',
  name: 'Platos',
  fields: [
    { key: 'title', name: 'Nombre del plato', type: 'text', required: true },
    { key: 'category', name: 'Categoría', type: 'option', options: categories },
    { key: 'price', name: 'Precio en pesos (ej. $ 410)', type: 'text', required: true },
    { key: 'image', name: 'Foto', type: 'image', required: true },
    { key: 'alt', name: 'Texto alternativo de la foto', type: 'text' },
    { key: 'offer', name: 'Mostrar en ofertas del día', type: 'switch' },
    { key: 'special', name: 'Ubicación en especiales', type: 'option', options: specialPlacements },
    { key: 'specialLabel', name: 'Etiqueta del especial', type: 'text' },
    { key: 'specialHeading', name: 'Titular del especial', type: 'text' },
    { key: 'description', name: 'Descripción', type: 'longtext' },
  ],
  entries: [
    { slug: 'doble-cheddar', title: 'Doble cheddar', photo: art.burger, price: '$ 410', category: 'Al pan', offer: true },
    { slug: 'margarita-al-horno', title: 'Margarita al horno', photo: art.pizza, price: '$ 460', category: 'Al horno', offer: true },
    { slug: 'pollo-al-pan', title: 'Pollo al pan', photo: art.sandwich, price: '$ 340', category: 'Al pan', offer: true },
    { slug: 'tacos-de-estacion', title: 'Tacos de estación', photo: art.tacos, price: '$ 350', category: 'Vegetal', offer: true },
    { slug: 'bowl-de-la-huerta', title: 'Bowl de la huerta', photo: art.ensalada, price: '$ 330', category: 'Vegetal', offer: false },
    { slug: 'empanadas-criollas', title: 'Empanadas criollas', photo: art.empanadas, price: '$ 290', category: 'Al horno', offer: false },
  ].map<Entry>(({ slug, title, photo, price, category, offer }) => ({
    id: slug,
    slug,
    values: { title, ...photoValues(photo), price, category, offer: String(offer) },
  })).concat([
    {
      id: 'pollo-al-limon',
      slug: 'pollo-al-limon',
      values: {
        title: 'Pollo al limón', ...photoValues(art.pollo), price: '$ 890',
        special: specialPlacements[0], specialLabel: 'El especial del domingo', specialHeading: 'Pollo de horno y limones asados.',
        description: 'Para dos, con papas doradas y ensalada de hierbas.',
      },
    },
    {
      id: 'sandwich-caliente',
      slug: 'sandwich-caliente',
      values: {
        title: 'Sándwich caliente', ...photoValues(art.sandwich), price: '$ 380',
        special: specialPlacements[1], specialLabel: 'Para llevar', specialHeading: 'El sándwich de la esquina.',
        description: 'Pan tostado, pollo y hojas frescas. Sale tibio al mediodía.',
      },
    },
  ]),
};

const kitchens: Collection = {
  id: 'brasa-kitchens',
  name: 'Cocinas',
  fields: [
    { key: 'title', name: 'Nombre de la cocina', type: 'text', required: true },
    { key: 'neighborhood', name: 'Barrio', type: 'text', required: true },
    { key: 'image', name: 'Foto', type: 'image', required: true },
    { key: 'alt', name: 'Texto alternativo de la foto', type: 'text' },
    { key: 'description', name: 'Descripción', type: 'longtext', required: true },
  ],
  entries: [
    { slug: 'la-esquina', title: 'La Esquina', photo: art.pizza, neighborhood: 'Cordón', description: 'Pizza de fermentación lenta y horno de piedra.' },
    { slug: 'dona-rita', title: 'Doña Rita', photo: art.empanadas, neighborhood: 'Palermo', description: 'Repulgues a mano y rellenos que cambian con el día.' },
    { slug: 'verde-mesa', title: 'Verde Mesa', photo: art.ensalada, neighborhood: 'Centro', description: 'Verduras de estación y granos en su punto.' },
  ].map(({ slug, photo, ...values }) => ({ id: slug, slug, values: { ...values, ...photoValues(photo) } })),
};

function dishCard() {
  return withCardHover(box('article', 'Plato', 'art-card', [
    cmsPhoto('Foto del plato', 'photo card-image'),
    group('Información del plato', 'compact card-copy', [
      cmsText('p', 'Precio', 'price', 'eyebrow'),
      cmsText('h3', 'Nombre del plato', 'title', 'card-title'),
      cmsText('p', 'Categoría', 'category', 'body-text'),
      buttonLink('Consultar', 'pedido'),
    ]),
  ]));
}

function kitchenCard() {
  return withCardHover(box('article', 'Cocina', 'art-card', [
    cmsPhoto('Foto de la cocina', 'photo card-image'),
    group('Información de la cocina', 'compact card-copy', [
      cmsText('p', 'Barrio', 'neighborhood', 'eyebrow'),
      cmsText('h3', 'Nombre de la cocina', 'title', 'card-title'),
      cmsText('p', 'Descripción', 'description', 'body-text'),
      buttonLink('Ver platos', 'carta'),
    ]),
  ]));
}

function specialRow(imageFirst: boolean) {
  const photo = cmsPhoto('Foto del especial', 'photo');
  const details = group('Información del especial', 'stack', [
    cmsText('p', 'Etiqueta del especial', 'specialLabel', 'eyebrow'),
    cmsText('h2', 'Titular del especial', 'specialHeading', 'section-title'),
    cmsText('p', 'Descripción', 'description', 'body-text'),
    buttonLink(imageFirst ? 'Consultar disponibilidad' : 'Consultar menú', 'pedido'),
  ]);
  return cmsList(dishes, group('Especial', 'two-columns special', imageFirst ? [photo, details] : [details, photo]), {
    classes: 'stack',
    filter: { field: 'special', value: specialPlacements[imageFirst ? 0 : 1] },
  });
}

export const brasa: SiteTemplate = {
  id: "brasa", name: "Brasa", category: "Comida y delivery",
  description: "Guía de cocinas de barrio con carta por categoría, especiales y pedidos de menú.",
  cover: art.mesa, photos: Object.values(art),
  build(name) {
    return landingPage({
      name, description: "Guía de cocinas de barrio con carta por categoría, especiales y pedidos de menú.",
      theme: { paper: "#ffffff", ink: "#30261c", muted: "#655848", line: "#eedfbf", accent: "#ad4204", onAccent: "#fff", display: "sans" },
      collections: [dishes, kitchens],
      sections: [
        section('Portada del mercado', 'market-hero', [image(art.mesa,'market-backdrop',true),wrap([group('Elegir comida','hero-panel',[title('¿Qué se come hoy?'),copy('p','Cocinas de barrio, precios claros y algo rico a unas cuadras.'),group('Cómo recibirlo','order-box',[copy('span','¿Buscás algo para almorzar?'),buttonLink('Ver la carta','carta')])])])]),
        band('ofertas','Ofertas del día',[
          cmsList(dishes, dishCard(), { classes: 'grid-4', filter: { field: 'offer', value: 'true' } }),
        ]),
        band('funciona','Cómo funciona',[heading('De la cocina a tu mesa'),grid('Pasos del pedido',3,[metric('01','Elegí un plato'),metric('02','Consultá a la cocina'),metric('03','Coordiná retiro o entrega')])],'center','cream'),
        band('carta','Carta',[
          heading('Los favoritos del barrio'),
          tabSet('Categorías de comida', ['Todos', ...categories].map(label => ({
            label,
            children: [cmsList(dishes, dishCard(), {
              classes: 'grid-3',
              filter: { field: 'category', ...(label !== 'Todos' && { value: label }) },
            })],
          }))),
        ]),
        band('cocinas','Cocinas destacadas',[
          heading('Cocinas destacadas'),
          cmsList(kitchens, kitchenCard(), { classes: 'grid-3' }),
        ]),
        band('especiales','Especiales de la casa',[specialRow(true), specialRow(false)]),
        band('pedido','Pedir el menú',[
          group('Pedido','compact',[heading('¿Listo para elegir?'),body('Dejá tu correo y la cocina te confirma el plato y la entrega.')]),
          nativeSiteForm('brasa-pedido', 'Consulta de menú', [
            { type: 'select', name: 'opcion', label: 'Plato', choices: [], collectionId: dishes.id, required: true },
            { type: 'email', name: 'correo', label: 'Correo electrónico', required: true },
          ], 'Consultar a la cocina'),
        ],'two-columns','cream'),
      ],
      styles: {
        'brand-name': rule({color:'#b74404','font-weight':'700'}), 'hero-title': rule({'font-weight':'700','font-size':'clamp(3rem,6vw,6rem)'}),
        'section-title': rule({'font-weight':'700','font-size':'clamp(2rem,3.7vw,3.4rem)'}),
        'market-hero': rule({position:'relative',isolation:'isolate',background:'#ffc52b',display:'grid','align-items':'center','min-height':'clamp(350px,37vw,560px)'},{'padding-bottom':'170px'}),
        'market-backdrop': rule({position:'absolute',inset:'0',width:'100%',height:'100%','object-fit':'cover','z-index':'-1'},{top:'auto',bottom:'0',height:'175px','object-position':'right 58%'}),
        'hero-panel': rule({display:'grid',gap:'17px','max-width':'min(90%,550px)','padding-block':'30px'}),
        'order-box': rule({background:'#fff',padding:'16px',display:'flex','align-items':'center','flex-wrap':'wrap',gap:'12px','border-radius':'10px'}),
        cream: rule({background:'#fff4db'}), 'art-card': rule({background:'#fff','border-radius':'12px','box-shadow':'0 4px 20px #462b0d12',display:'grid','align-content':'start',overflow:'hidden'}),
        'card-image': rule({'aspect-ratio':'1.55'}), 'tab-button': rule({border:'1px solid #dfbb90',background:'#fff5df',color:'#813000',padding:'9px 16px','border-radius':'100px',cursor:'pointer'}),
        special: rule({background:'#fff9ee',padding:'18px','border-radius':'16px',overflow:'hidden'}),
        'site-footer': rule({background:'#201d1a',color:'#fff5eb'}), 'site-cta':rule({'border-radius':'7px'}),
      },
      navigation: [["#ofertas", "Ofertas"], ["#carta", "Carta"], ["#cocinas", "Cocinas"], ["#pedido", "Pedir menú"]],
      footer: { tagline: "Comida y delivery", description: "Guía de cocinas de barrio con carta por categoría, especiales y pedidos de menú.", groups: [
        { title: "Explorar", links: [["#ofertas", "Ofertas"], ["#carta", "Carta"], ["#cocinas", "Cocinas"], ["#pedido", "Pedir menú"]] },
        { title: "Cocinas de cercanía", lines: ["Centro · Cordón · Parque Rodó", "Almuerzos de martes a domingo"] },
      ] },
    });
  },
};
