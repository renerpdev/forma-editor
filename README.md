# Forma

Editor visual de sitios estáticos. GrapesJS Core gestiona el lienzo, la selección, el árbol, los estilos, los símbolos y el historial. Forma añade cuentas, espacios de trabajo, CMS y publicación en Vercel.

## Ejecutar en local

Necesitas Git, Node.js 24 y npm. Copia la URL HTTPS desde **Code** en GitHub y reemplaza `URL_DEL_REPOSITORIO` por esa URL.

```sh
git clone URL_DEL_REPOSITORIO forma-editor
cd forma-editor
```

Si usas nvm, ejecuta `nvm install` y `nvm use` en esa carpeta. Instala las dependencias del lockfile y deja el servidor en ejecución.

```sh
npm ci
npm run dev:local
```

El comando compila la interfaz, aplica las migraciones y sirve el Worker, la base D1 y los archivos de R2 en el mismo origen. Las claves de sesión y cifrado se generan en el primer arranque. Los datos se conservan en `.wrangler/forma-local/` al reiniciar. Para usar otro puerto, define `FORMA_PORT` en la terminal del servidor y en la de las pruebas.

### Crear y verificar tu primera cuenta

1. Abre [Forma local](http://localhost:8787/login), elige **Crear cuenta** y usa, por ejemplo, `ana@example.test` con una contraseña de al menos 12 caracteres.
2. Abre el [buzón local de esa dirección](http://localhost:8787/api/local/mail?email=ana%40example.test). Busca el mensaje de verificación en `messages` y abre el enlace del campo `url`. Si usaste otro correo, cambia el parámetro `email`.
3. Inicia sesión y crea un sitio desde **Sitios → Nuevo sitio**. Mantén el mismo origen `localhost` durante el recorrido.

### Ejecutar el smoke

Con el servidor abierto y `VERCEL_TOKEN` vacío tanto en el entorno como en `.dev.vars.local`, abre una segunda terminal en la raíz del repositorio.

```sh
npm run smoke:local
```

El smoke crea dos cuentas de prueba en la base local y comprueba verificación por correo, sesiones, sincronización, invitaciones, permisos y archivos. Al terminar muestra **Smoke local completado**.

Para probar el editor en Chromium, instala el navegador de Playwright una vez y ejecuta el recorrido contra el mismo servidor.

```sh
npx playwright-core install chromium
npm run smoke:editor
```

En Linux puedes instalar también las bibliotecas del sistema con `npx playwright-core install --with-deps chromium`. Si ya tienes Chrome instalado, puedes usarlo indicando la ruta al ejecutable en `FORMA_CHROME_PATH`.

Con Chromium instalado, estos dos comandos levantan sus propios entornos locales. El primero prueba las interacciones en el editor, las vistas previas y el ZIP. El segundo comprueba el resultado publicado en los destinos de prueba y producción simulados.

```sh
npm run smoke:motion
npm run smoke:render
```

Para probar Vercel, IA u OAuth con credenciales propias, copia la [plantilla de variables del backend](.dev.vars.local.example) a `.dev.vars.local`, completa los valores del proveedor y reinicia el servidor. Activar `VERCEL_TOKEN` hace que crear o eliminar un sitio desde Forma también cree o elimine su proyecto en Vercel. Los smokes de CMS e IA (`npm run smoke:cms` y `npm run smoke:ai`) levantan su propio entorno temporal y simulan los proveedores. [Guía de pruebas y despliegue](docs/smoke-cloudflare.md)

Para montar staging en Cloudflare usa `npm run deploy:staging`. Tiene Worker, D1 y R2 propios. Puedes comprobar el despliegue público con `npm run smoke:staging -- --public` y el ingreso con una cuenta de QA mediante `npm run smoke:staging`. [Preparar staging y sus secretos](docs/smoke-cloudflare.md#staging-de-la-aplicación)

## Recorrido manual del editor

En el dashboard, crea dos sitios y añade una página a uno. Usa **Menú de Forma → Dashboard** para alternar entre ellos. Abre **Ajustes del sitio** desde el menú o la tarjeta. Cambia el nombre y el idioma, guarda los ajustes y revisa el HTML en el ZIP.

1. Abre y cierra el **Navegador**. En **Ajustes del lienzo**, prueba **Ajustar al espacio disponible** y después escribe **100** en **Escala**. Pasa el puntero sobre un título, una imagen y un enlace. Comprueba que el contorno siga cada elemento y que al pulsarlo aparezca en el inspector.
2. Abre **+ → Layouts**, busca **Hero apilado** y pulsa su miniatura. Selecciona el título en el lienzo para editarlo y usa **Elegir imagen** para reemplazar el marcador. Prueba a insertar otra sección por clic o a arrastrarla dentro de un contenedor. En **Elementos** puedes añadir más componentes a la plantilla.
3. En **Estilos**, crea una clase y asígnala a otro elemento. Cambia un lado del relleno en el diagrama. Selecciona **Móvil**, cambia ese lado y vuelve a **Escritorio** para comprobar ambos valores. Prueba **Deshacer** y **Rehacer**. En **Fondos**, añade un degradado y una imagen y cambia su orden. En **Efectos**, añade una sombra y ajusta la opacidad. Comprueba ambos elementos en la vista previa y, tras exportar, abre el HTML del ZIP.
4. Abre **Menú de Forma → Recuperación del proyecto**. Descarga un respaldo editable, ábrelo y restáuralo. Usa **Recuperar proyecto anterior** para volver al anterior.
5. En la pestaña superior **CMS**, pulsa **Nueva colección**, pasa el puntero o el foco por los iconos de ayuda y las tarjetas de tipo. Al salir volverás al formulario. Elige una plantilla, añade un grupo y prueba un campo de opción o referencia en la vista previa. Con **Crear una página para cada registro** activado, guarda la colección, crea un registro y abre su página en **Diseño** desde la tabla.
6. En Diseño, añade una **Lista CMS** y elige su colección en **Ajustes → Fuente de datos**. Dentro de **Plantilla de registro**, selecciona un elemento y usa el punto violeta de **Ajustes** para vincular su contenido, ID o visibilidad. Un encabezado también puede tomar su nivel de un campo del 1 al 6. En un enlace puedes elegir **Página del registro** si la colección tiene una página asociada. En **Estilos**, pasa el puntero por la propiedad o enfócala con el teclado para ver sus variables compatibles.
7. Selecciona un elemento del segundo registro, cambia su estilo y mueve la imagen dentro del contenedor. Comprueba el orden y los valores de los dos registros en **Vista previa**. Descarga el ZIP y abre la página del registro desde la lista.
8. Selecciona un botón y abre **Interacciones → Clic** en el inspector. Cambia su escala final y añade una segunda acción de opacidad. Ajusta el inicio arrastrando la pista o usando las flechas del teclado. Pulsa reproducir o arrastra el cabezal para ver la secuencia en el lienzo.
9. Cambia de página y abre **Interacciones del sitio** con el icono de rayo de la izquierda. Busca la interacción y selecciónala para volver al botón. Pruébala en **Vista previa** y en el HTML del ZIP. Las páginas con animaciones cargan Anime.js desde los archivos del propio sitio y respetan la preferencia de movimiento reducido. Los proyectos y respaldos anteriores conservan sus disparadores, acciones, tiempos y curvas al abrirlos.
10. Para probar **Apertura de popover** o **Apertura de diálogo**, inserta ese bloque desde **Agregar → Elementos**, selecciona el contenido de su panel y asigna el disparador. Abre y cierra el panel en vista previa. Para probar **Evento personalizado**, emite su nombre desde el elemento o desde `document` con `dispatchEvent(new CustomEvent('forma:activar'))`.

11. Haz clic derecho sobre un elemento en el **Navegador** o en el lienzo. Prueba **Envolver en**, **Duplicar**, **Abrir ajustes** y **Clases**. Copia un elemento y pégalo en otra página desde el menú del contenedor de destino. Con una fila enfocada también puedes abrir el menú con **Mayús+F10**.

12. Abre **Páginas**, crea una carpeta y usa el botón **+** de su fila para crear una página dentro. En **Plantillas estáticas**, guarda una copia de un diseño y úsala como plantilla inicial de otra página. Comprueba su ruta en el ZIP. Si creas la página de utilidad **404**, el ZIP incluirá `404.html` en la raíz.

13. Abre **Selectores de estilo** con el icono de gotas de la barra izquierda. Busca una clase como `.studio-header`, despliega sus reglas y elige un elemento para localizarlo en el lienzo. En **Estilos**, comprueba que esa clase quedó seleccionada.

14. Abre **Recursos**, crea una carpeta y carga una imagen. Arrástrala al lienzo o aplícala a una imagen seleccionada. Reutilízala como fondo o en un campo de imagen del CMS. Comprueba la biblioteca en un respaldo editable y la imagen del sitio en el ZIP.

En **Agregar → Elementos**, el signo de interrogación de cada tarjeta explica su uso. Añade un **Lightbox**, asigna una imagen a la miniatura y pruébala en **Vista previa**. Desde los ajustes del grupo puedes añadir más imágenes.

Para crear un componente propio, añade **Elemento personalizado** y configura su etiqueta, atributos y texto en **Ajustes**. También puedes anidar otros bloques. **Código embebido** acepta HTML, CSS y JavaScript. El JavaScript recibe el contenedor en la variable `element` y se ejecuta en la vista previa aislada y en el sitio exportado.

En **Ajustes → Atributos personalizados**, pulsa **+** para añadir un par de nombre y valor a un elemento. En una plantilla de colección o en una fila de una Lista CMS puedes vincular cada parte a un campo del registro. Pasa el puntero por una fila para editarla o eliminarla.

## Comentarios y menciones

En **Diseño** o **Revisión**, escribe `@` y elige a una persona por su nombre o nombre de usuario. También puedes usar el botón **Mencionar a una persona**. Las menciones funcionan en comentarios y respuestas. Puedes mencionar a quienes tienen acceso a los comentarios de ese sitio, tanto por el espacio como por invitación directa.

En **Comentarios → Me mencionan** aparecen los hilos en los que alguien te mencionó, incluso en una respuesta. Puedes combinarlo con **Mostrar comentarios resueltos**. Al sincronizar el mensaje, Forma avisa por correo a cada persona mencionada y enlaza al mensaje correspondiente. En desarrollo, los avisos llegan al buzón local. En el Worker desplegado se utiliza la configuración de Resend del backend.

## Breakpoints y lienzo

En la página, un clic sobre una instancia selecciona el componente completo. El doble clic en el lienzo o en el **Navegador** permite editar sus hijos en contexto. **Editar componente**, en el menú contextual, abre su definición en un lienzo dedicado. También puedes abrirla desde **Componentes**, incluso si ya no tiene instancias en una página.

El navegador muestra la estructura del componente activo. Usa **+ Variante** en el lienzo o en el Navegador para crear una variación de estilo. El nombre provisional queda seleccionado para escribir y puedes cambiarlo más tarde con doble clic. La estructura se comparte y cada variante hereda de **Base**. En el inspector de cada instancia puedes elegir cuál usar. La ruta de la barra superior permite volver a la página o a un componente padre. El menú de zoom y la orientación vertical u horizontal ayudan a comparar los marcos.

El editor abre en **Escritorio**, identificado por un asterisco. Sus estilos son la base de todos los tamaños. Las excepciones de **Tableta** (hasta 991 px) se heredan en **Móvil horizontal** (hasta 767 px) y **Móvil** (hasta 640 px). Desde el menú de tres puntos **Más breakpoints** puedes añadir **1280**, **1440** y **1920 px** por separado. Cada tamaño que agregas al sitio aparece en la barra con su propio icono de monitor. Una excepción de pantalla grande se hereda hacia tamaños mayores. Al quitar una propiedad de un breakpoint, vuelve a aplicarse el valor heredado.

Arrastra un borde lateral del lienzo para probar anchos intermedios dentro del breakpoint activo. Al acercar el puntero se ilumina el borde. Durante el arrastre, la regla muestra el ancho y sus límites. En los breakpoints grandes, el zoom disminuye cuando hace falta para mantener el sitio completo a la vista. Al soltar se conservan el ancho y la escala. Seleccionar un breakpoint en la barra restablece su ancho predefinido. Los íconos de la barra explican a qué pantallas se aplican sus estilos y muestran su atajo numérico.

En **Estilos → Espaciado**, arrastra el lado de margen o relleno hacia afuera para aumentarlo o hacia el centro para reducirlo. **Alt/Opción** ajusta también el lado opuesto y **Shift** ajusta los cuatro. El lienzo señala las franjas afectadas y su medida real. El doble clic abre el control preciso, con unidades, valores predefinidos y restablecimiento. El ícono junto al título aplica márgenes automáticos a izquierda y derecha.

Pulsa el ancho en píxeles de la barra del lienzo para cambiar el ancho y la escala, simular visión o tamaño de texto y mostrar bordes, elementos vacíos, espaciado, regla o guías. También puedes mover la barra a la parte inferior. **Expandir lienzo** compara los tamaños disponibles y permite activar uno para editarlo. Las preferencias de visualización son personales para cada sitio.

## Guardado y exportación

En el editor, el engranaje de una página abre **Páginas** y, a su derecha, los **Ajustes de página**. Desde el selector superior también puedes editar una página mientras trabajas en otra. El panel reúne el nombre y la ruta, el SEO, la indexación, la URL canónica y la tarjeta de Open Graph.

En **Código personalizado**, pega etiquetas `<script>`, `<style>` o `<link rel="stylesheet">` en el campo del `<head>` o al final del `<body>`. Guarda los ajustes y usa **Vista previa** para probarlos. El ZIP y la publicación incluyen los fragmentos en la página correspondiente. En una página de colección se aplican a cada ruta generada por esa página.

En **Ajustes de la cuenta** puedes subir tu avatar, editar tu nombre y usuario, consultar tus sitios y gestionar tus métodos de acceso. Para solicitar una baja, elige a quién transferir cada espacio compartido o marca su eliminación con sus sitios y publicaciones. Puedes cancelar la solicitud durante 48 horas. Si cambia el alcance antes de que empiece la baja, Forma pide que revises los destinos.

En el dashboard, abre el selector de espacios para buscar uno, cambiar al que quieras o crear uno nuevo. La opción **Espacios** abre el directorio desde el selector o desde el menú de cuenta. En la tabla puedes consultar los sitios, los miembros y tu rol en cada espacio. Abre el menú de tres puntos de una fila y elige **Ver ajustes**.

En **Sitios**, la barra permite buscar, ordenar, cambiar entre tarjetas y lista, crear una carpeta, invitar al espacio y crear un sitio. Desde la flecha de **Nuevo sitio → Usar una plantilla** puedes explorar el catálogo, probar cada diseño y crear una copia editable con sus imágenes y fuentes. La lista de diseños creados a partir de referencias está en [Referencias del catálogo](docs/referencias-plantillas.md).

En la muestra puedes abrir el menú móvil, recorrer una galería y probar los desplegables. Elige un nombre y pulsa **Crear sitio** para abrir tu copia con imágenes, fuentes, formularios y secciones editables. La cabecera y el pie son componentes compartidos entre las páginas. En **Agregar → Avanzados → Navbar** puedes insertar otra barra con un espacio para el logotipo. Los ajustes de la barra permiten ocultarla al bajar, mantenerla fija o dejarla en el flujo de la página.

La plantilla **Hilván** crea una tienda con productos, reseñas, historias y locales en el CMS. Edita **CMS → Productos** para cambiar precios en UYU, fotos, colores, talles y stock. En el sitio exportado la bolsa conserva las variantes y cantidades en el navegador. El último paso permite confirmar una compra de demostración.

Las fotos y miniaturas del catálogo se distribuyen en WebP con Forma desde `public/media/`. El build incorpora las fuentes de `src/siteTemplates/fonts/`, por lo que el catálogo completo está disponible incluso en un entorno vacío. Al crear y sincronizar un sitio, Forma guarda sus imágenes y fuentes en el bucket R2 de ese entorno y registra las referencias en D1. Para trasladar un sitio existente puedes exportar su respaldo editable con los recursos incluidos.

Para crear un sitio desde un archivo `.forma.json`, usa **Nuevo sitio → Importar respaldo de Forma**. Para agrupar sitios, crea una carpeta y selecciona **Mover a carpeta** en el menú de tres puntos de la tarjeta. Al crear un sitio dentro de una carpeta se guarda allí. Borrar una carpeta devuelve sus sitios a la raíz.

La tarjeta muestra una miniatura del diseño de escritorio del borrador guardado. Forma usa la página de inicio o, si está vacía, la primera página con contenido visible. La cuadrícula de ejemplo aparece en los sitios vacíos.

Desde la tarjeta también puedes abrir los ajustes o el CMS, compartir enlaces, duplicar el contenido y archivar o restaurar el sitio. Archivar lo retira del listado activo y conserva su publicación. Si administras dos espacios, puedes transferir un sitio entre ellos. Conserva sus archivos y su alojamiento, pasa a usar los permisos del destino y se retiran sus invitaciones y accesos individuales anteriores.

En **Sitios → Invitar** y **Mi equipo → Invitar miembro**, los administradores eligen el correo y el rol en un modal del espacio activo. **Puede publicar** muestra el permiso del rol en un interruptor de solo lectura. Los roles de acceso completo son Administrador, Gestor de sitios y Diseñador, y los tres pueden publicar. El acceso limitado incluye Especialista en marketing y Editor de contenido. Revisor tiene acceso gratuito para ver el sitio y comentar. En **Mi equipo** también pueden buscar miembros, cambiar roles y revocar invitaciones o accesos. El formulario de invitación de **Ajustes del espacio** se completa en la misma página. En **Ajustes del espacio** pueden cambiar el nombre, la descripción y el rol inicial de las invitaciones. Los editores pueden consultar el resumen. Una invitación al espacio da acceso a sus sitios actuales y futuros. Los sitios que te compartan individualmente siguen disponibles en tu espacio personal.

El editor guarda los cambios en IndexedDB y los sincroniza en segundo plano con D1. Los archivos se guardan en R2.

El archivo `.forma.json` contiene el proyecto editable y sus recursos locales incorporados. Al restaurar uno, la aplicación conserva una copia del proyecto que estabas editando.

El ZIP publicable contiene rutas estáticas, HTML, CSS, JavaScript e imágenes. Los recursos remotos que impidan su descarga conservan su URL y aparecen en `recursos-externos.txt`. El formulario de ejemplo simula el envío en vista previa. Puedes configurar el destino POST o GET para el sitio exportado.

En **Ajustes del sitio → SEO**, un administrador o gestor de sitios configura el rastreo, las reglas de `robots.txt`, la generación del sitemap, la URL canónica base, el ID de verificación de Google y el archivo opcional `llms.txt`. La canónica de una página tiene prioridad y el sitemap incluye las rutas indexables del contenido publicado. Para aplicar los cambios al sitio, publica el diseño en el destino elegido. Staging usa `noindex` por defecto. El ZIP también incluye los archivos SEO configurados.

## Fuentes del sitio

En **Ajustes del sitio → Fuentes**, busca una familia de Google Fonts y elige los pesos, estilos y alfabetos que necesitas. Forma consulta Fontsource y guarda los WOFF2 y la licencia con el sitio. También puedes subir fuentes **WOFF2, WOFF, TTF u OTF**, hasta 8 MiB por archivo. Asigna los archivos de cada peso y estilo a una misma familia. En **Fuentes de respaldo** se configura el orden de sustitución de cada familia instalada.

En **Diseño → Estilos → Tipografía → Fuente** puedes aplicar una familia instalada al elemento o a su clase. Al publicar el diseño o exportar el ZIP, las páginas cargan los archivos tipográficos desde su propio dominio. El respaldo editable incluye las fuentes para importarlas en otro sitio.

## Integraciones y formularios

En **Ajustes del sitio → Integraciones → Buscar apps**, los administradores y gestores pueden conectar Google Tag, Google Maps, Meta Pixel, Cloudflare Turnstile, Google reCAPTCHA v2 y Resend. Publica el diseño en el destino para incorporar los cambios al HTML. La publicación de registros desde el CMS utiliza las integraciones de la versión activa. El ZIP incluye la configuración pública.

Google Tag admite varios identificadores de medición, contenedores de Tag Manager y etiquetas de Google Ads. Google Maps usa una clave de navegador. Restringe la clave a la API de Maps JavaScript y a los dominios del sitio. Puedes insertar **Mapa de Google** desde el panel Agregar del editor y elegir latitud, longitud y zoom. El código de página también puede escuchar el evento `forma:maps-ready`. [Restricciones de claves de Google Maps](https://developers.google.com/maps/api-security-best-practices)

Meta Pixel puede esperar al consentimiento de marketing. En ese modo, el sitio ofrece aceptar, rechazar y volver a abrir las preferencias. Una interfaz de consentimiento propia puede llamar a `window.FormaConsent.setMarketing(true)` o `window.FormaConsent.setMarketing(false)`. La decisión se conserva para ese sitio y ese píxel.

En **Ajustes del sitio → Formularios → Configuración**, activa la recepción y elige **Sin CAPTCHA**, **Cloudflare Turnstile** o **Google reCAPTCHA v2**. El selector ofrece los proveedores conectados para ese sitio. Vuelve a publicar el diseño al activar la recepción o cambiar el proveedor o la clave del sitio. Los formularios sin destino personalizado envían las respuestas a Forma desde los dominios activos de Staging y Producción. Si se configura una URL propia en un formulario, ese formulario envía a su destino. El Worker verifica el CAPTCHA elegido antes de aceptar una respuesta.

**Formularios → Envíos** muestra el total del sitio y permite filtrar por formulario. Abre una respuesta para consultar sus campos, el dominio y la página de origen. La bandeja se actualiza automáticamente y también tiene un botón **Actualizar**.

Elige **Solo bandeja de entrada** para recibir respuestas en Forma. Si conectas Resend, también puedes enviar una copia a varias direcciones separadas por comas. En **Notificaciones por correo** puedes personalizar el nombre del remitente, el asunto, la dirección de respuesta y el cuerpo en texto plano. El remitente utiliza la dirección verificada de la integración. La plantilla admite `{{siteName}}`, `{{formName}}`, `{{formData}}` y `{{formDashboardUrl}}`. Para responder al visitante puedes usar el nombre de su campo, por ejemplo `{{email}}`. Las respuestas permanecen en la bandeja aunque falle la entrega de correo.

Forma cifra en D1 las claves API de Maps y Resend y las claves secretas de Turnstile y reCAPTCHA con AES-256-GCM por sitio y proveedor. La clave de navegador de Maps se incluye en las páginas que cargan el SDK. El Worker usa las credenciales privadas de CAPTCHA y correo al procesar los envíos. [Configuración del cifrado y del receptor HTTPS](docs/smoke-cloudflare.md)

## Publicación desde Forma

La primera publicación en **Producción** usa el dominio `.vercel.app` que Vercel asigna al proyecto. Después, cada publicación en **Staging** puede generar su propia URL para compartir esa versión. En **Ajustes del sitio → Publicación**, un administrador o gestor de sitios puede elegir otro dominio verificado para cada entorno y volver a seleccionar la URL automática de Staging.

Si vas a alojar el ZIP en otro dominio, puedes indicarlo en **Publicación → Exportación ZIP → Dominio para el ZIP (opcional)**. Al dejarlo vacío, la exportación utiliza el dominio de producción si está configurado. Descarga el sitio desde **Diseño → Menú de Forma → Exportar ZIP**.

Desde Diseño o los ajustes, abre **Publicar** y marca Staging, Producción o ambos. Cada casilla publica en el dominio indicado. En **Compartir** puedes abrir o copiar el enlace al editor, el dominio de Producción y la URL de Staging una vez publicada. El dominio de Producción también aparece antes de la primera publicación y después de retirarla, con su estado.

En **CMS**, elige una colección y un destino para consultar el estado y la fecha de publicación de cada registro. La búsqueda y los filtros se aplican a toda la colección y los encabezados ordenan los resultados. La tabla muestra 50 registros por página. **Seleccionar** permite realizar acciones sobre varias filas. Puedes exportar registros en CSV e importarlos desde un archivo CSV o TSV.

Desde el editor de un registro puedes guardar el borrador, encolarlo o publicarlo de inmediato. Administradores, gestores de sitios y diseñadores pueden publicar y gestionar la cola. La publicación de diseño incluye la última versión guardada de los registros encolados para cada dominio elegido. Publicar un registro desde el CMS utiliza el diseño activo de ese destino. Para la primera publicación de un dominio, publica el diseño.

**Archivar** inicia la retirada de todos los dominios donde el registro está publicado. **Desarchivar** lo encola para la próxima publicación en esos mismos dominios. **Eliminar** retira el registro de los dominios y bloquea la recuperación de su identificador, incluso al restaurar un respaldo anterior. **Duplicar** abre un borrador independiente.

**Ajustes del sitio → Respaldos** reúne las copias automáticas, las manuales y las versiones publicadas. **Vista previa** abre la copia elegida mediante un enlace que requiere acceso al sitio en Forma. **Restaurar** recupera el diseño y el CMS en el borrador y guarda una copia del estado anterior. Para llevar ese borrador a un dominio, usa **Publicar**.

Al eliminar un sitio desde el dashboard, Forma retira también su proyecto de publicación y las versiones alojadas allí. Para conservar una copia editable, descarga el respaldo desde los ajustes del sitio antes de confirmar.

El operador configura `VERCEL_TOKEN` en el Worker una vez por entorno. Puede definir `VERCEL_TEAM_ID` para usar un equipo específico. La aplicación permite trabajar en borradores mientras se prepara la publicación. [Configuración y prueba local](docs/smoke-cloudflare.md)

## Generación con IA

El botón flotante **Asistente de Forma** está disponible para Administrador, Gestor de sitios y Diseñador. Puedes hacer preguntas sobre la pantalla actual y, en Diseño, sobre el elemento seleccionado. El panel conserva la conversación al minimizarlo. Con la IA configurada también admite capturas de referencia. Cuando falta la clave del modelo, las consultas de texto utilizan la guía integrada y el catálogo de elementos de Forma.

En el lienzo, el modo **Editar diseño** usa la página activa y el elemento seleccionado. Puedes pedir nuevas variables y enlaces a ellas, estilos por breakpoint, cambios de texto y propiedades, componentes reutilizables o secciones completas. Adjunta una referencia visual si quieres orientar el diseño. **Ver propuesta** muestra los cambios y la página en escritorio y móvil. **Aplicar cambios** actualiza el borrador y **Deshacer** revierte la propuesta completa. `npm run smoke:assistant` prueba el flujo con una IA simulada.

También puedes actualizar o eliminar variables, y mover, renombrar, duplicar o eliminar elementos. Para animar un elemento existente, selecciónalo y describe el disparador y el efecto. La propuesta muestra el disparador, los dispositivos y la duración. Al aplicar, la secuencia queda en **Interacciones**, donde puedes abrir su línea de tiempo, ajustar sus acciones o quitarla.

**Interacciones del sitio → Preajustes** reúne efectos agrupados por entradas, salidas, respuesta al puntero, énfasis, giros 3D y texto. El asistente de **Editar diseño** puede aplicarlos, crear un reverso editable en una tarjeta existente o generar una imagen para añadirla a la página o reemplazar la seleccionada. Revisa el resultado en **Ver propuesta** antes de aplicarlo al borrador.

En **Sitios → Nuevo sitio**, un administrador del espacio puede elegir **Generar con IA**, describir el sitio, adjuntar una referencia visual y revisar la estructura. La referencia admite PNG, JPG o WebP de hasta 4 MiB. Forma envía el archivo original al plan y al diseño de cada página. Las páginas y sus imágenes aparecen en la vista previa a medida que se completan. **Crear sitio** abre el borrador editable con las imágenes en **Recursos** y las animaciones de entrada en **Interacciones**. Las animaciones respetan la preferencia de movimiento reducido.

El generador aplica las skills internas de diseño y animación en cada propuesta. Puedes describir tu sitio, adjuntar una captura de una página o combinar ambas cosas. En **Dirección visual** puedes revisar cómo interpretó la composición antes de generar las páginas. Una captura guía la distribución, los encuadres, la paleta y las secciones. Una fotografía sirve como referencia para el tratamiento de las imágenes. Los encabezados, enlaces, columnas y fotografías se crean como elementos editables. Cada página admite hasta ocho imágenes originales. También puedes pedir un sitio de texto. Si pides una landing, Forma reúne el recorrido en una sola página. Puedes revisar, agregar o quitar páginas antes de generarlas. [Skill de diseño](cloud/skills/forma-site-design/SKILL.md) · [Skill de animación](cloud/skills/forma-site-motion/SKILL.md)

En **Organiza las páginas** puedes nombrar, repetir, mover o quitar secciones y editar su propósito. Elige **Personalizada** para añadir un bloque propio. Al generar el diseño, Forma usa el mapa que aprobaste. Un bloque de suscripción o contacto puede incluir un formulario nativo editable que recibe sus envíos en **Formularios** al publicar el sitio.

En **Nuevo sitio → Biblioteca de skills**, elige **Nueva skill** y sube un archivo `.md` o pega las instrucciones. **Mis skills** te acompaña entre tus espacios y **Skills del espacio** comparte las instrucciones con los administradores de ese equipo. En **Generar con IA → Elegir skills** puedes seleccionar hasta cinco. El backend entrega su Markdown al modelo de texto y usa las mismas revisiones durante el borrador, incluidos los reintentos. En **Estructura → Editar dirección visual** puedes ajustar la propuesta. Cada imagen combina su propio encargo con la dirección fotográfica del sitio. El proyecto editable y el ZIP conservan el diseño resultante.

En **CMS → Nuevo registro**, Administrador, Gestor de sitios y Diseñador pueden generar un borrador a partir de una descripción y una imagen opcional. Forma propone valores para los campos compatibles de la colección. Las imágenes, archivos, enlaces, datos de contacto y referencias del registro se completan en el editor. La creación manual sigue disponible desde el botón principal.

Configura estas variables en el backend. En local, agrégalas a `.dev.vars.local` y reinicia `npm run dev:local`. En Cloudflare, guarda las claves de API como secretos del Worker y configura las otras variables allí. El script de despliegue también acepta estos nombres en el entorno o en `FORMA_SECRETS_FILE` al dar de alta los valores.

```dotenv
FORMA_AI_MODEL=openai:gpt-6.2-sol
FORMA_AI_REASONING_EFFORT=medium
FORMA_AI_API_KEY=
FORMA_AI_IMAGE_MODEL=openai:gpt-image-2.6-sunburst
# FORMA_AI_IMAGE_API_KEY=
```

`FORMA_AI_MODEL` usa el formato `proveedor:modelo` y es opcional. El valor predeterminado es `openai:gpt-6.2-sol`. También puedes usar un modelo de Claude con pensamiento adaptativo, por ejemplo `anthropic:claude-sonnet-4-6`, con su propia clave. El esfuerzo acepta `low`, `medium` o `high`. El Worker habilita la función cuando tiene una clave y una configuración válidas.

`FORMA_AI_IMAGE_MODEL` elige el modelo de imágenes de OpenAI. Con la configuración predeterminada, texto e imágenes comparten `FORMA_AI_API_KEY`. Si el texto usa Claude o quieres una credencial distinta para generar imágenes, agrega `FORMA_AI_IMAGE_API_KEY`.

`npm run smoke:ai` comprueba ambos flujos con un proveedor simulado en un entorno descartable.

## Licencias

El código propio de Forma se distribuye bajo la licencia MIT. Puedes usarlo, modificarlo y redistribuirlo, incluso comercialmente, conservando el aviso de copyright y el texto de la licencia. [Licencia MIT de Forma](LICENSE)

GrapesJS Core usa BSD de tres cláusulas. Anime.js, React y otras bibliotecas tienen sus propias licencias y atribuciones. Los avisos del editor y el Worker incluyen los textos de las dependencias, las obras incorporadas en sus distribuciones y las cuatro familias tipográficas de las plantillas, bajo SIL Open Font License 1.1. Tras cambiar dependencias, revisa sus licencias y ejecuta `node scripts/third-party-notices.mjs` para regenerar el archivo. Puedes comprobarlo con `node scripts/third-party-notices.mjs --check`. [Avisos de terceros](public/THIRD_PARTY_NOTICES.txt)

Todos los sitios usan Lenis para suavizar el desplazamiento con rueda o trackpad en la vista previa, el ZIP y la publicación. Al activar la preferencia de movimiento reducido, el sitio vuelve al desplazamiento nativo. El desplazamiento funciona sin conexión al abrir el ZIP porque Lenis se distribuye con el sitio. [Documentación de Lenis](https://github.com/darkroomengineering/lenis)

El ZIP y las publicaciones incluyen los avisos de Forma y Lenis en `assets/forma-LICENSE.txt` y `assets/lenis-LICENSE.txt`. Si el sitio tiene interacciones, también incluyen los avisos de Anime.js en `assets/anime-LICENSE.txt`. Las licencias de fuentes guardadas con el sitio se exportan a `assets/fonts/`. [Avisos de Anime.js](public/ANIMEJS_NOTICES.txt)

Para actualizar el motor de un sitio que ya estaba en línea, vuelve a publicar el diseño en cada destino. Genera un ZIP nuevo para actualizar una copia descargada. Si añadiste JavaScript propio que llama a `window.gsap`, adapta esas llamadas antes de volver a publicar.

Las fotografías de muestra en `public/media/` y las imágenes de acceso y de ejemplo carecen de una licencia de reutilización documentada. Para redistribuirlas, confirma su procedencia y sus permisos o usa imágenes propias. El logotipo de Google utilizado para iniciar sesión se rige por las directrices de su titular. [Directrices de marca de Google](https://developers.google.com/identity/branding-guidelines)
