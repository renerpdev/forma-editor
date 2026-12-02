# Probar Forma en local

Con Node 24 y npm, abre una terminal en la raíz de `forma-editor` y ejecuta estos comandos.

```sh
npm ci
npm run dev:local
```

Abre **http://localhost:8787/login**. El comando compila la interfaz, aplica las migraciones pendientes y sirve la interfaz y la API desde un único origen. Wrangler ejecuta el Worker, D1 y R2 en tu máquina. Puedes detenerlo con Ctrl+C y ejecutar el mismo comando para continuar con los usuarios, sitios y archivos anteriores. El navegador distingue `localhost` de `127.0.0.1`. Mantén el mismo origen durante la prueba.

El estado del emulador se guarda en `.wrangler/forma-local/storage`. La clave de sesión generada al arrancar se guarda con permisos privados en `.wrangler/forma-local/keys.json`. El directorio está excluido de Git. Para usar otro puerto, define `FORMA_PORT` en las terminales del servidor y de las pruebas.

## Smoke automatizado

Con el servidor abierto, ejecuta el smoke en otra terminal desde la raíz del repositorio. El Worker debe estar en modo local y `VERCEL_TOKEN` debe estar vacío en el backend de prueba. En una instalación nueva, `npm run dev:local` genera las claves y habilita el buzón automáticamente.

```sh
npm run smoke:local
```

El smoke usa dos cuentas de prueba nuevas y abre una segunda sesión del titular. Comprueba verificación por correo, recuperación de contraseña, revocación de sesiones, acceso al espacio, sincronización con control de revisión, reintentos, aislamiento entre sitios, archivos de R2, invitaciones de un solo uso y cambios de rol. Utiliza direcciones de prueba del dominio reservado `example.test`.

`npm run test:workspaces` prueba la migración y las invitaciones en una base temporal. `npm run test:hosting` comprueba el alta, la publicación y la baja con una API de Vercel simulada. Para recorrer la interfaz con dos cuentas en Chromium, ejecuta `npm run smoke:workspaces` con el servidor de pruebas abierto y `VERCEL_TOKEN` sin configurar. Puedes seleccionar un Chrome existente con `FORMA_CHROME_PATH`.

`npm run smoke:workspace-directory` prueba la tabla **Espacios**, el selector con búsqueda, el menú de cuenta, el modal de creación y **Mi equipo** con cinco cuentas. Comprueba los grupos y descripciones de los seis roles, el permiso de publicación de solo lectura, los cambios de rol y la revocación de acceso con la sesión abierta.

`npm run smoke:roles` recorre el diseño, el CMS, la revisión y los ajustes del sitio con los seis roles en una instancia local de prueba. Comprueba la creación de páginas con componentes, la edición de registros y la persistencia de los comentarios al recargar.

`npm run smoke:page-settings` prueba los dos paneles desde ambos engranajes, la persistencia por página y los permisos de edición. Crea sus propios sitios de prueba y comprueba el código del head y body, la indexación y los metadatos en vista previa y en el ZIP.

`npm run test:breakpoints` comprueba la herencia en el editor de GrapesJS y en el CSS exportado. `npm run smoke:canvas` edita estilos de clase y elemento en sitios de prueba, compara el ZIP a distintos anchos y recorre los ajustes del lienzo y la selección de marcos en la vista expandida.

`npm run smoke:account` comprueba el perfil, la carga de un avatar, la baja con transferencia o eliminación por espacio y su cancelación desde otra pestaña. También verifica que el mensaje de error de arranque quede centrado y que **Reintentar** recupere la pantalla. `npm run test:account` verifica el vencimiento de las 48 horas y la revocación de sesiones en D1 y R2 temporales. El servidor de desarrollo procesa las bajas vencidas cada dos minutos.

`npm run test:sites` verifica las carpetas, el archivo, las transferencias y las copias de sitios con medios independientes. `npm run smoke:sites` recorre esas acciones desde el dashboard en Chromium sobre la instancia local de pruebas.

Para comprobar los archivos que se enviarían a Vercel, ejecuta el smoke de exportación. Arranca su propio Worker temporal con un proyecto de prueba, una imagen en R2 y dos entradas CMS. Chrome compila el HTML de Preview y Producción. La prueba comprueba que el borrador conserva su privacidad, que publicar una entrada conserva el diseño anterior y que la imagen resuelve tanto desde la CDN de producción como desde el ZIP local. En la primera ejecución Wrangler puede descargar Chrome y en Linux requiere sus bibliotecas de sistema.

```sh
npm run smoke:render
```

## Recorrido en el navegador

1. **Crear una cuenta.** En una ventana normal abre `/login`, elige **Crear cuenta** e introduce un correo de prueba y una contraseña de al menos 12 caracteres. Abre el buzón local en otra pestaña, por ejemplo `http://localhost:8787/api/local/mail?email=ana%40example.test`. Abre la URL del mensaje de verificación. Para probar recuperación, solicita el cambio desde **¿Olvidaste tu contraseña?** y vuelve a consultar el mismo buzón.
2. **Continuar en otro navegador.** Crea un sitio, añade una página, una imagen y un comentario. Espera el estado de sincronización. En una ventana privada inicia sesión con la misma cuenta y comprueba el contenido, el comentario y la imagen.
3. **Editar sin red.** Con el editor abierto, activa *Offline* en las herramientas de desarrollo de la primera ventana. Edita un texto y espera el guardado en el dispositivo. Vuelve a habilitar la red y comprueba que el cambio llega al otro navegador. Si editaste también el mismo recurso en el segundo navegador, revisa el conflicto y la versión elegida.
4. **Probar roles.** Registra otro correo en un perfil distinto. Invítalo al proyecto desde el sitio del titular. Abre el enlace del buzón del invitado en su perfil. Comprueba que Diseñador puede editar diseño y CMS y publicar. Prueba los ajustes del sitio con Gestor de sitios, la creación de páginas con Especialista en marketing, la edición de registros con Editor de contenido y los comentarios en modo lectura con Revisor. Retira el acceso y vuelve a consultar el sitio desde el segundo perfil.
5. **Probar espacios de trabajo.** Crea un segundo espacio desde el selector. Crea un sitio, abre **Mi equipo** y usa **Invitar miembro** para invitar a otra cuenta. Al aceptar desde el buzón local, esa cuenta verá los sitios de ese espacio. Crea otro sitio y comprueba el acceso con el mismo rol. Cambia al otro espacio para comprobar que los proyectos están separados.
6. **Comprobar privacidad.** Abre la URL de una imagen de borrador en un perfil anónimo. En el perfil del propietario la imagen se sirve desde R2. Los enlaces públicos de producción se habilitan para los archivos de una publicación confirmada.

Dos perfiles en el mismo equipo ejercitan sesiones independientes. Para repetir el recorrido entre un móvil y un ordenador, usa el despliegue de prueba HTTPS de Cloudflare con correo real. El servidor de desarrollo y su buzón escuchan únicamente en loopback.

## Google, GitHub y Vercel

Para iniciar sesión en los proveedores reales, crea sus clientes de desarrollo y guarda estos nombres de variable en un archivo privado `.dev.vars.local` en la raíz del repositorio. Reinicia el comando local después de cambiarlos.

| Proveedor | Variables para desarrollo | URI de retorno para el puerto predeterminado |
| --- | --- | --- |
| Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `http://localhost:8787/api/auth/callback/google` |
| GitHub | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | `http://localhost:8787/api/auth/callback/github` |

El acceso por correo utiliza el buzón de loopback. Los proveedores OAuth se conectan por Internet. La ubicación regional, el rendimiento de la CDN, los límites del plan y la entrega de correo de producción se verifican en Cloudflare.

Para probar el ciclo de publicación con Vercel, configura `VERCEL_TOKEN` en el entorno del backend o en el archivo privado `.dev.vars.local` y reinicia el servidor. Usa un equipo de pruebas y establece `VERCEL_TEAM_ID` si corresponde. El token necesita acceso a ese equipo, a sus proyectos y a los despliegues. Al crear el proyecto, Forma añade una variable de desarrollo que identifica el sitio. El token debe poder leer los nombres de las variables del proyecto para reconocerlo si se pierde la respuesta del alta. Con credenciales reales, crear o eliminar un sitio local modifica los proyectos de ese equipo.

En **Ajustes del sitio → Publicación**, comprueba que Producción tiene el dominio del proyecto y Staging tiene seleccionada la URL automática. Publica primero en **Producción** y después en **Staging**. Abre el enlace de Staging y comprueba que el dominio de Producción conserva su versión. También puedes elegir dominios verificados para cada entorno y marcar ambos destinos para probar una publicación conjunta.

Para probar el CMS con datos desechables, ejecuta `npm run smoke:cms`. El comando crea un Worker local con una colección de 53 registros y cuentas de prueba. Verifica selección, filtros, importación y exportación CSV, permisos y descarte de cambios en Chrome. Las solicitudes al proveedor de publicación se simulan. Para probar la cola manualmente, marca un registro en Staging, cambia su contenido guardado y publica el diseño sólo en Staging. En el CMS puedes comprobar la fecha de publicación de ese registro para cada dominio.

En **Ajustes del sitio → Respaldos**, crea una copia, abre su vista previa con otra cuenta con acceso al sitio y verifica que una sesión anónima pide iniciar sesión. Modifica el borrador y restaura la copia. Comprueba el contenido en el editor y la copia creada antes de restaurar. Elimina el sitio de prueba desde el dashboard para comprobar la baja del proyecto. Puedes disparar el cron local con `curl http://localhost:8787/cdn-cgi/local/scheduled`. En el Worker desplegado se ejecuta automáticamente.

La migración asigna un proyecto gestionado a los sitios existentes. Los proyectos que los usuarios vincularon antes en sus cuentas personales conservan sus despliegues. Revisar o retirar esos destinos anteriores corresponde a sus titulares.

## Desplegar Forma en Cloudflare

### Staging de la aplicación

`npm run deploy:staging` administra el Worker `forma-editor-staging`, la base D1 `forma-cuentas-staging` y el bucket R2 `forma-recursos-staging`. Usa los bindings `ASSETS`, `DB`, `FILES` y `BROWSER`. El destino Staging que el editor ofrece al publicar un sitio pertenece a Vercel y se configura dentro de ese sitio.

Autentica Wrangler en la cuenta elegida. La primera vez en un equipo, indica el origen HTTPS usando el subdominio real de esa cuenta. Los siguientes despliegues desde el mismo checkout reutilizan el origen de `.wrangler/forma-staging/wrangler.json`.

```sh
FORMA_STAGING_ORIGIN=https://forma-editor-staging.TU-SUBDOMINIO.workers.dev npm run deploy:staging
npm run smoke:staging -- --public
```

El despliegue compila el frontend, comprueba el paquete con Wrangler, aplica las migraciones remotas y conserva los valores del dashboard. Staging sirve el frontend y la API en el mismo origen, con `LOCAL_MAIL=0` y `X-Robots-Tag: noindex, nofollow` en los recursos estáticos.

En el primer alta genera `BETTER_AUTH_SECRET` y `SITE_INTEGRATIONS_KEY` si faltan. Se suben como secretos de Cloudflare. El respaldo inicial queda con permisos privados en `.wrangler/forma-staging/bootstrap-<cuenta>.secrets.json`, excluido de Git. Consérvalo en el gestor de secretos del equipo. Si ya existe un secreto remoto se conserva su valor. Para entregar secretos explícitamente a esta instalación puedes pasar un JSON privado mediante `FORMA_STAGING_SECRETS_FILE`.

| Función | Configuración en el Worker de staging |
| --- | --- |
| Publicar sitios | Agrega `VERCEL_TOKEN` como **Secret**. `VERCEL_TEAM_ID` es una variable de texto opcional. |
| IA de texto e imagen | Agrega `FORMA_AI_API_KEY` como **Secret**. La imagen reutiliza esa clave para OpenAI, o admite una `FORMA_AI_IMAGE_API_KEY` propia. Los modelos y el esfuerzo iniciales son `openai:gpt-6.2-sol`, `openai:gpt-image-2.6-sunburst` y `medium`. |
| Correo de cuentas e invitaciones | Configura `RESEND_API_KEY` como **Secret** y `MAIL_FROM` con un remitente verificado en Resend. |
| Ingreso social | Si corresponde, registra el callback del origen de staging en Google o GitHub y configura el ID de cliente y su secreto en ese Worker. |

Si Cloudflare requiere activar R2 (error `10042`), `npm run deploy:staging -- --bootstrap` permite arrancar la aplicación y D1 mientras se habilita la cuenta. En esa modalidad las operaciones de almacenamiento devuelven un error y los cron están suspendidos. El comando comprueba las versiones activas antes de usar ese modo. Tras [activar R2](https://developers.cloudflare.com/r2/get-started/), ejecuta `npm run deploy:staging` para crear el bucket, conectar `FILES` y habilitar el mantenimiento.

Para el smoke autenticado usa una cuenta verificada exclusiva de staging. El comando `npm run smoke:staging` abre y cierra una sesión real y comprueba su espacio personal. Lee `.wrangler/forma-staging/smoke-credentials.json` o el archivo privado indicado en `FORMA_STAGING_SMOKE_FILE`. Debe contener `origin`, `email` y `password`. Si incluye `siteId`, `cmsKey` o `assetSha`, también comprueba el diseño, el registro CMS o los bytes del archivo del sitio de prueba. Con `--public` comprueba solo la interfaz y las rutas anónimas. Los smokes del emulador continúan usando su propio buzón local.

Con R2 activo, `npm run smoke:staging -- --files` sube una imagen de ejemplo al `siteId` de QA, verifica sus bytes, guarda un respaldo manual y abre su preview. La misma revisión reutiliza el respaldo de la prueba anterior. Para cargar las credenciales que habilitan Vercel y OpenAI puedes usar **Settings → Variables and Secrets** en el Worker de staging o los prompts de Wrangler.

```sh
npx wrangler secret put VERCEL_TOKEN --name forma-editor-staging
npx wrangler secret put FORMA_AI_API_KEY --name forma-editor-staging
```

### Despliegue de producción

Elige el origen HTTPS definitivo de Forma y registra en Google y GitHub las rutas de retorno anteriores con ese origen. Puedes usar el subdominio `workers.dev` de tu cuenta o un dominio previamente vinculado al Worker. Habilita R2 y Browser Rendering en la cuenta y verifica el remitente transaccional en Resend.

1. Autentica Wrangler con `npx wrangler login`, o configura en CI `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID` con permisos de despliegue de Workers, D1 y R2 para esa cuenta.
2. Define `FORMA_APP_ORIGIN` con el origen HTTPS. Si tienes más de una cuenta accesible, selecciona la cuenta con `CLOUDFLARE_ACCOUNT_ID`. El Worker, D1 y R2 toman sus nombres de `wrangler.jsonc`. Puedes elegir recursos separados para un smoke remoto con `FORMA_WORKER_NAME`, `FORMA_D1_NAME` y `FORMA_R2_NAME`.
3. Carga las credenciales usando una de las opciones de la tabla. Guarda los valores en el gestor de secretos del despliegue. Conserva la clave de sesión entre versiones.
4. Ejecuta `npm run deploy:cloudflare`. El comando construye la app, consulta los recursos existentes, crea los que falten, aplica las migraciones de D1 y despliega el Worker. Un fallo de autenticación o consulta detiene el despliegue. Entra en `/login` y repite el recorrido en dos navegadores, esta vez abriendo los mensajes recibidos por correo.

| Configuración | Valor |
| --- | --- |
| Secretos ya configurados en el Worker | El despliegue conserva los valores existentes. |
| Primer despliegue o credenciales pendientes | Define `FORMA_SECRETS_FILE` con la ruta a un JSON privado **fuera del repositorio**. Se envían como secretos de Worker únicamente las claves que faltan. |
| Sesiones | `BETTER_AUTH_SECRET` con al menos 32 caracteres aleatorios. |
| Publicación | `VERCEL_TOKEN` como secreto del Worker. `VERCEL_TEAM_ID` es opcional. El script también acepta ambos desde el entorno de despliegue para dar de alta los valores que falten. |
| OAuth | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`. |
| Correo | `RESEND_API_KEY` y `MAIL_FROM` con un remitente verificado. |
| Credenciales de integraciones de los sitios | Configura `SITE_INTEGRATIONS_KEY` como secreto del Worker, con 32 bytes aleatorios en base64. Puedes suministrarlo por el archivo privado de secretos o la variable de entorno durante el alta inicial. Conserva una copia en tu gestor de secretos para poder descifrar las credenciales después de actualizar o restaurar Forma. |
| Receptor público de formularios | Se usa el origen HTTPS de Forma. Si el mismo backend recibe los envíos por otro origen público, define `FORMS_PUBLIC_ORIGIN` con esa URL de origen. Los dominios de los visitantes se comprueban contra los destinos publicados de cada sitio. |

En desarrollo, `npm run dev:local` crea una clave privada persistente en `.wrangler/forma-local/integrations.key` o utiliza la indicada en `.dev.vars.local`. Para recibir formularios de un sitio publicado mientras Forma corre en localhost, el receptor necesita un origen HTTPS público que llegue a ese mismo Worker y D1. La clave Resend configurada en la app del sitio se usa para las notificaciones del formulario. La credencial de correo del operador sigue atendiendo las cuentas e invitaciones de Forma.

Ejecuta `npm run smoke:integrations` para probar el catálogo, la configuración de notificaciones y el ZIP con datos desechables. Con `npm run smoke:forms`, un visitante envía una respuesta desde una página exportada, reintenta después de perder la confirmación y el administrador comprueba el único registro en Envíos. Ambos comandos usan su propio Worker local y almacenamiento temporal. `npm run test:integrations` cubre el cifrado, los permisos, el historial, la recepción y los reintentos de correo. `npm run smoke:render` ejecuta además las etiquetas, los mapas, el consentimiento y los dos widgets CAPTCHA en Chromium con respuestas simuladas de los proveedores. Puedes indicar la ruta a Chrome con `FORMA_CHROME_PATH`.

El receptor admite 64 KiB de JSON por envío, 50 campos y 4096 caracteres por valor. Aplica límites de 12 intentos por minuto por visitante y sitio y 120 por minuto por sitio. Las notificaciones transitorias se reintentan con el mismo identificador de Resend, hasta ocho intentos dentro de las primeras 23 horas.

Para probar Fuentes, `npm run test:fonts` comprueba el catálogo, la validación de archivos, los permisos, los respaldos y las copias de sitio. `npm run smoke:fonts` abre el panel y el editor en Chromium con D1 y R2 temporales e importa un respaldo con su tipografía en otro sitio. El catálogo del smoke utiliza datos controlados. Con `FORMA_SMOKE_GOOGLE_FONTS=1 npm run smoke:fonts` se prueban también el catálogo y la descarga de ABeeZee desde el proveedor real.

La API pide a Cloudflare que ejecute el Worker cerca de São Paulo con `aws:sa-east-1`. La creación de D1 y R2 usa la sugerencia `enam`. Cloudflare elige la ubicación física según las opciones disponibles. Los recursos existentes conservan su ubicación. Los archivos publicados se sirven desde la CDN y los borradores exigen sesión y membresía del sitio. [Ubicación de Workers](https://developers.cloudflare.com/workers/configuration/placement/) · [Ubicación de D1](https://developers.cloudflare.com/d1/configuration/data-location/) · [Ubicación de R2](https://developers.cloudflare.com/r2/reference/data-location/)

## Smoke del editor en dos navegadores

Con el servidor local abierto, instala el navegador de prueba una vez y ejecuta el recorrido.

```sh
npx playwright-core install chromium
npm run smoke:editor
```

Puedes apuntar a una instalación existente con `FORMA_CHROME_PATH`. La prueba registra una cuenta, verifica el correo en el buzón de desarrollo, abre dos perfiles de Chromium, edita el diseño, desconecta la red, recarga el editor y comprueba que D1 recibe la edición al reconectar. Incluye el acceso móvil a 320 px.

Para probar la importación de un respaldo, abre **Sitios → Nuevo sitio → Importar respaldo de Forma** y elige un archivo `.forma.json`. Comprueba que el sitio se abre en el editor y aparece en el espacio seleccionado.


## Prueba de carga local

Con la instancia de smoke en ejecución, `npm run smoke:load` crea un sitio sintético de 50 páginas y 5.000 entradas e invita a dos colaboradores. Mide cuándo llega el diseño, cuándo termina de descargarse el CMS y el p95 de 24 escrituras concurrentes confirmadas en D1. Los datos de esa prueba quedan en el emulador local.
