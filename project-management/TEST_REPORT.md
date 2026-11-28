# Informe de Pruebas QA Independiente (TEST_REPORT) — A01

- **Proyecto:** Consultorio Dental Gómez Delgado (`consultorio-dental` v1.0.1)
- **Rama / Base auditada:** `pleco-qa` sobre `4efafc2` (`789b52b`)
- **Fecha de corte:** 2026-11-28
- **Entorno de ejecución:** Windows, Node.js v26.12.1, npm 11.20.0, Next.js 16.4.6 (`NODE_ENV=production`), PGlite 0.6.0 en `DENTAL_DATA_DIR` temporal privado, Chromium Playwright 1.65.1 (`workers: 1`), servidor QA privado en `http://127.0.0.1:3321` con tráfico externo bloqueado y `/api/reniec` simulado en `503`.
- **Alcance:** Auditoría independiente de solo pruebas y documentación (cero cambios en código funcional `app/`, `lib/`, `config/`). Seguridad evaluada por revisión estática, pruebas convencionales de controles y regresión aislada (sin exploits, fuzzing ni escaneos activos).

---

## 1. Resumen ejecutivo y métricas

| Frente / Suite | Ejecutadas | Aprobadas | Fallidas | Timeout | Código salida | Evidencia saneada |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Playwright `QA` (`tests/qa/baseline.spec.ts`) | 15 | 6 | 8 | 1 | 1 | [qa-baseline.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log) |
| Playwright `qa-audit` (`tests/qa/audit-extra.spec.ts`) | 11 | 6 | 5 | 0 | 1 | [qa-baseline.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log) |
| Playwright `legacy-api` (`tests/e2e/bugs.spec.ts`, selección segura) | 5 | 5 | 0 | 0 | 0 | [qa-baseline.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log) |
| Playwright `legacy-ui` (`tests/e2e/functionality.spec.ts`, selección segura) | 2 | 2 | 0 | 0 | 0 | [qa-baseline.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log) |
| **Total Playwright (servidor privado `:3321`)** | **33** | **19** | **13** | **1** | **1** | [qa-baseline.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log) |
| Integración (`npm.cmd run verify` · `scripts/verify-local.mjs`) | 8 grupos | 8 grupos | 0 | 0 | 0 | [qa-verify-local.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-verify-local.log) |
| Lint (`npm.cmd run lint`) | 1 | 1 | 0 | 0 | 0 | [qa-static-checks.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-static-checks.log) |
| Typecheck (`npm.cmd run typecheck`) | 1 | 1 | 0 | 0 | 0 | [qa-static-checks.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-static-checks.log) |

**Desglose de las `13` fallidas y `1` timeout en Playwright (`33` casos):**
- **Línea base `QA` (8 fallos + 1 timeout):**
  - `SEC-01-off`, `SEC-01-config` → [`SEC-01`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/BUG_TRACKER.md) (P0: egreso no configurado a `api.apis.net.pe`).
  - `FE-01` (línea 15, timeout de login frío >5 s → `OPS-01`) + `QA-FE01-R` en `qa-audit` (línea 81, reproducción real de sobrescritura de ficha → `FE-01` P0).
  - `FE-02-reserva`, `FE-02-directorio`, `FE-02-historia` → `FE-02` (P1: respuesta tardía RENIEC sobrescribe edición posterior).
  - `FE-03` → `FE-03` (P1: confirmación falsa de copia al portapapeles).
  - `QA-C01` → `FE-04` (P1: promesa de bloqueo en Paso 1 sin retención en servidor).
  - `QA-N02` → `QA-N02-GAP` (P2: `NextAppointment` ausente en `/`).
- **Candidatos adicionales en `qa-audit` (4 fallos nuevos + `QA-FE01-R`):**
  - `QA-SEC02` (línea 454) → `SEC-02` (P1: cuentas/accesos demo sembrados y habilitados en `NODE_ENV=production` sin opt-in).
  - `QA-BE01-PAC` (línea 480) → `BE-01` (P1: edición de paciente con `id` permite DNI duplicado con `200`).
  - `QA-BE01-HIS` (línea 504) → `BE-01-CLI` (P2, asignado a A03: `action=history` en `lib/clinical.ts` actualiza `patients.dni` con DNI duplicado sin `409`).
  - `QA-BE02-RL` (línea 519) → `BE-02` (P1: `lib/request-limit.ts` confía en `x-forwarded-for` spoofeado).
- **Aprobadas (`19` casos Playwright + `8/8` grupos `verify-local`):**
  - `QA-N01`, `QA-N03`, `QA-R-Recepción`, `QA-R-Odontología`, `QA-R-Administración`, `QA-I01`, `QA-S01`, `QA-H01`, `QA-F01`, `QA-O01`, `QA-P01`, `QA-R01`, `legacy-api` (`5/5`), `legacy-ui` (`2/2`).

---

## 2. Inspección de suites existentes, selección segura y exclusiones

El [`playwright.config.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/playwright.config.ts) raíz apunta por defecto a `http://127.0.0.1:3000` con `reuseExistingServer: true`, lo que implica riesgo de reutilizar un servidor desconocido o con base de datos compartida. Por ello, QA operó exclusivamente mediante [`tests/qa/run.mjs`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/run.mjs), [`tests/qa/server.mjs`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/server.mjs) y [`tests/qa/playwright.config.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/playwright.config.ts) en puerto privado `3321` con `DENTAL_DATA_DIR` temporal, `workers: 1`, proxy de bloqueo saliente y `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`.

| Suite heredada | Casos totales | Seleccionados en QA | Excluidos y justificación |
| --- | ---: | ---: | --- |
| [`tests/e2e/bugs.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/bugs.spec.ts) | 10 | 5 (`L45`, `L54`, `L64`, `L108`, `L138`) | `L4`, `L21` cubiertos de forma ampliada por `QA-N03`; `L26` usa fecha fija `2026-12-15`; `L77` crea reservas con fecha fija sin cancelarlas (`QA-I01`/`QA-C01` limpian su estado); `L163` usa fechas fijas y deja estado de sesión/bloqueos sin aislamiento. |
| [`tests/e2e/functionality.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/functionality.spec.ts) | 7 | 2 (`L21`, `L33`) | `L4` cubierto por `QA-H01`; `L43` y `L97` crean citas/selecciones sin limpieza (`QA-N01` y `QA-F01` cancelan en `finally`); `L114` cubierto por `QA-R-*` y `QA-P01`; `L131` escribe PNG en `reports/screenshots/` y muta permanentemente `paciente-demo-1`. |
| [`tests/e2e/fault-tolerance-citas.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/fault-tolerance-citas.spec.ts) | 2 | 0 | `L19` inserta paciente con payload XSS en BD compartida (reemplazado por `QA-F01` en BD temporal y cancelado); `L75` envía 22 peticiones contra `/api/reniec`, stubbed a `503` en `server.mjs`. |
| [`tests/e2e/audit-security-links.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/audit-security-links.spec.ts) | 4 | 0 | `L4` usa fecha fija `2026-12-29`; `L75` crea paciente sintético sin limpieza; `L174` realiza fuzzing/mutación sobre `paciente-demo-1` (excluido por regla de no fuzzing); `L240` fija `http://127.0.0.1:3000` en línea 274 (reemplazado por `QA-S01`). |
| [`tests/e2e/visual.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/visual.spec.ts) | 2 | 0 | Genera capturas PNG en `reports/screenshots/` y evalúa layout CSS fuera del alcance funcional/seguridad A01. |

---

## 3. Inventario de rutas, APIs y matriz de roles

### 3.1 Páginas App Router (`14` páginas + `not-found`, `robots.txt`, `sitemap.xml`)

| Ruta | Archivo | Acceso | Guard / Comportamiento verificado |
| --- | --- | --- | --- |
| `/` | [`app/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/page.tsx) | Público | Portada, sin enlaces a `/ingresar` o `/panel` (`QA-H01` PASS). Ausencia de `<NextAppointment />` (`QA-N02-GAP`). |
| `/servicios/[servicio]` | [`app/servicios/[servicio]/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/servicios/%5Bservicio%5D/page.tsx) | Público | Catálogo estático (`evaluacion`, `limpieza`, `control`); desconocido devuelve `404` (`dynamicParams = false`). |
| `/reservar` | [`app/reservar/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/page.tsx) | Público | Flujo de 3 pasos con confirmación directa (`confirmNow: true`). |
| `/mi-cita` | [`app/mi-cita/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/mi-cita/page.tsx) | Público | Guía informativa para acceder mediante enlace personal. |
| `/mi-cita/[token]` | [`app/mi-cita/[token]/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/mi-cita/%5Btoken%5D/page.tsx) | Público (token) | `noindex`, `no-referrer`; consulta, reprograma o cancela hasta inicio de cita; expira 24 h tras fin. |
| `/privacidad` | [`app/privacidad/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/privacidad/page.tsx) | Público | Aviso de datos sintéticos y enlace de gestión. |
| `/ingresar` | [`app/ingresar/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/ingresar/page.tsx) | Público / Anónimo | Guard bidireccional en servidor: redirige a `/panel` (o `next` sanitizado) si ya hay sesión (`QA-S01` PASS). Expone accesos demo en prod (`SEC-02`). |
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
| `/api/reniec` | `GET` | `200`/`400` (`SEC-01` fuga externa) | `200` | `200` | `200` |
| `/api/sesion` | `GET`, `POST`, `DELETE` | `GET` `{ user: null }`, `POST` login (`401`/`403` CSRF) | `200` | `200` | `200` |
| `/api/panel/agenda` | `GET`, `POST` | `401` | `200` | `200` propio (`403` cancel/create/reschedule/otro prof.) | `200` |
| `/api/panel/citas` | `GET` | `401` | `200` | `403` | `200` |
| `/api/panel/asignaciones` | `POST` | `401` | `200` | `403` | `200` |
| `/api/panel/pacientes` | `GET`, `POST` | `401` | `200` / `201` (`BE-01` en edición) | `GET` `200` asignados / `POST` `403` | `200` / `201` |
| `/api/panel/clinica/[id]` | `GET`, `POST` | `401` (sin auditoría anónima) | `403` (auditado) | `200`/`201` asignado; `403` ajeno; `404` inexistente | `200` / `201` + `audit[]` |
| `/api/panel/clinica/[id]/adjuntos` | `POST` | `401` | `403` | `201` asignado; `403` ajeno (`400` vacío, `415` magic bytes) | `201` |
| `/api/panel/clinica/[id]/adjuntos/[attachmentId]` | `GET` | `401` | `403` | `200` `attachment` asignado; `403` ajeno | `200` `attachment` |
| `/api/panel/pagos` | `GET`, `POST` | `401` | `200` / `201`; `403` `refund` | `403` | `200` / `201` + `refund` |
| `/api/panel/pagos/[id]/comprobante` | `GET` | `401` | `200` `attachment` | `403` | `200` `attachment` |
| `/api/panel/mensajes` | `GET`, `POST` | `401` | `200` | `403` | `200` |

---

## 4. Artefactos y logs saneados

- Registro de incidencias (12 campos obligatorios): [`project-management/BUG_TRACKER.md`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/BUG_TRACKER.md)
- Suite QA preservada y ampliada:
  - [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts) (conservada intacta)
  - [`tests/qa/audit-extra.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/audit-extra.spec.ts) (`11` pruebas nuevas de auditoría y regresiones aisladas)
  - [`tests/qa/playwright.config.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/playwright.config.ts) y [`tests/qa/reporter.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/reporter.ts)
- Evidencia saneada (sin credenciales, cookies, PII, tokens ni trazas sin depurar):
  - [`project-management/evidence/logs/qa-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log)
  - [`evidence/logs/qa-playwright.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log)
  - [`evidence/logs/qa-static-checks.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-static-checks.log)
  - [`evidence/logs/qa-verify-local.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-verify-local.log)

---

## 5. Siguiente acción

1. Atender incidencias P0 (`SEC-01`, `FE-01`), P1 (`SEC-02`, `FE-02`, `FE-03`, `FE-04`, `BE-01`, `BE-02`) y P2 (`BE-01-CLI` asignada a `A03`, `QA-N02-GAP`, `FE-05`) / P3 (`OPS-01`).
2. Transicionar los ítems corregidos en `BUG_TRACKER.md` a **`Pendiente verificación QA`** (nunca a `Cerrada` por el desarrollador) y reabrir la fase de validación independiente sobre `pleco-qa`.
