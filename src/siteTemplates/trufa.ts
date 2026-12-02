import { box, copy, image, rule, type SiteTemplate } from './structure';
import {
  artworkCard,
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
  title,
} from './landing';

const art = photography('trufa', {
  perro: 'Corgi con gafas redondas amarillas sobre un fondo crema',
  bano: 'Pictograma de baño para mascotas',
  corte: 'Tijeras de peluquería',
  correa: 'Correa de paseo',
  hueso: 'Hueso para jugar',
  casa: 'Casita de estadía',
  collie: 'Collie de pelo largo sentado',
  paseo: 'Persona paseando con un perro blanco',
  galletas: 'Bolsa rosa de galletas para perro',
  bocados: 'Bolsa menta de bocados para perro',
  tiras: 'Bolsa amarilla de tiras de zanahoria',
  alma: 'Alma abrazando a su spaniel',
  tomi: 'Tomi junto a su perro mestizo',
});

const care = [['Baño', art.bano], ['Peluquería', art.corte], ['Paseos', art.correa], ['Juego', art.hueso], [
  'Estadía',
  art.casa,
]] as const;

export const trufa: SiteTemplate = {
  id: 'trufa',
  name: 'Trufa',
  category: 'Cuidado de mascotas',
  description: 'Tienda y club para perros con cuidados, snacks, historias y turnos.',
  cover: art.perro,
  photos: Object.values(art),
  build(name) {
    return landingPage({
      name,
      description: 'Tienda y club para perros con cuidados, snacks, historias y turnos.',
      theme: {
        paper: '#ffffff',
        ink: '#123c43',
        muted: '#45666a',
        line: '#d9e7df',
        accent: '#0e5361',
        onAccent: '#fff',
        display: 'sans',
      },
      sections: [
        band(
          'inicio',
          'Portada',
          [
            group('El club de mascotas', 'stack', [
              eyebrow('El club del barrio'),
              title('Todo para tu mejor compañero.'),
              body('Baños tranquilos, paseos con tiempo y una despensa llena de premios para perros.'),
              buttonLink('Explorar los cuidados', 'cuidados'),
            ]),
            image(art.perro, 'photo dog-hero', true),
          ],
          'two-columns',
          'butter',
        ),
        band('cuidados', 'Cuidados', [
          heading('Servicios para tu perro'),
          group(
            'Categorías de cuidado',
            'pet-services',
            care.map(([label, pic]) =>
              box('a', label, 'service-pill', [image(pic, 'pet-icon'), copy('span', label)], { href: '#turnos' })
            ),
          ),
        ]),
        band('club', 'El club', [
          image(art.collie, 'photo pet-portrait'),
          group('Cómo trabajamos', 'stack', [
            eyebrow('Cuidado con paciencia'),
            heading('Ellos hablan. Nosotros escuchamos.'),
            body(
              'Los primeros minutos son para conocernos. Respetamos los tiempos de cada perro y acordamos con su familia qué necesita.',
            ),
            buttonLink('Conocer los turnos', 'turnos'),
          ]),
        ], 'two-columns'),
        band('despensa', 'La despensa', [
          eyebrow('Premios y bocados'),
          heading('La despensa de Trufa'),
          grid('Selección del club', 3, [
            artworkCard(
              'Galletas de avena',
              art.galletas,
              '120 g',
              'Galletas horneadas en tandas pequeñas.',
              disclosure('Ver presentación', 'Bolsa resellable. Consultá ingredientes y disponibilidad en el club.'),
            ),
            artworkCard(
              'Bocados de paseo',
              art.bocados,
              '90 g',
              'Tamaño chico para llevar en el bolsillo.',
              disclosure(
                'Ver presentación',
                'Bolsa de bocados blandos. Elegí la presentación acorde al tamaño de tu perro.',
              ),
            ),
            artworkCard(
              'Tiras de zanahoria',
              art.tiras,
              '100 g',
              'Un premio para después de la vuelta.',
              disclosure('Ver presentación', 'Tiras deshidratadas en bolsa. Consultá la etiqueta antes de ofrecerlas.'),
            ),
          ]),
        ]),
        band(
          'paseos',
          'Paseos',
          [
            group('Un paseo diferente', 'stack', [
              heading('La mejor parte del día sale a caminar.'),
              body(
                'Armamos pequeños grupos de paseo según energía, tamaño y rutinas. Antes de la primera salida coordinamos una visita.',
              ),
              buttonLink('Coordinar un paseo', 'turnos'),
            ]),
            image(art.paseo, 'photo pet-portrait'),
          ],
          'two-columns',
          'mint-wash',
        ),
        band('familias', 'Familias del club', [
          heading('Los habituales'),
          grid('Historias del barrio', 2, [
            artworkCard(
              'Alma y Bruna',
              art.alma,
              'Peluquería',
              '“Bruna ya sabe a qué puerta tocar cuando llega el día del baño.”',
            ),
            artworkCard(
              'Tomi y Lolo',
              art.tomi,
              'Paseos',
              '“Le hace bien tener un grupo fijo. Nos mandan un resumen después de cada salida.”',
            ),
          ]),
        ]),
        band(
          'turnos',
          'Solicitar turno',
          [
            group('Contacto', 'stack', [
              eyebrow('El primer encuentro'),
              heading('¿Nos presentás a tu perro?'),
              body('Elegí el cuidado y te escribimos para coordinar un horario.'),
            ]),
            choiceForm('trufa-turno', 'Turno para mascota', 'Cuidado', care.map((item) => item[0]), 'Pedir un turno'),
          ],
          'two-columns',
          'mint-wash',
        ),
      ],
      styles: {
        'brand-name': rule({ color: '#a95b03', 'font-weight': '700' }),
        butter: rule({ background: '#fdf9e8', 'border-bottom-right-radius': '12% 8%' }),
        'hero-title': rule({ 'font-size': 'clamp(2.8rem,5.8vw,5.6rem)', 'font-weight': '700', 'max-width': '14ch' }),
        'section-title': rule({ 'font-size': 'clamp(2rem,3.8vw,3.5rem)', 'font-weight': '700' }),
        'dog-hero': rule({ 'object-fit': 'contain', 'aspect-ratio': '1.34' }),
        'pet-services': rule({ display: 'grid', 'grid-template-columns': 'repeat(5,minmax(0,1fr))', gap: '12px' }, {
          'grid-template-columns': 'repeat(2,minmax(0,1fr))',
        }),
        'service-pill': rule({
          display: 'grid',
          'justify-items': 'center',
          gap: '10px',
          padding: '15px 8px',
          border: '1px solid #b7e0db',
          'border-radius': '16px',
          background: '#f5fffc',
          color: '#174b52',
          'text-decoration': 'none',
          'font-weight': '700',
        }),
        'pet-icon': rule({ width: '62px', height: '62px', 'object-fit': 'contain', 'mix-blend-mode': 'multiply' }),
        'pet-portrait': rule({ 'aspect-ratio': '1', 'max-width': '480px', 'margin-inline': 'auto', 'object-fit': 'cover', 'border-radius': '38% 24% 36% 18% / 34% 25% 32% 24%' }),
        'mint-wash': rule({ background: '#f2f9f6' }),
        'card-image': rule({ 'aspect-ratio': '1.4', 'object-fit': 'contain', 'border-radius': '18px' }),
        'card-copy': rule({ padding: '15px 0' }),
        'site-cta': rule({ 'border-radius': '8px' }),
        'site-footer': rule({ background: '#edf5f0' }),
      },
      navigation: [['#cuidados', 'Cuidados'], ['#despensa', 'Despensa'], ['#familias', 'Familias'], [
        '#turnos',
        'Pedir turno',
      ]],
      footer: {
        tagline: 'Cuidado de mascotas',
        description: 'Tienda y club para perros con cuidados, snacks, historias y turnos.',
        groups: [
          {
            title: 'Explorar',
            links: [['#cuidados', 'Cuidados'], ['#despensa', 'Despensa'], ['#familias', 'Familias'], [
              '#turnos',
              'Pedir turno',
            ]],
          },
          { title: 'El club', lines: ['Parque Batlle · Montevideo', 'Lunes a sábado, de 9 a 18 h'] },
        ],
      },
    });
  },
};
