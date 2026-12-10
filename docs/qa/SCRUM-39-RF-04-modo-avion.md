# SCRUM-39 · Pruebas de desconexión y sincronización en Modo Avión (RF-04)

**Responsable:** Pablo Osorio Valencia (QA)
**Historia relacionada:** SCRUM-37 · Cola local offline y sincronización automática

## Alcance

RF-04 pide que un escaneo hecho sin conexión no se pierda. La app lo guarda en una cola local con la hora del dispositivo y lo envía al backend al recuperar la red. El backend debe registrar la toma con la hora real del escaneo y aplicar la ventana de duplicados de 60 s (RN-01) sobre esa hora (RN-03).

La prueba tiene dos partes:

1. **Automatizada (backend):** `test/offline-sync.e2e-spec.ts` simula la sincronización contra la API real. Corre en el CI con `npm run test:e2e`.
2. **Manual (dispositivo físico):** los casos de abajo, con la app instalada y tags NFC reales.

## Contrato que debe usar la app al sincronizar

| Campo | Valor |
| --- | --- |
| Endpoint | `POST /doses/scan` |
| Hora del escaneo | `clientTimestamp` en ISO 8601 (por ejemplo `2026-12-10T13:00:00.000Z`) |
| Respuesta toma registrada | `201` con `status: "TAKEN"` |
| Respuesta duplicado | `409` con `status: "DUPLICATE_WARNING"` |
| Hora futura (más de 5 s) | `400` con `status: "INVALID_CLIENT_TIMESTAMP"` |

**Hallazgo:** el caso 4 del plan en AIO Tests habla de `scannedAt`, pero el backend recibe la hora en `clientTimestamp`. Si la app envía `scannedAt`, el campo se descarta (`whitelist: true`) y el servidor usa la hora de sincronización, con lo que el caso 4 fallaría. Hay que alinear el nombre con Andrés antes de ejecutar las pruebas en el dispositivo.

## Cobertura automatizada (backend)

| Escenario | Resultado esperado |
| --- | --- |
| Escaneo offline sincronizado horas después | `201`; la toma queda con la hora del dispositivo |
| Ventana de duplicados | Se busca 60 s antes y después de `clientTimestamp` |
| Dos escaneos del mismo medicamento con 30 s de diferencia | Primero `201`, segundo `409`; el intento queda como `DUPLICATE_WARNING` |
| Dos escaneos con más de 1 minuto de diferencia | Ambos `201` |
| Cola enviada en desorden | El duplicado se detecta igual |
| Otro medicamento a la misma hora | `201` |
| Offline 30 s antes de una toma en línea | `409` |
| Offline de hace horas con una toma en línea reciente | `201` |
| Toma en línea después de sincronizar una de hace 20 s | `409` |
| Reenvío del mismo evento (la app no recibió la respuesta) | `409`; no se crea una segunda toma |
| `clientTimestamp` 10 minutos en el futuro | `400 INVALID_CLIENT_TIMESTAMP` |
| Reloj del celular adelantado 2 s | `201` (tolerancia de 5 s) |
| `clientTimestamp` que no es ISO 8601 | `400` indicando el campo |

## Casos manuales en dispositivo físico

**Precondiciones:** app instalada en un teléfono Android con NFC, usuario de prueba `00000000-0000-4000-8000-000000000001` en la base, backend de QA accesible y al menos 2 tags NFC con medicamentos distintos.

| ID | Caso | Pasos | Resultado esperado |
| --- | --- | --- | --- |
| RF04-01 | Escaneo guardado sin red | Activar Modo Avión. Escanear un tag. | La app confirma el escaneo como pendiente de sincronizar; no muestra error de red. |
| RF04-02 | Sincronización automática | Con un escaneo en cola, desactivar Modo Avión. | La cola se envía sola; la toma aparece en el backend con la hora del escaneo, no la de sincronización; la cola queda vacía. |
| RF04-03 | Varios medicamentos offline | En Modo Avión, escanear 2 tags distintos. Desactivar Modo Avión. | Ambos se registran (`201`) en orden cronológico y salen de la cola. |
| RF04-04 | Duplicado detectado offline | En Modo Avión, escanear el mismo tag 2 veces con menos de 60 s. Desactivar Modo Avión. | El servidor acepta el primero (`201`) y rechaza el segundo por duplicado (`409`) según la hora local del escaneo; ambos salen de la cola. |
| RF04-05 | La cola sobrevive al cierre de la app | En Modo Avión, escanear un tag. Cerrar la app por completo y abrirla. Desactivar Modo Avión. | El escaneo sigue en cola y se sincroniza. |
| RF04-06 | Red que se cae a mitad de la sincronización | Con 3 escaneos en cola, desactivar Modo Avión y volver a activarlo apenas empiece el envío. | Los eventos no confirmados siguen en cola; al volver la red se envían sin crear tomas dobles. |
| RF04-07 | Reloj del teléfono adelantado | Adelantar la hora del teléfono 10 minutos. Escanear en Modo Avión y desactivarlo. | El backend responde `400 INVALID_CLIENT_TIMESTAMP`; la app lo informa y no reintenta el evento en bucle. |

## Registro de ejecución

| Ejecución | Fecha | Dispositivo | Versión de la app | Resultado |
| --- | --- | --- | --- | --- |
| Pruebas automatizadas backend | 10 dic 2026 | CI / local | — | 13 de 13 casos en verde |
| Casos manuales RF04-01 a RF04-07 | | | | Se ejecutan cuando SCRUM-37 esté en QA |
