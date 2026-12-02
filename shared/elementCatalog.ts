function item<Id extends string>(id: Id, label: string, help: string, keywords = '') {
  return { id, label, help, keywords };
}

export const elementCatalog = [
  { name: 'Estructura', options: [
    item('div', 'Contenedor', 'Agrupa elementos para moverlos, espaciarlos o aplicarles un estilo en conjunto.'),
    item('grid', 'Cuadrícula', 'Distribuye sus elementos en columnas y filas. Ajusta la cuadrícula desde Estilos.'),
    item('section', 'Sección', 'Delimita una parte de la página, como una introducción o un bloque de servicios.'),
  ] },
  { name: 'Tipografía', options: [
    item('heading', 'Título', 'Introduce un título que organiza el contenido. Puedes cambiar su nivel de encabezado en Ajustes.'),
    item('text', 'Texto en línea', 'Aplica estilo a un fragmento breve de texto dentro de otro contenido.'),
    item('paragraph', 'Párrafo', 'Añade un bloque de texto para escribir descripciones, artículos o instrucciones.'),
    item('quote', 'Cita', 'Destaca las palabras de una persona o un fragmento citado como una cita HTML.'),
    item('code-block', 'Bloque de código', 'Muestra un ejemplo de código como texto y conserva sus espacios y saltos de línea.', 'pre code'),
  ] },
  { name: 'Enlaces y acciones', options: [
    item('link', 'Enlace', 'Lleva al visitante a una URL, otra página del sitio o una sección con ID.'),
    item('button', 'Botón', 'Ofrece una acción que puedes conectar a una interacción o configurar para un formulario.'),
    item('dropdown', 'Desplegable', 'Abre y cierra un grupo de enlaces o contenido al pulsar su título.', 'dropdown details'),
  ] },
  { name: 'CMS', options: [
    item('collection', 'Lista CMS', 'Repite una plantilla editable para cada registro de la colección que elijas en Ajustes.'),
  ] },
  { name: 'Contenido', options: [
    item('list', 'Lista', 'Agrupa varios elementos en una lista con viñetas. Puedes añadir y reordenar sus elementos.', 'ul'),
    item('list-item', 'Elemento de lista', 'Añade otra entrada a una lista. Selecciona la lista o una de sus entradas antes de insertarlo.', 'li ítem'),
    item('divider', 'Separador', 'Traza una separación temática entre dos partes del contenido.'),
    item('table', 'Tabla', 'Organiza datos en filas y columnas con celdas editables.'),
  ] },
  { name: 'Multimedia', options: [
    item('image', 'Imagen', 'Coloca una imagen de Recursos, sube un archivo o vincula un campo de imagen del CMS.'),
    item('video', 'Vídeo', 'Reproduce un archivo de vídeo con controles nativos. Configura su URL y portada en Ajustes.', 'video media'),
    item('background-video', 'Fondo de vídeo', 'Coloca un vídeo silencioso en bucle detrás de contenido editable. Selecciona el vídeo para elegir la fuente.', 'background video'),
    item('youtube', 'YouTube', 'Inserta un reproductor de YouTube a partir del enlace al vídeo. Se carga al ver la página.'),
    item('google-map', 'Mapa de Google', 'Ubica un lugar por sus coordenadas. Conectá Google Maps en los ajustes del sitio para mostrar el mapa interactivo.', 'mapa maps ubicación'),
    item('lightbox', 'Lightbox', 'Abre imágenes a tamaño ampliado. Elige una imagen para cada miniatura y añade más desde los ajustes del grupo.', 'galería galeria'),
  ] },
  { name: 'Formularios', options: [
    item('form', 'Formulario', 'Agrupa campos y un botón de envío. En Ajustes puedes indicar el destino que recibirá las respuestas.'),
    item('label', 'Etiqueta', 'Identifica un campo de formulario. Asocia la etiqueta al ID del campo en Ajustes.', 'label'),
    item('input', 'Campo', 'Recoge una respuesta breve. Configura el nombre, el tipo de dato y si es obligatorio.'),
    item('textarea', 'Área de texto', 'Recoge respuestas de varias líneas, por ejemplo un mensaje o una descripción.'),
    item('checkbox', 'Casilla', 'Permite marcar una elección independiente. Configura su valor y su estado inicial.', 'checkbox verificación'),
    item('radio', 'Opción única', 'Permite elegir un valor entre varios. Usa el mismo nombre de campo para agrupar los botones de opción.', 'radio'),
    item('select', 'Selector', 'Ofrece una lista desplegable de opciones. Edita sus etiquetas y valores en Ajustes.', 'select'),
    item('submit', 'Botón de envío', 'Envía los campos del formulario que lo contiene, después de comprobar los que son obligatorios.', 'submit'),
  ] },
  { name: 'Avanzados', options: [
    item('navbar', 'Navbar', 'Añade una barra de navegación con una marca o logotipo y un menú desplegable en móvil. Configura su comportamiento al desplazarse en Ajustes.', 'barra de navegación navigation cabecera menú hamburguesa'),
    item('dialog', 'Diálogo', 'Abre una ventana modal sobre la página desde su botón. Edita el contenido y el botón de cierre en el lienzo.', 'modal'),
    item('popover', 'Popover', 'Muestra un panel temporal sobre el contenido, útil para acciones o información contextual.'),
    item('tabs', 'Pestañas', 'Alterna entre paneles de contenido mediante pestañas. Edita cada panel en Diseño y pruébalos en Vista previa.', 'tabs'),
    item('slider', 'Carrusel', 'Presenta una diapositiva por vez con controles para avanzar y retroceder. Añade diapositivas desde Ajustes.', 'slider'),
  ] },
  { name: 'Código personalizado', options: [
    item('code-embed', 'Código embebido', 'Inserta HTML, CSS y JavaScript propios. El código se ejecuta en la vista previa y en el sitio exportado.', 'custom code embed js javascript css html'),
    item('custom-element', 'Elemento personalizado', 'Crea un elemento con una etiqueta HTML o un nombre como mi-tarjeta. Define atributos, texto y contenido anidado.', 'custom element tag'),
  ] },
];

export type LibraryElementId = (typeof elementCatalog)[number]['options'][number]['id'];
