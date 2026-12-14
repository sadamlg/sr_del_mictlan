# Despliegue en Railway: local, staging y producción

Esta guía describe cómo configurar servicios de aplicación y base, conectar dependencias y desplegarlos en orden. Staging se retiró después de la fase 09; las secciones y plantillas que lo mencionan son referencia para reconstruir un entorno de prueba, no una instrucción para volver a crearlo ni el estado actual de Production. Usa los nombres de variables y referencias como plantillas, sin copiar valores entre entornos. El servicio Cron `database-backup` ya existe en Production; confirma una restauración aislada con [POSTGRES-BACKUPS.md](POSTGRES-BACKUPS.md) antes de considerar aceptada la recuperación.

Crear servicios, conectar el repositorio, configurar variables, añadir dominios o desplegar son cambios externos y requieren autorización explícita antes de aplicarse. Revisa el comportamiento de autodespliegue al conectar la rama: un push posterior puede iniciar un despliegue sin otra acción manual. En Railway inspecciona y aprueba la vista de cambios staged sólo después de la autorización correspondiente.

Antes de configurar staging, completa el [entorno local](../docker/COMPOSE.md) y prueba [Stripe en local](STRIPE.md). Usa la guía de [Cloudflare R2](R2.md) para crear un bucket dedicado de staging, separado del bucket local y de producción. Compose usa Mailpit por defecto; la guía de [Resend](RESEND.md) también describe el transporte local opcional. Staging confirma la integración, los remitentes y la entrega en el entorno remoto. No necesitas cambiar los *nameservers* para usar dominios públicos de Railway en staging.

## Perfiles de entorno

| Perfil | Recursos | Regla |
|---|---|---|
| Local | Compose: frontend, API, PostgreSQL, Worker; Mailpit predeterminado y Resend opcional | Aislado de datos remotos; Resend envía fuera de Compose sólo si se activa expresamente |
| Staging | Entorno retirado después de la fase 09 | Sus plantillas se conservan como referencia; no crear servicios ni reutilizar credenciales de Staging |
| Production | PostgreSQL, Backend, Worker, Frontend y `database-backup` | Recursos y secretos independientes; Checkout permanece deshabilitado |

Los bloques Raw Editor de esta guía usan placeholders ficticios; algunos describen Staging y no son un volcado de valores actuales. Consulta el [runbook de Producción](../../operations/PRODUCTION-RUNBOOK.md) para el estado confirmado y la lista de variables presentes, sin valores. El dominio público de Production no debe apuntar a Staging. Confirma proveedor y zona DNS autoritativa antes de conectar un hostname; consulta [NEUBOX.md](NEUBOX.md).

## Por qué existen Dockerfiles de producción

Los Dockerfiles normales y Compose ejecutan servidores de desarrollo con observación de cambios. `frontend/Dockerfile.production` construye Next.js con `npm run build` y arranca `next start`; `Dockerfile.production.dockerignore` excluye los medios del sitio porque se sirven desde R2, pero conserva `public/images/brand/senor-del-mictlan-email.jpg` para que los clientes de correo carguen el logotipo desde el dominio público del Frontend. El `.dockerignore` normal conserva los originales para el servidor local. `backend/Dockerfile.production` instala Prisma CLI, genera Prisma Client y arranca la API. El worker comparte la imagen del backend, pero usa `node src/worker.js` como comando de inicio. Los Dockerfiles fijan la versión de Node.js y ejecutan como usuario `node`; consulta esos archivos para conocer la versión del commit que se va a desplegar. Railway debe usar `Dockerfile.production` mediante `RAILWAY_DOCKERFILE_PATH`; los argumentos Docker `MEDIA_BASE_URL` y `NEXT_PUBLIC_TURNSTILE_SITE_KEY` se requieren al construir el frontend. El Frontend incorpora `MEDIA_BASE_URL` en las URL públicas generadas para los medios y `NEXT_PUBLIC_TURNSTILE_SITE_KEY` en el bundle; reconstruye el frontend si cambia cualquiera. El navegador descarga los medios directamente del origen R2 y el optimizador de `next/image` no se usa para las imágenes públicas. [Dockerfiles de Railway](https://docs.railway.com/builds/dockerfiles), [variables de entorno de Next.js](https://nextjs.org/docs/app/guides/environment-variables).

## Servicios

Railway puede importar servicios compatibles desde un archivo Compose, pero no todas las opciones de Compose tienen equivalente en la plataforma. Para este proyecto configura y revisa estos servicios en el lienzo de Railway; no copies los puertos publicados ni los bind mounts de desarrollo.

| Servicio Railway | Código / recurso | Exposición | Dockerfile |
|---|---|---|---|
| `postgres` | PostgreSQL de Railway con volumen | Sólo red privada | Plantilla PostgreSQL; respaldos se configuran por separado |
| `Backend` | `backend/` | Dominio público HTTPS para recibir webhooks de Stripe; las llamadas de `Frontend` usan la red privada | `backend/Dockerfile.production` |
| `worker` | `backend/` | Sólo red privada | `backend/Dockerfile.production` |
| `database-backup` | Servicio Cron persistente en Railway; cada ejecución realiza un `pg_dump` cifrado y termina | Sólo red privada; sin dominio | `backend/Dockerfile.backup.production` |
| `Frontend` | `frontend/` | Dominio público | `frontend/Dockerfile.production` |

No despliegues Mailpit en Railway: es sólo para desarrollo local.

`Backend` tiene un dominio público porque Stripe debe poder enviar eventos a una URL HTTPS pública. El dominio privado del servicio sólo resuelve dentro del mismo entorno Railway; úsalo para llamadas internas de `Frontend`, no para Stripe. En cada entorno, `Frontend` usa `INTERNAL_API_URL=http://${{Backend.RAILWAY_PRIVATE_DOMAIN}}:${{Backend.PORT}}` y su proxy `/api/backend/*`; no necesita llamar al dominio público de la API. El webhook de Stripe usa `https://<dominio-publico-backend>/api/webhooks/stripe`. [Red privada de Railway](https://docs.railway.com/networking/private-networking/how-it-works) · [URL pública requerida por Stripe](https://docs.stripe.com/webhooks#setup-your-endpoint).

El dominio público hace alcanzables las rutas HTTP de Backend, no sólo el webhook. La API comprueba `Origin` en solicitudes de navegador, pero esa comprobación no autentica clientes que llamen directamente. Mantén las rutas protegidas por sesión/autorización y límites correspondientes; el webhook valida `Stripe-Signature` con `STRIPE_WEBHOOK_SECRET`. La base de datos permanece privada.

### Configuración de referencia para Staging o un entorno nuevo

Usa nombres de servicio estables para que las referencias de Railway sean legibles (`postgres`, `Backend`, `worker`, `Frontend`) o ajusta cada referencia a los nombres elegidos. Mantén PostgreSQL, Backend y Worker en la misma región para reducir latencia y tráfico entre regiones. Elige región y número de réplicas con base en latencia medida, disponibilidad y costo; cambiar la región de una base con volumen requiere plan de migración y respaldo. La cercanía geográfica no garantiza la menor latencia desde todas las redes.

El Frontend y el Backend reciben hostnames generados por Railway. Usa las referencias dinámicas del servicio para `FRONTEND_ORIGIN`; no copies un hostname resuelto de un entorno a otro.

Las siguientes secciones dan el orden de configuración, las plantillas por servicio y cómo corregir fallos frecuentes.

### Variables de conexión de PostgreSQL

Railway genera las variables de conexión y contraseñas al crear el servicio. Usa referencias entre servicios y mantén PostgreSQL privado. No copies DSN, contraseñas ni valores resueltos entre entornos o al repositorio.

| Variable | Valor |
|---|---|
| `PGDATA` | Ruta de datos configurada por la imagen y el volumen persistente |
| `PGDATABASE` y `POSTGRES_DB` | Nombre de la base creada para el entorno |
| `PGHOST` y `RAILWAY_PRIVATE_DOMAIN` | Host privado generado para el servicio |
| `PGPORT` | Puerto privado de PostgreSQL |
| `PGUSER` y `POSTGRES_USER` | Usuario generado/configurado para la base |
| `POSTGRES_PASSWORD` | Contraseña secreta generada para el entorno |

`DATABASE_URL`, `PGPASSWORD` y `POSTGRES_PASSWORD` contienen credenciales generadas; la aplicación construye su DSN con referencias de Railway y no necesita que copies ni reveles esos valores.

## 1. Preparar Staging y seguir el orden de arranque

Para los ejemplos, esta guía usa los nombres de servicio `postgres`, `Backend`, `worker` y `Frontend`. Las referencias `${{servicio.VARIABLE}}` deben usar el nombre exacto, incluida la capitalización. Por eso las plantillas usan `${{Backend.RAILWAY_PRIVATE_DOMAIN}}`, `${{Frontend.RAILWAY_PUBLIC_DOMAIN}}` y `${{postgres.DATABASE_URL}}`. Puedes elegir otros nombres, pero adapta todas las referencias en cada entorno. Selecciona el entorno correspondiente antes de cada operación y mantén recursos y secretos separados.

### 1.1 Preparar código y servicios sin iniciar la aplicación

1. Comprueba que la rama elegida en GitHub contiene los Dockerfiles de producción, migraciones y cambios que se van a desplegar. Railway no recibe los cambios locales sin publicar. Anota el commit objetivo y comprueba CI y build antes de continuar.
2. Crea el proyecto y el entorno Staging. Añade PostgreSQL desde la plantilla, renombra el servicio a `postgres` y conserva su volumen y variables generadas. **Antes de desplegarlo**, selecciona la región más adecuada para usuarios y servicios, y comienza con una réplica. Verifica región y escala antes de continuar. No pegues credenciales locales ni reemplaces las contraseñas que genera Railway.
3. Crea los servicios vacíos `Backend`, `worker` y `Frontend`. Colócalos inicialmente en la misma región que PostgreSQL y comienza con una réplica por servicio. Configura repositorio, rama, Root Directory y Dockerfile según las secciones 2–4 antes de desplegar. Si conectar el repositorio dispara un intento automático incompleto, no lo uses como evidencia de fallo de la aplicación: completa configuración y vuelve a desplegar. Revisa los cambios pendientes antes de aplicarlos. Compara la latencia real y el costo de región/escala con [Regions](https://docs.railway.com/deployments/regions) y [Optimize Performance](https://docs.railway.com/deployments/optimize-performance).
4. En Networking genera un dominio público para API y frontend, con **Target Port 3000**. Las plantillas fijan `PORT=3000` en ambos. Si el panel todavía no ofrece generar un dominio, completa el arranque inicial descrito abajo antes de configurar las referencias que dependen de él.
5. Anota los dos dominios. Antes de desplegar API, comprueba que el hostname de frontend ya existe y que `FRONTEND_ORIGIN` se resuelve como una URL completa (`https://<hostname>`), no como `https://`. El servicio, su dominio y la referencia deben pertenecer al mismo entorno Staging.

**Si el panel exige un primer despliegue para asignar dominios:** inicia API con el origen temporal sintácticamente válido `https://bootstrap.invalid`, `CHECKOUT_ENABLED=false` y sin permitir usuarios. El hostname reservado `.invalid` sólo sirve para que la API arranque; no es un dominio operativo ni permite completar login o Turnstile. Tras generar el dominio de `Frontend`, sustituye el origen temporal por `https://${{Frontend.RAILWAY_PUBLIC_DOMAIN}}`, verifica que la referencia tenga hostname y despliega de nuevo API. Configura Frontend con su URL privada y las variables públicas de medios y Turnstile. Ese primer Frontend permite obtener su dominio, pero todavía no acredita login, correo ni catálogo. Autoriza ese hostname en Turnstile y configura Worker. Vuelve al orden 1.4 para las comprobaciones y reconstruye Frontend después de cargar el catálogo. No conserves el origen temporal ni uses esta fase de arranque para probar compras.

La red privada sólo conecta servicios del mismo proyecto y entorno. Esta aplicación escucha en IPv4 (`0.0.0.0`): usa un entorno nuevo con red privada IPv4/IPv6. Si reutilizas uno antiguo sólo IPv6, verifica su compatibilidad antes de desplegar; un dominio privado por sí solo no demuestra conectividad. [Red privada de Railway](https://docs.railway.com/networking/private-networking/how-it-works).

### 1.2 Preparar proveedores antes de pegar variables

| Preparación | Acción y resultado que debes tener |
|---|---|
| R2 | Crea un bucket exclusivo de Staging y carga manualmente los originales y variantes WebP generadas para el [inventario R2](R2.md#inventario-de-medios), con las carpetas y claves exactas. Conecta un dominio personalizado al bucket para servir imágenes mediante el CDN; usa `r2.dev` sólo para desarrollo local. Configura `MEDIA_BASE_URL` y `STRIPE_MEDIA_BASE_URL` con el origen del entorno, sin `/images`, query ni barra final. Abre imágenes concretas del hero y del catálogo. La app sólo lee medios públicos: no necesita tokens R2 ni credenciales S3 en Railway. |
| Resend | Sigue [Resend](RESEND.md) para verificar el dominio/subdominio de envío y sus registros en el DNS autoritativo, conservando MX y registros existentes. Prepara dos remitentes autorizados (`MAIL_FROM` y `RESEND_FROM`) y una clave exclusiva de Staging con permiso de envío, restringida al dominio cuando sea posible. Sólo el Worker recibe esa clave. Verifica cuotas y usa destinatarios de prueba autorizados. |
| Turnstile | Crea el widget de Staging y autoriza el hostname del frontend, sin protocolo ni ruta. Obtén site key y secret key; la primera va en frontend, la segunda sólo en API. Consulta [Turnstile de staging](#turnstile-de-staging). |
| Stripe test | Obtén `sk_test_…` del sandbox. Crea el destino HTTPS en `https://<dominio-api>/api/webhooks/stripe` para los cuatro eventos de la sección 5 y copia su `whsec_…`. Puede registrarse antes de que la API esté activa; comprueba las entregas después. No reutilices el secreto de `stripe listen`. |

### 1.3 Pegar las plantillas del Raw Editor

En **cada servicio → Variables → Raw Editor**, pega su bloque completo. Usa formato `.env`, una línea `CLAVE=VALOR`, y conserva literalmente `${{…}}`, la sintaxis de referencias de Railway. Los valores que incluyen `EJEMPLO_NO_VALIDO` y el dominio R2 `media.example.invalid` son artificiales: ilustran el formato y el tipo de variable, pero no son claves ni un origen utilizable. Sustituye todos los ejemplos por valores generados para el entorno seleccionado; no despliegues mientras quede alguno. Conserva las comillas de los remitentes. No pegues variables de distintos servicios en un bloque compartido.

No despliegues una plantilla parcial. Antes de pulsar **Update Variables**, confirma que no quede ningún valor `EJEMPLO_NO_VALIDO` y que los nombres, el modo y las referencias estén completos. No compartas capturas del Raw Editor con claves o secretos legibles.

Guardar o actualizar variables puede dejar cambios staged. Si aparece **Apply changes / Apply N changes**, abre **Details**, revisa el conjunto y aplícalo antes de desplegar. Si una referencia aparece como `<empty string>`, comprueba el nombre exacto del servicio y de la variable fuente; las comillas no generan una referencia faltante.

Para el primer arranque con dominio de frontend pendiente, no pegues todavía la referencia final de `FRONTEND_ORIGIN`: usa el valor temporal indicado en 1.1 sólo en API. Cuando el dominio exista, guarda y aplica la referencia final antes de probar registro, login o Turnstile.

Las opciones Root Directory, Start Command, Pre-deploy y Healthcheck se configuran en Settings; pegarlas como variables no las configura. `RAILWAY_DOCKERFILE_PATH` y `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` sí son variables de Railway. Consulta [Raw Editor y referencias](https://docs.railway.com/variables) y [variables de plataforma](https://docs.railway.com/variables/reference).

### 1.4 Desplegar por dependencias

Configura primero las tres aplicaciones con las secciones 2–4. Luego ejecuta este orden; no avances si falla la comprobación de una etapa:

| Orden | Acción | Comprobación antes de continuar |
|---|---|---|
| 1 | PostgreSQL activo | Volumen presente y variables generadas `PGUSER`, `POSTGRES_PASSWORD`, `PGDATABASE` y `RAILWAY_PRIVATE_DOMAIN` disponibles en el servicio. |
| 2 | Desplegar API | En logs, Prisma identifica el host privado PostgreSQL y termina las migraciones. Luego la API arranca, `/health` devuelve 200 con `database=connected`, `/api/cart/account` sin sesión devuelve 401 (no 404) y `/api/public-config` muestra `checkoutEnabled: true` en Staging test. Si las migraciones pasan y la API cae con `Invalid URL`, revisa `FRONTEND_ORIGIN`; no repitas ni ejecutes manualmente la migración por ese error. |
| 3 | Cargar catálogo SQL de la sección 5 | `/api/catalog/products` devuelve tres fichas y sus imágenes HTTPS correctas. Hazlo antes de desplegar frontend: el catálogo exitoso se cachea y podría quedar vacío si construyes/abres antes de cargar datos. |
| 4 | Desplegar Worker | Log de conexión a PostgreSQL; sin errores de remitentes o credencial. No configurar healthcheck HTTP en un proceso sin servidor web. |
| 5 | Construir y desplegar frontend | `/` carga por HTTPS, muestra catálogo y medios, y `/api/backend/public-config` devuelve el estado de API a través de la red privada. |
Si se cambia el origen R2 o la site key, reconstruye frontend. Si se cambia un secreto de API/Worker, vuelve a desplegar el servicio correspondiente. Conserva una réplica inicial hasta validar las dependencias y el presupuesto de conexiones.

## 2. Configurar API

En el servicio `Backend` (la API), selecciona el repositorio y configura:

- **Root Directory:** `/backend`; Railway construye desde esta carpeta.
- **Dockerfile Path:** `Dockerfile.production` mediante la variable de servicio `RAILWAY_DOCKERFILE_PATH`.
- **Start Command:** `node src/server.js`
- **Healthcheck Path:** `/health`
- **Pre-deploy Command:** `npm run prisma:migrate:deploy`
- **Dominio público:** sí; Stripe necesita alcanzar el webhook. En el Dockerfile de producción, las peticiones del navegador pasan por el proxy del frontend hacia la API privada.

El pre-deploy ejecuta las migraciones existentes antes de arrancar la API. El Dockerfile instala Prisma CLI para que ese comando esté disponible. No pongas la migración también en `worker`: se ejecuta una vez en `Backend` para evitar que ambos procesos compitan al iniciar.

Esta plantilla muestra la configuración de referencia para Staging, incluidas las referencias a PostgreSQL y Frontend; no es un volcado de valores actuales de una cuenta. `CHECKOUT_ENABLED=true` y `STRIPE_MODE=test` permiten recorridos de compra con credenciales sandbox. En Production, conserva Checkout deshabilitado durante la preparación y usa credenciales separadas. La API refleja el estado en `/api/public-config`; cuando está deshabilitado, la tienda desactiva agregar al carrito y muestra “Próximamente”.

### Plantilla API de Staging — Raw Editor

```env
NODE_ENV=production
PORT=3000
RAILWAY_DOCKERFILE_PATH=Dockerfile.production
RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30
DATABASE_URL=postgresql://${{postgres.PGUSER}}:${{postgres.POSTGRES_PASSWORD}}@${{postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/${{postgres.PGDATABASE}}
FRONTEND_ORIGIN=https://${{Frontend.RAILWAY_PUBLIC_DOMAIN}}
MEDIA_BASE_URL=https://media.example.invalid
STRIPE_MEDIA_BASE_URL=https://media.example.invalid
CHECKOUT_ENABLED=true
STRIPE_MODE=test
STRIPE_SECRET_KEY=sk_test_EJEMPLO_NO_VALIDO
STRIPE_WEBHOOK_SECRET=whsec_EJEMPLO_NO_VALIDO
TURNSTILE_SECRET_KEY=0x4AAAAA_SECRET_EJEMPLO_NO_VALIDO
```

`media.example.invalid` es un dominio artificial que ilustra la estructura de un hostname CDN; no corresponde a un bucket utilizable. Sustitúyelo por el dominio personalizado del bucket del entorno. `MEDIA_BASE_URL` y `STRIPE_MEDIA_BASE_URL` deben coincidir. La API no necesita clave de Resend, site key pública de Turnstile ni credenciales de escritura R2.

### Cómo se construye `DATABASE_URL`

`DATABASE_URL` es el DSN completo que Prisma necesita: esquema `postgresql://`, usuario, contraseña, host privado, puerto y base. Por eso la plantilla arma la URL con las variables generadas por `postgres`; Railway sustituye cada referencia al iniciar el servicio. La alternativa corta `${{postgres.DATABASE_URL}}` copia el DSN que publica la plantilla PostgreSQL, pero sólo funciona si esa variable existe y resuelve correctamente. Mantén la fórmula explícita de la plantilla en Backend y Worker y nunca copies el DSN expandido: contiene credenciales.

### Límites de ejecución

Los límites actuales están definidos en `backend/src/database/prisma-client.js`; no son variables de entorno nuevas:

| Límite por proceso | Valor | Propósito |
|---|---|---|
| Conexiones PostgreSQL | 5 | Acotar el pool de cada API y Worker. |
| Espera para obtener/conectar una conexión | 5 segundos | Evitar esperas indefinidas al adquirir una conexión. |
| Conexión ociosa | 30 segundos | Liberar conexiones sin uso. |
| Sentencia SQL | 15 segundos | PostgreSQL cancela una sentencia que exceda el límite; no limita la duración total de una petición o transacción con varias sentencias. |

Una API y un Worker tienen un presupuesto conjunto de hasta diez conexiones, además de las que usan migraciones y herramientas operativas. Al escalar réplicas, sumar sus pools y contrastar el total con la capacidad real de PostgreSQL de Staging. Estos valores son límites de la implementación, no evidencia de dimensionamiento ni de pruebas de carga.

`backend/src/runtime.js` centraliza el procesamiento serial y la parada. El Worker procesa un correo a la vez y espera dos segundos después de finalizar cada ejecución, incluso si falla. El latido también es serial y espera diez segundos entre ejecuciones terminadas. Los errores de una tarea no acumulan nuevas ejecuciones en paralelo; el manejo de la cola conserva sus leases y reintentos PostgreSQL.

Al recibir SIGTERM/SIGINT:

1. La API deja de aceptar conexiones y espera el cierre del servidor HTTP; después desconecta Prisma.
2. El Worker cancela futuras iteraciones, espera el correo y el latido activos, cierra el transporte y desconecta Prisma.
3. Las señales repetidas comparten una sola parada. El cierre correcto termina con código 0; un fallo de limpieza o superar 25 segundos termina con código 1 y un mensaje genérico sin datos del cliente.

Configurar en el proveedor una ventana de terminación superior a 25 segundos y comprobarla en Staging; esta guía no acredita que ya esté configurada. Una terminación forzada puede interrumpir el envío: los leases permiten recuperar trabajos y la idempotencia de compra conserva las limitaciones documentadas de Resend. El drenaje no garantiza entrega exactamente una vez.

Las funciones de ejecución se pueden validar localmente con `docker compose exec -T backend node --test src/runtime.test.js`; esa prueba no sustituye la aceptación desplegada.

## 3. Configurar worker

En el servicio `worker`, selecciona el mismo repositorio y configura:

- **Root Directory:** `/backend`
- **Dockerfile Path:** `Dockerfile.production`
- **Start Command:** `node src/worker.js`
- **Dominio público:** no.
- **Pre-deploy Command:** ninguno.

La plantilla muestra las variables que requiere Worker en el entorno configurado. La clave de Resend se guarda sólo aquí; Backend no envía correo.

### Plantilla Worker — Raw Editor

```env
NODE_ENV=production
RAILWAY_DOCKERFILE_PATH=Dockerfile.production
RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30
DATABASE_URL=postgresql://${{postgres.PGUSER}}:${{postgres.POSTGRES_PASSWORD}}@${{postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/${{postgres.PGDATABASE}}
FRONTEND_ORIGIN=https://${{Frontend.RAILWAY_PUBLIC_DOMAIN}}
EMAIL_TRANSPORT=resend
RESEND_API_KEY=re_EJEMPLO_NO_VALIDO
HEALTHCHECKS_WORKER_PING_URL=https://hc-ping.com/00000000-0000-0000-0000-000000000000
MAIL_FROM="<nombre-visible> <cuentas@<dominio-remitente-verificado>>"
RESEND_FROM="<nombre-visible> <pedidos@<dominio-remitente-verificado>>"
```

`MAIL_FROM` envía confirmación, recuperación y cambios de cuenta; `RESEND_FROM` envía confirmaciones de compra con PDF. Cada valor debe conservar el formato `Nombre visible <dirección@dominio-verificado>` y las comillas exteriores del Raw Editor. Estas direcciones identifican al remitente; no crean buzones para recibir respuestas. En Producción, configura `HEALTHCHECKS_WORKER_PING_URL` con la URL secreta del control del Worker; si falta, el Worker continúa activo, pero no envía latidos a Healthchecks.io. El valor artificial de la plantilla no es una URL operativa. El candidato de código actual sirve el logotipo desde una imagen estática del Frontend usando `FRONTEND_ORIGIN`; el Worker no requiere `MEDIA_BASE_URL` ni credenciales R2. Esa corrección todavía debe integrarse y desplegarse para resolver el fallo de imagen en el correo de Production. No añadas `PORT`, Stripe ni secretos Turnstile al Worker.

En Railway, el código envía por la API HTTPS de Resend los correos de compra y los de cuenta (registro, confirmación y recuperación de contraseña). Así funciona también en los planes de Railway que bloquean conexiones SMTP salientes. Mailpit y SMTP sólo se usan en Compose para desarrollo local; no configures variables `SMTP_*` en Railway.

### Servicio Cron de respaldo PostgreSQL

Configura un servicio `database-backup` independiente para cada entorno donde deban generarse copias. Conéctalo al repositorio del proyecto y usa:

- **Root Directory:** `/backend`.
- **Dockerfile Path:** `Dockerfile.backup.production` mediante `RAILWAY_DOCKERFILE_PATH`.
- **Start Command:** sin sobrescribir; el `ENTRYPOINT` del Dockerfile ejecuta el job y termina al acabar.
- **Cron Schedule:** `0 8 * * *` (08:00 UTC cada día); Railway puede variar unos minutos y omite una nueva ejecución si la anterior sigue activa.
- **Dominio público:** ninguno.
- **Red:** conexión privada al servicio `postgres` del mismo entorno.

El job requiere una credencial R2 de mínimo privilegio para un bucket privado dedicado y la clave pública de `age`. Mantén la clave privada de descifrado fuera del repositorio, Railway y R2; resguárdala en un gestor de secretos externo con acceso de recuperación. Conserva los recursos y valores separados entre entornos. Consulta [Respaldo y restauración](POSTGRES-BACKUPS.md) para costos, retención, validación y simulacro.

#### Plantilla `database-backup` — Raw Editor

```env
RAILWAY_DOCKERFILE_PATH=Dockerfile.backup.production
DATABASE_URL=postgresql://${{postgres.PGUSER}}:${{postgres.POSTGRES_PASSWORD}}@${{postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/${{postgres.PGDATABASE}}
BACKUP_ENVIRONMENT=production
BACKUP_AGE_RECIPIENT=age1EJEMPLO_PUBLICO_NO_VALIDO
R2_BACKUP_BUCKET=demo-db-backups-<entorno>
R2_ACCOUNT_ID=00000000000000000000000000000000
R2_ENDPOINT_URL=https://00000000000000000000000000000000.r2.cloudflarestorage.com
R2_REGION=auto
R2_ACCESS_KEY_ID=R2_ACCESS_KEY_EJEMPLO_NO_VALIDO
R2_SECRET_ACCESS_KEY=R2_SECRET_EJEMPLO_NO_VALIDO
AWS_EC2_METADATA_DISABLED=true
HEALTHCHECKS_BACKUP_PING_URL=https://hc-ping.com/00000000-0000-0000-0000-000000000000
```

Los valores artificiales identifican la forma de cada dato y no autentican ni cifran una copia. Sustituye el nombre del entorno, crea el bucket/token en Cloudflare y genera `BACKUP_AGE_RECIPIENT` fuera del servicio. El ejemplo de `HEALTHCHECKS_BACKUP_PING_URL` es ficticio; Production ya tiene un control Healthchecks para el job y debe tener configurada su URL exclusiva en el servicio Cron. No agregues un dominio público, acceso público al bucket ni credenciales de medios a este job.

## 4. Configurar frontend

En `Frontend`, selecciona el mismo repositorio y configura:

- **Root Directory:** `/frontend`; Railway construye desde esta carpeta.
- **Dockerfile Path:** `Dockerfile.production` mediante `RAILWAY_DOCKERFILE_PATH`.
- **Start Command:** `npm run start`
- **Healthcheck Path:** `/`
- **Pre-deploy Command:** ninguno.
- **Dominio público:** sí; Target Port `3000`.

La plantilla usa una referencia privada entre servicios para `INTERNAL_API_URL`. El origen de medios y la site key son valores públicos del entorno que se incorporan al build.

### Plantilla Frontend de Staging — Raw Editor

```env
NODE_ENV=production
PORT=3000
RAILWAY_DOCKERFILE_PATH=Dockerfile.production
INTERNAL_API_URL=http://${{Backend.RAILWAY_PRIVATE_DOMAIN}}:${{Backend.PORT}}
MEDIA_BASE_URL=https://media.example.invalid
NEXT_PUBLIC_TURNSTILE_SITE_KEY=0x4AAAAA_SITE_EJEMPLO_NO_VALIDO
ROBOTS_INDEXABLE=false
```

No definas `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_API_PROXY_PATH`, `NEXT_ALLOWED_DEV_ORIGIN` ni valores LAN para este despliegue: producción usa el proxy del mismo origen automáticamente. Nunca pegues secretos de Stripe, Resend o Turnstile en frontend.

Define `MEDIA_BASE_URL` y `NEXT_PUBLIC_TURNSTILE_SITE_KEY` antes del build: el Dockerfile las exige como argumentos Docker. `MEDIA_BASE_URL` también debe coincidir con el origen de medios del entorno cuando la aplicación se ejecuta; si cambia, reconstruye y despliega el frontend para actualizar las URL incluidas en el HTML generado.

`ROBOTS_INDEXABLE` es una variable de runtime: mantenla en `false` en Staging para enviar `X-Robots-Tag: noindex, nofollow`. Sólo la landing puede indexarse si se establece en `true` para Producción tras aprobar la indexación del dominio público; las rutas de cuenta y cualquier otra ruta conservan `noindex`.

`INTERNAL_API_URL` se usa en solicitudes del servidor Next.js y en el proxy `/api/backend/*`; debe apuntar a la red privada de Railway. El Dockerfile de producción envía las llamadas del navegador por ese proxy, bajo el mismo dominio del frontend. Así las cookies de sesión son propias del frontend y no dependen de cookies entre dominios. `NEXT_PUBLIC_API_URL` no se necesita con este proxy; el código sólo lo usa como origen directo alternativo en configuraciones que no usan el proxy. `MEDIA_BASE_URL` debe estar disponible al construir y ejecutar el frontend; `NEXT_PUBLIC_TURNSTILE_SITE_KEY` se incorpora al bundle durante el build. Son valores públicos, no secretos. El origen R2 del bloque es artificial y no debe desplegarse. Si cambian los valores reales, vuelve a construir y desplegar el frontend.

Las cookies de sesión de producción usan `SameSite=Lax; Secure`. Verifica cómo se conserva la IP de origen a través de cada proxy antes de depender de `request.ip` para limitar intentos por cliente. No confíes en un encabezado reenviado por el cliente sin configurar explícitamente la cadena de proxies de confianza; si todas las solicitudes llegan con la dirección del mismo proxy, el límite puede agrupar a todos los visitantes.

Configura `MEDIA_BASE_URL` del frontend y backend, más `STRIPE_MEDIA_BASE_URL` de la API, para que apunten al dominio CDN de un bucket exclusivo de Staging. No compartas objetos ni credenciales con Production. El bucket y dominio CDN de Production se preparan por separado; `r2.dev` queda para desarrollo local.

## Turnstile de staging

El responsable del proyecto crea un widget Turnstile separado para staging y permite sólo el hostname público de `Frontend` de staging. Configura la clave pública en `NEXT_PUBLIC_TURNSTILE_SITE_KEY` del servicio `Frontend` y el secreto en `TURNSTILE_SECRET_KEY` del servicio `Backend`; no copies el secreto a Frontend, Worker, Compose ni al repositorio. La API toma el hostname esperado de `FRONTEND_ORIGIN` y verifica `success`, `hostname` y `action` (`account_register` o `account_login`) cuando las cookies son seguras.

Después de guardar variables, reconstruye y despliega `Backend` y `Frontend`. Desde ambos formularios comprueba un token real válido, uno ausente y uno inválido; los casos ausente/inválido deben detenerse antes de crear cuenta o sesión. Tras un registro válido, confirma que llega el correo de cuenta. Las claves de prueba de Cloudflare son para automatización local: no validan el hostname real de Staging. En Production, `NODE_ENV=production` activa la validación de contexto en Backend, así que no hace falta definir `TURNSTILE_ENFORCE_CONTEXT`; configura el secreto únicamente en Backend y la clave pública en Frontend. Consulta [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) y [test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/).

## 5. Preparar catálogo e integraciones de Staging

### Configurar Stripe

1. En el sandbox de Stripe, crea un webhook para `https://<dominio-publico-api>/api/webhooks/stripe`.
2. Suscríbelo a `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` y `checkout.session.expired`. Guarda su secreto `whsec_…` en `STRIPE_WEBHOOK_SECRET` de Staging. La [guía de Stripe](STRIPE.md) explica el destino y los secretos; no uses `stripe listen` para el webhook publicado.
3. Con `CHECKOUT_ENABLED=true` y Stripe en modo `test`, prueba una compra aceptada y otra cancelada. Confirma que sólo el webhook firmado marca el pedido como pagado, limpia las líneas compradas y conserva los cambios concurrentes del carrito.
4. Si un pago quedó pendiente por un destino antiguo, corrige la URL del destino existente en Stripe y reenvía su evento `checkout.session.completed` desde **Event deliveries → Resend**. Comprueba una respuesta 2xx y que aparezca el pedido; reenviar el evento no crea otro cobro. Si cambiaste de destino, configura su secreto propio antes de reenviar.
5. Comprueba que el Worker entregue por Resend el correo de compra con PDF. Para configurar el envío, consulta [Resend](RESEND.md).

### Diagnosticar y corregir consumo de memoria

Frontend ejecuta `next start` en producción; el build ocurre antes y no comparte el proceso de runtime. Antes de comparar métricas, identifica las versiones de Next.js del lockfile y de Node.js de los Dockerfiles correspondientes al commit desplegado. La configuración de Next.js activa `cacheComponents` y `partialPrefetching`. Las imágenes públicas se entregan desde el CDN de R2 con `srcset` WebP; no usan `next/image` ni el optimizador de imágenes del Frontend. Por ello, las solicitudes a las imágenes no son solicitudes de `/_next/image` en Railway. El Dockerfile instala dependencias de desarrollo para compilar y arranca `next start`; reducir el tamaño de la imagen no prueba que baje la memoria de runtime.

Para separar heap, resto del proceso y contenedor, usa estas métricas técnicas. Sus valores se solapan: **no sumes** `heapUsed`, `external`, `arrayBuffers` y RSS como si fueran partes independientes.

| Capa | Métricas | Qué permite distinguir |
|---|---|---|
| V8 / JavaScript | `heapUsed`, `heapTotal`, `heap_size_limit`, `malloced_memory`, `external_memory`, `number_of_native_contexts`, `number_of_detached_contexts` | Heap ocupado y reservado, asignaciones de V8 y contextos. Un heap que sigue creciendo en reposo es una pista de objetos retenidos, no prueba suficiente de fuga. |
| Proceso Node | `rss`, `external`, `arrayBuffers`, `uptime`, `pid` | RSS incluye heap residente y otras páginas del proceso. `arrayBuffers` ya forma parte de `external`; el resto de RSS puede incluir memoria nativa, bibliotecas, stacks, páginas mapeadas y fragmentación del allocator. RSS menos heap no identifica una causa concreta. |
| Contenedor (cgroup v2) | `memory.current`, `memory.max`, `memory.stat: anon`, `file`, `kernel` | Total y límite contabilizados por el contenedor, más memoria anónima, caché/archivos y kernel. Puede incluir procesos auxiliares y no equivale al RSS de Node; la diferencia tampoco señala por sí sola qué proceso la produjo. |

En **Frontend → Metrics**, Railway expone gráficas de CPU, memoria, tráfico público, solicitudes, tasa de error y latencia. La vista sirve para detectar nivel y tendencia del contenedor, pero no atribuye el uso a V8, Node o cgroup. Si hace falta ese desglose, despliega temporalmente instrumentación **sólo en el runtime Node del Frontend** que escriba al log, al iniciar y cada 60 segundos, hora, PID, uptime y las métricas de la tabla. Lee `memory.current`, `memory.max` y `memory.stat` desde `/sys/fs/cgroup`; si esos archivos no están disponibles, registra el desglose como no disponible, sin sustituirlo por cero. Si `memory.max` contiene `max`, registra que el cgroup no publica un límite numérico.

Compara el arranque, al menos 30 minutos en reposo después de la estabilización inicial, una navegación controlada que solicite catálogo/imágenes y otros 15 minutos en reposo. Usa el mismo despliegue y no registres solicitudes, URL, cabeceras, datos personales ni variables de entorno. Si la curva no se estabiliza, prolonga la observación antes de concluir. Al terminar, retira la instrumentación y vuelve a desplegar.

Aplica la corrección según la señal: crecimiento persistente de `heapUsed` lleva a buscar referencias JavaScript retenidas; crecimiento de `external`/`arrayBuffers` apunta a buffers u otras asignaciones externas; RSS alto con heap estable requiere perfilar memoria nativa del proceso; `memory.current` alto frente a RSS obliga a revisar otros procesos, caché de archivos y kernel. Correlaciona cualquier aumento con solicitudes de imágenes antes de cambiar el optimizador. Para Backend/Worker, conserva los pools acotados de `backend/src/database/prisma-client.js` y el procesamiento serial del Worker. No cambies límites, cachés, opciones de Next.js ni réplicas sin una señal que vincule la medida con esa decisión.

### Ejemplo reproducible de catálogo para staging

Este ejemplo crea en **staging aislado** las tres fichas y los importes vigentes del alcance MVP, después de aplicar migraciones y con Stripe en modo de prueba. Son los precios correctos para validar el MVP; el cliente debe aprobar los precios comerciales finales antes de vender en producción. El archivo <code>backend/prisma/dev-showcase.sql</code> sigue siendo exclusivo de una base local vacía; este bloque de staging es independiente y no debe ejecutarse en producción.

1. Instala Railway CLI y `psql`; ejecuta `railway login` y `railway link` desde la raíz del proyecto, y selecciona el proyecto correcto. Conecta la base del entorno de prueba con `railway connect postgres --environment Staging` (sustituye `postgres` y `Staging` si tus nombres son distintos). La [CLI de Railway](https://docs.railway.com/cli/connect) puede usar un túnel SSH cuando la base no tiene proxy público.
2. Antes de ejecutar el bloque, confirma en Railway que la conexión corresponde a **Staging**, que Stripe usa claves de prueba y que las imágenes están cargadas en el bucket no productivo con las claves del [inventario R2](R2.md). En el prompt de `psql`, pega:

```sql
INSERT INTO products (
  id, slug, name, description, price_cents, image_key, image_alt,
  lifestyle_image_key, label_one, label_two, sensory_profile,
  alcohol_min_percent, alcohol_max_percent, volume_ml, position, active, updated_at
) VALUES
  (
    gen_random_uuid(), 'calios', 'Calios · Destilado de pulque',
    'Un destilado de pulque de perfil frutal y terroso.', 25000,
    'images/catalog/calios-product.png', 'Botella de Calios, destilado de pulque',
    'images/catalog/calios-lifestyle.png', 'Pulque fermentado', 'Frutal y terroso',
    'Notas frutales y dulces únicas, con un retrogusto terroso que evoca las antiguas haciendas pulqueras.',
    36, 42, 750, 1, true, now()
  ),
  (
    gen_random_uuid(), 'mezcal-joven', 'Mezcal joven · Doble destilación',
    'Elaborado con cupreata silvestre, de notas herbales y ahumadas.', 35000,
    'images/catalog/mezcal-joven-product.png', 'Botella de mezcal joven Señor del Mictlán',
    'images/catalog/mezcal-joven-lifestyle.png', 'Cupreata silvestre', 'Herbal y ahumado',
    'Aromas frescos a hierba y tierra húmeda. Entrada potente en boca con un ahumado auténtico y persistente.',
    45, 45, 750, 2, true, now()
  ),
  (
    gen_random_uuid(), 'mezcal-doble-destilacion', 'Mezcal reposado · Doble destilación',
    'Elaborado con cupreata silvestre, con notas de quiote y madera.', 50000,
    'images/catalog/mezcal-reposado-product.png', 'Botella de mezcal de doble destilación Señor del Mictlán',
    'images/catalog/mezcal-reposado-lifestyle.png', 'Cupreata silvestre', 'Quiote y madera',
    'Notas dulces de quiote y madera con un final ahumado elegante. Cuerpo robusto y matices dorados brillantes.',
    40, 40, 750, 3, true, now()
  )
ON CONFLICT (slug) DO NOTHING;
```

3. Sal de `psql` con `\q` y abre `https://<dominio-publico-api>/api/catalog/products`: deben aparecer las fichas activas. `ON CONFLICT (slug) DO NOTHING` evita reemplazar fichas existentes; si ya existen, revisa sus valores en lugar de asumir que este bloque los actualizó.

### Resolver problemas de configuración

| Síntoma | Qué revisar |
|---|---|
| Pre-deploy: `Cannot resolve environment variable: DATABASE_URL` o Prisma no puede resolverla | Confirma que `DATABASE_URL` esté en el servicio API y que el nombre de servicio y de cada variable fuente coincida exactamente. Usa la fórmula de la plantilla y verifica que resuelva al host privado de PostgreSQL. Revisa también si hay cambios staged sin aplicar. |
| Railway muestra `<empty string>` en `DATABASE_URL` | La referencia no está entregando una URL utilizable. Comprueba el servicio fuente, `PGUSER`, `POSTGRES_PASSWORD`, `RAILWAY_PRIVATE_DOMAIN`, `PGDATABASE` y el conjunto de cambios staged; no intentes resolverlo quitando y reponiendo comillas. Usa la fórmula explícita de la plantilla y confirma en los logs de Prisma que aparece el host privado antes de seguir. |
| Prisma termina las migraciones, pero la API falla con `TypeError: Invalid URL` y entrada `https://` | Revisa `FRONTEND_ORIGIN`: la URL llegó sin hostname. Confirma que el servicio de frontend tenga dominio público en el mismo entorno y que la referencia use el nombre exacto de ese servicio. Guarda y aplica el cambio; después comprueba que la URL resuelta sea `https://<hostname>`. Si el panel aún no permite obtener el dominio, usa el paso temporal de 1.1 y reemplázalo antes de probar usuarios. No vuelvas a ejecutar migraciones por este error de arranque. |
| Cambié variables, pero el redeploy repite el valor anterior | En el lienzo del entorno revisa si queda **Apply changes / Apply N changes**. Abre **Details**, confirma que incluya el servicio y las variables correctas, y despliega ese conjunto staged; verifica luego el despliegue y sus logs. |
| La API cae al iniciar con error de formato de `STRIPE_SECRET_KEY` | Comprueba que `STRIPE_MODE=test` y que `STRIPE_SECRET_KEY` sea la clave secreta de prueba de Stripe que comienza con `sk_test_`. No uses una clave publicable `pk_test_…`, una clave live `sk_live_…`, un marcador de la plantilla ni la clave del webhook. La aplicación valida el prefijo al iniciar, antes de abrir el puerto. |
| El Worker cae con `TypeError: Invalid URL`, `input: 'https://'` y stack trace en `src/server.js` / `createApp` | Railway inició el servidor de API en el servicio Worker. En **Settings → Deploy → Start Command**, configura `node src/worker.js`; la imagen compartida trae `node src/server.js` como comando predeterminado de API. Después corrige `FRONTEND_ORIGIN` en el Worker: debe resolverse a un hostname completo y usar la capitalización exacta del servicio frontend. El comando incorrecto explica el crash; el origen vacío también impediría que los enlaces de correo regresen al frontend correcto. |
| La landing abre pero la colección no | Comprueba que `GET /api/catalog/products` devuelva fichas, que las migraciones y datos de staging estén cargados y que `INTERNAL_API_URL` apunte a la API privada y al puerto donde realmente escucha. |
| No aparece la marca o faltan imágenes | Revisa las claves en R2 y `MEDIA_BASE_URL` en API y frontend; el frontend debe reconstruirse si cambió la variable usada en build. |
| La contraseña es aceptada pero la sesión no se conserva | Revisa que el frontend use `Dockerfile.production`, el proxy `/api/backend/*`, `INTERNAL_API_URL`, `FRONTEND_ORIGIN` y HTTPS. Prueba también desde el teléfono. |
| La compra se pagó pero no llegó el correo | Comprueba la entrega del webhook, el trabajo de correo y los logs del worker. Un fallo al generar el PDF o un rechazo de Resend impide el envío aunque Stripe haya confirmado el pago. |
| El carrito conserva artículos pagados | Comprueba webhook, sesión y refresco del carrito. Las líneas que cambiaron mientras el Checkout estaba abierto se preservan deliberadamente. |

### Control del consumo del workspace

Railway ofrece límites para el consumo de **cómputo a nivel de workspace**, no un máximo independiente por servicio o entorno:

1. Abre la página **Usage** del workspace y revisa el consumo por proyecto y los límites actuales. También puedes consultar el estado con <code>railway usage limit status</code>.
2. Define primero el presupuesto mensual aprobado para el workspace. Configura la alerta por correo sin interrumpir servicios. Un límite duro de cómputo apaga todos los workloads del workspace al alcanzarse; si Staging y Production están en el mismo workspace, ambos quedan afectados. Railway lo describe como una acción potencialmente destructiva.
3. No copies umbrales de ejemplo ni fijes cifras sin presupuesto aprobado. La configuración se gestiona desde **Workspace Usage**; la CLI puede consultarla y establecer valores aprobados con <code>railway usage limit set --target workspace --soft &lt;dólares&gt; --hard &lt;dólares&gt;</code>. Verifica las reglas de entrada en la [referencia CLI](https://docs.railway.com/cli/usage).
4. No cambies valores existentes sin presupuesto aprobado.


[Control de costos de Railway](https://docs.railway.com/pricing/cost-control).

## 6. Preparar Production

Esta sección define el perfil y el procedimiento de Production; los bloques Raw Editor anteriores son plantillas de Staging o ejemplos ficticios y no se deben pegar sin adaptar. Production está desplegada desde el flujo de `develop` con la landing indexable (`ROBOTS_INDEXABLE=true`), `CHECKOUT_ENABLED=false` y `STRIPE_MODE=test`. Conserva Stripe en test y no habilites `CHECKOUT_ENABLED=true`, claves live ni pagos reales hasta que exista una autorización comercial independiente. El [runbook](../../operations/PRODUCTION-RUNBOOK.md) registra el estado operativo; esta guía no copia dominios resueltos ni valores de una cuenta.

| Área | Requisito de Production |
|---|---|---|
| Recursos | Proyecto/entorno y PostgreSQL independientes de Staging; Frontend, Backend y Worker separados |
| Red | PostgreSQL privado; Backend público sólo para rutas necesarias, incluido webhook; Frontend usa proxy a API privada |
| Variables | Configuración por servicio; sin referencias a servicios o secretos de Staging |
| Dominio | Hostname aprobado de Frontend y hostname HTTPS del Backend; `FRONTEND_ORIGIN` consistente |
| Checkout | Test separado durante la preparación; live sólo tras autorización explícita |
| Respaldo | Plan de [pg_dump](POSTGRES-BACKUPS.md), credenciales de mínimo privilegio y restauración aislada |

Usa el [runbook maestro de Producción](../../operations/PRODUCTION-RUNBOOK.md) para el orden entre Railway, DNS, R2, Resend y Stripe.

- PostgreSQL independiente, migraciones revisadas y copias de seguridad/restauración comprobadas.
- Dominios definitivos con TLS, `FRONTEND_ORIGIN`, URLs de API y URLs de medios de producción correctas.
- Claves y webhook de Stripe live quedan pendientes de autorización explícita; cuando se autoricen, serán distintos a los de Staging.
- Dominio remitente verificado y clave de Resend para los dos tipos de correo. El worker desplegado usa la API HTTPS de Resend; SMTP/Mailpit es el flujo local.
- Catálogo y medios de producción separados de los datos de staging, con precios comerciales finales aprobados por el cliente. Los importes actuales del MVP son para pruebas y no autorizan ventas reales.
- Revisión de logs de API y worker, estado de `/health` y procedimiento para volver al despliegue anterior.

Haz un primer pago real sólo después de autorizar explícitamente la salida a producción. Para deshacer una versión de aplicación, vuelve al despliegue anterior de API/frontend/worker compatible con el esquema actual. No reviertas una migración destructiva ni restaures una base sin revisar el impacto de datos.

### Conectar el dominio propio de Producción

1. En **Frontend → Settings → Networking → Custom Domain**, añade el hostname aprobado. Copia los registros DNS que Railway indique para ese hostname y créalos en el proveedor DNS autoritativo, sin alterar los registros de correo.
2. Espera a que Railway confirme el dominio y el certificado TLS. Comprueba HTTPS antes de habilitar usuarios.
3. Cambia `FRONTEND_ORIGIN` en Backend y Worker al mismo origen definitivo `https://<dominio>`, sin ruta ni barra final. La referencia `Frontend.RAILWAY_PUBLIC_DOMAIN` representa el dominio generado por Railway; no presupongas que cambia al añadir un dominio personalizado. Aplica las variables y redespliega ambos servicios.
4. Autoriza el nuevo hostname en el widget Turnstile de Producción. Conserva el proxy y `INTERNAL_API_URL` privados. El destino Stripe continúa usando el dominio público de Backend; sólo actualízalo si éste cambia.
5. Comprueba registro, login, enlaces de correo, recuperación y retorno de Checkout desde el dominio definitivo. Las sesiones del hostname anterior no se transfieren al nuevo: inicia sesión de nuevo.

En Production, `ROBOTS_INDEXABLE=true` porque ya se autorizó la indexación de la landing y se comprobaron canonical, `robots.txt`, `sitemap.xml` y metadatos. Staging y los entornos locales conservan `false`; las rutas de cuenta mantienen `noindex` en cualquier entorno. Si se retira Production de los buscadores, cambia explícitamente el valor y verifica las respuestas HTTP efectivas.

### Respaldos y recuperación

El repositorio contiene el job Cron que genera `pg_dump`, cifra cada archivo y valida su carga/descarga; la prueba aislada restaura datos sintéticos, pero no crea una copia real en R2. Configura bucket, credenciales, clave y horario por separado en cada entorno, confirma costos y ejecuta una restauración completa antes de respaldar datos reales. Los snapshots nativos pueden complementar la estrategia si el plan y el presupuesto lo permiten. Consulta la [guía de respaldo PostgreSQL](POSTGRES-BACKUPS.md), [respaldos de volumen](https://docs.railway.com/volumes/backups), [Cron](https://docs.railway.com/cron-jobs) y [respaldo/restauración PostgreSQL](https://railway.com/guides/postgres-backups-restores).

## Referencias

- [Dockerfiles y argumentos de build en Railway](https://docs.railway.com/builds/dockerfiles)
- [Monorepos y directorios raíz en Railway](https://docs.railway.com/deployments/monorepo)
- [Red privada y dominios públicos/privados](https://docs.railway.com/networking/domains/working-with-domains)
- [Comandos pre-deploy](https://docs.railway.com/deployments/pre-deploy-command)
- [Healthchecks en Railway](https://docs.railway.com/deployments/healthchecks)
- [Límites de consumo Railway CLI](https://docs.railway.com/cli/usage)
- [Variables de entorno de Next.js](https://nextjs.org/docs/app/guides/environment-variables)
- [Prisma migrate deploy](https://www.prisma.io/docs/orm/prisma-client/deployment/deploy-database-changes-with-prisma-migrate)
- [Importar servicios Docker Compose en Railway](https://docs.railway.com/guides/docker-compose)
- [Webhooks firmados de Stripe](https://docs.stripe.com/webhooks)
- [Validación server-side de Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
