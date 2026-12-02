# Plan inicial de cuentas, colaboración y publicación para Forma

Este documento conserva la propuesta inicial. La implementación actual admite varios espacios por persona y gestiona los proyectos de publicación con credenciales del Worker. Para configurar o probar el flujo vigente, consulta la [guía de pruebas y despliegue](smoke-cloudflare.md).

**Recomendación.** Cada persona tiene una cuenta y un espacio personal con sus sitios. Cada sitio tiene un borrador compartido en el servidor. El editor trabaja sobre una copia en IndexedDB y envía cambios en segundo plano. Cada publicación identifica las versiones exactas de diseño y contenido que se pueden servir en un destino. Esto permite recuperar el trabajo en otro dispositivo, invitar colaboradores y mantener producción estable mientras el equipo edita.

## 1. Punto de partida y flujo de publicación

Forma ya guarda proyectos y copias de recuperación en el navegador. El editor espera unos 400 ms tras una edición para guardar una instantánea del proyecto. La primera página serializada también contiene datos de configuración y CMS. Los hilos de comentarios viven en las páginas y los mensajes nuevos llevan el autor «Editor local». Los formularios del CMS pueden tener cambios que todavía viven en memoria. La publicación actual exporta el editor abierto y se comunica con Vercel desde el navegador. Estas son las interfaces que conviene migrar conservando los proyectos existentes. [Guardado local](../src/accountStore.ts) · [Autoguardado](../src/App.tsx) · [Modelo del editor](../src/core.ts) · [Formularios del CMS](../src/CmsWorkspace.tsx) · [Comentarios](../src/comments.ts) · [Exportación](../src/render.ts) · [Publicación](../src/publishing.ts)

El flujo propuesto permite guardar como borrador los cambios en una entrada mientras el sitio público sigue mostrando la última versión publicada. El equipo puede publicar una entrada, encolarla para la próxima publicación del sitio o retirarla de producción. Al publicar el diseño, Forma incluye las entradas encoladas para el destino elegido.

## 2. Cuenta, espacio y datos

La primera entrega incluye una página pública de Forma en `/login`. Los tres métodos de acceso son **Google**, **GitHub** y **correo electrónico con contraseña**. Los tres abren una sesión propia de Forma y dan acceso a los mismos sitios y permisos de la persona.

### Pantalla de inicio de sesión

En escritorio, el formulario queda centrado en la columna izquierda, con un ancho máximo de 400 px. A la derecha, una ilustración ocupa aproximadamente la mitad de la pantalla. El formulario reutiliza la marca de capas de Forma, la tipografía Inter, las superficies grafito del dashboard, los bordes finos y el botón azul del editor. [Marca de Forma](../src/AccountApp.tsx) · [Estilos de cuenta](../src/account.css) · [Controles y foco](../src/style.css)

| Orden del formulario | Contenido y comportamiento |
| --- | --- |
| Cabecera | Marca Forma y título «Iniciar sesión en Forma». |
| Acceso con proveedor | Dos botones de ancho completo, «Continuar con Google» y «Continuar con GitHub», con el icono y nombre del proveedor. |
| Acceso por correo | Separador «o», campos con etiquetas visibles «Correo electrónico» y «Contraseña», control «Mostrar contraseña», enlace «¿Olvidaste tu contraseña?» y botón «Iniciar sesión». |
| Alta | «¿Todavía no tienes cuenta? Crear cuenta» abre el registro y conserva el destino al que la persona intentaba acceder. |

La ilustración representa las capas de Forma como planos de grafito y una pieza azul. El WebP propuesto pesa 70 kB y se sirve desde el mismo origen como fondo decorativo. Por debajo de 900 px se muestra una sola columna y se omite la descarga de la ilustración. El formulario ocupa el alto disponible del viewport y permite desplazarse dentro de su panel cuando se abre el teclado móvil. La carga de GrapesJS y de los datos del proyecto empieza al abrir un sitio autorizado. [Ilustración del panel de acceso](../public/login-forma.webp)

El orden de tabulación sigue el orden visual. Enter envía el formulario y las etiquetas permiten autocompletar con un gestor de contraseñas. Durante el envío se anuncia «Iniciando sesión…» y se impide el doble envío. Un error se anuncia al lector de pantalla, conserva el correo y deja el foco donde se pueda corregir o reintentar. Si la persona cancela en Google o GitHub, vuelve al mismo formulario.

### Identidad, contraseña y retorno al proyecto

| Método | Flujo que se implementará |
| --- | --- |
| Google | El servidor canjea el código de autorización y valida el token de identidad, incluida la firma, el emisor, la audiencia, el vencimiento y el `nonce`. La identidad se guarda con emisor y `sub`. |
| GitHub | El servidor canjea el código y consulta el ID estable del usuario. Con el permiso `user:email` obtiene una dirección marcada como verificada, incluso cuando el correo del perfil es privado. Si falta una dirección verificada, Forma ofrece verificarla por correo. |
| Correo y contraseña | El registro envía un enlace de verificación. La recuperación responde «Si existe una cuenta con ese correo, recibirás un enlace». El enlace tiene un solo uso, propósito y vencimiento. Tras cambiar la contraseña se revocan las sesiones anteriores y se ofrece iniciar sesión con la nueva contraseña. |

Configurar las aplicaciones de Google y GitHub por entorno con sus rutas de retorno exactas, y el remitente de correo transaccional para verificación y recuperación. Ambos flujos sociales usan código de autorización, `state` de un solo uso y PKCE S256. El Worker realiza el intercambio y mantiene los secretos de los proveedores en el servidor. [OpenID Connect de Google](https://developers.google.com/identity/openid-connect/openid-connect) · [Autorización de GitHub](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) · [Correos de GitHub](https://docs.github.com/en/rest/users/emails)

El primer acceso verificado crea el usuario interno y su espacio en una transacción idempotente. La base garantiza la unicidad de cada identidad externa y de cada espacio personal por titular. Cuando el correo ya pertenece a una cuenta, Forma ofrece entrar con el método habitual. Para vincular un segundo método, la persona vuelve a autenticarse en esa cuenta y acredita el nuevo método. Una cuenta creada con Google o GitHub puede añadir su primera contraseña desde esa sesión verificada. El restablecimiento por correo se aplica a cuentas que ya tienen contraseña.

Si alguien llega desde un enlace del editor, Forma conserva la ruta interna solicitada, incluido el fragmento que usa hoy el editor. El servidor asocia ese destino al intento de acceso, comprueba que sea una ruta admitida de Forma y revalida el permiso al volver. Una invitación pendiente regresa a su pantalla de aceptación y exige que el correo verificado corresponda al destinatario. Si el destino caducó o se perdió el permiso, el usuario recibe un aviso y puede abrir **Mis sitios**. Al entrar directamente se recupera su última ubicación autorizada o se abre el dashboard. [Rutas del editor](../src/accountRoutes.ts)

### Alojamiento y datos de cuenta

**Alojamiento del editor.** El Site actual tiene audiencia restringida y pide la sesión de ChatGPT antes de cargar Forma. Un Site público admite visitantes anónimos y podría servir la interfaz durante la transición. En ese caso, un servicio de identidad y una API fuera de Sites gestionarían los tres métodos de acceso, y los proyectos quedarían protegidos por la API. Este piloto requiere comprobar que se admite la audiencia pública, que la política del frontend permite conectar con la API y que el acceso sigue funcionando con cookies de terceros bloqueadas. Un Site público expone cualquier archivo incluido en su despliegue, por lo que solo puede contener la interfaz y recursos destinados a distribución pública.

Para producción se recomienda servir la interfaz React/Vite y la API en el mismo origen mediante **Cloudflare Workers con Static Assets**. Ese dominio sirve `/login`, los retornos de Google y GitHub, y los enlaces de verificación y recuperación. El servidor emite una cookie de sesión propia `HttpOnly`, `Secure` y `SameSite=Lax`, con identificador opaco que rota al iniciar sesión. Se puede preparar este despliegue en paralelo al editor actual. [Cloudflare Workers con archivos estáticos](https://developers.cloudflare.com/workers/static-assets/)

El dashboard mostraría **Mis sitios** y **Compartidos conmigo**. Al crear un sitio, el titular queda como administrador en la misma operación. Aceptar una invitación da acceso únicamente al proyecto indicado.

| Datos | Almacenamiento propuesto | Alcance |
| --- | --- | --- |
| Usuarios, identidades externas, espacios, sitios, miembros e invitaciones | D1 mediante la API de Forma en su propia cuenta de Cloudflare | Identidad, pertenencia, roles y auditoría |
| Credenciales de contraseña, sesiones y enlaces de verificación o recuperación | D1 guarda el hash de contraseña con sal individual y las huellas de los tokens de sesión y de correo | El servidor comprueba vigencia, propósito y revocación. El consumo de cada enlace de correo es atómico |
| Páginas, árbol de elementos, clases, estilos, variables, símbolos, esquemas y entradas CMS | Recursos con ID estable y revisiones en el servidor | Borrador compartido del proyecto. Los IDs sobreviven a cambios de nombre y orden |
| Comentarios y respuestas | Hilos y mensajes independientes, con autor obtenido de la sesión | Proyecto, página, elemento y, si corresponde, entrada CMS y breakpoint |
| Preferencias, última ubicación y formularios a medio completar | Registros por usuario y proyecto | Recuperación personal en otros dispositivos |
| Imágenes, archivos, instantáneas grandes y paquetes de publicación | R2 privado con referencias autorizadas en D1 | Separación entre recursos de trabajo y archivos incluidos en cada publicación |
| Conexiones de Vercel e historial de publicación | Credencial cifrada por usuario, destino por sitio y publicación activa por proyecto remoto y entorno | Trazabilidad de qué se sirve en Preview y en Producción, incluso tras cambiar el vínculo del sitio |
| Copia de trabajo y operaciones pendientes | IndexedDB por cuenta, espacio y sitio | Edición inmediata y recuperación después de cerrar la pestaña |

La API de Forma controla el acceso a D1 y R2 desde cualquiera de las interfaces habilitadas. Las claves compuestas por proyecto, las relaciones entre registros y los índices por proyecto y revisión deben impedir referencias cruzadas. Los archivos se suben por separado, se verifican y se vinculan al borrador cuando están completos. Así una edición de texto no vuelve a transferir imágenes incrustadas.

## 3. Guardar rápido y continuar en otro dispositivo

1. **Editar.** GrapesJS dibuja el cambio de inmediato. Un adaptador traduce acciones como mover un elemento, cambiar un estilo o editar una entrada en operaciones sobre recursos con ID persistente. Cada operación tiene un identificador único, una versión base y las dependencias que necesita. Una transacción de IndexedDB guarda el cambio y su envío pendiente juntos.
2. **Sincronizar.** El navegador agrupa ediciones breves y envía lotes pequeños en segundo plano. Como punto de partida, se puede enviar tras 750 ms de inactividad con una espera máxima de 3 s durante escritura continua. Al recuperar la conexión se reintenta con espera creciente. Cerrar la pestaña puede interrumpir la red. La siguiente apertura continúa desde la cola local confirmada en disco.
3. **Confirmar.** En una transacción, la API comprueba la membresía actual, la operación permitida, el esquema y la versión base. La escritura se condiciona a que la revisión siga vigente. Registra la mutación, la nueva revisión y su posición en el historial de cambios. Una clave única por proyecto, autor y operación permite devolver la confirmación original ante un reintento. Un ID repetido con otro contenido se rechaza. El navegador retira el pendiente solo después de confirmar y guardar la respuesta.
4. **Recibir cambios.** El cliente pide novedades posteriores a su último cursor. Al recuperar el foco o la conexión actualiza de inmediato. Entre pestañas se pueden anunciar confirmaciones con BroadcastChannel. Ante un historial ya compactado, el cliente baja una instantánea consistente con su cursor y reconcilia su cola pendiente. Las eliminaciones también viajan en el historial.
5. **Continuar.** Otro dispositivo carga el proyecto, la página o entrada y el elemento seleccionado por el usuario en su última actividad sincronizada. Primero descarga la página visible. Si el elemento fue eliminado, abre su página o el inicio del sitio. Se conserva también el formulario CMS incompleto como borrador personal, con su versión base, para que el usuario pueda terminarlo antes de compartirlo con el equipo.

En la barra del editor mostraría **Guardado en este dispositivo**, **Sincronizando**, **Sincronizado**, **Sin conexión · N cambios pendientes** o **Conflicto**. Un fallo de cuota o de escritura local debe mostrarse como error de guardado y permitir recuperar el trabajo. Los cambios realizados sin conexión estarán disponibles en otro dispositivo cuando el primero vuelva a conectarse y reciba confirmación.

**Edición simultánea.** Dos personas pueden trabajar en páginas o registros diferentes. Dentro de un mismo recurso se fusionan operaciones independientes que el servidor pueda verificar, como cambios en campos distintos con la misma base. Si ambas modifican el mismo campo o una elimina un contenedor que la otra está editando, el servidor devuelve el conflicto y ambas versiones se conservan. La interfaz permite elegir una versión o copiar el trabajo en conflicto. Las respuestas a un comentario se añaden por separado. La edición de un formulario y el historial de deshacer también pasan por las comprobaciones de versión.

## 4. Roles e invitaciones por sitio

| Acceso | Rol | Permisos principales | Puede publicar |
| --- | --- | --- | --- |
| Completo | Administrador | Administra el espacio, sus miembros y sus sitios. Edita el diseño y el CMS. | Sí |
| Completo | Gestor de sitios | Gestiona ajustes y colaboradores del sitio. Edita el diseño y el CMS. | Sí |
| Completo | Diseñador | Edita páginas, componentes, estilos y colecciones del CMS. | Sí |
| Limitado | Especialista en marketing | Construye páginas a partir de los componentes disponibles. | No |
| Limitado | Editor de contenido | Crea y edita registros en las colecciones del CMS. | No |
| Gratuito | Revisor | Ve el sitio en modo lectura, comenta y responde. | No |

El selector de invitaciones presenta estos grupos y muestra el permiso de publicación del rol elegido. Forma gestiona el alojamiento desde el servidor. Solo el administrador del espacio puede gestionar a sus miembros y los ajustes del espacio. Una invitación individual se limita al sitio compartido. Si una persona reúne un rol del espacio y otro individual en el mismo sitio, Forma aplica al sitio el primero de los dos en el orden de la tabla. Los espacios nuevos invitan con el rol Revisor por defecto.

**Invitar.** Un administrador del espacio invita al equipo. Para un sitio individual, tanto Administrador como Gestor de sitios pueden elegir el correo y el rol del colaborador. Se envía un enlace de un solo uso con token aleatorio de alta entropía. El servidor guarda su huella, vencimiento, rol, proyecto e invitante. La aceptación exige sesión y prueba de control del correo destinatario. Una transacción consume la invitación y crea la membresía. Reenviar invalida el enlace anterior. Cambios de rol, aceptación y revocación quedan auditados. Se conserva al menos un administrador y se prevé transferencia de titularidad.

**Hacer cumplir el rol.** Cada lectura, escritura, descarga, importación, acción de publicación y consulta de cambios comprueba el acceso al proyecto. El servidor acepta operaciones con campos permitidos para el rol. Una petición de diseño que incluya CMS, miembros o ajustes incrustados en el JSON de GrapesJS debe rechazarse. La revocación detiene nuevos envíos, descargas y acceso a vistas previas. Una copia ya descargada puede seguir en un equipo desconectado. Al reconectar se bloquea el envío y se aplica la política de limpieza. Cambiar de cuenta nunca adopta la cola de la sesión anterior.

## 5. Del borrador del CMS al sitio público

Usaría **una base de datos de edición compartida y versiones publicadas inmutables**. Cada publicación tiene un manifiesto que fija las revisiones de diseño, esquema, entradas y archivos. El visitante recibe HTML y recursos estáticos desde el proyecto de Vercel vinculado al sitio.

**Configuración de publicación gestionada por Forma.** [Selector de publicación](../src/PublishControls.tsx)

1. Forma prepara un proyecto dedicado al crear el sitio, con la credencial de servicio configurada en el backend.
2. En **Ajustes del sitio → Publicación**, un administrador o gestor elige los dominios verificados de Staging y Producción entre los asignados a cada entorno del proyecto.
3. Desde **Publicar** se seleccionan los destinos por casilla. Cada destino conserva su propia versión. **Respaldos** permite revisar una copia privada o recuperarla en el borrador antes de volver a publicar.

**Prueba de aislamiento.** Publicar dos sitios con el mismo nombre visible y comprobar que reciben hosts distintos fuera del dominio del editor. Reintentar una publicación debe reutilizar el proyecto remoto asignado al mismo sitio. Verificar desde cada raíz sus rutas y archivos, y comprobar que el JavaScript, el almacenamiento y los service workers de un sitio quedan aislados de los demás y del editor.

Al cambiar de proyecto de Vercel se verifica el nuevo destino antes de actualizar el enlace público en Forma. Se recalculan las URL canónicas y el sitemap para el dominio asignado. Los trabajos pendientes quedan asociados al vínculo original y se invalidan si cambia antes de enviarlos. El historial conserva qué proyecto y entorno sirvieron cada versión. Retirar el despliegue anterior es una acción explícita del administrador.

| Superficie | Qué se ve | Cuándo cambia |
| --- | --- | --- |
| Editor y vista previa interna | El borrador compartido más los cambios locales de quien edita | Al editar o sincronizar, según el dispositivo |
| Vista previa privada de un respaldo | Una copia concreta, accesible a personas con permiso sobre el sitio | El enlace identifica una versión fija |
| Staging | La última publicación confirmada para el dominio de pruebas | Al publicar o retirar contenido en Staging |
| Producción | El contenido de la última publicación confirmada para el dominio | Al publicar o retirar contenido en Producción |

El CMS mostraría **Borrador**, **Publicado**, **Publicado con cambios**, **En cola** y **Retirada pendiente**. El estado se calcula para cada destino comparando su manifiesto activo con la revisión de trabajo. Un registro en cola conserva el número de revisión elegido. Si alguien vuelve a editarlo, la interfaz muestra que hay una revisión posterior y permite actualizar lo encolado. Marcar para retirar, archivar o borrar en el editor conserva la página pública hasta confirmar esa retirada.

1. **Elegir el alcance.** «Publicar esta entrada» parte del diseño y del CMS activos en el destino y sustituye únicamente las revisiones elegidas. «Publicar diseño» mantiene el CMS activo. «Publicar sitio» presenta un resumen de diseño, entradas en cola y retiradas. La primera publicación exige elegir también el diseño y el esquema iniciales.
2. **Validar y congelar.** La interfaz espera la sincronización de lo seleccionado. El servidor fija las revisiones y comprueba referencias, campos obligatorios, unicidad de slugs y compatibilidad con la plantilla publicada. Si una entrada requiere una colección, autor o plantilla todavía sin publicar, informa qué falta y permite incluir la dependencia explícitamente. Las ediciones posteriores quedan disponibles para otra publicación.
3. **Construir en segundo plano.** El servidor guarda la selección de revisiones y el trabajo de publicación en la misma transacción. Un proceso reclama ese trabajo durante un plazo renovable, de modo que otro pueda retomarlo si falla. El exportador actual usa el DOM y GrapesJS. Se reutilizan sus reglas de rutas y render en un proceso aislado compatible con DOM, separado de la petición HTTP. Inicialmente se puede regenerar todo el sitio desde el manifiesto. Con métricas se podrá regenerar solo la ficha, los listados, referencias, paginación y sitemap afectados. El paquete público excluye formularios privados, comentarios, otros borradores, historial y credenciales.
4. **Activar y comprobar.** El servicio comprueba el proyecto, el entorno, el dominio y el rol del actor antes de asignar el alias elegido. Si se pierde la respuesta, consulta el estado remoto antes de reintentar. [Dominios de despliegues en Vercel](https://vercel.com/docs/cli/alias)
5. **Restaurar.** Desde Respaldos, un administrador o gestor de sitios puede recuperar un diseño y su contenido en el borrador. Forma guarda una copia del estado anterior y registra la restauración. Publicar el borrador recuperado requiere seleccionar los dominios de destino y confirmar la publicación.

Si dos personas con permiso de publicación publican al mismo destino, cada trabajo conserva las revisiones que eligió su autor. Antes de construir y activar se comprueba qué publicación está vigente. Si la base cambió, se recompone el manifiesto sobre la versión actual cuando los cambios son independientes. Si ambos están publicando versiones distintas de la misma entrada, se pide revisar la diferencia. Una tarea recuperada tras un fallo tampoco puede activar una versión que otra tarea ya reemplazó.

**Ejemplo de aceptación.** Producción muestra «Precio $20». En el editor se cambia a «Precio $25», se prepara otro producto y se rediseña la portada. Al publicar únicamente la entrada del precio, la ficha y los listados públicos pasan a $25 con el diseño vigente. Si el equipo restaura un respaldo de la versión de $20, ese precio vuelve al borrador. El público ve $20 cuando el equipo publica esa versión en Producción.

## 6. Seguridad y recuperación

- **Credenciales de acceso.** Usar una biblioteca de autenticación mantenida y compatible con Workers. Para las contraseñas, usar Argon2id con sal aleatoria individual y comprobar su coste en el Worker del piloto. Limitar por origen de red y por cuenta los intentos de acceso, registro y recuperación. Un acceso inválido recibe el mismo mensaje tanto si el correo es desconocido como si falla la contraseña. Los registros de diagnóstico omiten contraseñas, códigos de autorización y enlaces de recuperación. [Almacenamiento de contraseñas](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [Recuperación de cuentas](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)
- **Sesión y aislamiento.** La API verifica la sesión de Forma y el proyecto autorizado en cada consulta. Se protegen las escrituras contra solicitudes de otros orígenes y se limitan por usuario y proyecto los intentos de invitación, cargas y publicaciones. Si expira la sesión, la cola se pausa hasta que vuelva su titular. Cerrar sesión revoca la sesión del dispositivo en el servidor y limpia sus datos privados. Si quedan cambios pendientes, se ofrece sincronizar, conservar un respaldo autorizado o confirmar su descarte antes de la limpieza.
- **Token personal de Vercel.** Hoy la conexión se guarda cifrada en IndexedDB y se utiliza desde el navegador. Con las cuentas de Forma, se propone que el usuario introduzca o reemplace el token en el mismo formulario. La API autenticada lo recibe por HTTPS, verifica la identidad y el ámbito en Vercel y lo cifra por conexión con una clave del servidor gestionada por separado. Los ajustes muestran la cuenta conectada y el estado de la conexión. Ese registro se asocia al usuario interno de Forma y queda excluido de la sincronización de documentos, de los respaldos portátiles y del código del sitio publicado. [Almacenamiento actual](../src/publishingStore.ts)
- **Autorización del botón Publicar.** La API valida la sesión, el permiso sobre el sitio y el entorno solicitado. Resuelve el destino guardado y comprueba que la conexión del usuario tenga acceso a ese proyecto de Vercel. Encola la revisión elegida con el ID del actor, el de su conexión y el del vínculo. El Worker privado vuelve a verificar esos permisos antes del despliegue y envía los archivos aprobados. La respuesta del navegador muestra el estado y la URL confirmada. La auditoría registra los identificadores, la acción y el resultado, y omite tokens y cabeceras de autorización.
- **Prueba del token entre dispositivos.** Una vez conectada la cuenta al servidor, el mismo usuario debe poder publicar desde otro navegador con su sesión de Forma. Con un token ficticio, comprobar que el valor solo viaja desde el formulario de alta o reemplazo a la API y desde el servidor a Vercel. Revisar respuestas, registros, archivos exportados y almacenamiento del navegador. Comprobar también que otro usuario no pueda leer la credencial ni utilizarla para publicar. [Flujo de publicación actual](../src/publishing.ts)
- **Rotación y desconexión.** Cada usuario puede reemplazar o eliminar su conexión. Si el token caduca o pierde acceso, el trabajo se detiene y Forma indica qué conexión revisar. Los trabajos aún pendientes se invalidan al desconectar la cuenta. Un cambio de cuenta o de ámbito requiere validar de nuevo el destino antes de publicar.
- **Código y archivos de usuarios.** El código personalizado se previsualiza en un origen aislado, sin sesión del editor. El proceso de construcción no ejecuta scripts de los proyectos ni expone credenciales a esos scripts. Para imágenes y archivos remotos se validan tipo real, tamaño, origen y redirecciones. Las subidas usan referencias por proyecto y vencimiento corto. El contenido CMS se escapa o sanea según su uso como texto, URL o HTML enriquecido.
- **Privacidad del Preview.** Antes de enviar borradores se comprueba la protección de despliegues de Vercel, incluidos la URL directa y los archivos. Si el destino deja entrar a personas ajenas al proyecto, el equipo revisa los borradores en la vista previa privada de Forma. La retirada de contenido público contempla cachés, URLs históricas y retención de despliegues. [Protección de despliegues en Vercel](https://vercel.com/docs/deployment-protection)
- **Recuperación y auditoría.** Se registran actor, proyecto, recurso, revisión, destino y resultado, evitando contenido y secretos en los logs. Se mantienen copias cifradas de datos y archivos, y se ensaya una restauración a un entorno separado. Se definen plazos de retención para operaciones, invitaciones, borradores personales, archivos huérfanos y versiones. Un archivo referenciado por una publicación recuperable debe conservarse.

## 7. Rendimiento y criterios medibles

Objetivos iniciales para el piloto, pendientes de medir con proyectos de referencia de 50 páginas, 5.000 entradas CMS y tres colaboradores activos.

| Indicador | Objetivo de aceptación |
| --- | --- |
| Edición de texto o estilo en un proyecto abierto | Respuesta visual p95 inferior a 100 ms, incluso con la red desconectada |
| Sincronización de una edición pequeña con red estable | Confirmación del servidor p95 inferior a 3 s desde la última edición |
| Reapertura del editor con caché local | Página editable en menos de 2 s en p95 en el dispositivo de prueba |
| Tráfico ordinario de edición | Un cambio de texto transfiere solo su operación y metadatos. Abrir una página evita descargar la colección completa |
| Recuperación ante pérdida del servicio | Probar como metas una pérdida máxima de 15 min de datos confirmados y recuperación en 4 h, verificadas mediante restauración |

Las listas de CMS y comentarios se paginan. Se cargan primero la página activa, sus estilos y las dependencias visibles. Las instantáneas periódicas reducen el coste de reconstrucción y permiten compactar el historial. La cola de publicación corre fuera del proceso de edición. Se miden antigüedad de cambios pendientes, latencias, conflictos, errores de autorización, tiempo de construcción y fallos de activación por entorno.

## 8. Orden de entrega

| Etapa | Entrega | Prueba para avanzar |
| --- | --- | --- |
| 1. Identidad y aislamiento | Página `/login`, Google, GitHub, correo y contraseña, verificación, recuperación, API en Cloudflare, espacio predeterminado y proyectos con IDs globales | Probar los tres métodos en dos navegadores sin sesión de ChatGPT. Un retorno repetido crea un solo espacio. Otro usuario y una petición anónima reciben acceso denegado al proyecto |
| 2. Importación de respaldos | Selección de un archivo de Forma y del espacio de destino | Importar dos veces el mismo respaldo en un espacio crea una sola copia. Coinciden páginas, CMS, estilos, archivos y anclas de comentarios |
| 3. Sincronización y continuidad | Cola durable, revisiones, conflictos, borradores de formulario y última ubicación | Editar sin red, cerrar, reabrir, reconectar y continuar en otro navegador conserva los cambios confirmados. Dos pestañas y dos dispositivos no duplican operaciones |
| 4. Colaboración | Invitaciones, roles, autoría y revocación en todos los accesos | Probar con cuentas de prueba los seis roles, un enlace vencido o reutilizado, un cambio de rol con la pestaña abierta y un envío pendiente tras la revocación |
| 5. Publicaciones reproducibles | Conexión personal de Vercel, un proyecto vinculado por sitio, manifiestos y construcción en servidor | Conectar dos cuentas y publicar en sus respectivos proyectos. Probar falta de vínculo, token revocado, separación de dominios, Preview, Producción, publicación selectiva y restauración |
| 6. Activación progresiva | Piloto por espacio, métricas, copias y procedimiento de recuperación | Verificar tiempos, restaurar un proyecto completo y comprobar desde una sesión anónima qué HTML, JSON y archivos se pueden obtener |

La migración directa del almacenamiento del editor anterior se retiró. El flujo vigente usa **Nuevo sitio → Importar respaldo de Forma** para crear un sitio en el espacio activo a partir de un archivo `.forma.json`.

**Transición de Vercel.** Al incorporar cuentas de Forma, el titular vuelve a introducir su token y confirma en su cuenta de Vercel el proyecto y dominio ya vinculados. El servidor conserva la asociación verificada. Después de verificar el nuevo flujo se ofrece retirar el secreto local y, si se sustituye por un token dedicado nuevo, revocar el anterior en Vercel. Para sitios ya públicos se registra el despliegue verificado como punto de partida. Si falta su manifiesto, se ofrece una primera publicación completa revisada antes de habilitar publicaciones parciales. La migración conserva los borradores y requiere una orden explícita de publicación.

**Aceptación de la pantalla de acceso.** Probar el formulario a 320 px, en escritorio, con zoom al 200 %, solo con teclado y con lector de pantalla. Debe poder enviarse aunque la ilustración falle y el navegador móvil debe omitir su descarga. Probar cancelación del proveedor, GitHub con correo privado, credenciales inválidas, enlace de recuperación vencido o reutilizado y cierre de sesión. Verificar que una coincidencia de correo exige vinculación explícita, que una URL de retorno externa lleva al dashboard y que un enlace interno recupera el proyecto autorizado. En la etapa de colaboración, comprobar el retorno a una invitación con el correo correcto y el rechazo de una cuenta distinta.

El primer hito demostrable es entrar en Forma con cualquiera de los tres métodos y volver a encontrar el mismo espacio en otro dispositivo. Los siguientes hitos son recuperar una edición sin conexión tras la sincronización, comprobar los permisos de una invitación y publicar una sola entrada conservando la privacidad de los otros borradores.
