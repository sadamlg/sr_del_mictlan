# Runbook maestro de preparación de Producción

> **Estado:** plan de implementación. Railway ya tiene un entorno `production`, pero no hay un despliegue exitoso ni dominio público. Este documento no autoriza cambios de DNS, pagos ni envíos reales.

Esta guía ordena el paso a Producción y enlaza las instrucciones detalladas de cada servicio. Cada guía de servicio es la fuente de verdad de sus variables y pasos; este documento coordina dependencias, separa entornos y registra las puertas de salida.

## Alcance de la primera salida y tareas iniciales

La primera salida publica el catálogo con compras deshabilitadas mientras se define la paquetería. Configuramos `CHECKOUT_ENABLED=false` en Backend: `/api/public-config` comunica ese estado al Frontend, el botón de producto muestra “Próximamente” y no permite agregar a la canasta; Backend rechaza crear sesiones de Checkout y reintentar compras aunque la petición se envíe directamente a la API. La bandera no elimina carritos ni cancela sesiones de Stripe ya creadas. Verificamos su estado antes de la salida; no configuramos claves ni webhooks live para este lanzamiento.

Al iniciar el chat de fase 10, seguimos esta lista con el responsable:

1. Confirmar candidato, estado de Production, dominios y presupuesto. Staging está retirado y su base PostgreSQL y volumen fueron eliminados; usar el resultado de fase 09 sólo como antecedente y no trasladar su excepción de LCP a Production. Confirmar los PR abiertos y el DNS actual antes de cualquier corte.
2. Revisar el panel de Railway: memoria, CPU, tráfico, despliegues, logs y diagnóstico de fallos. Mantener Hobby y el límite duro de consumo de $20 USD por ciclo como reserva para tráfico; no contratar Pro para monitoreo. El plan incluye $5 de consumo y Railway detiene todos los servicios al alcanzar el límite duro.
3. Healthchecks.io Hobbyist ($0; 20 controles y 100 registros por control) ya tiene los checks `production-worker` (1 minuto, gracia de 2 minutos) y `production-database-backup` (cron `0 8 * * *` UTC, gracia inicial de 60 minutos) con alertas por correo. Conectar sus URLs secretas cuando existan los servicios de Railway Production; medir la duración real del respaldo y ajustar su gracia antes de aceptarlo. Confirmar que el destinatario reciba el aviso de prueba. Usar [UptimeRobot Free](../architecture/services/UPTIMEROBOT.md) (50 monitores, consulta cada 5 minutos) para el Frontend (`/`) y Backend (`/health`) cuando existan sus hostnames, con aviso al correo acordado. No contratar planes pagos. Healthchecks.io recibe señales; UptimeRobot consulta las URLs. No crear monitores HTTP con el dominio histórico de Staging.
4. Mantener el cron de `pg_dump` cada 24 horas, cifrado, en bucket R2 privado; conservar la clave fuera de Railway/R2, demostrar restauración aislada y medir RTO. El nivel gratuito de R2 Standard incluye 10 GB-mes, 1 millón de operaciones Clase A, 10 millones Clase B y egreso desde R2 sin costo. Comprobar que el tamaño total de los respaldos y el uso de toda la cuenta permanezcan bajo esas cuotas; medir el dump antes de activar el job y revisar los cargos si se exceden. La transferencia del dump desde Railway cuenta como egress de Railway ($0.05/GB) y consume el crédito mensual de Hobby.
5. Preparar R2 de Production con medios y variantes verificadas, dominio de medios y caché; usar Resend Free con un remitente y clave exclusivos, máximo de 3,000 correos al mes y 100 al día. Reutilizar el servicio Railway `sr_del_mictlan` como Frontend después de que su origen sea `main` por PR; configurar Root Directory `/frontend` y `Dockerfile.production`, revisar sus variables sin exponer secretos y no generar todavía su dominio público. Crear sólo los recursos faltantes (PostgreSQL, Backend, Worker y job de respaldo). No volver a habilitar auto deploy hasta que la rama sea `main` y los checks estén verdes. No habilitar overages, suscripciones pagas ni cargos automáticos de Resend. Mantener el DNS autoritativo y los registros requeridos por los proveedores sin mover todavía el dominio público al nuevo Frontend.
6. Mantener Cloudflare DNS y Turnstile en sus niveles gratuitos; Turnstile permite hasta 20 widgets y desafíos ilimitados. Verificar Neubox y completar DNS/TLS. Documentar los pasos reproducibles y decisiones comprobadas en las guías correspondientes conforme se implementan.
7. Completar respaldo, restauración, alertas y rollback; verificar catálogo, correo, cuentas si se habilitan, accesibilidad manual, rendimiento y bloqueo de Checkout mediante peticiones directas y desde la interfaz. Autorizar después el cambio del dominio público y la indexación.

La configuración y aceptación de Stripe productivo quedan pendientes para una habilitación comercial posterior, después de resolver envíos y autorizar ventas. Los procedimientos siguientes se conservan para esa activación; sus pasos de pagos no bloquean la publicación inicial del catálogo con Checkout deshabilitado.

## Perfiles y separación de entornos

Los entornos operativos son Local y Production. Railway Staging se retiró después de la fase 09 y se eliminaron su base PostgreSQL y volumen; no lo usamos como destino de despliegue ni como requisito de Production. Durante la validación de fase 09, `srmictlan.com` apuntaba a Staging; el DNS actual no se ha verificado y el hostname no acredita Production. Antes de cualquier corte, confirmamos el DNS autoritativo y conectamos el dominio sólo a los servicios productivos aprobados.

### Estado observado al 13 de diciembre de 2026

- Railway Hobby muestra $0.00 de uso este ciclo, $5 de consumo incluido y el límite duro de $20 sin cambios. El proyecto `sr_del_mictlan` tiene un entorno `production` con un solo servicio llamado `sr_del_mictlan`, sin dominio público y sin despliegue exitoso. El build más reciente, del 26 de noviembre sobre el commit `46ef969`, falló al preparar Railpack; sus logs exceden la retención de 7 días. El servicio no tiene Root Directory configurado y usa Railpack por defecto; como el repositorio no tiene `package.json` en la raíz, esta configuración probablemente explica el fallo, pero se debe confirmar en el siguiente build. El servicio sigue conectado a `develop`, pero desactivamos el auto deploy para impedir nuevos despliegues desde esa rama. No se observan PostgreSQL, Backend, Worker ni job de respaldo en ese entorno.
- `develop` y `origin/develop` coinciden en `46ef9698a785e2d9bf4fb887ea66cc8afff6936d`; `main` está en `015a0cd92e87a76a91bc178e98d9abe938158df9`. `main` es ancestro y `develop` tiene 128 commits de avance. No hay PR abiertos. GitHub Actions reporta CI exitoso para `46ef969` el 26 de noviembre y CodeQL programado exitoso el 7 de diciembre; el candidato necesita checks frescos en el PR de release.
- Healthchecks.io tiene `production-worker` (1 minuto/2 minutos de gracia) y `production-database-backup` (cron `0 8 * * *` UTC/60 minutos de gracia) con correo habilitado. El destinatario confirmó la recepción de los avisos `DOWN` y `UP` de una prueba temporal. Ninguno de los checks tiene pings reales hasta crear los servicios productivos. UptimeRobot sigue pendiente de los hostnames de Frontend y Backend.

Este inventario es una fotografía fechada. Antes de una operación de salida, vuelve a verificar el estado actual de ramas, PR, despliegues, consumo, hostnames y alertas.

| Perfil | Propósito | Datos y credenciales | Regla operativa |
|---|---|---|---|
| Local | Desarrollo en Compose, Mailpit por defecto, Resend opcional y Stripe de prueba | Base y `.env` locales; no reutilizamos secretos productivos | Aislamos datos remotos; Resend sólo envía correo externo si se activa expresamente |
| Staging | Entorno retirado después de la validación de fase 09 | Se eliminaron la base PostgreSQL y el volumen; la aceptación anterior se conserva como antecedente | No desplegar ni depender de Staging para preparar Production |
| Production | Servicio público y datos reales | Recursos y credenciales independientes; Checkout deshabilitado durante la preparación | Habilitamos tráfico, indexación y pagos sólo después de aceptar las puertas de salida |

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

## Secuencia de implementación

Avanza en orden y registra el resultado de cada puerta antes de seguir. Los comandos y cambios externos se ejecutan sólo durante una fase autorizada de implementación; este plan no los ejecuta.

### 0. Reconstruir el inventario vigente

- Seleccionar el proyecto y el entorno Railway de este repositorio. Confirmar servicios, base, hostnames y SHA antes de aplicar cambios.
- Leer la zona DNS actualmente autoritativa en Cloudflare y comparar apex, `www`, API, correo, Resend, verificaciones y cualquier registro de R2 con el inventario de Neubox y las pantallas de los proveedores.
- Confirmar que los buckets de medios Local, Staging y Production son independientes y que el bucket de respaldo PostgreSQL permanece privado.
- Confirmar si el dominio/subdominio de envío continúa verificado en Resend y si el webhook Stripe de prueba apunta al Backend del Staging actual.
- No borrar registros, webhooks ni buckets durante el inventario. Documentar qué registro está obsoleto y su reemplazo antes de editarlo.

**Puerta:** el inventario coincide con los paneles actuales de los proveedores, identifica la autoridad DNS y no incluye secretos.

### 1. Asegurar dominio y capa pública

1. Revisar en Neubox titularidad, acceso, renovación y nameservers configurados.
2. Tratar Cloudflare como DNS autoritativo sólo si la delegación pública lo confirma. Administrar los registros en una sola zona autoritativa; no editar una zona cPanel de Neubox si no es la activa.
3. Preparar los hostnames de frontend y API en Production con los valores exactos que Railway entregue. Mantener PostgreSQL y Worker sin hostname público.
4. Preservar MX, SPF, DKIM, DMARC y verificaciones de Resend. Revisar TLS de origen antes de activar proxy o controles que cambien el tráfico.
5. Decidir por separado las políticas de bots de Cloudflare (búsqueda, entrenamiento y agentes). Una política de Cloudflare no sustituye `robots.txt`, `noindex` ni la decisión de indexar la tienda.

**Puerta:** `srmictlan.com` y `www` llegan al destino productivo aprobado; TLS es válido; los registros de correo sobreviven; el resultado coincide con la decisión SEO y las políticas del borde están registradas.

### 2. Preparar los medios productivos

- Crear un bucket de medios distinto del bucket local/Staging y usar el dominio público aprobado para los recursos.
- Cargar y revisar el inventario de imágenes con claves estables; configurar el origen correspondiente en Frontend, Backend y Checkout.
- Mantener el bucket de medios público sólo para contenido destinado a visitantes. No guardar respaldos de PostgreSQL allí.

**Puerta:** las imágenes del catálogo y las que Stripe requiere responden por HTTPS desde el origen productivo, sin depender de `r2.dev` ni de credenciales de escritura en la aplicación.

### 3. Crear Railway Production

- Crear recursos independientes para `postgres`, `Backend`, `worker` y `Frontend`, junto con el job `database-backup` que define [POSTGRES-BACKUPS.md](../architecture/services/POSTGRES-BACKUPS.md).
- Mantener PostgreSQL y las tareas privadas en la misma región y usar la red privada de Railway entre servicios. La base no tendrá TCP Proxy público para el job de respaldo.
- Aplicar migraciones y verificar `/health`, origen del frontend, proxy a la API, Turnstile, catálogo y enlaces de correo.
- Mantener `CHECKOUT_ENABLED=false`, `ROBOTS_INDEXABLE=false` durante la preparación. No pegar claves Stripe live ni habilitar compras.
- Configurar secretos por servicio y entorno según [RAILWAY.md](../architecture/services/RAILWAY.md). No copiar valores resueltos de Staging a Production.

**Puerta:** el candidato, SHA, migraciones, salud y separación de recursos están identificados; Checkout no puede cobrar y la web no se declara indexable antes de la aceptación.

### 4. Configurar correo productivo

- Verificar el dominio/subdominio remitente de Production en Resend usando registros publicados en la zona autoritativa actual.
- Crear una clave exclusiva y limitarla al Worker. Probar enlaces de cuenta y comprobantes con destinatarios controlados durante una ventana autorizada.
- Verificar remitente, límites, eventos y logs sin exponer dirección, token, cuerpo, adjunto ni clave.

**Puerta:** los recorridos transaccionales llegan a bandejas de control y regresan a la URL de Production; el API no contiene `RESEND_API_KEY`.

### 5. Preparar pagos sin activar ventas — salida comercial posterior

Omitir este paso en la primera publicación del catálogo. Mantener `CHECKOUT_ENABLED=false` y comprobar el rechazo de creación/reintento de Checkout en Backend. Retomar la preparación siguiente cuando se defina la paquetería y se autorice la integración productiva de pagos.

- Crear/confirmar el webhook de Production con su dominio de Backend y eventos exactos, pero mantener Checkout deshabilitado.
- Primero comprobar el flujo con Stripe en modo test y claves test independientes. Una prueba de Staging anterior no acredita el endpoint de Production.
- Las claves live, webhook live, precios comerciales, primer pago real y habilitación de Checkout requieren autorización explícita y revisión final.

**Puerta:** los pagos test llegan al Backend productivo, sólo el webhook firmado confirma pedidos y Stripe no está en modo live antes de la autorización.

### 6. Habilitar y probar respaldos PostgreSQL

Implementar el plan de [pg_dump externo](../architecture/services/POSTGRES-BACKUPS.md) antes de aceptar datos reales. La meta es un dump diario (cada 24 horas) cifrado en un bucket privado de R2, con restauración aislada demostrada. El cron se ejecuta en Railway, pero los archivos se almacenan fuera del producto de respaldos de Railway.

**Puerta:** existe al menos un archivo válido fuera de Railway, alerta de fallo/omisión, restauración de prueba y evidencia de costo estimado, retención y tiempos de recuperación. No confundir cron configurado con recuperación probada.

### 7. Aceptar calidad y preparar salida

Seguir el flujo definido en [QUALITY-AND-RELEASE.md](../quality/QUALITY-AND-RELEASE.md): checks del mismo SHA, recorridos funcionales autorizados, accesibilidad, rendimiento, seguridad pasiva, monitoreo, respaldo y recuperación. No condicionar la aceptación a una revisión visual de correo en iPhone.

Repetir Lighthouse móvil con el dominio final y condiciones comparables. La excepción aceptada en Staging para el LCP no acredita por sí sola el rendimiento de Production: comparar la nueva mediana con el objetivo de 2.5 s y resolver la desviación o solicitar una aceptación expresa para ese entorno antes de la salida.

**Puerta:** no hay hallazgos críticos/altos confirmados sin resolver; hay evidencia del commit y ambiente evaluados, restauración, rollback y aprobación del responsable.

### 8. Abrir al público

Sólo tras aceptar las puertas aplicables a la salida autorizada: habilitar la indexación pública, cambiar los controles SEO y comunicar el dominio canónico. La publicación inicial conserva `CHECKOUT_ENABLED=false`; no activa Stripe live. La habilitación comercial posterior exige completar el paso 5 y autorizar explícitamente pagos reales y Checkout. Conservar fecha, SHA, configuración aprobada y plan de reversión en el registro de salida; resumir en el roadmap el resultado de la fase y los bloqueos importantes.

## Reglas de operación

- Registrar en el roadmap el estado de cada entorno cuando afecte la aceptación o la preparación de Producción. Conservar las fechas de verificación y los SHA detallados en los registros del despliegue; mantener las plantillas de Staging y Production separadas.
- No incluir contraseñas, API keys, secretos de webhook, DSN completos, tokens R2 ni capturas con esos valores.
- Al habilitar Production, resumir en el roadmap el resultado de la salida y conservar la separación del hostname de marca entre los entornos.
