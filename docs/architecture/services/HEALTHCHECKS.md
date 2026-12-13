# Señales de procesos con Healthchecks.io

## Propósito y límites

Healthchecks.io recibe señales periódicas de procesos y avisa si una señal se retrasa o falla. No consulta páginas ni endpoints HTTP; la disponibilidad del Frontend y Backend se comprueba desde fuera con UptimeRobot.

Usamos Healthchecks.io Hobbyist, gratuito, con hasta 20 controles y 100 registros por control. El canal de correo permite avisos de estado sin contratar SMS, llamadas ni el plan Supporter. Consulta [planes y límites](https://healthchecks.io/pricing/) y [configuración de avisos](https://healthchecks.io/docs/configuring_notifications/).

## Controles de Production

En el proyecto de Production, configura el correo de alertas y crea estos dos controles:

| Control | Frecuencia | Gracia inicial | Señal |
|---|---:|---:|---|
| `production-worker` | 1 minuto | 2 minutos | El Worker envía una señal después de guardar correctamente su latido PostgreSQL. |
| `production-database-backup` | Cron `0 8 * * *` UTC | 60 minutos | El job envía inicio, éxito o fallo durante la copia cifrada. |

El Worker guarda un latido en PostgreSQL cada 10 segundos y, si se guarda correctamente, envía como máximo una señal a Healthchecks por minuto. Esto confirma que el proceso puede hablar con PostgreSQL; no confirma que la cola esté vacía ni que Resend haya entregado todos los correos. Para detectar retraso de cola o errores de entrega, revisa además la antigüedad de trabajos pendientes y los resultados del transporte de correo.

El job de respaldo envía `/start` al comenzar, `/fail` si termina con error y la señal de éxito sólo después de ejecutar `pg_dump`, validar el dump, cifrarlo, subirlo a R2, descargarlo y verificar su checksum. Esta señal confirma esa ejecución y la integridad del objeto transferido; no sustituye una restauración completa de prueba. La gracia de respaldo es inicial y debe ajustarse después de medir varias ejecuciones reales, sin exceder la ventana del siguiente cron.

Guarda las URLs de ping únicamente en `HEALTHCHECKS_WORKER_PING_URL` y `HEALTHCHECKS_BACKUP_PING_URL` de sus servicios Railway. Son credenciales de escritura: no las registres en Git, capturas, alertas ni logs. No uses la misma URL para más de un control.

## Prueba y respuesta

Antes de aceptar Production, verifica que cada control reciba su señal correcta y que el canal de correo entregue el aviso. Para probar fallo, usa un control temporal separado y una señal `/fail`; no detengas el Worker ni provoques el fallo de un respaldo real.

- **Worker sin señal:** revisar primero `Backend → /health`, conectividad PostgreSQL y logs/despliegue del Worker en Railway. Recuperar el proceso después de corregir la causa.
- **Respaldo fallido o atrasado:** revisar ejecución Cron, conexión privada a PostgreSQL, logs del job, credencial/bucket R2 y cuotas. No eliminar la última copia válida como medida de recuperación.

Healthchecks conserva como máximo 100 registros por control en Hobbyist. El estado y el aviso de caída son operativos; esta retención no sustituye el registro mensual de incidentes.

Consulta el [runbook maestro de Producción](../../operations/PRODUCTION-RUNBOOK.md) y la guía de [respaldo y restauración](POSTGRES-BACKUPS.md) para la respuesta completa.
