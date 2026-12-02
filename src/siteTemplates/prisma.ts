import { box, copy, image, section, wrap, rule, type SiteTemplate } from './structure';
import { landingPage, photography, band, body, buttonLink, disclosure, grid, group, heading, inquiry, metric, slideShow, title } from './landing';

const art = photography("prisma", {
  luz: "Neblina de color violeta, coral y azul sobre fondo claro",
  onda: "Identidad visual violeta y negra de un sello de música electrónica",
  folio: "Composición editorial de una web de artistas con collage en color",
  plano: "Dirección digital de una revista de arquitectura en blanco y azul",
  estudio: "Diseñadora trabajando junto a un ventanal en el estudio",
});

export const prisma: SiteTemplate = {
  id: "prisma", name: "Prisma", category: "Estudio digital",
  description: "Estudio creativo con servicios de diseño, proyectos en carrusel y un plan de colaboración mensual.",
  cover: art.luz, photos: Object.values(art),
  build(name) {
    return landingPage({
      name, description: "Estudio creativo con servicios de diseño, proyectos en carrusel y un plan de colaboración mensual.",
      theme: { paper: "#f4f7ff", ink: "#191923", muted: "#575968", line: "#dce0ec", accent: "#503bef", onAccent: "#fff", display: "sans" },
      sections: [
        section('Portada', 'prism-hero', [image(art.luz, 'wash', true), wrap([title('Diseño digital que deja huella.'), buttonLink('Contanos tu idea', 'contacto', 'site-cta prism-action')], 'center')]),
        band('servicios', 'Qué hacemos', [heading('Qué hacemos'), grid('Disciplinas', 4, [
          ...[['Diseño web','Sitios rápidos que cuentan una historia.'], ['Experiencia de uso','Interfaces que se entienden a primera vista.'], ['Identidad visual','Sistemas de marca con carácter propio.'], ['Comercio digital','Tiendas que acompañan la decisión de compra.']].map(([label, text]) => box('article', label, 'prism-tile', [copy('h3', label), body(text)])),
        ]), group('El estudio en acción', 'prism-strip', [copy('h3','Desarrollo a medida'), copy('p','Prototipamos y construimos con el mismo equipo.'), image(art.estudio,'photo studio-shot')])]),
        band('proyectos', 'Proyectos', [heading('Trabajos seleccionados'), slideShow('Proyectos de Prisma', ([
          ['Folio Sur', art.folio, 'Una colección digital para artistas independientes.'], ['Onda', art.onda, 'Un nuevo lenguaje para un sello de música.'], ['Plano', art.plano, 'Una revista de arquitectura hecha para la pantalla.'],
        ] as const).map(([label, photo, note]) => box('figure', label, 'project-showcase', [image(photo, 'photo portfolio-shot'), copy('figcaption', label + ' · ' + note)])))], 'center'),
        band('precios', 'Modalidad de trabajo', [group('Tarifas', 'stack', [heading('Una tarifa clara.'),body('Reservá tiempo de nuestro equipo cada mes. Priorizamos juntos qué diseñar primero.')]), group('Plan mensual', 'prism-tile stack', [copy('h3','Estudio continuo'),body('Diseño y desarrollo, revisión semanal y una persona de contacto.'),metric('USD 2.450','por mes'),buttonLink('Coordinar una reunión','contacto')])], 'two-columns'),
        band('preguntas', 'Preguntas frecuentes', [heading('Preguntas frecuentes'), group('Respuestas', 'compact', [disclosure('¿Qué tipos de proyectos toman?', 'Identidades, productos digitales y webs de marca.'),disclosure('¿Cómo se organiza el trabajo?', 'Una lista compartida de prioridades y una entrega revisable por semana.'),disclosure('¿Puedo contratar una sola entrega?', 'Sí. Escribinos con el alcance para recibir un presupuesto.')])], 'two-columns'),
        band('contacto','Contacto',[heading('Hagamos algo juntos.'),inquiry('prisma-consulta','Proyecto digital','Enviar proyecto')],'center','prism-contact'),
      ],
      styles: {
        'hero-title': rule({ 'font-weight':'700', 'font-size':'clamp(3.1rem,7vw,6.7rem)', 'max-width':'13ch' }),
        'section-title': rule({ 'font-weight':'700','font-size':'clamp(2.1rem,4vw,4rem)' }),
        'brand-name': rule({ 'font-weight':'700','font-size':'1.55rem' }),
        'prism-hero': rule({ position:'relative', isolation:'isolate', display:'grid', 'align-items':'center','min-height':'clamp(360px,42vw,590px)' }),
        'prism-action': rule({ 'justify-self':'center', background:'#181823' }),
        wash: rule({ position:'absolute',inset:'0',width:'100%',height:'100%','object-fit':'cover','z-index':'-1' }),
        'prism-tile': rule({ background:'#fff',padding:'clamp(22px,3vw,44px)','border-radius':'16px',display:'grid',gap:'16px' }),
        'prism-strip': rule({ display:'grid','grid-template-columns':'1fr 1fr .55fr','align-items':'center',gap:'20px',background:'#4641df',color:'#fff','border-radius':'16px',padding:'20px' },{'grid-template-columns':'1fr 1fr'}),
        'studio-shot': rule({ height:'115px','border-radius':'8px' }),
        'project-showcase': rule({ display:'grid',gap:'12px',padding:'clamp(12px,2vw,22px)',background:'#fff','border-radius':'18px','text-align':'left' }),
        'portfolio-shot': rule({ width:'min(78vw,840px)',height:'clamp(240px,38vw,470px)','object-fit':'cover','border-radius':'8px' }),
        'prism-contact': rule({ background:'linear-gradient(152deg,#f4f7ff 45%,#e1dcff 75%,#f9d8d3)' }),
        'contact-form': rule({ 'text-align':'left' }), 'site-cta': rule({ 'border-radius':'8px' }),
      },
      navigation: [["#servicios", "Servicios"], ["#proyectos", "Trabajo"], ["#precios", "Tarifas"], ["#contacto", "Hablemos"]],
      footer: { tagline: "Estudio digital", description: "Estudio creativo con servicios de diseño, proyectos en carrusel y un plan de colaboración mensual.", groups: [
        { title: "Explorar", links: [["#servicios", "Servicios"], ["#proyectos", "Trabajo"], ["#precios", "Tarifas"], ["#contacto", "Hablemos"]] },
        { title: "Estudio remoto", lines: ["Montevideo · Buenos Aires", "Lunes a viernes"] },
      ] },
    });
  },
};
