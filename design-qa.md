# Revisión de Agregar → Layouts

Las capturas de referencia muestran un panel oscuro con dos columnas de miniaturas y grupos plegables. Las muestras ampliadas muestran una navegación, un hero apilado, perfiles circulares y un testimonio con imagen.

La prueba de integración recorrió las 32 plantillas y sus 12 categorías. Verificó la búsqueda, la inserción por clic, el arrastre, la selección de elementos internos, la edición por clase y la vinculación de textos e imágenes al CMS. El respaldo restaurado y el ZIP multipágina conservaron los cambios. Las imágenes de muestra quedaron limitadas al editor y a la biblioteca.

La vista previa administrada de Sites devolvió `listen EPERM` al abrir el puerto local. Quedó pendiente la comparación visual de las miniaturas y del lienzo con las capturas de referencia.

`final result: blocked`

## CMS · creación de colecciones

La captura de referencia muestra una cuadrícula de tipos, grupos de campos y una vista previa a la derecha. La nueva vista de Forma usa estos controles con las etiquetas y los colores del editor. Al recorrer un icono de ayuda o una tarjeta, la columna derecha muestra su explicación y un ejemplo. El formulario recupera su posición al salir.

Las pruebas de integración recorrieron los tres iconos y los 17 tipos de campo, la navegación con teclado, los grupos, la edición de registros, el respaldo y el HTML exportado. Una colección de 37 campos se guardó y volvió a abrirse.

La vista previa administrada de Sites no pudo abrir su puerto en este entorno. Queda pendiente la comparación visual con la referencia en el navegador.

`final result: blocked`

## Selector de páginas de la barra superior

La referencia adjunta «Screenshot 2026-11-22 at 9.49.54 AM.png» muestra una plantilla activa, las acciones de creación y ajustes, un buscador, grupos de páginas y un pie para plegar la lista.

Las pruebas de integración recorrieron ese estado con una plantilla creada en el editor. Verificaron los grupos y carpetas compartidos con el panel lateral, el foco y las flechas del teclado, la búsqueda, los ajustes, la creación de páginas a partir de plantillas y el guardado. También comprobaron el cálculo de posición del desplegable con anchos de 320 y 1440 píxeles.

Sites devolvió `listen EPERM` al iniciar la vista previa. Queda pendiente capturar el desplegable en el navegador y comparar su tipografía, espaciado, colores e iconos con la referencia.

`final result: blocked`

## Variables del proyecto

La pestaña Variables sigue la referencia con una lista de colecciones y una tabla de valores por modo. En pantallas estrechas, la lista de colecciones se sitúa encima de la tabla y las columnas se pueden recorrer horizontalmente.

Las pruebas de integración verificaron la creación de los cinco tipos de variable, los grupos, el traslado entre colecciones y el regreso a la propiedad de Estilos desde la que se abrió el gestor. También comprobaron los modos en el iframe de GrapesJS, el cambio entre páginas, el aislamiento entre sitios y los valores conservados en un respaldo y en el CSS del ZIP.

La comparación visual con la captura queda pendiente. La vista previa administrada de Sites devolvió `listen EPERM` al abrir su puerto.

`final result: blocked`

## Comentarios en el lienzo

Las referencias del 22 de noviembre muestran el botón de comentario, el estado vacío del panel, el cuadro con emojis y la conversación seleccionada. En Forma, el panel izquierdo agrupa los hilos por página y cada marca abre la conversación en el lienzo.

Las pruebas de integración con el iframe de GrapesJS en JSDOM comprobaron la colocación de marcas en elementos, espacios vacíos y márgenes con zoom. Al seleccionar un hilo se recuperaron la página, el registro del CMS y el punto marcado. También se verificaron el teclado, los emojis, las respuestas, la resolución de hilos y la recuperación de los comentarios desde el guardado local y el respaldo editable. El ZIP público y la vista previa del sitio excluyen las anotaciones.

La vista previa administrada de Sites devolvió `listen EPERM` al abrir su puerto. Queda pendiente la comparación visual de las marcas y el panel con las capturas en un navegador.

`final result: blocked`

## Publicación y enlaces de Vercel

La referencia «Screenshot 2026-11-22 at 9.53.42 AM.png» sitúa el botón de reproducción junto a Compartir y Publicar. El desplegable de Forma presenta dos destinos con casillas, el estado de cada publicación y la confirmación al pie. El diálogo Compartir muestra los enlaces de las versiones listas.

La prueba de integración recorrió los ajustes de cuenta y sitio, la elección de un dominio del proyecto, la creación de un proyecto nuevo, la publicación en ambos entornos y la copia de los enlaces. Usó el editor, IndexedDB y archivos binarios reales con respuestas simuladas de Vercel. También cubrió un token inválido, un dominio retirado y una respuesta perdida después de aceptar un despliegue.

La API pública de Vercel respondió a la comprobación de CORS para subir archivos desde el navegador. La vista previa administrada de Sites devolvió `listen EPERM` al abrir su puerto. Queda pendiente la comparación visual con la captura en el navegador.

`final result: blocked`

## Tarjetas de sitios al pasar el puntero

Comparé la captura del 23 de noviembre con una tarjeta de Forma de 216 px de ancho. La portada azul deja entrever la miniatura, centra «Abrir sitio en Forma» y sitúa el engranaje blanco en la esquina superior derecha. El pie conserva el nombre, el estado de publicación, los datos del sitio y el menú.

La primera prueba detectó que Tab podía saltarse el engranaje. El control ahora recibe el foco al tabular desde la portada. En la segunda prueba, el puntero, el teclado y los toques abrieron sus destinos, y una cuenta de Marketing solo tuvo acceso a la acción de apertura. Se comprobaron tarjetas con imagen y con miniatura de respaldo. El smoke de sitios guarda las capturas `site-rest.png`, `site-hover.png` y `site-hover-image.png` al usar `FORMA_SMOKE_SCREENSHOTS=1`.

`final result: passed`

## Ajustes SEO del sitio

Se compararon dos capturas de referencia de 991 × 885 y 1021 × 554 píxeles. La comparación usó el ancho del contenido, ya que las referencias recortan la navegación. En Forma se probó la página completa a 1280 × 860 y a 390 × 844 píxeles CSS con capturas 1×.

Los títulos de sección y sus botones Guardar comparten una fila. En escritorio, los campos ocupan dos tercios de la fila y la ayuda ocupa el tercio restante. En móvil, la ayuda pasa debajo del control y los interruptores tienen una zona táctil de 40 px. Se inspeccionaron el estado inicial y el estado con canónica, verificación y archivo cargados. Se mantuvieron la tipografía, los iconos, la barra de herramientas y los colores de los controles de Forma.

En la primera pasada, la etiqueta de la URL canónica apuntaba al identificador del encabezado. Tras darle un identificador propio, la prueba encontró el campo por su nombre accesible y completó el guardado y la exportación. También se probaron la navegación con cambios pendientes, el rechazo de texto inválido, el acceso por rol y la retirada del archivo. El recorrido final terminó sin errores de JavaScript ni desbordamiento horizontal.

[Escritorio](/var/folders/gt/jbgypjk91617ssglwxkv0xp80000gn/T/forma-seo-bXkFWv/seo-escritorio.png) · [Verificación, canónica y archivo](/var/folders/gt/jbgypjk91617ssglwxkv0xp80000gn/T/forma-seo-bXkFWv/seo-archivos-escritorio.png) · [Móvil](/var/folders/gt/jbgypjk91617ssglwxkv0xp80000gn/T/forma-seo-bXkFWv/seo-movil.png)

`final result: passed`

## Modal de tema global

La referencia adjunta `Screenshot 2026-11-24 at 4.43.01 PM.png` muestra las tarjetas de tema y las variantes oscuras. En Forma, las muestras usan los controles de ancho y borde del inspector. Hay una sola preferencia para toda la aplicación.

Se compararon las tarjetas, el borde de selección y la distribución del modal en Chromium a escala 1×. En un viewport de 1360 × 900, la captura `tema-sistema.png` mide 520 × 466 con el sistema en oscuro. Al elegir Claro, el diálogo pasa a 520 × 268 y muestra solo las tres tarjetas del tema general. En móvil, `tema-movil.png` mide 340 × 248 en un viewport de 360 × 640. Las tres opciones caben en una fila.

La primera prueba detectó que Escape perdía el foco del botón de menú. Tras ajustar el cierre del diálogo nativo, el recorrido verificó el regreso del foco, el cambio por teclado, la conservación del tono oscuro y la respuesta en vivo al tema del sistema. También comprobó la preferencia en el dashboard, el editor, el CMS, los ajustes del sitio, el inicio de sesión y una segunda pestaña. El smoke `editor-menu` genera las capturas con `FORMA_SMOKE_SCREENSHOTS=1`.

`final result: passed`

## Catálogo de plantillas desde referencias de landing

El [inventario](docs/referencias-plantillas.md) identifica las 14 imágenes originales y su plantilla. Se adaptaron a marcas en español con fotografías e ilustraciones WebP originales. Todas conservan estructura editable y recursos portables.

En Chrome se comparó cada referencia con su página completa y con la portada a 1280 × 800, densidad 1. Se revisaron tipografía, escala de títulos, paleta, espacios y encuadre. También se comprobó el ancho real del contenido a 320, 390, 767, 768, 1024 y 1280 píxeles y se abrieron las portadas móviles desde una sesión nueva.

La revisión llevó a centrar la llamada a la acción de Prisma, integrar las ilustraciones de Nexo y Trufa con su fondo, ajustar los retratos de Trufa, corregir el contraste de los controles del lookbook de Solana y distribuir los testimonios de Dintel. En la exportación multipágina de Grada se corrigieron las referencias HTML a los identificadores que el editor reasigna por página.

La prueba `npm run smoke:templates` creó y exportó los 16 diseños desde el selector del dashboard, con navegador, D1 y R2 locales. Validó también las rutas de las tres crónicas del CMS, etiquetas y anclas, fuentes con licencia e imágenes del ZIP.

`final result: passed`

## Pulso Club · sitio de tres páginas

Las [referencias del gimnasio](docs/referencias-plantillas.md#pulso-club) corresponden a Inicio, El club y Reservas. Las capturas de escritorio miden 1280 × 2907, 1280 × 2649 y 1280 × 1690 px, respectivamente. La comparación incluyó también las composiciones originales de 800 y 375 px de ancho.

Se comparó cada página completa con su referencia y se inspeccionaron las portadas a 1280 × 800, 800 × 900 y 375 × 812, con densidad 1. Se ajustaron la tipografía y el espaciado para conservar el titular de inicio en una línea en escritorio y tableta. En móvil se reordenaron las fotografías y se apilaron las clases. La marca, los textos en español y las seis fotografías de gimnasio son originales de la plantilla.

El ZIP conserva las tres rutas, las imágenes WebP, las fuentes y sus licencias. Se probaron siete anchos entre 320 y 1440 px, los enlaces entre páginas, la navegación móvil y la apertura de los cuatro formularios con teclado. Una prueba de publicación local envió una solicitud de cada modalidad desde el sitio exportado y comprobó su registro en Formularios.

`final result: passed`

## Arce & Solís Legal · servicios profesionales

La [referencia jurídica](docs/referencias-plantillas.md) contiene una landing y sus adaptaciones a 1280 × 5364, 800 × 5057 y 375 × 4316 px. Se comparó la página exportada con cada captura a la misma anchura y densidad 1, tanto en la portada como en toda la página. Las franjas panorámicas usan fotografías originales de una biblioteca y de una sala de lectura. El titular adopta el nombre elegido al crear el sitio.

La revisión ajustó la escala de los servicios, el ancho de la cita y los espacios entre bloques en tableta y móvil. A 375 px, la presentación pasa a una columna, el botón ocupa su ancho disponible y se conserva el menú móvil de Forma. Los testimonios son de ejemplo y se pueden editar por separado en el lienzo.

En Chrome se probaron siete anchos entre 320 y 1440 px. Las áreas y sus descripciones se despliegan con teclado. El carrusel permite elegir un testimonio por indicador, avanzar con las flechas y deslizar en una pantalla táctil. Los enlaces a la consulta abren el mismo formulario. Una solicitud ficticia enviada desde el ZIP con Formularios habilitado llegó a la bandeja del Worker local con nombre, correo, área y fecha preferida.

`final result: passed`

## Vaivén Estudio · landing de danza

Se comparó la [referencia del estudio de danza](docs/referencias-plantillas.md) con la landing completa y con su portada. Para escritorio se redujo el JPG de 3840 × 11940 a 1280 × 3980. También se compararon las referencias de tableta de 800 × 3157 y móvil de 375 × 4939, con capturas del navegador a densidad 1.

La revisión ajustó el espaciado de los titulares, la marca a la derecha, el encuadre de las cinco fotografías originales y la proporción de los bloques azules y menta. La sección de visión y la de clases forman dos mitades en escritorio y se apilan en móvil. El cierre conserva tres franjas de acción.

Se probaron siete anchos de 320 a 1440 px. Se verificaron el menú móvil, los enlaces que abren cada formulario y el avance, la pausa y la reanudación de los avisos. Con movimiento reducido se pueden recorrer manualmente. La copia editable y el ZIP conservan las fotos y el archivo variable de Archivo Narrow con su licencia. Una reserva y un mensaje de prueba enviados desde el sitio exportado quedaron registrados por separado en Formularios con sus datos correspondientes.

`final result: passed`

## Bravío · aperitivos sin alcohol

La landing conserva la cabecera con logotipo y damero, la portada ocre, el lanzamiento sobre negro y la carta con tres fotografías cuadradas de la [referencia de bebidas](docs/referencias-plantillas.md). Se comparó el sitio exportado con las capturas de escritorio a 1280 px, tableta a 800 px y móvil a 375 px. La carta usa dos columnas en escritorio y una en tableta y móvil. En tableta la foto de portada queda detrás del panel ocre y en móvil aparece debajo.

Se probaron siete anchos entre 320 y 1440 px. El menú móvil abre y cierra, el índice enlaza cada ficha y «Dónde probarlo» despliega los comercios de ejemplo del sabor elegido. Las seis fotografías originales, el logotipo, la textura y las fuentes se incluyen en el ZIP. Una consulta de distribución enviada desde el sitio exportado llegó a la bandeja de Formularios del Worker local con su sabor y los datos del visitante de prueba.

Al inicio, la cabecera grande se desplaza con la portada. Al bajar, la última fila se compacta y sale de la pantalla. Al invertir el scroll, vuelve con 56 px de alto y un logotipo de 78 a 104 px de ancho. Se comprobó que recupera su altura original cerca del inicio, que la portada conserva su posición y que el menú móvil funciona también en la fila compacta.

`final result: passed`

## Hilván · tienda de indumentaria

Se contrastaron las diez [referencias de la tienda](docs/referencias-plantillas.md) con capturas de las páginas y los paneles correspondientes del ZIP. La revisión ajustó el ancho de las tarjetas de los carruseles, los filtros de talle y color, las fotos de la ficha, la posición del buscador bajo la cabecera y la ubicación del subtotal en la bolsa. La navegación, las imágenes y los controles se comprobaron con el navegador entre 320 y 1440 px.

En una copia nueva de Forma se editó el precio y el stock de la sobrecamisa y se duplicó un registro desde el CMS. El producto nuevo apareció en la búsqueda por categoría y tuvo su propia página en la exportación. La bolsa distinguió dos variantes de la misma prenda, respetó el stock compartido, actualizó los subtotales y conservó las cantidades al navegar, recargar y abrir otra pestaña. También se probó la continuidad de la bolsa entre páginas del selector de plantillas y del preview privado del editor.

El cierre de compra confirma un pedido de prueba en el navegador. Se verificó el recorrido del visitante con las solicitudes externas bloqueadas. El ZIP de la tienda incluye 43 imágenes WebP y la fuente de la plantilla. También se probó una ficha que usaba la URL original de una foto ya sincronizada en Forma. Ambas referencias apuntaron a una sola copia en el ZIP.

`final result: passed`
