import { AlignLeft, CalendarClock, CircleHelp, Database, DatabaseZap, FileUp, Hash, Image, Images, Link, ListFilter, Mail, Phone, Pilcrow, Play, Route, Tags, ToggleRight, Type, Droplet, type LucideIcon } from 'lucide-react';
import { type CmsFieldType, type Field } from './model';

export interface CmsHelp {
  title: string;
  description: string;
  example: string;
  Icon: LucideIcon;
}

export const collectionHelp = {
  name: { title: 'Nombre de la colección', Icon: Tags, description: 'Identifica este conjunto de registros en el CMS, en Páginas y al vincular elementos del diseño.', example: 'Artículos de blog' },
  path: { title: 'Ruta de la colección', Icon: Route, description: 'Es la carpeta que comparten las páginas de esta colección. El slug de cada registro completa su dirección.', example: '/articulos/mi-primer-articulo/' },
  fields: { title: 'Campos de la colección', Icon: CircleHelp, description: 'Cada campo guarda un dato de cada registro. El tipo determina cómo lo introduces y qué elementos del diseño pueden usarlo.', example: 'Un artículo puede tener un título, una imagen de portada y una fecha.' },
} satisfies Record<string, CmsHelp>;

export const fieldCatalog: Record<CmsFieldType, CmsHelp> = {
  text: { title: 'Texto', Icon: Type, description: 'Guarda una línea de texto para un título, un nombre o una etiqueta.', example: 'Una casa frente al mar' },
  richtext: { title: 'Texto enriquecido', Icon: Pilcrow, description: 'Combina texto, negritas, cursivas y saltos de línea en el contenido de un registro.', example: 'Un espacio de **luz natural** y _materiales locales_.' },
  image: { title: 'Imagen', Icon: Image, description: 'Guarda una imagen por registro. Puedes elegirla de Recursos o pegar su URL y vincularla a una imagen del lienzo.', example: 'Foto de portada de un artículo' },
  images: { title: 'Varias imágenes', Icon: Images, description: 'Guarda una serie de imágenes por registro. La primera sirve de portada al vincular el campo a una imagen del lienzo.', example: 'Portada, vista interior y detalle de un proyecto' },
  video: { title: 'Enlace de vídeo', Icon: Play, description: 'Guarda la dirección de un vídeo para abrirlo desde un enlace de tu página.', example: 'https://vimeo.com/123456' },
  link: { title: 'Enlace', Icon: Link, description: 'Guarda el destino de un enlace. Admite una dirección web, una ruta del sitio o un ancla.', example: '/contacto/' },
  email: { title: 'Correo electrónico', Icon: Mail, description: 'Guarda una dirección de correo. Al vincularla a un enlace, se abrirá el cliente de correo del visitante.', example: 'contacto@example.com' },
  phone: { title: 'Teléfono', Icon: Phone, description: 'Guarda un número de contacto. Vincúlalo a un enlace para que el visitante pueda llamar.', example: '+598 9X XXX XXX' },
  number: { title: 'Número', Icon: Hash, description: 'Introduce cantidades, precios u otras cifras. Admite decimales y valores negativos.', example: '24,50' },
  datetime: { title: 'Fecha y hora', Icon: CalendarClock, description: 'Elige una fecha y una hora local para un evento, una publicación o una cita.', example: '22 de noviembre de 2026, 18:30' },
  switch: { title: 'Interruptor', Icon: ToggleRight, description: 'Guarda una elección de sí o no para cada registro.', example: 'Proyecto destacado' },
  color: { title: 'Color', Icon: Droplet, description: 'Elige un color para el registro. Su valor se guarda en formato hexadecimal.', example: '#2585FF' },
  option: { title: 'Opción', Icon: ListFilter, description: 'Define una lista de opciones. Al editar un registro podrás elegir una de ellas.', example: 'Borrador, En revisión, Publicado' },
  file: { title: 'Archivo', Icon: FileUp, description: 'Guarda la URL de un archivo alojado, como un PDF o una ficha técnica. Puedes usarla como destino de un enlace.', example: 'https://ejemplo.com/catalogo.pdf' },
  reference: { title: 'Referencia', Icon: Database, description: 'Relaciona el registro con un registro de la colección que elijas. Puedes mostrar su nombre o enlazar su página.', example: 'Autor de un artículo' },
  references: { title: 'Varias referencias', Icon: DatabaseZap, description: 'Relaciona el registro con varios registros de una colección y muestra sus nombres en el sitio.', example: 'Autores que colaboraron en un artículo' },
  longtext: { title: 'Texto largo', Icon: AlignLeft, description: 'Guarda varias líneas de texto sencillo para un resumen, una biografía o una descripción.', example: 'Una breve descripción del proyecto y de su entorno.' },
};

const field = (key: string, name: string, type: CmsFieldType = 'text'): Field => ({ key, name, type });
export const basicFields = [field('title', 'Nombre')];
export const presets = [
  { name: 'Artículos de blog', fields: [field('title', 'Título'), field('summary', 'Resumen', 'longtext'), field('image', 'Portada', 'image'), field('body', 'Contenido', 'richtext')] },
  { name: 'Autores', fields: [field('title', 'Nombre'), field('bio', 'Biografía', 'longtext'), field('image', 'Foto', 'image')] },
  { name: 'Categorías', fields: [field('title', 'Nombre'), field('description', 'Descripción', 'longtext')] },
  { name: 'Proyectos', fields: [field('title', 'Nombre'), field('client', 'Cliente'), field('description', 'Descripción', 'longtext'), field('image', 'Imagen', 'image')] },
  { name: 'Clientes', fields: [field('title', 'Nombre'), field('image', 'Logotipo', 'image'), field('web', 'Sitio web', 'link')] },
  { name: 'Equipo', fields: [field('title', 'Nombre'), field('role', 'Cargo'), field('image', 'Foto', 'image')] },
  { name: 'Anuncios', fields: [field('title', 'Título'), field('summary', 'Descripción', 'longtext'), field('price', 'Precio', 'number')] },
  { name: 'Eventos', fields: [field('title', 'Nombre'), field('start', 'Inicio', 'datetime'), field('place', 'Lugar'), field('tickets', 'Entradas', 'link')] },
  { name: 'Menú', fields: [field('title', 'Plato'), field('description', 'Descripción', 'longtext'), field('price', 'Precio', 'number')] },
  { name: 'Canciones', fields: [field('title', 'Título'), field('artist', 'Artista'), field('listen', 'Escuchar', 'link')] },
  { name: 'Programas', fields: [field('title', 'Nombre'), field('summary', 'Sinopsis', 'longtext'), field('trailer', 'Tráiler', 'video')] },
  { name: 'Recetas', fields: [field('title', 'Nombre'), field('image', 'Imagen', 'image'), field('ingredients', 'Ingredientes', 'longtext'), field('steps', 'Preparación', 'richtext')] },
];
