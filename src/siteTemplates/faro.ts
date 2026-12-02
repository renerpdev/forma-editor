import { box, copy, image, rule, type SiteTemplate } from './structure';
import {
  artworkCard,
  band,
  body,
  buttonLink,
  datedChoiceForm,
  disclosure,
  eyebrow,
  grid,
  group,
  heading,
  landingPage,
  metric,
  photography,
  slideShow,
} from './landing';

const art = photography('faro', {
  coupe: 'Coupé deportivo azul visto de tres cuartos en un estudio claro',
  compacto: 'Auto compacto azul',
  sedan: 'Sedán plateado de cuatro puertas',
  suv: 'SUV verde oscuro',
  cabrio: 'Descapotable amarillo',
  viajera: 'Viajera al lado de su auto en la costa',
  viajero: 'Viajero con bolso junto a un auto',
  telefono: 'Vista de una solicitud de auto en el teléfono',
});

const fleet = [
  ['Compacto urbano', art.compacto, 'USD 39 / día', 'Manual · 4 plazas · 2 valijas'],
  ['Sedán de ruta', art.sedan, 'USD 55 / día', 'Automático · 5 plazas · 3 valijas'],
  ['SUV familiar', art.suv, 'USD 75 / día', 'Automático · 5 plazas · 4 valijas'],
  ['Cabrio costa', art.cabrio, 'USD 92 / día', 'Automático · 2 plazas · 1 valija'],
] as const;

export const faro: SiteTemplate = {
  id: 'faro',
  name: 'Faro',
  category: 'Alquiler de autos',
  description: 'Alquiler de autos con comparador de flota, tarifas de ejemplo y consulta por fechas.',
  cover: art.coupe,
  photos: Object.values(art),
  build(name) {
    return landingPage({
      name,
      description: 'Alquiler de autos con comparador de flota, tarifas de ejemplo y consulta por fechas.',
      theme: {
        paper: '#fff',
        ink: '#162837',
        muted: '#465d72',
        line: '#dee7ef',
        accent: '#166bb6',
        onAccent: '#fff',
        display: 'sans',
      },
      sections: [
        band('inicio', 'Portada', [
          group('Tu próximo auto', 'stack', [
            box('h1', 'Tu próximo viaje empieza acá.', 'hero-title', [
              copy('span', 'Tu próximo viaje '),
              copy('span', 'empieza acá.', 'accent-word'),
            ]),
            body(
              'Autos para moverte por la ciudad y salir a la ruta. Elegí el modelo, consultá las fechas y coordiná el retiro.',
            ),
            buttonLink('Explorar la flota', 'flota'),
          ]),
          image(art.coupe, 'photo hero-car', true),
        ], 'two-columns fleet-hero'),
        band('reserva', 'Consultar disponibilidad', [
          datedChoiceForm(
            'faro-reserva',
            'Consulta de alquiler',
            'Categoría',
            fleet.map((item) => item[0]),
            'Consultar fechas',
            ['Retiro', 'Devolución'],
          ),
        ], 'booking-strip'),
        band('como', 'Cómo funciona', [
          eyebrow('Cómo funciona'),
          heading('Tres pasos para salir a la ruta.'),
          grid('Pasos', 3, [
            metric('01', 'Elegí la categoría'),
            metric('02', 'Indicá tus fechas'),
            metric('03', 'Coordiná el retiro'),
          ]),
        ], 'center'),
        band('ventajas', 'El servicio', [
          image(art.sedan, 'photo hero-car'),
          group('Qué incluye', 'stack', [
            eyebrow('Por qué Faro'),
            heading('Un viaje con las cuentas claras.'),
            disclosure('Tarifa por día', 'La cotización indica días, cobertura y cargos de entrega.'),
            disclosure('Retiro coordinado', 'Te enviamos el punto de encuentro y el contacto de la agencia.'),
            disclosure('Asistencia en ruta', 'Los documentos de entrega incluyen el teléfono de asistencia.'),
          ]),
        ], 'two-columns'),
        band('flota', 'Flota disponible', [
          eyebrow('Modelos de referencia'),
          heading('Elegí tu próximo auto'),
          grid(
            'Categorías de flota',
            4,
            fleet.map(([label, photo, price, note]) =>
              artworkCard(label, photo, price, note, buttonLink('Consultar fechas', 'reserva'))
            ),
          ),
        ]),
        band(
          'experiencias',
          'Opiniones',
          [
            heading('Qué cuentan quienes viajaron'),
            slideShow(
              'Historias de ruta',
              ([[
                'La costanera al amanecer',
                art.viajera,
                '“Retiramos el compacto en el centro y llegamos a la costa antes del mediodía.”',
              ], [
                'Una escapada en familia',
                art.viajero,
                '“Con el SUV entraron las valijas y las bicicletas. Nos confirmaron todo antes de viajar.”',
              ]] as const).map(([label, pic, note]) =>
                group(label, 'two-columns story', [image(pic, 'photo story-photo'), copy('blockquote', note)])
              ),
            ),
          ],
          'stack',
          'pale-blue',
        ),
        band('contacto', 'Datos de la reserva', [
          group('La confirmación', 'stack', [
            eyebrow('Antes de salir'),
            heading('Tu reserva, siempre a mano.'),
            body('Recibí los detalles en tu correo: modelo solicitado, punto de retiro y condiciones del viaje.'),
            buttonLink('Consultar disponibilidad', 'reserva'),
          ]),
          image(art.telefono, 'photo phone'),
        ], 'two-columns'),
      ],
      styles: {
        'brand-name': rule({
          color: '#146dba',
          'text-transform': 'uppercase',
          'font-size': '1.6rem',
          'font-weight': '700',
        }),
        'hero-title': rule({ 'font-weight': '700', 'font-size': 'clamp(3rem,5.8vw,5.7rem)' }),
        'accent-word': rule({ color: '#176fb8' }),
        'section-title': rule({ 'font-size': 'clamp(2rem,3.4vw,3.5rem)', 'font-weight': '700' }),
        'hero-car': rule({ 'object-fit': 'contain', 'aspect-ratio': '1.65' }),
        'fleet-hero': rule({ 'grid-template-columns': '1fr 1.35fr' }, { 'grid-template-columns': '1fr' }),
        'booking-fields': rule({
          background: '#fff',
          padding: 'clamp(14px,2vw,28px)',
          'border-radius': '16px',
          'box-shadow': '0 7px 26px #143d6418',
          'max-width': 'none',
          'grid-template-columns': 'repeat(4,minmax(0,1fr)) auto',
          'align-items': 'end',
        }, { 'grid-template-columns': '1fr 1fr' }),
        'booking-strip': rule({ 'margin-top': '-32px' }),
        'art-card': rule({
          border: '1px solid #dae4ec',
          'border-radius': '12px',
          overflow: 'hidden',
          'box-shadow': '0 6px 20px #13416810',
        }),
        'card-image': rule({ 'aspect-ratio': '1.65', 'object-fit': 'contain' }),
        'pale-blue': rule({ background: '#eff7ff' }),
        story: rule({
          background: '#fff',
          padding: '18px',
          'font-size': 'clamp(1.2rem,2vw,2rem)',
          'border-radius': '16px',
        }),
        'story-photo': rule({ 'aspect-ratio': '1.85', 'border-radius': '10px' }),
        phone: rule({ 'aspect-ratio': '1.8', 'object-fit': 'contain' }),
        'site-footer': rule({ background: '#092235', color: '#fff' }),
      },
      navigation: [['#reserva', 'Reservar'], ['#como', 'Cómo funciona'], ['#flota', 'Flota'], [
        '#experiencias',
        'Opiniones',
      ]],
      footer: {
        tagline: 'Alquiler de autos',
        description: 'Alquiler de autos con comparador de flota, tarifas de ejemplo y consulta por fechas.',
        groups: [
          {
            title: 'Explorar',
            links: [['#reserva', 'Reservar'], ['#como', 'Cómo funciona'], ['#flota', 'Flota'], [
              '#experiencias',
              'Opiniones',
            ]],
          },
          { title: 'Puntos de retiro', lines: ['Centro · Aeropuerto · Terminal', 'Confirmación por correo'] },
        ],
      },
    });
  },
};
