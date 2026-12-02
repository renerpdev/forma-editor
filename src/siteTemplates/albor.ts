import { box, copy, image, rule, section, type SiteTemplate, wrap } from './structure';
import {
  band,
  body,
  buttonLink,
  choiceForm,
  disclosure,
  eyebrow,
  grid,
  group,
  heading,
  inquiry,
  landingPage,
  metric,
  photography,
  slideShow,
} from './landing';

const art = photography('albor', {
  medico: 'Médico con anteojos y bata blanca sobre fondo celeste',
  equipo: 'Profesionales con indumentaria azul en un quirófano',
  consulta: 'Médica conversando con una paciente en un consultorio luminoso',
  clinica: 'Estetoscopio azul',
  cardio: 'Pictograma de un corazón',
  trauma: 'Pictograma de una articulación',
  psico: 'Dos globos de conversación',
});

const departments = [
  ['Medicina general', art.clinica, 'Consultas de atención primaria para personas adultas.'],
  ['Cardiología', art.cardio, 'Consultas programadas con el equipo de cardiología.'],
  ['Traumatología', art.trauma, 'Evaluación clínica del movimiento y de las articulaciones.'],
  ['Psicología', art.psico, 'Entrevistas y espacios de acompañamiento.'],
] as const;

export const albor: SiteTemplate = {
  id: 'albor',
  name: 'Albor',
  category: 'Centro médico',
  description: 'Centro médico con especialidades, presentación del equipo y un formulario para solicitar hora.',
  cover: art.medico,
  photos: Object.values(art),
  build(name) {
    return landingPage({
      name,
      description: 'Centro médico con especialidades, presentación del equipo y un formulario para solicitar hora.',
      theme: {
        paper: '#ffffff',
        ink: '#102b43',
        muted: '#4a6073',
        line: '#d6e3f0',
        accent: '#065ecb',
        onAccent: '#fff',
        display: 'sans',
      },
      sections: [
        section('Portada del centro', 'clinic-hero', [
          wrap([
            group('Encontrar atención', 'stack', [
              box('h1', 'Encontrá tu especialista.', 'hero-title', [
                copy('span', 'Encontrá tu '),
                copy('span', 'especialista.', 'clinical-blue'),
              ]),
              body('Conocé las especialidades y solicitá una consulta programada con nuestro equipo.'),
              buttonLink('Buscar una especialidad', 'especialidades'),
            ]),
            image(art.medico, 'photo doctor', true),
          ], 'two-columns clinic-intro'),
        ]),
        section('El centro en números', 'blue-belt', [
          wrap([
            metric('4', 'especialidades'),
            metric('2', 'turnos de atención'),
            metric('1', 'equipo de coordinación'),
          ], 'grid-3 clinic-metrics'),
        ]),
        band('especialidades', 'Especialidades', [
          heading('Nuestras especialidades'),
          grid(
            'Consultorios',
            4,
            departments.map(([label, pic, description]) =>
              box('article', label, 'department', [
                image(pic, 'medical-icon'),
                copy('h3', label),
                body(description),
                buttonLink('Pedir hora', 'consulta', 'clinical-link'),
              ])
            ),
          ),
        ]),
        band('centro', 'Acerca del centro', [
          image(art.equipo, 'photo clinic-photo'),
          group('El equipo', 'stack', [
            heading('Un equipo que se conoce.'),
            body(
              'Medicina general y especialidades comparten una recepción y un espacio de trabajo. Podés coordinar tus visitas desde un mismo lugar.',
            ),
            disclosure(
              '¿Qué llevo a la primera consulta?',
              'La recepción te confirma la hora, el profesional y los documentos necesarios al coordinar tu visita.',
            ),
          ]),
        ], 'two-columns'),
        band(
          'experiencias',
          'Experiencias',
          [
            group('La experiencia', 'stack', [eyebrow('En primera persona'), heading('Así vivieron su visita.')]),
            slideShow(
              'Experiencias del centro',
              [
                '“Me confirmaron por correo el horario y el nombre de la profesional.” — Laura',
                '“Pude coordinar dos consultas desde la misma recepción.” — Andrés',
              ].map((text) => copy('blockquote', text, 'patient-card')),
            ),
          ],
          'two-columns',
          'ice',
        ),
        band('consulta', 'Coordinación de consultas', [
          group('Reserva de consulta', 'stack', [
            heading('Coordiná tu próxima consulta.'),
            body('Elegí la especialidad e indicá un correo de contacto. Recepción te enviará las opciones de horario.'),
            choiceForm(
              'albor-agenda',
              'Solicitud de hora',
              'Especialidad',
              departments.map((item) => item[0]),
              'Solicitar hora',
            ),
          ]),
          image(art.consulta, 'photo clinic-photo'),
        ], 'two-columns'),
        band(
          'boletin',
          'Boletín del centro',
          [
            heading('Recibí las novedades de Albor.'),
            inquiry('albor-boletin', 'Boletín del centro', 'Suscribirme', true),
          ],
          'center',
          'medical-news',
        ),
      ],
      styles: {
        'site-header': rule({ background: '#d5e9fc', 'border-bottom': 'none' }),
        'brand-name': rule({ 'font-weight': '700', color: '#075abb' }),
        'hero-title': rule({ 'font-size': 'clamp(3rem,6vw,5.8rem)', 'font-weight': '700' }),
        'clinical-blue': rule({ color: '#065dcc' }),
        'section-title': rule({ 'font-size': 'clamp(2rem,3.7vw,3.25rem)', 'font-weight': '700' }),
        'clinic-hero': rule({ background: '#d5e9fc', overflow: 'hidden' }),
        'clinic-intro': rule({ 'padding-top': '30px', 'align-items': 'center' }),
        doctor: rule({ 'object-fit': 'contain', height: 'clamp(290px,36vw,520px)', 'align-self': 'end' }),
        'blue-belt': rule({ background: '#0861ca', color: '#fff' }),
        'clinic-metrics': rule({ 'padding-block': '20px', 'text-align': 'center' }, {
          'grid-template-columns': 'repeat(3,minmax(0,1fr))',
        }),
        department: rule({
          border: '1px solid #d1deec',
          'border-radius': '15px',
          padding: '21px',
          display: 'grid',
          gap: '14px',
          'align-content': 'start',
        }),
        'medical-icon': rule({ width: '54px', height: '54px', 'border-radius': '50%' }),
        'clinical-link': rule({ color: '#075cba', 'font-weight': '700' }),
        'clinic-photo': rule({ 'aspect-ratio': '1.65', 'border-radius': '19px' }),
        ice: rule({ background: '#e5f1ff' }),
        'patient-card': rule({
          background: '#fff',
          padding: 'clamp(22px,4vw,42px)',
          'border-radius': '16px',
          'font-size': 'clamp(1.2rem,2vw,1.8rem)',
        }),
        'medical-news': rule({ background: '#095fc6', color: '#fff' }),
        'contact-form': rule({ 'text-align': 'left' }),
        'site-cta': rule({ 'border-radius': '35px', border: '1px solid currentColor' }),
        'site-footer': rule({ background: '#074f9e', color: '#fff' }),
        'form-input': rule({ background: '#fff', color: '#183650' }),
      },
      navigation: [['#especialidades', 'Especialidades'], ['#centro', 'El centro'], ['#consulta', 'Pedir hora'], [
        '#boletin',
        'Novedades',
      ]],
      footer: {
        tagline: 'Centro médico',
        description: 'Centro médico con especialidades, presentación del equipo y un formulario para solicitar hora.',
        groups: [
          {
            title: 'Explorar',
            links: [['#especialidades', 'Especialidades'], ['#centro', 'El centro'], ['#consulta', 'Pedir hora'], [
              '#boletin',
              'Novedades',
            ]],
          },
          { title: 'Recepción', lines: ['Montevideo · Consultas programadas', 'Lunes a viernes, de 8 a 19 h'] },
        ],
      },
    });
  },
};
