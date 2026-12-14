# Runbook de operación y cierre de Producción

> **Estado al 13 de diciembre de 2026:** Production está desplegada, pública e indexable. Checkout permanece deshabilitado y Stripe en modo de prueba. Esta fotografía distingue lo confirmado de lo que todavía requiere evidencia; no autoriza cambios de DNS, pagos ni envíos reales.

Este runbook coordina el estado operativo y las puertas pendientes. Las guías de servicio conservan los procedimientos y las plantillas por servicio; este documento registra presencia de variables y configuración verificada, pero nunca sus valores secretos.

## Alcance de la primera salida y estado actual

La primera salida publica el catálogo con compras deshabilitadas mientras se define la paquetería. `CHECKOUT_ENABLED=false` en Backend hace que `/api/public-config` informe el estado al Frontend, desactive agregar a la canasta y muestre “Próximamente”; Backend también bloquea la creación y el reintento de Checkout aunque se llame directamente. La bandera no elimina carritos ni cancela sesiones de Stripe ya creadas. Stripe live y las ventas pertenecen a una habilitación comercial posterior.

| Área | Estado confirmado | Cierre o comprobación pendiente |
|---|---|---|
| Railway | Production tiene PostgreSQL, Backend, Worker, Frontend y `database-backup`. El plan es Hobby; el último uso consultado fue $0 USD y el límite duro es $20 USD por ciclo, mantenido como reserva. | Revisar uso y despliegues antes de cambios; no subir a Pro ni habilitar cargos automáticos. |
| Dominio y SEO | Cloudflare administra la zona DNS; el dominio de Production y TLS sirven el sitio. La landing está indexable; la configuración SEO ya fue verificada. | Repetir la comprobación HTTP tras el siguiente despliegue. Las rutas de cuenta conservan `noindex`. |
| Medios | El catálogo y las imágenes están en el bucket público de R2 de Production con dominio personalizado; el bucket de respaldos es separado y privado. | La regla de caché mostrada en Cloudflare apuntaba a medios de Staging; no se toma como configuración de caché de Production. |
| Cuentas y correo | Turnstile de Production se probó. Resend tiene el dominio remitente verificado y se confirmó la entrega del correo de cuenta. | El logotipo no se renderizó en el correo; su corrección de código espera integración y despliegue. Después, volver a comprobar el mensaje real. |
| Seguridad de Cloudflare | El Managed Ruleset aparece activo y Bot Fight Mode está activo según el responsable. La mitigación DDoS estándar es automática. La exportación revisada mostró sondeos automatizados bloqueados o desafiados, sin falso positivo claro. | No se confirmó una regla propia de rate limiting ni un challenge global/“Under Attack” para Production. Bot Fight Mode no muestra un intersticial a cada visitante; revisar eventos y recorridos tras cambios. |
| Checkout | `CHECKOUT_ENABLED=false`; `STRIPE_MODE=test`. | Estado intencional. No se crearon ni habilitaron claves o webhook live; no procesar pagos reales. |
| Respaldos y señales | El Cron `database-backup` está definido para `0 8 * * *` UTC, usa R2 privado y tiene variables de ping configuradas. Healthchecks tiene `production-worker` (1 min / 2 min de gracia) y `production-database-backup` (cron `0 8 * * *` UTC / 60 min de gracia inicial), con correo habilitado. Se confirmó un ping real del Worker. | El usuario reintentó la prueba de recuperación, pero este runbook aún no registra el resultado ni la duración. Confirmar objeto, restauración aislada, RTO y política de retención de 30 días; guardar evidencia no sensible. |
| UptimeRobot | La cuenta y el objetivo del monitor del sitio se prepararon. | No hay confirmación registrada de que los monitores de Frontend y `/health` estén ambos `Up`; verificarlo antes de cerrar la fase. |
| Lighthouse y accesibilidad | La captura compartida muestra Performance 99, Accessibility 100, Best Practices 96 y SEO 100. | No hay un informe exportado con condiciones reproducibles ni un LCP de campo registrado. Falta la comprobación manual con lector de pantalla/zoom 200% y practicar rollback. |
| Código y ramas | El PR #61 hacia `develop` incluye el límite de escrituras de visitas y el arreglo del logotipo; CI y CodeQL pasaron. | Sigue abierto y sin fusionar. No se considera parte del despliegue de Production. La promoción de `develop` a `main` se hará después de aceptar Production. |

### Presencia de variables por servicio

La revisión de Railway comprobó nombres y presencia, nunca leyó ni guardó valores. La presencia no demuestra que una credencial siga siendo válida. Los valores y secretos se consultan en Railway; los ejemplos ficticios de las guías no son copiables a Production.

| Servicio | Variables de aplicación observadas |
|---|---|
| `postgres` | Variables de conexión generadas por Railway; mantenerlas sólo en red privada. |
| `Frontend` | `INTERNAL_API_URL`, `MEDIA_BASE_URL`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NODE_ENV`, `PORT`, `RAILWAY_DOCKERFILE_PATH`, `ROBOTS_INDEXABLE`. En Production, `ROBOTS_INDEXABLE=true`; `MEDIA_BASE_URL` y `NEXT_PUBLIC_TURNSTILE_SITE_KEY` son argumentos de build y requieren reconstruir la imagen para cambiarse. |
| `Backend` | `DATABASE_URL`, `FRONTEND_ORIGIN`, `MEDIA_BASE_URL`, `STRIPE_MEDIA_BASE_URL`, `CHECKOUT_ENABLED`, `STRIPE_MODE`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `TURNSTILE_SECRET_KEY`, además de variables de Railway/runtime. `TURNSTILE_ENFORCE_CONTEXT` no se requiere: `NODE_ENV=production` activa esa validación en el código. |
| `worker` | `DATABASE_URL`, `FRONTEND_ORIGIN`, `EMAIL_TRANSPORT`, `RESEND_API_KEY`, `MAIL_FROM`, `RESEND_FROM`, `HEALTHCHECKS_WORKER_PING_URL`, además de variables de Railway. No necesita `MEDIA_BASE_URL` ni credenciales de R2 para el logotipo. |
| `database-backup` | `DATABASE_URL`, `BACKUP_ENVIRONMENT`, `BACKUP_AGE_RECIPIENT`, `R2_BACKUP_BUCKET`, `R2_ACCOUNT_ID`, `R2_ENDPOINT_URL`, `R2_REGION`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `AWS_EC2_METADATA_DISABLED`, `HEALTHCHECKS_BACKUP_PING_URL`. |

No pongas valores reales en Git, capturas o tickets. Los bloques Raw Editor de [RAILWAY.md](../architecture/services/RAILWAY.md) usan referencias a servicios y ejemplos deliberadamente inválidos.

El Frontend de Production usa el BFF: `INTERNAL_API_URL` apunta a la red privada del Backend y el navegador usa `/api/backend`. Por eso no necesita `NEXT_PUBLIC_API_URL` ni `NEXT_PUBLIC_API_PROXY_PATH`, que son opciones de desarrollo o de integración directa. `TURNSTILE_ENFORCE_CONTEXT` tampoco hace falta en Production porque `NODE_ENV=production` activa la validación en el Backend. Las variables `NEXT_ALLOWED_DEV_ORIGIN`, `NEXT_BUILD_ID`, `GITHUB_SHA`, `CI`, `PLAYWRIGHT_*`, `*_DATABASE_TEST` y `SMTP_*` son de desarrollo, build o CI; no se agregan a los servicios productivos. Railway puede inyectar variables de plataforma además de las enumeradas aquí.

## Perfiles y separación de entornos

Los entornos operativos son Local y Production. Railway Staging se retiró después de la fase 09 y se eliminaron su base PostgreSQL y volumen; no lo usamos como destino de despliegue ni como requisito de Production. Neubox conserva el registro del dominio y Cloudflare administra su zona DNS. El dominio público sirve Production; antes de cambiar DNS, TLS o proxy, vuelve a comprobar el destino en la zona autoritativa y en Railway.

El estado operativo de esta revisión aparece en la tabla inicial. Es una fotografía, no un registro continuo: verifica ramas, PR, despliegues, consumo, DNS y alertas otra vez antes de una operación que los cambie. No guardes valores resueltos de hostname, DSN o credenciales aquí.

| Perfil | Propósito | Datos y credenciales | Regla operativa |
|---|---|---|---|
| Local | Desarrollo en Compose, Mailpit por defecto, Resend opcional y Stripe de prueba | Base y `.env` locales; no reutilizamos secretos productivos | Aislamos datos remotos; Resend sólo envía correo externo si se activa expresamente |
| Staging | Entorno retirado después de la validación de fase 09 | Se eliminaron la base PostgreSQL y el volumen; la aceptación anterior se conserva como antecedente | No desplegar ni depender de Staging para preparar Production |
| Production | Catálogo público e indexable con datos reales | Recursos y credenciales independientes; Checkout deshabilitado y Stripe en test | La operación del catálogo está activa; la venta y la promoción a `main` siguen sujetas a sus puertas propias |

Conservamos fecha, entorno, SHA y evidencia detallada en los registros del despliegue. Actualizamos el [roadmap](../ROADMAP.md) sólo si una operación cambia un resultado de fase, una decisión importante o un bloqueo de aceptación; nunca guardamos secretos.

## Mapa de servicios y fuentes de verdad

| Servicio | Función | Guía detallada | Regla entre entornos |
|---|---|---|---|
| Neubox | Registro del dominio, renovación y delegación de nameservers | [NEUBOX.md](../architecture/services/NEUBOX.md) | El dominio es compartido; Neubox no tiene un entorno de aplicación Staging/Production |
| Cloudflare público | DNS autoritativo, proxy/CDN, TLS y controles del borde | [CLOUDFLARE.md](../architecture/services/CLOUDFLARE.md) | La zona del dominio público sirve a Production; Staging debe usar hostname separado |
| Cloudflare R2 | Medios públicos y, por separado, archivos privados de respaldo | [R2.md](../architecture/services/R2.md), [POSTGRES-BACKUPS.md](../architecture/services/POSTGRES-BACKUPS.md) | Buckets y permisos independientes; nunca mezclar medios públicos y respaldos privados |
| Railway | Frontend, API, PostgreSQL, Worker y tarea programada de respaldo | [RAILWAY.md](../architecture/services/RAILWAY.md) | Proyecto/entorno, base, variables y dominios separados |
| Healthchecks.io | Señales periódicas del Worker y del job de respaldo | [HEALTHCHECKS.md](../architecture/services/HEALTHCHECKS.md) | Proyecto Production; URLs de ping secretas, sólo variables del servicio |
| UptimeRobot | Disponibilidad HTTP externa del Frontend y Backend | [UPTIMEROBOT.md](../architecture/services/UPTIMEROBOT.md) | Monitorear únicamente hostnames públicos; intervalo gratuito de 5 minutos |
| Resend | Envío de correo transaccional | [RESEND.md](../architecture/services/RESEND.md) | Claves, remitentes, dominios y destinatarios de prueba separados |
| Stripe | Checkout y confirmación por webhook | [STRIPE.md](../architecture/services/STRIPE.md) | Staging usa test; Production mantiene Checkout bloqueado hasta autorización live |

## Procedimientos de verificación y cambio

Los pasos siguientes conservan el procedimiento para recrear o cambiar cada área; su forma imperativa no significa que Production aún carezca de esa configuración. Usa la tabla inicial para el estado actual. Ejecuta cambios externos sólo dentro de una fase autorizada.

### 0. Reconstruir el inventario vigente

**Estado:** se revisaron servicios, nombres de variables, ramas/PR y controles de Cloudflare en esta sesión. La auditoría de variables fue sólo de presencia; antes de cambiar un secreto o recurso, vuelve a revisar el panel sin copiar sus valores.

- Seleccionar el proyecto y el entorno Railway de este repositorio. Confirmar servicios, base, hostnames y SHA antes de aplicar cambios.
- Leer la zona DNS actualmente autoritativa en Cloudflare y comparar apex, `www`, API, correo, Resend, verificaciones y cualquier registro de R2 con el inventario de Neubox y las pantallas de los proveedores.
- Confirmar que los buckets de medios Local, Staging y Production son independientes y que el bucket de respaldo PostgreSQL permanece privado.
- Confirmar en Resend la verificación del dominio remitente. Mantener Stripe en test y revisar su destino de webhook productivo sólo si se prepara una prueba de Checkout; no existe un webhook live autorizado.
- No borrar registros, webhooks ni buckets durante el inventario. Documentar qué registro está obsoleto y su reemplazo antes de editarlo.

**Puerta:** el inventario coincide con los paneles actuales de los proveedores, identifica la autoridad DNS y no incluye secretos.

### 1. Asegurar dominio y capa pública

**Estado:** el dominio público de Production llega al Frontend y la zona DNS está en Cloudflare; Neubox es el registrador. No se necesita repetir el corte DNS para cerrar la fase. La revisión pendiente es confirmar el monitor y comprobar que reglas/caché correspondan a Production, no al hostname histórico de Staging.

1. Revisar en Neubox titularidad, acceso, renovación y nameservers configurados.
2. Tratar Cloudflare como DNS autoritativo sólo si la delegación pública lo confirma. Administrar los registros en una sola zona autoritativa; no editar una zona cPanel de Neubox si no es la activa.
3. Preparar los hostnames de frontend y API en Production con los valores exactos que Railway entregue. Mantener PostgreSQL y Worker sin hostname público.
4. Preservar MX, SPF, DKIM, DMARC y verificaciones de Resend. Revisar TLS de origen antes de activar proxy o controles que cambien el tráfico.
5. Decidir por separado las políticas de bots de Cloudflare (búsqueda, entrenamiento y agentes). Una política de Cloudflare no sustituye `robots.txt`, `noindex` ni la decisión de indexar la tienda.

**Puerta:** el dominio público y su variante `www` llegan al destino productivo aprobado; TLS es válido; los registros de correo sobreviven; el resultado coincide con la decisión SEO y las políticas del borde están registradas.

### 2. Preparar los medios productivos

**Estado:** el bucket público de medios de Production, su dominio personalizado y las imágenes del catálogo están preparados. El bucket privado de respaldos es otro recurso. La regla de caché que aparece en el panel de Cloudflare estaba dirigida a medios de Staging; no la cuentes como regla de medios productivos.

- Crear un bucket de medios distinto del bucket local/Staging y usar el dominio público aprobado para los recursos.
- Cargar y revisar el inventario de imágenes con claves estables; configurar el origen correspondiente en Frontend, Backend y Checkout.
- Mantener el bucket de medios público sólo para contenido destinado a visitantes. No guardar respaldos de PostgreSQL allí.

**Puerta:** las imágenes del catálogo y las que Stripe requiere responden por HTTPS desde el origen productivo, sin depender de `r2.dev` ni de credenciales de escritura en la aplicación.

### 3. Crear Railway Production

**Estado:** los cinco servicios de Production están creados y desplegados. El Frontend usa el proxy BFF hacia `INTERNAL_API_URL`; PostgreSQL, Worker y `database-backup` permanecen privados. El PR #61 todavía no está integrado en `develop`; verifica el despliegue después de que se integre.

- Crear recursos independientes para `postgres`, `Backend`, `worker` y `Frontend`, junto con el job `database-backup` que define [POSTGRES-BACKUPS.md](../architecture/services/POSTGRES-BACKUPS.md).
- Mantener PostgreSQL y las tareas privadas en la misma región y usar la red privada de Railway entre servicios. La base no tendrá TCP Proxy público para el job de respaldo.
- Aplicar migraciones y verificar `/health`, origen del frontend, proxy a la API, Turnstile, catálogo y enlaces de correo.
- Mantener `CHECKOUT_ENABLED=false` y `STRIPE_MODE=test`. Production ya usa `ROBOTS_INDEXABLE=true` para la landing; los entornos locales y Staging conservan `false`. No pegar claves Stripe live ni habilitar compras.
- Configurar secretos por servicio y entorno según [RAILWAY.md](../architecture/services/RAILWAY.md). No copiar valores resueltos de Staging a Production.

**Puerta:** el candidato, SHA, migraciones, salud y separación de recursos están identificados; Checkout no puede cobrar, la landing es indexable y las rutas de cuenta conservan `noindex`.

### 4. Configurar correo productivo

**Estado:** el dominio remitente de Production está verificado en Resend y se confirmó la entrega de correo de cuenta. La imagen de marca no aparece; espera a que el arreglo del PR #61 llegue a Production y valida un mensaje nuevo antes de cerrar este punto. Las confirmaciones de compra no se han probado en Production porque Checkout sigue apagado.

- Verificar el dominio/subdominio remitente de Production en Resend usando registros publicados en la zona autoritativa actual.
- Crear una clave exclusiva y limitarla al Worker. Probar enlaces de cuenta y comprobantes con destinatarios controlados durante una ventana autorizada.
- Verificar remitente, límites, eventos y logs sin exponer dirección, token, cuerpo, adjunto ni clave.

**Puerta:** los recorridos transaccionales llegan a bandejas de control y regresan a la URL de Production; el API no contiene `RESEND_API_KEY`.

### 5. Preparar pagos sin activar ventas — salida comercial posterior

**Estado:** pospuesto intencionalmente. Production conserva `CHECKOUT_ENABLED=false` y `STRIPE_MODE=test`; esta etapa del catálogo no habilita pagos ni requiere Stripe live.

Omitir este paso en la primera publicación del catálogo. Mantener `CHECKOUT_ENABLED=false` y comprobar el rechazo de creación/reintento de Checkout en Backend. Retomar la preparación siguiente cuando se defina la paquetería y se autorice la integración productiva de pagos.

- Crear/confirmar el webhook de Production con su dominio de Backend y eventos exactos, pero mantener Checkout deshabilitado.
- Primero comprobar el flujo con Stripe en modo test y claves test independientes. Una prueba de Staging anterior no acredita el endpoint de Production.
- Las claves live, webhook live, precios comerciales, primer pago real y habilitación de Checkout requieren autorización explícita y revisión final.

**Puerta:** los pagos test llegan al Backend productivo, sólo el webhook firmado confirma pedidos y Stripe no está en modo live antes de la autorización.

### 6. Aceptar respaldo y recuperación PostgreSQL

**Estado:** servicio Cron y variables de R2/Healthchecks configurados; el job queda definido permanentemente en Railway y cada ejecución termina al completar. Falta dejar en el registro el resultado y la duración de una restauración aislada y calcular el RTO; no marques la puerta como cerrada sólo por ver el Cron activo.

El plan de [pg_dump externo](../architecture/services/POSTGRES-BACKUPS.md) ya está configurado: Railway conserva el servicio Cron y cada ejecución debe generar un dump diario cifrado para el bucket privado de R2. Para cerrar la aceptación, comprueba que exista un objeto válido, restáuralo en una base aislada y registra duración y RTO. La prueba de integridad del job verifica la carga/descarga y el checksum; por sí sola no demuestra que PostgreSQL pueda restaurarse.

**Puerta:** existe al menos un archivo válido fuera de Railway, alerta de fallo/omisión, restauración de prueba y evidencia de costo estimado, retención y tiempos de recuperación. No confundir cron configurado con recuperación probada.

### 7. Aceptar calidad y preparar salida

**Estado:** la indexación y la publicación del catálogo ya están activas. Siguen pendientes de evidencia el estado `Up` de los monitores UptimeRobot, la accesibilidad manual (lector de pantalla y zoom 200%), la medición final de Lighthouse/LCP y un rollback practicado para Production.

Seguir el flujo definido en [QUALITY-AND-RELEASE.md](../quality/QUALITY-AND-RELEASE.md): checks del mismo SHA, recorridos funcionales autorizados, accesibilidad, rendimiento, seguridad pasiva, monitoreo, respaldo y recuperación. No condicionar la aceptación a una revisión visual de correo en iPhone.

Repetir Lighthouse móvil con el dominio final y condiciones comparables. La excepción aceptada en Staging para el LCP no acredita por sí sola el rendimiento de Production: comparar la nueva mediana con el objetivo de 2.5 s y resolver la desviación o solicitar una aceptación expresa para ese entorno antes de la salida.

**Puerta:** no hay hallazgos críticos/altos confirmados sin resolver; hay evidencia del commit y ambiente evaluados, restauración, rollback y aprobación del responsable.

### 8. Abrir al público

El catálogo ya está público e indexable; este apartado sirve como procedimiento ante una reversión o un cambio futuro de publicación, no como tarea pendiente. Si se necesita retirar la indexación, establece `ROBOTS_INDEXABLE=false` y verifica las respuestas HTTP. La publicación actual conserva `CHECKOUT_ENABLED=false` y no activa Stripe live. Una habilitación comercial posterior requiere completar el paso 5 y autorizar explícitamente pagos reales y Checkout. Conserva fecha, SHA, configuración aprobada y plan de reversión en el registro de salida; resume en el roadmap el resultado de fase y los bloqueos importantes.

## Reglas de operación

- Registrar en el roadmap el estado de cada entorno cuando afecte la aceptación o la preparación de Producción. Conservar las fechas de verificación y los SHA detallados en los registros del despliegue; mantener las plantillas de Staging y Production separadas.
- No incluir contraseñas, API keys, secretos de webhook, DSN completos, tokens R2 ni capturas con esos valores.
- Al cambiar Production, resumir en el roadmap sólo el resultado de fase, las decisiones relevantes y los bloqueos; conservar trazas operativas sin secretos ni valores expandidos.
