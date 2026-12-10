# SCRUM-34 · Validar confirmación visual y háptica en dispositivo físico (RF-03)

**Responsable:** Pablo Osorio Valencia (QA)
**Historia relacionada:** SCRUM-32 · Pantalla de confirmación y vibración háptica

## Alcance

RF-03 pide que, al escanear un tag, la persona reciba una confirmación clara en pantalla y una vibración. La respuesta debe distinguir una toma registrada de un intento duplicado, para evitar una doble dosis. La app decide qué mostrar según la respuesta de `POST /doses/scan`.

| Respuesta del backend | Qué debe mostrar la app |
| --- | --- |
| `201` con `status: "TAKEN"` | Confirmación de toma registrada, con el medicamento y la hora, y vibración de éxito |
| `409` con `status: "DUPLICATE_WARNING"` | Advertencia de dosis ya tomada en el último minuto, con una vibración distinta a la de éxito |
| `404` con `status: "USER_NOT_FOUND"` | Error de usuario, sin vibración de éxito |
| `400` o error de servidor | Mensaje de error; nunca una confirmación de toma |

El backend ya garantiza estas respuestas con las pruebas e2e de `test/doses-scan.e2e-spec.ts` (201, 400, 404 y 409). Lo que falta validar es la app en el teléfono.

## Casos manuales en dispositivo físico

**Precondiciones:** app instalada en un teléfono Android con NFC y vibración activa, usuario de prueba `00000000-0000-4000-8000-000000000001` en la base, backend de QA accesible y 2 tags NFC configurados.

| ID | Caso | Pasos | Resultado esperado |
| --- | --- | --- | --- |
| RF03-01 | Toma registrada | Escanear un tag que no se ha usado en el último minuto. | Pantalla de confirmación con el nombre del medicamento y la hora; vibración de éxito; la toma aparece en el backend como `TAKEN`. |
| RF03-02 | Escaneo duplicado | Escanear el mismo tag antes de que pase 1 minuto. | Pantalla de advertencia visualmente distinta (color, ícono y texto); vibración diferente a la de éxito; en el backend queda un `DUPLICATE_WARNING` y la toma original no cambia. |
| RF03-03 | Nueva toma pasado el minuto | Esperar más de 60 s y escanear el mismo tag. | Confirmación de toma registrada, igual que RF03-01. |
| RF03-04 | Otro medicamento seguido | Escanear el tag A y enseguida el tag B. | Ambos muestran confirmación de toma registrada. |
| RF03-05 | Usuario inexistente | Configurar en la app un usuario que no existe y escanear. | Mensaje de error de usuario; sin pantalla ni vibración de éxito. |
| RF03-06 | Backend caído | Detener el backend de QA y escanear con red activa. | Mensaje de error de conexión; nunca la pantalla de toma registrada. |
| RF03-07 | Teléfono en silencio | Poner el teléfono en modo silencio o con la vibración del sistema apagada y escanear. | La confirmación visual aparece igual; la ausencia de vibración no bloquea el flujo. |
| RF03-08 | Legibilidad | Revisar la confirmación y la advertencia con brillo bajo y con el tamaño de letra del sistema al máximo. | El resultado se entiende sin leer el detalle: textos legibles y colores con buen contraste; coincide con los mockups aprobados. |
| RF03-09 | Lectura NFC fallida | Retirar el teléfono del tag antes de terminar la lectura. | La app pide repetir el escaneo; no se envía nada al backend. |

## Evidencia

Cada caso ejecutado se adjunta en AIO Tests con captura de pantalla o video corto, como pide el checklist de PR del repositorio móvil.

## Registro de ejecución

| Ejecución | Fecha | Dispositivo | Versión de la app | Resultado |
| --- | --- | --- | --- | --- |
| Contrato del backend (201, 400, 404, 409) | 10 dic 2026 | CI / local | — | En verde en `npm run test:e2e` |
| Casos manuales RF03-01 a RF03-09 | | | | Se ejecutan cuando SCRUM-32 esté en QA |
