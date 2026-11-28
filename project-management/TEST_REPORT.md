# Informe de Pruebas QA Independiente (TEST_REPORT) — A01

- **Proyecto:** Consultorio Dental Gómez Delgado (`consultorio-dental` v1.0.1)
- **Rama / Base auditada:** `pleco-qa` sobre `4efafc2` (`789b52b`)
- **Fecha de corte:** 2026-11-28
- **Entorno de ejecución:** Windows, Node.js v26.12.1, npm 11.20.0, Next.js 16.4.6 (`NODE_ENV=production`), PGlite 0.6.0 en `DENTAL_DATA_DIR` temporal privado, Chromium Playwright 1.65.1 (`workers: 1`), servidor QA privado en `http://127.0.0.1:3321` con tráfico externo bloqueado y `/api/reniec` simulado en `503`.
- **Alcance:** Auditoría independiente de solo pruebas y documentación (cero cambios en código funcional). Pruebas de seguridad mediante revisión estática, controles convencionales y regresión aislada (sin exploits, fuzzing ni escaneos activos).

---

## 1. Resumen ejecutivo y métricas

| Frente / Suite | Ejecutadas | Aprobadas | Fallidas | Timeout | Código salida | Evidencia saneada |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Playwright `QA` (`tests/qa/baseline.spec.ts`) | 15 | 6 | 8 | 1 | 1 | [qa-playwright.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log) |
| Playwright `qa-audit` (`tests/qa/audit-extra.spec.ts`) | 7 | 6 | 1 | 0 | 1 | [qa-playwright.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log) |
| Playwright `legacy-api` (`tests/e2e/bugs.spec.ts`, selección segura) | 5 | 5 | 0 | 0 | 0 | [qa-playwright.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log) |
| Playwright `legacy-ui` (`tests/e2e/functionality.spec.ts`, selección segura) | 2 | 2 | 0 | 0 | 0 | [qa-playwright.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log) |
| **Total Playwright (servidor privado `:3321`)** | **29** | **19** | **9** | **1** | **1** | [qa-playwright.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log) |
| Integración (`npm.cmd run verify` · `scripts/verify-local.mjs`) | 8 grupos | 8 grupos | 0 | 0 | 0 | [qa-verify-local.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-verify-local.log) |
| Lint (`npm.cmd run lint`) | 1 | 1 | 0 | 0 | 0 | [qa-static-checks.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-static-checks.log) |
| Typecheck (`npm.cmd run typecheck`) | 1 | 1 | 0 | 0 | 0 | [qa-static-checks.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-static-checks.log) |

**Lectura de los fallos Playwright (`9 failed` + `1 timedOut`):**
- Todos los fallos en `QA` y `qa-audit` corresponden a **defectos reproducibles** registrados en [`BUG_TRACKER.md`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/BUG_TRACKER.md):
  - `SEC-01-off`, `SEC-01-config` → `BUG-001` (P0 Crítica: fuga externa no configurada en `/api/reniec`).
  - `FE-01` (línea 15, timeout de arranque en frío >5 s → `BUG-008`) y `QA-FE01-R` (línea 81, sobrescritura real al cambiar de paciente → `BUG-002` P0 Alta).
  - `FE-02-reserva`, `FE-02-directorio`, `FE-02-historia` → `BUG-003` (P1 Alta: respuesta tardía RENIEC pisa ediciones posteriores).
  - `FE-03` → `BUG-004` (P1 Media: confirmación falsa de copia al portapapeles).
  - `QA-C01` → `BUG-005` (P1 Alta: promesa falsa de bloqueo de horario en Paso 1 sin retención en servidor).
  - `QA-N02` → `BUG-006` (P2 Media: `NextAppointment` huérfano, ausente de `/`).
- Todas las pruebas de controles de sesión, cabeceras HTTP, formularios/XSS, resiliencia offline, roles/permisos, adjuntos, pagos, concurrencia en `/api/reservas`, `verify-local.mjs` y `legacy-api`/`legacy-ui` seleccionadas **aprobaron**.

---

## 2. Inspección de suites existentes, selección segura y exclusiones

El [`playwright.config.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/playwright.config.ts) raíz apunta por defecto a `http://127.0.0.1:3000` con `reuseExistingServer: true`, lo que implica riesgo de reutilizar un servidor desconocido o con base de datos compartida. Por ello, QA operó exclusivamente con [`tests/qa/run.mjs`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/run.mjs), [`tests/qa/server.mjs`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/server.mjs) y [`tests/qa/playwright.config.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/playwright.config.ts) en puerto privado `3321` con `DENTAL_DATA_DIR` temporal, `workers: 1`, proxy de bloqueo saliente y `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`.

| Suite heredada | Casos totales | Seleccionados en QA | Excluidos y justificación |
| --- | ---: | ---: | --- |
| [`tests/e2e/bugs.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/bugs.spec.ts) | 10 | 5 (`L45`, `L54`, `L64`, `L108`, `L138`) | `L4`, `L21` cubiertos de forma ampliada por `QA-N03`; `L26` usa fecha fija `2026-12-15`; `L77` crea reservas con fecha fija sin cancelarlas (`QA-I01`/`QA-C01` limpian su estado); `L163` usa fechas fijas y modifica estado de sesión/bloqueos sin aislamiento. |
| [`tests/e2e/functionality.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/functionality.spec.ts) | 7 | 2 (`L21`, `L33`) | `L4` cubierto por `QA-H01`; `L43` y `L97` crean citas/selecciones sin limpieza (`QA-N01` y `QA-F01` sí cancelan en `finally`); `L114` cubierto por `QA-R-*` y `QA-P01`; `L131` escribe PNG en `reports/screenshots/` y muta permanentemente `paciente-demo-1`. |
| [`tests/e2e/fault-tolerance-citas.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/fault-tolerance-citas.spec.ts) | 2 | 0 | `L19` inserta paciente con payload XSS en la BD compartida (reemplazado por `QA-F01` en BD temporal y cancelado); `L75` ejecuta ráfaga de 22 peticiones contra `/api/reniec`, stubbed a `503` en el servidor QA (`server.mjs`). |
| [`tests/e2e/audit-security-links.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/audit-security-links.spec.ts) | 4 | 0 | `L4` usa fecha fija `2026-12-29`; `L75` crea paciente sintético sin limpieza; `L174` realiza fuzzing/mutación sobre `paciente-demo-1` (fuera de alcance QA por regla de no fuzzing); `L240` fija `http://127.0.0.1:3000` en línea 274 (cubierto de forma portable por `QA-S01`). |
| [`tests/e2e/visual.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/visual.spec.ts) | 2 | 0 | Genera capturas PNG en `reports/screenshots/` y evalúa regresiones visuales CSS fuera del objetivo funcional/seguridad A01. |

---

## 3. Inventario de rutas, APIs y matriz de roles

### 3.1 Páginas App Router (`14` páginas + `not-found`, `robots.txt`, `sitemap.xml`)

| Ruta | Archivo | Acceso | Guard / Comportamiento |
| --- | --- | --- | --- |
| `/` | [`app/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/page.tsx) | Público | Portada, sin enlaces visibles a `/ingresar` o `/panel` (`QA-H01` PASS). Falta `<NextAppointment />` (`BUG-006`). |
| `/servicios/[servicio]` | [`app/servicios/[servicio]/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/servicios/%5Bservicio%5D/page.tsx) | Público | Catálogo estático (`evaluacion`, `limpieza`, `control`); desconocido devuelve `404` (`dynamicParams = false`). |
| `/reservar` | [`app/reservar/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/page.tsx) | Público | Flujo de 3 pasos con confirmación directa (`confirmNow: true`). |
| `/mi-cita` | [`app/mi-cita/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/mi-cita/page.tsx) | Público | Guía informativa para acceder mediante enlace personal. |
| `/mi-cita/[token]` | [`app/mi-cita/[token]/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/mi-cita/%5Btoken%5D/page.tsx) | Público (token) | `noindex`, `no-referrer`; consulta, reprograma o cancela hasta inicio de cita; expira 24 h tras fin. |
| `/privacidad` | [`app/privacidad/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/privacidad/page.tsx) | Público | Aviso de datos sintéticos y enlace de gestión. |
| `/ingresar` | [`app/ingresar/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/ingresar/page.tsx) | Público / Anónimo | Guard bidireccional en servidor: redirige a `/panel` (o `next` sanitizado) si ya hay sesión (`QA-S01` PASS). |
| `/panel` | [`app/panel/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/page.tsx) | `ADMIN`, `RECEPCION`, `ODONTOLOGO` | Protegido por `StaffLayout` SSR (`redirect("/ingresar")`). |
| `/panel/agenda` | [`app/panel/agenda/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/agenda/page.tsx) | `ADMIN`, `RECEPCION`, `ODONTOLOGO` | `ODONTOLOGO` limitado a su agenda y pacientes asignados. |
| `/panel/citas` | [`app/panel/citas/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/citas/page.tsx) | `ADMIN`, `RECEPCION` | UI muestra `Acceso restringido` para `ODONTOLOGO` (`QA-R-Odontología` PASS). |
| `/panel/pacientes` | [`app/panel/pacientes/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/pacientes/page.tsx) | `ADMIN`, `RECEPCION`, `ODONTOLOGO` | `ODONTOLOGO` solo ve pacientes asignados en solo lectura. |
| `/panel/clinica` | [`app/panel/clinica/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/clinica/page.tsx) | `ADMIN`, `ODONTOLOGO` | UI muestra `Acceso restringido` para `RECEPCION` (`QA-R-Recepción` PASS). |
| `/panel/pagos` | [`app/panel/pagos/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/pagos/page.tsx) | `ADMIN`, `RECEPCION` | UI muestra `Acceso restringido` para `ODONTOLOGO`. |
| `/panel/mensajes` | [`app/panel/mensajes/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/mensajes/page.tsx) | `ADMIN`, `RECEPCION` | Cola simulada de WhatsApp; UI muestra `Acceso restringido` para `ODONTOLOGO`. |

### 3.2 Endpoints API (`17` Route Handlers) y matriz de autorización verificada

| Endpoint | Métodos | Público / Anónimo | `RECEPCION` | `ODONTOLOGO` | `ADMIN` |
| --- | --- | --- | --- | --- | --- |
| `/api/catalogo` | `GET` | `200` | `200` | `200` | `200` |
| `/api/disponibilidad` | `GET` | `200` | `200` | `200` | `200` |
| `/api/disponibilidad/proxima` | `GET` | `200` (`400` servicio inválido) | `200` | `200` | `200` |
| `/api/reservas` | `GET`, `POST` | `200` / `201` (`400`/`409`/`413`/`415`/`403` CSRF) | `200` / `201` | `200` / `201` | `200` / `201` |
| `/api/reservas/[token]` | `GET`, `POST` | `200` (`404` inválido, `409` estado, `410` vencido) | `200` | `200` | `200` |
| `/api/reniec` | `GET` | `200`/`400` (`BUG-001` fuga externa) | `200` | `200` | `200` |
| `/api/sesion` | `GET`, `POST`, `DELETE` | `GET` `{ user: null }`, `POST` login (`401`/`403` CSRF) | `200` | `200` | `200` |
| `/api/panel/agenda` | `GET`, `POST` | `401` | `200` | `200` propio (`403` cancel/create/reschedule/otro prof.) | `200` |
| `/api/panel/citas` | `GET` | `401` | `200` | `403` | `200` |
| `/api/panel/asignaciones` | `POST` | `401` | `200` | `403` | `200` |
| `/api/panel/pacientes` | `GET`, `POST` | `401` | `200` / `201` (`409` DNI dup.) | `GET` `200` asignados / `POST` `403` | `200` / `201` |
| `/api/panel/clinica/[id]` | `GET`, `POST` | `401` (sin auditoría anónima) | `403` (auditado) | `200`/`201` asignado; `403` ajeno; `404` inexistente | `200` / `201` + `audit[]` |
| `/api/panel/clinica/[id]/adjuntos` | `POST` | `401` | `403` | `201` asignado; `403` ajeno (`400` vacío, `415` magic bytes) | `201` |
| `/api/panel/clinica/[id]/adjuntos/[attachmentId]` | `GET` | `401` | `403` | `200` `attachment` asignado; `403` ajeno | `200` `attachment` |
| `/api/panel/pagos` | `GET`, `POST` | `401` | `200` / `201`; `403` `refund` | `403` | `200` / `201` + `refund` |
| `/api/panel/pagos/[id]/comprobante` | `GET` | `401` | `200` `attachment` | `403` | `200` `attachment` |
| `/api/panel/mensajes` | `GET`, `POST` | `401` | `200` | `403` | `200` |

---

## 4. Resultados detallados por área auditada

| Frente | Cobertura ejecutada | Resultado observado | Incidencias asociadas |
| --- | --- | --- | --- |
| **Flujos normales de reserva y autogestión** | Selección día/horario, servicio 45 min (2 bloques), doctor único, confirmación directa, `.ics`, reprogramación, cancelación (`QA-N01`, `QA-F01`, `legacy-ui`, `verify-local`). | Aprobado. Cancelación y reprogramación funcionan con limpieza de estado y mensajes claros. | `BUG-005` (`QA-C01`), `BUG-004` (`FE-03`) |
| **Sesiones y guardias de navegación** | Redirección `/panel` -> `/ingresar`, sanitización `?next=`, redirección `/ingresar` autenticado, logout, cookie hex inexistente sin bucle (`QA-S01`, `QA-R-*`, `verify-local`). | Aprobado sin bucles ni fugas de panel. Primer login en BD fría tarda ~5.8 s (`FE-01` timeout a 5 s). | `BUG-008` |
| **Formularios y sanitización** | Validación cliente (`aria-invalid`), rechazo `400` por campos vacíos/teléfono/fecha imposible/bytes nulos, neutralización XSS en React (`QA-F01`, `legacy-api`). | Aprobado para validación y XSS. Fallan sobrescrituras asíncronas tras consulta RENIEC. | `BUG-003` (`FE-02-*`) |
| **Consola, red y cabeceras HTTP** | Navegación por 8 rutas públicas (`QA-N03`) y rutas de panel por rol (`QA-P01`): `pageerror=0`, `console.error=0`, `status>=500 = 0`; `Referrer-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Cache-Control: private, no-store`, `robots.txt`. | Aprobado en todas las rutas activas. `/api/reniec` realiza egresos no autorizados. | `BUG-001` (`SEC-01-*`), `BUG-006` (`QA-N02`) |
| **Modo offline y recuperación de errores** | Desconexión de red en `/reservar` (`QA-N01`) y `/mi-cita/[token]` (`QA-O01`), preservación de datos y recuperación al reconectar. | Aprobado. Errores `400/401/403/404/409/410/413/415` devuelven JSON limpio sin trazas SQL. | — |
| **Carreras y concurrencia** | Doble reserva simultánea (`QA-I01`, `verify-local`), `Idempotency-Key` en reservas y pagos (`QA-P01`), doble clic en `/reservar` (`QA-R01`), guardado clínico concurrente (`QA-FE01-R`), consulta RENIEC concurrente (`FE-02`). | Backend serializa correctamente citas y pagos (`[201, 409]`, idempotencia OK). Frontend falla en carreras de estado (`ClinicaPanel`, `RENIEC`, falta `useRef` submit lock). | `BUG-002`, `BUG-003`, `BUG-007` |
| **Aislamiento clínico, adjuntos y pagos** | Asignación por profesional, auditoría `READ_RECORD`/`WRITE_RECORD`/`UPLOAD_ATTACHMENT`, validación magic bytes PDF/PNG/JPG, saldos y devoluciones solo `ADMIN` (`QA-P01`, `verify-local`). | Aprobado en backend y flujo UI principal. | — |

---

## 5. Artefactos y pruebas añadidas por QA

- [`project-management/BUG_TRACKER.md`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/BUG_TRACKER.md): 8 incidencias documentadas con los 12 campos solicitados y estado `Abierta` (reservando `QA independiente pendiente`).
- [`tests/qa/audit-extra.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/audit-extra.spec.ts): 7 pruebas nuevas (`QA-FE01-R`, `QA-S01`, `QA-H01`, `QA-F01`, `QA-O01`, `QA-P01`, `QA-R01`).
- [`tests/qa/playwright.config.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/playwright.config.ts) y [`tests/qa/reporter.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/reporter.ts): ajuste de `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1` para habilitar resolución de loopback manteniendo bloqueo externo e integración del proyecto `qa-audit`.
- Evidencia saneada (sin credenciales, cookies, PII, tokens ni trazas sin depurar):
  - [`evidence/logs/qa-playwright.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log)
  - [`evidence/logs/qa-static-checks.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-static-checks.log)
  - [`evidence/logs/qa-verify-local.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-verify-local.log)

---

## 6. Siguiente acción recomendada

1. Priorizar corrección de bloqueantes P0: `BUG-001` (`app/api/reniec/route.ts`) y `BUG-002` (`app/panel/clinica/ClinicaPanel.tsx`).
2. Corregir incidencias P1 de interfaz y flujo de reserva: `BUG-003` (guardias RENIEC), `BUG-004` (estado de portapapeles) y `BUG-005` (mensaje de bloqueo en Paso 1).
3. Definir y alinear `BUG-006` (`NextAppointment` en portada vs documentación) y mejoras P2 (`BUG-007`, `BUG-008`).
4. Mover incidencias corregidas a estado `QA independiente pendiente` para habilitar la segunda ronda de verificación en esta misma rama.
