import { helpElements, type HelpContext, type HelpTurn } from '../shared/assistant';
import type { LibraryElementId } from '../shared/elementCatalog';

interface HelpTopic { id: string; title: string; keywords: string; text: string }

const walkthroughs: HelpTopic[] = [
  { id: 'appearance', title: 'Cambiar el tema de Forma', keywords: 'tema apariencia oscuro claro tonos sistema interfaz menú',
    text: 'Abre Menú de Forma → Tema en el editor o elige Tema en el menú de cuenta del dashboard. Selecciona Sistema, Claro u Oscuro. Cuando la interfaz está en oscuro, puedes elegir Más claro, Estándar o Más oscuro. La elección se aplica a toda Forma y se guarda para tu cuenta en este navegador.' },
  { id: 'sites', title: 'Crear y organizar sitios', keywords: 'sitio sitios carpeta carpetas mover dashboard proyecto duplicar archivar',
    text: 'En Sitios, un administrador crea un proyecto con Nuevo sitio. Su flecha permite usar una plantilla precargada, generar con IA o importar un respaldo. Para agrupar sitios, crea una carpeta en la barra y usa Mover a carpeta en el menú de tres puntos de la tarjeta.' },
  { id: 'site-templates', title: 'Crear un sitio desde una plantilla', keywords: 'plantilla precargada ejemplo landing turismo agencia viajes gimnasio entrenamiento club deporte alisio yunque',
    text: 'En Sitios abre la flecha de Nuevo sitio y elige Usar una plantilla. El catálogo incluye plantillas para viajes, entrenamiento, estudios profesionales y otros sectores. Selecciona una tarjeta para ver su estructura. Puedes probar los menús y las secciones interactivas en la muestra. Elige un nombre y pulsa Crear sitio para abrir tu copia editable.' },
  { id: 'general', title: 'Ajustes generales del sitio', keywords: 'general nombre favicon icono idioma renombrar',
    text: 'Desde la tarjeta del sitio abre Ajustes del sitio → General. Un administrador o gestor puede cambiar Nombre del sitio, Idioma del sitio y el icono que se muestra en la pestaña del navegador. Guarda los ajustes.' },
  { id: 'site-access', title: 'Acceso al sitio', keywords: 'acceso individual sitio compartir colaborador invitación permisos heredados',
    text: 'Desde Ajustes del sitio → Acceso al sitio, un administrador o gestor puede invitar colaboradores y cambiar o retirar su acceso individual. Si un miembro figura como gestionado en el espacio, su rol heredado se administra desde Mi equipo en el espacio correspondiente.' },
  { id: 'spaces', title: 'Espacios y equipo', keywords: 'espacio espacios workspace equipo miembros invitar invitación invitaciones roles permisos colaborar colaboradores',
    text: 'Usa el selector de espacios en la parte superior para cambiar de espacio, crearlo o abrir Administrar espacios. Cada espacio tiene sus propios sitios y miembros. Para invitar a alguien, un administrador abre Mi equipo → Invitar miembro, escribe el correo y elige el rol. Gestor de sitios y Diseñador también pueden publicar. Revisor puede ver y comentar.' },
  { id: 'insert', title: 'Agregar elementos y layouts', keywords: 'biblioteca bloque bloques agregar insertar arrastrar diseño prediseñado plantilla layouts navbar hamburguesa navegación carrusel',
    text: 'En Diseño, abre Agregar elementos (+) en la barra izquierda. Haz clic en un bloque o arrástralo al contenedor de destino. En Avanzados, Navbar incluye un contenedor para tu marca y enlaces que en móvil se abren con un botón. Selecciona la barra y abre Ajustes → Al desplazarse para hacerla fija, ocultarla al bajar o dejarla en el flujo. Carrusel permite agregar diapositivas y probar sus controles en Vista previa. Layouts ofrece secciones preparadas.' },
  { id: 'pages', title: 'Crear y organizar páginas', keywords: 'nueva página páginas carpeta ruta navegación plantilla estática página 404',
    text: 'En Diseño abre Páginas en la barra izquierda y pulsa Nueva página. Escribe el nombre y la ruta, luego pulsa Crear página. Para crearla dentro de una carpeta, usa el botón + junto a esa carpeta. El selector de páginas de la barra superior te permite cambiar de página.' },
  { id: 'styles', title: 'Estilos y clases', keywords: 'estilo estilos clase clases fondo fondos color colores tipografía flex bordes sombra opacidad selector propiedad deshabilitada inactiva',
    text: 'Selecciona el elemento en el lienzo o en el Navegador. Abre Estilos en el inspector derecho y elige el elemento o una clase en el selector de estilo. Layout contiene Display y la alineación. Tipografía controla el texto, y Fondos permite combinar color, imágenes y degradados. Una clase compartida aplica la regla a todos sus elementos. Si un control está deshabilitado, pasa el cursor para ver qué elemento o distribución necesita. En Propiedades personalizadas puedes restablecer una declaración inactiva del selector y breakpoint actuales.' },
  { id: 'inline-display', title: 'Display en línea y alineación vertical', keywords: 'inline inline-block inline-flex inline-grid baseline línea base alinear vertical-align subíndice superíndice display oculto',
    text: 'En Estilos → Layout, la flecha de Display abre Inline-block, Inline-flex, Inline-grid, Inline y Oculto. En Inline o Inline-block, usa Alinear Y para colocar el elemento respecto a la línea de texto o elige Desplazamiento para introducir una medida. Inline-flex e Inline-grid abren sus controles de distribución. Para volver a mostrar un elemento oculto, selecciónalo en el Navegador y cambia su display.' },
  { id: 'flex', title: 'Alinear un contenedor Flex', keywords: 'flex inline-flex alinear hijos fila columna dirección salto wrap separación gap puntos barras doble clic espacio entre justify-content',
    text: 'Selecciona el contenedor y abre Estilos → Layout → Flex. En Dirección puedes invertir la fila o columna y elegir hacia dónde saltan los elementos. En Alinear, un clic elige una de nueve posiciones. Haz doble clic en un punto o en las barras para alternar Espacio entre en el eje principal. Otro doble clic agrupa los hijos en el punto elegido. Con el teclado usa las flechas y Mayús + Intro. Los selectores X e Y permiten cambiar un solo eje y el candado de Separación vincula filas y columnas. Si seleccionas una imagen dentro de Flex o Grid, abre Elemento flex o Elemento de grid para ajustar su alineación y orden.' },
  { id: 'spacing', title: 'Margen y relleno', keywords: 'margen margenes sangria padding margin relleno espaciado espaciar arrastrar centrar auto',
    text: 'En Estilos → Espaciado, arrastra un lado del diagrama para ajustar el margen o el relleno. Mantén Alt u Opción para cambiar también el lado opuesto, o Mayús para ajustar los cuatro. Haz doble clic para escribir un valor exacto. El icono de la cabecera aplica márgenes automáticos a izquierda y derecha.' },
  { id: 'responsive', title: 'Breakpoints y guías del lienzo', keywords: 'breakpoint breakpoints adaptable responsive escritorio tablet tableta móvil móviles horizontal pantalla ancho guías regla zoom',
    text: 'En Diseño, el monitor con asterisco es Escritorio. Sus estilos se heredan hacia tamaños mayores y menores. Elige Tableta o Móvil en la barra para definir una excepción y usa el menú de tres puntos para agregar 1280, 1440 o 1920 px. Arrastra el borde del marco para probar anchos intermedios. Pulsa el ancho en píxeles para configurar guías, columnas y escala.' },
  { id: 'body', title: 'Cuerpo de la página y Navegador', keywords: 'body cuerpo navegador árbol árbol oculto ocultar seleccionar selección pinear fijar',
    text: 'En Diseño, abre Navegador y selecciona Cuerpo para trabajar con el contenedor de la página. Sus hijos aparecen en el árbol. Un ojo tachado indica que el elemento está oculto. Puedes fijar el panel con la chincheta, cambiar su ancho y expandir o contraer las ramas con el control de la cabecera.' },
  { id: 'shared-component', title: 'Componentes compartidos y variantes', keywords: 'componente componentes compartido reutilizar reutilizable instancia instancias variante variantes editar hijos doble clic',
    text: 'Selecciona el contenedor que quieras reutilizar y usa Crear componente en su menú contextual. Un clic selecciona la instancia completa. Haz doble clic para editar sus hijos en contexto, o abre Editar componente para trabajar con la definición. En esa vista, + Variante añade una variación que hereda de Base. Las instancias se insertan desde Componentes.' },
  { id: 'cms', title: 'Colecciones y registros del CMS', keywords: 'cms colección colecciones gestionar campos esquema registro registros datos crear artículo guardar borrador',
    text: 'Abre CMS en la barra superior. Nueva colección permite definir campos y elegir Crear una página para cada registro. Para cambiar un esquema existente, abre el engranaje de la colección. Selecciona una colección y pulsa Nuevo registro para completar sus campos. Guardar registro conserva el borrador. Los roles de acceso completo también pueden elegir Generar con IA desde la flecha de Nuevo registro.' },
  { id: 'csv', title: 'Importar o exportar registros', keywords: 'csv tsv importar importación exportar registros archivo delimitador tabulado columnas de archivo',
    text: 'En CMS, abre la colección de destino y pulsa Importar. Elige un archivo CSV o TSV en UTF-8, revisa la vista previa y confirma. Los encabezados deben coincidir con los de la colección. Puedes usar Exportar para obtener un archivo con los encabezados que espera Forma.' },
  { id: 'queue', title: 'Publicar un registro del CMS', keywords: 'encolar encolado encolados cola destino dominio publicar registro publicación cms publicar ahora',
    text: 'En CMS selecciona la colección y el dominio de destino. Desde el menú del registro puedes agregarlo a la cola o usar Publicar ahora. La cola pertenece a ese dominio y publica la última versión guardada al publicar el diseño. Para publicar un registro inmediatamente hace falta una publicación de diseño previa en ese destino.' },
  { id: 'page-seo', title: 'SEO de una página', keywords: 'seo página páginas descripción metadatos open graph compartir canónica indexar título resultados',
    text: 'En Diseño abre Páginas y pulsa el engranaje de la página. En el segundo panel, abre SEO para editar el título, la descripción, la indexación o la URL canónica. En Open Graph puedes ajustar el título, la descripción y la imagen para compartir. Guarda los cambios y publica el diseño para aplicarlos al dominio.' },
  { id: 'site-seo', title: 'SEO global del sitio', keywords: 'seo sitio global sitemap robots rastreo indexación google verificación buscadores llms',
    text: 'Un administrador o gestor de sitios puede abrir Ajustes del sitio → SEO desde la tarjeta del sitio. Allí configura el rastreo, robots.txt, el sitemap, la URL canónica global y la verificación de Google. Guarda el apartado correspondiente y publica el diseño en el dominio elegido para aplicar el cambio.' },
  { id: 'page-code', title: 'Código personalizado por página', keywords: 'script scripts css head body código personalizado página javascript insertar etiqueta',
    text: 'En Diseño → Páginas abre el engranaje de la página. En Código personalizado puedes colocar estilos o scripts dentro del head o al final del body. Guarda los cambios y compruébalos en Vista previa. La publicación y el ZIP incluyen ese código en la página elegida.' },
  { id: 'motion', title: 'Animaciones e interacciones', keywords: 'animar animo animación movimiento interacción interacciones disparador clic hover scroll entrada secuencia',
    text: 'Selecciona el elemento y abre Interacciones en el inspector derecho. Elige un disparador, por ejemplo Clic o Entrada en pantalla, y configura las acciones de la secuencia. Puedes ajustar propiedades como opacidad, movimiento o escala y previsualizar la animación. En Interacciones del sitio, el rayo de la izquierda reúne las secuencias de las páginas.' },
  { id: 'motion-presets', title: 'Máquina de escribir y giros 3D', keywords: 'preajustes efectos biblioteca flip reverso tarjeta typewriter maquina escribir 3d rotacion',
    text: 'Selecciona el elemento y abre Interacciones del sitio con el rayo de la izquierda. En Preajustes encontrarás entradas, salidas, respuesta al puntero, énfasis, giros 3D y texto. Para un título, usa Máquina de escribir y ajusta la duración en su línea de tiempo. Para una tarjeta con descripción al dorso, pídeselo al asistente en Editar diseño. El frente, el reverso y su giro quedan editables en el lienzo.' },
  { id: 'assets', title: 'Recursos e imágenes', keywords: 'recurso recursos assets imágenes archivos subir subir imagen galería biblioteca carpeta de recursos',
    text: 'En Diseño abre Recursos en la barra izquierda. Sube la imagen, selecciónala o arrástrala al lienzo. Puedes organizar las imágenes en carpetas, reutilizarlas en fondos y elegirlas en los campos de imagen del CMS. Las imágenes que la IA crea para portadas, galerías y otras secciones también aparecen en Recursos.' },
  { id: 'variables', title: 'Variables de diseño', keywords: 'variable variables token tokens vincular estilo punto violeta propiedad css',
    text: 'Abre Variables en la barra izquierda de Diseño para administrar las variables del sitio. En Estilos, pasa el puntero por un campo o enfócalo con el teclado para mostrar el punto violeta y elegir una variable. En una plantilla o lista CMS, los puntos de Ajustes vinculan propiedades del elemento con campos del registro. Visibilidad admite un interruptor y Nivel de encabezado admite valores del 1 al 6.' },
  { id: 'publishing', title: 'Publicar el sitio en un dominio', keywords: 'publicar publicación publicar sitio diseño dominio dominios staging producción publicar sitio destino hosting',
    text: 'En Ajustes del sitio → Publicación, un administrador o gestor elige los dominios de Staging y Producción. En Diseño, abre Publicar, marca los destinos deseados y confirma. Cada destino indica su última publicación y permite retirarla. Administrador, Gestor de sitios y Diseñador pueden publicar.' },
  { id: 'backups', title: 'Respaldos e historial de versiones', keywords: 'respaldo respaldos backup backups restaurar recuperar recuperación historial versión versiones vista previa privada',
    text: 'En Ajustes del sitio → Respaldos, un administrador o gestor puede crear un respaldo manual o elegir uno del historial. Vista previa abre una versión para personas con acceso al sitio. Restaurar recupera el diseño y el CMS en el borrador y guarda una copia del estado anterior. Publica después para actualizar el dominio.' },
  { id: 'export', title: 'Exportar ZIP y descargar el proyecto editable', keywords: 'zip exportación descargar html estático forma.json recuperación guardar copia archivo editable',
    text: 'En Diseño abre el Menú de Forma y elige Exportar ZIP para descargar el sitio con sus páginas, estilos, scripts y recursos. Para llevar el proyecto editable a otro navegador, abre Menú de Forma → Recuperación del proyecto → Descargar respaldo editable. En Sitios, la flecha de Nuevo sitio incluye Importar respaldo de Forma.' },
  { id: 'forms', title: 'Formularios y envíos', keywords: 'formulario formularios envíos submissions bandeja captcha recaptcha turnstile resend correo spam',
    text: 'Agrega un Formulario en Diseño y configura sus campos en Ajustes. Deja vacío Destino del formulario para recibir las respuestas en Ajustes del sitio → Formularios → Envíos. Para proteger el formulario, conecta Turnstile o reCAPTCHA en Integraciones y elígelo en Formularios → Configuración.' },
  { id: 'apps', title: 'Integraciones del sitio', keywords: 'app apps integraciones conectar google maps tag meta pixel analítica resend',
    text: 'En Ajustes del sitio → Integraciones, un administrador o gestor usa Buscar apps para conectar Google Tag, Google Maps, Meta Pixel, Turnstile, reCAPTCHA o Resend. Las credenciales se configuran para ese sitio. En Formularios → Configuración puedes elegir la protección y la entrega por correo.' },
  { id: 'fonts', title: 'Fuentes del sitio', keywords: 'fuentes fuente google fonts tipografía subir peso familia woff ttf',
    text: 'En Ajustes del sitio → Fuentes, un administrador o gestor elige una familia de Google Fonts o sube archivos de fuente con su peso y estilo. En Diseño selecciona el elemento y abre Estilos → Tipografía → Fuente para aplicar la familia instalada.' },
  { id: 'comments', title: 'Comentarios y menciones', keywords: 'comentario comentarios comentar revisor revisión mención menciones mencionar notificación',
    text: 'En Diseño activa el modo de comentarios, o abre la vista Revisión. Selecciona un punto del sitio para iniciar un hilo. Escribe @ y elige a una persona con acceso para mencionarla. El filtro Me mencionan muestra los hilos que te incluyen. Las menciones enviadas desde el sitio avisan por correo.' },
  { id: 'ai', title: 'Crear con IA', keywords: 'inteligencia artificial ia generar asistente sitio imágenes borrador estructura prompt referencia',
    text: 'En Sitios → Nuevo sitio → Generar con IA, un administrador puede describir el sitio o adjuntar una captura. En Dirección visual revisa la composición. En Organiza las páginas puedes nombrar las secciones, indicar su propósito, cambiar el orden o añadir una sección Personalizada. El diseño sigue el mapa aprobado y puede incluir formularios editables. En CMS → Nuevo registro → Generar con IA, los roles de acceso completo pueden preparar contenido para la colección. Revisa los campos antes de guardar.' },
  { id: 'ai-design', title: 'Editar con IA', keywords: 'edito editar ia propuesta propuestas prompt asistente',
    text: 'Con la IA configurada, abre Asistente de Forma → Editar diseño en el lienzo. Selecciona un elemento si quieres ajustarlo o describe la sección que quieres añadir. Puedes pedir variables, estilos por breakpoint, texto, componentes o una animación. Para cambiar una imagen, selecciónala y describe la nueva foto o indica qué recurso usar. Revisa el resultado en Ver propuesta y guarda la edición con Aplicar cambios. Las animaciones se editan en Interacciones. Deshacer revierte la propuesta completa.' },
  { id: 'site-skills', title: 'Skills para generar sitios con IA', keywords: 'skill skills markdown md biblioteca personal del espacio dirección visual marca diseño animación',
    text: 'En Sitios abre la flecha de Nuevo sitio → Biblioteca de skills. En Nueva skill puedes subir un .md o pegar Markdown y guardarlo en Mis skills o Skills del espacio. En Generar con IA → Elegir skills selecciona las que quieras sumar. Forma aplica siempre sus dos skills internas de diseño y animación. La dirección visual de la propuesta se revisa en Estructura antes de generar las páginas.' },
  { id: 'account', title: 'Ajustes de cuenta', keywords: 'cuenta avatar perfil nombre usuario foto baja sucesor',
    text: 'Abre tu avatar en el dashboard y entra en Ajustes de cuenta para editar tus datos y tu imagen. En esa pantalla también puedes solicitar la baja de la cuenta y cancelarla durante las 48 horas siguientes.' },
];

const elementTips: Partial<Record<LibraryElementId, { keywords: string; tip: string }>> = {
  grid: { keywords: 'grid layout tres 3 columnas filas separación',
    tip: 'Selecciona el contenedor y abre Estilos → Layout → Grid. Para tres columnas iguales, escribe 3 en Columnas. En Móvil puedes cambiar ese número a 1. La llave Editar cuadrícula permite ajustar las medidas de cada pista o su plantilla CSS, por ejemplo repeat(3, minmax(0, 1fr)). Dirección coloca los elementos por filas o por columnas. Alinear los posiciona en sus celdas. Más opciones de alineación distribuye las pistas y el candado permite separar el espacio entre filas y columnas. Para aplicar Grid a un texto, elige su contenedor.' },
  section: { keywords: 'crear agregar sección nueva',
    tip: 'Arrastra la Sección al lugar deseado y coloca un Título, un Párrafo o un Contenedor dentro. Para empezar con una sección prediseñada, elige la pestaña Layouts.' },
  collection: { keywords: 'lista cms enlazar vincular campo contenido dinámico plantilla de registro',
    tip: 'En Ajustes → Fuente de datos selecciona la colección. Dentro de Plantilla de registro, usa el punto violeta de cada propiedad para elegir un campo compatible. En Atributos personalizados pulsa + para añadir un par de nombre y valor. Ambos admiten un valor fijo o un campo del registro.' },
  'google-map': { keywords: 'mapa maps ubicación coordenadas latitud longitud zoom',
    tip: 'En los Ajustes del elemento puedes cambiar Latitud, Longitud y Zoom del mapa. Un administrador o gestor conecta Google Maps desde Ajustes del sitio → Integraciones.' },
  heading: { keywords: 'títulos encabezados nivel h1 h2 h3 h4 h5 h6 jerarquía',
    tip: 'Selecciona el título en el lienzo y abre Ajustes. Elige el nivel del encabezado de H1 a H6 y edita su texto. En Estilos → Tipografía puedes cambiar su aspecto.' },
  paragraph: { keywords: 'editar edito texto contenido párrafo reescribir',
    tip: 'Selecciona el párrafo en el lienzo o en el Navegador. Abre la pestaña Ajustes del inspector y edita el campo Texto. Para cambiar tamaño, color o fuente, abre Estilos → Tipografía.' },
};

export const assistantGuide: HelpTopic[] = [
  ...walkthroughs,
  ...helpElements.map(element => {
    const extra = elementTips[element.id];
    return {
      id: 'element/' + element.id, title: element.label, keywords: [element.id, element.keywords, extra?.keywords].filter(Boolean).join(' '),
      text: 'En Diseño encontrarás ' + element.label + ' en Agregar elementos → Elementos → ' + element.group + '.\n\n' +
        element.help + (extra ? '\n\n' + extra.tip : ''),
    };
  }),
];

const fold = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const stopWords = new Set(('a al algo como con cual cuales cuando de del desde donde el ella en es ese esta este esto forma hacer hacia hay la las le lo los ' +
  'me mi mis o para por puedo puede puedes que quiero se si sin sirve sobre su sus tengo un una unas uno unos uso usar utilizo y elemento seleccionado').split(' '));

function words(value: string) {
  return new Set((fold(value).match(/[a-z0-9]+/g) ?? []).filter(word => !stopWords.has(word))
    .map(word => word.length > 4 && word.endsWith('s') ? word.slice(0, -1) : word));
}
const indexed = assistantGuide.map(topic => ({ topic, title: words(topic.title), keywords: words(topic.keywords) }));

function ranked(question: string): HelpTopic[] {
  const query = words(question);
  return indexed.map(({ topic, title, keywords }) => {
    let score = 0;
    for (const word of query) score += (title.has(word) ? 3 : 0) + (keywords.has(word) ? 2 : 0);
    return { topic, score };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 4).map(item => item.topic);
}

export function guideMatches(question: string, context: HelpContext, history: HelpTurn[]): HelpTopic[] {
  const text = fold(question);
  const screenReference = /\b(esta pantalla|este panel|que puedo hacer aqui|como funciona forma|por donde (?:empiezo|empezar))\b/;
  const matches = ranked(text.replace(screenReference, ''));
  if (matches.length) return matches;
  if (screenReference.test(text)) {
    const bySurface: Record<HelpContext['surface'], string> = {
      design: 'insert', cms: 'cms', review: 'comments', settings: 'general', 'page-settings': 'page-seo',
      sites: 'sites', workspaces: 'spaces', workspace: 'spaces', team: 'spaces', account: 'account', 'new-ai-site': 'ai',
    };
    const settings = { general: 'general', members: 'site-access', seo: 'site-seo', backups: 'backups', forms: 'forms', fonts: 'fonts', integrations: 'apps', publication: 'publishing' };
    const id = context.section ? settings[context.section] : bySurface[context.surface];
    return assistantGuide.filter(topic => topic.id === id);
  }
  if (context.element && /\b(este|esta|esto|seleccionad[oa]|elemento)\b/.test(text)) {
    const id = context.element === 'shared-component' || context.element === 'body' ? context.element : 'element/' + context.element;
    return assistantGuide.filter(topic => topic.id === id);
  }
  if (history.length && /\b(y|donde|despues|luego|eso|anterior|siguiente)\b/.test(text))
    return ranked(history[history.length - 1].question);
  return [];
}

export function guideReply(matches: HelpTopic[]) {
  return matches[0]?.text ?? 'No encontré esa consulta en la guía de Forma. ¿Qué elemento o ajuste estás usando y qué quieres conseguir?';
}
