# Disponibilidad HTTP con UptimeRobot

## Propósito y límites

UptimeRobot consulta servicios desde fuera de Railway y envía un aviso por correo cuando una URL deja de responder. Usamos el plan Free: hasta 50 monitores, consultas cada 5 minutos y avisos por correo; no requiere tarjeta. Consulta [planes y precios](https://uptimerobot.com/pricing/) y [monitoreo gratuito](https://uptimerobot.com/free-uptime-monitoring/).

## Monitores de Production

Crea un grupo `Production` con dos monitores HTTPS. Usa primero los hostnames públicos generados por Railway; después del corte aprobado, cambia las URLs al dominio canónico y vuelve a comprobar que el monitor responde correctamente.

| Monitor | URL | Resultado esperado |
|---|---|---|
| `production-frontend` | `https://<frontend-production-hostname>/` | HTTP 2xx/3xx |
| `production-backend-health` | `https://<backend-production-hostname>/health` | HTTP 200; la API devuelve `status: ok` y `database: connected` |

El Frontend y la API son públicos; PostgreSQL y Worker permanecen privados y no se exponen para monitoreo. `/health` devuelve HTTP 503 cuando no puede consultar PostgreSQL, por lo que el control detecta fallos de base además de caídas del proceso.

Configura avisos por correo al destinatario acordado. Mantén el intervalo de 5 minutos del plan gratuito. No habilites funciones o planes pagos para reducir el intervalo.

## Prueba y respuesta

Cuando existan los hostnames productivos, comprueba que ambos monitores queden `Up` y valida la entrega de un aviso de prueba a la dirección configurada. No uses el hostname histórico de Staging ni el dominio canónico hasta verificar que apunten a Production.

- **Frontend abajo:** revisar el despliegue y logs del servicio Frontend, su configuración y estado DNS/TLS.
- **API `/health` abajo:** revisar el servicio Backend, su salida de `/health`, PostgreSQL y el despliegue más reciente.

Consulta el [runbook maestro de Producción](../../operations/PRODUCTION-RUNBOOK.md) para recuperación, rollback y criterios de salida.
