# Roadmap

Este documento resume el resultado principal y la aceptación de cada fase, junto con decisiones y riesgos que afectan el lanzamiento. No es una bitácora de herramientas, cambios ni implementaciones. Los procedimientos reproducibles viven en las guías enlazadas; aquí conservamos sólo evidencia de alto impacto que explica una decisión o bloquea la aceptación.

El alcance aprobado está en [MVP_SCOPE.md](MVP_SCOPE.md), las decisiones transversales en [AGENTS.md](../AGENTS.md) y el comportamiento de cada módulo en sus contratos de `docs/contracts/`.

| Fase | Resultado | Estado |
|---|---|---|
| 00 · Repositorio | GitHub y base documental | Completada |
| 01 · Entorno local y Docker | Stack local reproducible y CI básico | Completada |
| 02 · Alcance y arquitectura | Alcance MVP y contratos transversales | Completada |
| 03 · Landing, catálogo y medios | Tienda pública y entrega de imágenes | Completada |
| 04 · Cuentas y perfil | Registro, sesión y administración de cuenta | Completada |
| 05 · Carritos | Carrito de invitado y cuenta | Completada |
| 06 · Checkout y pedidos | Pagos Stripe y órdenes confirmadas por webhook | Completada |
| 07 · Correo y PDF | Worker y mensajes transaccionales | Implementación local completada; integración externa validada en fase 08 |
| 08 · Staging | Despliegue e integración de proveedores | Completada; entorno retirado, base y volumen eliminados |
| 09 · Validación previa a Producción | Validación técnica de Staging | Completada con excepción de LCP |
| 10 · Producción | Catálogo público con Checkout deshabilitado y operación controlada | Desplegada; cierre operativo pendiente |

## Secuencia

```mermaid
flowchart LR
    p00["00 Repositorio"] --> p01["01 Docker y CI"] --> p02["02 Alcance y arquitectura"] --> p03["03 Tienda y medios"] --> p04["04 Cuentas"] --> p05["05 Carritos"] --> p06["06 Checkout y pedidos"] --> p07["07 Correo y PDF"] --> p08["08 Staging"] --> p09["09 Validación"] --> p10["10 Producción"]
```

## Hitos y alcance por fase

### 00. Repositorio — completada

- Repositorio público `sadamlg/sr_del_mictlan` con ramas `develop` y `main` y documentación base del proyecto.

### 01. Entorno local y Docker — completada

- Compose levanta Next.js, API Express, PostgreSQL, Prisma, Worker y Mailpit; CI cubre pruebas, ESLint, build y validaciones de Prisma.

### 02. Alcance y arquitectura — completada

- `docs/MVP_SCOPE.md` define el MVP y el repositorio establece sus decisiones transversales. Cada módulo concreta su contrato en la fase correspondiente.
- El navegador usa el proxy del Frontend hacia la API privada en entornos remotos; Stripe entrega webhooks al Backend por HTTPS.

### 03. Landing, catálogo y medios — completada

- La tienda contiene landing, tres fichas de catálogo, aviso de edad y contador de visitas. R2 aloja los medios públicos; la aplicación no necesita credenciales de escritura.
- La carga de medios es manual; Staging y Production mantienen buckets separados y Production usa un hostname propio.

### 04. Cuentas y perfil — completada

- Registro con validación de edad, confirmación por correo, inicio y restauración de sesión, recuperación de contraseña, perfil y Mis pedidos. La API valida Turnstile; la clave secreta permanece en Backend.
- El proxy del Frontend conserva la sesión y las cuentas se activan al confirmar el correo.

### 05. Carritos — completada

- Hay carritos de invitado y de cuenta. La transferencia es idempotente, el backend aplica precios actuales y no se reservan existencias.
- El webhook de pago elimina sólo las líneas compradas y conserva los cambios concurrentes del carrito.

### 06. Stripe Checkout y pedidos — completada

- La API crea sesiones alojadas de Checkout y confirma pedidos sólo mediante webhooks firmados. El procesamiento es idempotente y no almacena el número completo ni el CVC.
- La compra local usa el sandbox de Stripe. El backend confirma pedidos sólo mediante webhooks firmados e idempotentes; la aplicación no almacena datos completos de tarjeta.

### 07. Correo transaccional y PDF — implementación local completada

- PostgreSQL mantiene la cola transaccional; el Worker procesa confirmaciones de cuenta, recuperación y compras con PDF.
- Compose usa Mailpit de forma predeterminada; Resend local es opcional y Staging confirma la entrega externa. La [guía de Resend](architecture/services/RESEND.md) explica los perfiles y la separación de credenciales.

### 08. Staging — completada

- Durante esta fase Railway integró PostgreSQL, Backend, Worker y Frontend con los proveedores externos. Se aceptaron registro, correo, Turnstile, sesión, recuperación de contraseña y compra de prueba con Stripe; no se procesaron pagos reales. Después de la validación de fase 09, Staging se retiró y se eliminaron su base PostgreSQL y volumen para evitar ese consumo. No es un entorno operativo ni un requisito para Production. La [guía de Railway](architecture/services/RAILWAY.md) conserva los procedimientos de referencia.
- Durante la validación, `srmictlan.com` apuntaba al Frontend de Staging y no representaba Production. El destino DNS actual no se ha verificado; antes de cualquier corte, confirmar la zona autoritativa y conectar el dominio sólo a servicios productivos aprobados.

### 09. Validación previa a Producción — completada con excepción de LCP

**Resultado de fase:** El candidato de Frontend desplegado en Staging pasa CI; los cuatro servicios están en línea. `/health`, la no indexación, los encabezados y CSP se verificaron. Playwright/axe pasó con escrituras de prueba bloqueadas; en Chrome se comprobaron Turnstile real, registro, activación, recuperación, inicio de sesión y una compra de prueba con su recibo y PDF. La salida a Production sigue condicionada a los controles operativos y manuales indicados en la fase 10.

- Staging mantiene pagos en modo de prueba y `noindex`. CI ejecuta auditoría de dependencias, pruebas, lint, build, Playwright/axe, integración PostgreSQL y una restauración cifrada sintética. El límite por correo usa HMAC, por lo que rotar cookies no permite evadir la cuota; la validación de Staging también incluyó un límite breve por IP en Cloudflare. Esa aceptación no acredita por sí sola una regla equivalente en Production; consulta el estado de la zona en la fase 10. Backend tiene una réplica; los límites en memoria requieren almacenamiento compartido antes de escalar.
- La consulta de sesión empieza antes de hidratar, reutiliza una sola petición y respeta la URL de API configurada. Las fotos secundarias del catálogo conservan carga diferida y se revelan con transición de opacidad, eliminando el desfase del primer hover observado.
- ZAP revisó pasivamente 117 URL y no confirmó hallazgos críticos o altos. La revisión señaló cabeceras de aislamiento entre orígenes ausentes y CSP en respuestas 404 malformadas; la política efectiva de la landing y los recorridos pasan. Esta revisión pasiva no equivale a una prueba de penetración completa.
- R2 entrega los medios de Staging mediante su dominio propio con caché y sin indexación; el fondo móvil usa AVIF de aproximadamente 19 KB con alternativas WebP/PNG y conserva el encuadre. La serie de cierre de Lighthouse móvil (tres corridas, Lighthouse 13.6.0, Chrome 158 y perfil móvil con ralentización simulada, sin límite de CPU del contenedor) tiene medianas de 93/100 y LCP de 3.22 s. Aceptamos esta desviación de 0.72 s frente al objetivo de 2.5 s para cerrar la fase; el LCP sigue pendiente de mejora y seguimiento en Production. El tiempo observado en el equipo de medición no sustituye el LCP móvil simulado ni acredita experiencia de usuarios reales. Conservamos la presentación de las imágenes sin ocultar contenido para modificar la puntuación.
- El respaldo `pg_dump` cifra, transfiere, valida y restaura datos sintéticos en CI. Axe y la revisión manual de teclado en pedidos no encontraron bloqueo de foco. La revisión con lector de pantalla y zoom al 200% queda a cargo del responsable antes de la salida a Production.

### 10. Producción — desplegada; cierre operativo pendiente

**Objetivo y resultado esperado:** mantener el catálogo público e indexable en Production con recursos independientes y `CHECKOUT_ENABLED=false` mientras se define la paquetería. La bandera desactiva agregar a la canasta en la interfaz y bloquea la creación y el reintento de Checkout en Backend. Stripe live y las ventas pertenecen a una salida comercial posterior.

**Dependencias y aceptación:** Staging está retirado; la aceptación técnica de fase 09 sirve como antecedente, pero su excepción de LCP no se transfiere a Production. Mantener Railway Hobby y el límite duro de $20 USD por ciclo como reserva; el último uso consultado fue $0 y no se autorizó cambiar a Pro, habilitar overages ni contratar planes pagos. Usar las cuotas gratuitas de R2, Healthchecks.io, UptimeRobot, Resend, DNS y Turnstile, y revisar el consumo real si cambia el tráfico. Confirmar la ejecución diaria del respaldo cifrado, una restauración aislada con RTO registrado, alertas y rollback. La captura compartida de Lighthouse en Production muestra 99/100/96/100 (Performance/Accessibility/Best Practices/SEO), pero faltan condiciones reproducibles y LCP de campo; completar también la revisión manual de accesibilidad. Mantener Checkout bloqueado y verificar salud, correo, medios, monitoreo y separación de entornos. La promoción de `develop` a `main` ocurre después de aceptar Production; el [runbook maestro](operations/PRODUCTION-RUNBOOK.md) conserva el estado y las puertas restantes.

**Avance actual:** Production tiene Frontend, Backend, PostgreSQL, Worker y el servicio Cron `database-backup`; el catálogo y los medios de R2 están publicados, y la landing tiene indexación habilitada. Turnstile de Production se probó, el dominio remitente de Resend está verificado y se confirmó la entrega del correo de cuenta. `CHECKOUT_ENABLED=false` y Stripe permanece en modo test. Healthchecks recibe el latido del Worker; la configuración de respaldo y sus variables están presentes, pero el runbook no conserva todavía evidencia suficiente de restauración/RTO. La revisión de variables registró nombres y presencia, nunca valores secretos. Cloudflare tiene activo Managed Ruleset y Bot Fight Mode según el panel/confirmación del responsable; una exportación de eventos mostró sondeos automatizados bloqueados o desafiados, sin falso positivo claro. No se confirmó una regla de rate limiting ni un challenge global; la regla de caché observada apunta a medios de Staging y no acredita caché específica de Production. UptimeRobot, la revisión manual de accesibilidad, LCP reproducible y rollback siguen pendientes de evidencia; la captura de Lighthouse compartida muestra 99/100/96/100. El PR #61, con el límite de escrituras de visitas y la corrección del logotipo del correo, sigue abierto hacia `develop` con CI y CodeQL aprobados; aún no se integra ni se cuenta como desplegado. La guía [runbook](operations/PRODUCTION-RUNBOOK.md) detalla esta fotografía y las puertas restantes.
