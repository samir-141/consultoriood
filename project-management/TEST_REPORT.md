# Informe de Pruebas QA Independiente (TEST_REPORT) — A01 (Baseline vs Final)

- **Proyecto:** Consultorio Dental Gómez Delgado (`consultorio-dental` v1.0.1)
- **Rama / Integración evaluada:** `pleco-qa` (`3195d35` tras `fb5bac2` integrando `pleco-backend`, `pleco-frontend`, `pleco-visual` y `1d705b3`)
- **Fecha de corte final:** 2026-11-28
- **Entorno de ejecución:** Windows, Node.js v26.12.1, npm 11.20.0, Next.js 16.4.6 (`NODE_ENV=production`), PGlite 0.6.0 en `DENTAL_DATA_DIR` temporal privado, Chromium Playwright 1.65.1 (`workers: 1`), servidor QA privado en `http://127.0.0.1:3321` (`DENTAL_DEMO_MODE=true`) + servidores temporales aislados `:3325` (sin `DENTAL_DEMO_MODE` para `QA-SEC02`) y `:3326` (hold vencido para `QA-BE02-CITAS`).
- **Alcance:** Solo pruebas y documentación QA independiente (cero modificaciones en `app/`, `lib/`, `config/`).

---

## 1. Comparativa de métricas (ANTES vs DESPUÉS)

| Frente / Suite | ANTES (`4b4e5e3`) | DESPUÉS (Final `fb5bac2` + QA) | Código salida final | Evidencia saneada |
| --- | --- | --- | ---: | --- |
| Playwright `QA` (`tests/qa/baseline.spec.ts`) | `15`: `6 passed`, `8 failed`, `1 timedOut` | **`15`: `15 passed`, `0 failed`, `0 timedOut`** | `0` | [qa-playwright-final.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-playwright-final.log) |
| Playwright `qa-audit` (`tests/qa/audit-extra.spec.ts`) | `11`: `6 passed`, `5 failed` | **`13`: `13 passed`, `0 failed`** *(incluye `QA-AXE-01` y `QA-BE02-CITAS`)* | `0` | [qa-playwright-final.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-playwright-final.log) |
| Playwright `legacy-api` (`tests/e2e/bugs.spec.ts`) | `5`: `5 passed` | **`5`: `5 passed`** | `0` | [qa-playwright-final.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-playwright-final.log) |
| Playwright `legacy-ui` (`tests/e2e/functionality.spec.ts`) | `2`: `2 passed` | **`2`: `2 passed`** | `0` | [qa-playwright-final.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-playwright-final.log) |
| Playwright `legacy-auth` (`tests/e2e/audit-security-links.spec.ts:240`) | Excluida (`:3000` fijo) | **`1`: `1 passed`** (`974 ms`) | `0` | [qa-playwright-final.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-playwright-final.log) |
| **Total Playwright (servidor privado `:3321`)** | **`33`: `19 passed`, `13 failed`, `1 timedOut`** | **`36`: `36 passed`, `0 failed`, `0 timedOut`** | **`0`** | [qa-final.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) |
| Pruebas unitarias/integración backend (`npm.cmd run test:backend`) | N/D (añadido en integración) | **`13`: `13 passed`, `0 failed`** | **`0`** | [qa-final.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) |
| Integración E2E (`npm.cmd run verify` · `scripts/verify-local.mjs`) | `8/8` grupos aprobados | **`8/8` grupos aprobados** | **`0`** | [qa-final.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) |
| Lint (`npm.cmd run lint`) | `0` | **`0`** | **`0`** | [qa-final.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) |
| Typecheck (`npm.cmd run typecheck`) | `0` | **`0`** | **`0`** | [qa-final.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) |
| Accesibilidad `axe-core` (`QA-AXE-01` en `/` y `/panel/agenda`, `320x568` y `1366x768`) | `aria-allowed-role`, `aria-prohibited-attr`, `region` en `axe-audit.json` | **`0` violaciones (`passed 1391ms`)** | **`0`** | [qa-final.log](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) |

---

## 2. Validación de las 12 incidencias de `BUG_TRACKER.md`

| Incidencia | Verificación independiente final | Tiempo / Evidencia observada | Decisión QA |
| --- | --- | --- | --- |
| `SEC-01` | `SEC-01-off` + `SEC-01-config` + `tests/backend/reniec.test.mjs` (`5/5`) | `7 ms` / `2 ms` / `BACKEND_EXIT=0` | `Verificada / Cerrada` |
| `SEC-02` | `QA-SEC02` contra servidor `NODE_ENV=production` en `:3325` **sin** `DENTAL_DEMO_MODE` (`/ingresar` sin accesos demo y `POST /api/sesion` `@demo.test` -> `401`) + `demo-mode.test.mjs` | `4701 ms` / `BACKEND_EXIT=0` | `Verificada / Cerrada` |
| `FE-01` | `FE-01` (`baseline.spec.ts`) + `QA-FE01-R` (`audit-extra.spec.ts`) | `3988 ms` / `1078 ms` | `Verificada / Cerrada` |
| `FE-02` | `FE-02-reserva`, `FE-02-directorio`, `FE-02-historia` | `1372 ms` / `613 ms` / `682 ms` | `Verificada / Cerrada` |
| `FE-03` | `FE-03` (portapapeles denegado mantiene `/mi-cita/[token]` sin declarar éxito) | `1720 ms` | `Verificada / Cerrada` |
| `FE-04` | `QA-C01` (Paso 1 sin promesa de bloqueo inexistente + manejo `409`) | `1239 ms` | `Verificada / Cerrada` |
| `BE-01` | `QA-BE01-PAC` (`409` al editar paciente con DNI de otro) + `patients.test.mjs` | `511 ms` / `BACKEND_EXIT=0` | `Verificada / Cerrada` |
| `BE-01-CLI` | `QA-BE01-HIS` (`409` en `action=history` con DNI de otro) + `clinical-dni.test.mjs` | `555 ms` / `BACKEND_EXIT=0` | `Verificada / Cerrada` |
| `BE-02` | `QA-BE02-RL` (`429` sin bypass por `x-forwarded-for`), `QA-BE02-CITAS` (hold `PENDING` vencido listado bajo `?status=EXPIRED` y excluido de `?status=PENDING` en `:3326`), `request-limit.test.mjs` (`3/3`), `panel-citas.test.mjs` (`2/2`) | `442 ms` / `5460 ms` / `BACKEND_EXIT=0` | `Verificada / Cerrada` |
| `QA-N02-GAP` | `QA-N02` (`<NextAppointment />` en `/` con recuperación tras `503`) + `QA-AXE-01` | `481 ms` / `1391 ms` | `Verificada / Cerrada` |
| `FE-05` | `QA-R01` (`1` único `POST` síncrono en doble clic tanto en `/reservar` como en `/panel/pacientes`) | `2035 ms` | `Verificada / Cerrada` |
| `OPS-01` | `FE-01` pasó en `4387 ms` (< 5 s) y `legacy-auth-L240` ([audit-security-links.spec.ts](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/audit-security-links.spec.ts#L274)) pasó en `974 ms` contra `:3321` tras `3195d35` | `4387 ms` / `974 ms` | `Verificada / Cerrada` |

---

## 3. Inspección de suites existentes, selección segura y exclusiones

El [`playwright.config.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/playwright.config.ts) raíz sigue configurado para `http://127.0.0.1:3000` (`reuseExistingServer: true`), por lo que la validación independiente se ejecutó exclusivamente mediante [`tests/qa/run.mjs`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/run.mjs) (`:3321`, `DENTAL_DEMO_MODE=true`, `DENTAL_DATA_DIR` temporal, `workers: 1`, bloqueo de red saliente y `/api/reniec` en `503`).

| Suite heredada | Casos totales | Seleccionados en QA | Excluidos y justificación |
| --- | ---: | ---: | --- |
| [`tests/e2e/bugs.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/bugs.spec.ts) | 10 | 5 (`L45`, `L54`, `L64`, `L108`, `L138`) | `L4`, `L21` cubiertos en `QA-N03`; `L26` fecha fija `2026-12-15`; `L77` y `L163` fechas fijas sin limpieza/aislamiento. |
| [`tests/e2e/functionality.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/functionality.spec.ts) | 7 | 2 (`L21`, `L33`) | `L4` cubierto en `QA-H01`; `L43`, `L97` sin limpieza en `finally`; `L114` cubierto en `QA-R-*`/`QA-P01`; `L131` escribe capturas en `reports/screenshots/` y muta `paciente-demo-1`. |
| [`tests/e2e/fault-tolerance-citas.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/fault-tolerance-citas.spec.ts) | 2 | 0 | `L19` inserta XSS en BD compartida (cubierto en `QA-F01` con limpieza); `L75` sondea rate limit de `/api/reniec` (stub `503` en `server.mjs`). |
| [`tests/e2e/audit-security-links.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/audit-security-links.spec.ts) | 4 | 1 (`L240` en `legacy-auth`) | `L4` fecha fija `2026-12-29`; `L75` sin limpieza; `L174` fuzzing excluido por alcance QA; `L240` seleccionada en `legacy-auth` tras corregir `:3000` fijo en `3195d35`. |
| [`tests/e2e/visual.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/visual.spec.ts) | 2 | 0 | Escribe PNG en `reports/screenshots/` y audita layout visual fuera del alcance funcional/seguridad. |

---

## 4. Inventario verificado y cobertura de accesibilidad (`axe-core`)

- **Rutas de página (`14`) y Route Handlers API (`17`):** verificados sin errores `>= 500`, `pageerror=0` ni `console.error=0` (`QA-N03`, `QA-P01`, `QA-S01`, `QA-H01`, `QA-F01`, `QA-O01`).
- **Accesibilidad (`QA-AXE-01`):** ejecución independiente de `axe-core` sobre `/` (donde se corrigieron `aria-allowed-role`, `aria-prohibited-attr` y `region`) y `/panel/agenda` en viewports `320x568` y `1366x768`, registrando **`0` violaciones**.

---

## 5. Artefactos y evidencia saneada

- Registro de incidencias (12 campos obligatorios): [`project-management/BUG_TRACKER.md`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/BUG_TRACKER.md) (`12 / 12` `Verificada / Cerrada` tras verificación independiente).
- Arnés y pruebas QA en `pleco-qa`:
  - [`tests/qa/run.mjs`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/run.mjs) (`DENTAL_DEMO_MODE: "true"` para `:3321`)
  - [`tests/qa/playwright.config.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/playwright.config.ts) (incluye `legacy-auth` sobre `audit-security-links.spec.ts:240`)
  - [`tests/qa/audit-extra.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/audit-extra.spec.ts) (`13` pruebas: `QA-FE01-R`, `QA-S01`, `QA-H01`, `QA-F01`, `QA-O01`, `QA-P01`, `QA-R01`, `QA-AXE-01`, `QA-SEC02`, `QA-BE01-PAC`, `QA-BE01-HIS`, `QA-BE02-CITAS`, `QA-BE02-RL`)
  - [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts) (preservada intacta)
- Evidencia final saneada:
  - [`project-management/evidence/logs/qa-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log)
  - [`project-management/evidence/logs/qa-playwright-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-playwright-final.log)
  - [`project-management/evidence/logs/qa-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log), [`qa-playwright-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-playwright-baseline.log), [`qa-static-checks-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-static-checks-baseline.log), [`qa-verify-local-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-verify-local-baseline.log) (corrida inicial pre-correcciones)
