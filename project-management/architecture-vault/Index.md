# Arquitectura del consultorio

[[Database/Modelo|Modelo]] · [[Dependencies/Imports|Imports]] · [[Dependencies/AcoplamientoYCobertura|Acoplamiento y Cobertura]] · [[Flows/Consumidores|Consumidores]] · [[Flows/FlujosDeInformacion|Flujos de Información]]

Mapa extraído de `app/`, `lib/` y `config/`. Regenerar desde la raíz con `node scripts/update-architecture-vault.mjs`. Tras renombrar o retirar módulos, revisar sus notas anteriores.

## Páginas

- `/ingresar` [[Frontend/app · ingresar · page|app/ingresar/page.tsx]]
- `/mi-cita/[token]` [[Frontend/app · mi-cita · token · page|app/mi-cita/[token]/page.tsx]]
- `/mi-cita` [[Frontend/app · mi-cita · page|app/mi-cita/page.tsx]]
- `/` [[Frontend/app · page|app/page.tsx]]
- `/panel/agenda` [[Frontend/app · panel · agenda · page|app/panel/agenda/page.tsx]]
- `/panel/citas` [[Frontend/app · panel · citas · page|app/panel/citas/page.tsx]]
- `/panel/clinica` [[Frontend/app · panel · clinica · page|app/panel/clinica/page.tsx]]
- `/panel/mensajes` [[Frontend/app · panel · mensajes · page|app/panel/mensajes/page.tsx]]
- `/panel/pacientes` [[Frontend/app · panel · pacientes · page|app/panel/pacientes/page.tsx]]
- `/panel` [[Frontend/app · panel · page|app/panel/page.tsx]]
- `/panel/pagos` [[Frontend/app · panel · pagos · page|app/panel/pagos/page.tsx]]
- `/privacidad` [[Frontend/app · privacidad · page|app/privacidad/page.tsx]]
- `/reservar` [[Frontend/app · reservar · page|app/reservar/page.tsx]]
- `/servicios/[servicio]` [[Frontend/app · servicios · servicio · page|app/servicios/[servicio]/page.tsx]]

## Endpoints

- `GET /api/catalogo` [[APIs/app · api · catalogo · route|app/api/catalogo/route.ts]]
- `GET /api/disponibilidad/proxima` [[APIs/app · api · disponibilidad · proxima · route|app/api/disponibilidad/proxima/route.ts]]
- `GET /api/disponibilidad` [[APIs/app · api · disponibilidad · route|app/api/disponibilidad/route.ts]]
- `GET, POST /api/panel/agenda` [[APIs/app · api · panel · agenda · route|app/api/panel/agenda/route.ts]]
- `POST /api/panel/asignaciones` [[APIs/app · api · panel · asignaciones · route|app/api/panel/asignaciones/route.ts]]
- `GET /api/panel/citas` [[APIs/app · api · panel · citas · route|app/api/panel/citas/route.ts]]
- `GET /api/panel/clinica/[id]/adjuntos/[attachmentId]` [[APIs/app · api · panel · clinica · id · adjuntos · attachmentId · route|app/api/panel/clinica/[id]/adjuntos/[attachmentId]/route.ts]]
- `POST /api/panel/clinica/[id]/adjuntos` [[APIs/app · api · panel · clinica · id · adjuntos · route|app/api/panel/clinica/[id]/adjuntos/route.ts]]
- `GET, POST /api/panel/clinica/[id]` [[APIs/app · api · panel · clinica · id · route|app/api/panel/clinica/[id]/route.ts]]
- `GET, POST /api/panel/mensajes` [[APIs/app · api · panel · mensajes · route|app/api/panel/mensajes/route.ts]]
- `GET, POST /api/panel/pacientes` [[APIs/app · api · panel · pacientes · route|app/api/panel/pacientes/route.ts]]
- `GET /api/panel/pagos/[id]/comprobante` [[APIs/app · api · panel · pagos · id · comprobante · route|app/api/panel/pagos/[id]/comprobante/route.ts]]
- `GET, POST /api/panel/pagos` [[APIs/app · api · panel · pagos · route|app/api/panel/pagos/route.ts]]
- `GET /api/reniec` [[APIs/app · api · reniec · route|app/api/reniec/route.ts]]
- `GET, POST /api/reservas/[token]` [[APIs/app · api · reservas · token · route|app/api/reservas/[token]/route.ts]]
- `GET, POST /api/reservas` [[APIs/app · api · reservas · route|app/api/reservas/route.ts]]
- `GET, POST, DELETE /api/sesion` [[APIs/app · api · sesion · route|app/api/sesion/route.ts]]
