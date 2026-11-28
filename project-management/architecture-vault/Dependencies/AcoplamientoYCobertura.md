# Acoplamiento y cobertura de pruebas

[[Index]] · [[Dependencies/Imports]] · [[Flows/FlujosDeInformacion]]

## Módulos con mayor acoplamiento o tamaño

| Módulo | Líneas | Entrantes (fan-in) | Salientes (fan-out) |
|---|---:|---:|---:|
| [[Backend/lib · http|lib/http.ts]] | 111 | 25 | 0 |
| [[Backend/lib · scheduling|lib/scheduling.ts]] | 1061 | 8 | 8 |
| [[Backend/lib · auth|lib/auth.ts]] | 106 | 11 | 4 |
| [[Backend/lib · db|lib/db.ts]] | 81 | 8 | 5 |
| [[Backend/lib · clinic-time|lib/clinic-time.ts]] | 41 | 13 | 0 |
| [[Frontend/app · components · clinic-brand|app/components/clinic-brand.tsx]] | 35 | 10 | 1 |
| [[Frontend/app · page|app/page.tsx]] | 449 | 0 | 9 |
| [[Backend/lib · clinical-history|lib/clinical-history.ts]] | 426 | 6 | 3 |
| [[Backend/lib · clinical|lib/clinical.ts]] | 384 | 3 | 6 |
| [[Frontend/app · panel · agenda · staff|app/panel/agenda/staff.ts]] | 84 | 8 | 1 |
| [[Backend/lib · catalog|lib/catalog.ts]] | 6 | 8 | 1 |
| [[Frontend/app · landing.module|app/landing.module.css]] | 1380 | 8 | 0 |

## Cobertura estática de endpoints en suites base

| Endpoint | Referencias en `scripts/verify-local.mjs` y `tests/e2e/*` |
|---|---|
| `/api/catalogo` | `scripts/verify-local.mjs` |
| `/api/disponibilidad/proxima` | `scripts/verify-local.mjs` |
| `/api/disponibilidad` | `scripts/verify-local.mjs`, `tests/e2e/audit-security-links.spec.ts`, `tests/e2e/fault-tolerance-citas.spec.ts` |
| `/api/panel/agenda` | `scripts/verify-local.mjs`, `tests/e2e/audit-security-links.spec.ts`, `tests/e2e/bugs.spec.ts` |
| `/api/panel/asignaciones` | `tests/e2e/audit-security-links.spec.ts` |
| `/api/panel/citas` | `tests/e2e/audit-security-links.spec.ts` |
| `/api/panel/clinica/[id]/adjuntos/[attachmentId]` | Sin referencia directa detectada en suites base |
| `/api/panel/clinica/[id]/adjuntos` | Sin referencia directa detectada en suites base |
| `/api/panel/clinica/[id]` | `scripts/verify-local.mjs`, `tests/e2e/audit-security-links.spec.ts` |
| `/api/panel/mensajes` | `scripts/verify-local.mjs`, `tests/e2e/audit-security-links.spec.ts` |
| `/api/panel/pacientes` | `scripts/verify-local.mjs`, `tests/e2e/audit-security-links.spec.ts` |
| `/api/panel/pagos/[id]/comprobante` | Sin referencia directa detectada en suites base |
| `/api/panel/pagos` | `scripts/verify-local.mjs`, `tests/e2e/audit-security-links.spec.ts` |
| `/api/reniec` | `tests/e2e/fault-tolerance-citas.spec.ts` |
| `/api/reservas/[token]` | `scripts/verify-local.mjs`, `tests/e2e/audit-security-links.spec.ts`, `tests/e2e/bugs.spec.ts`, `tests/e2e/fault-tolerance-citas.spec.ts` |
| `/api/reservas` | `scripts/verify-local.mjs`, `tests/e2e/audit-security-links.spec.ts`, `tests/e2e/bugs.spec.ts`, `tests/e2e/fault-tolerance-citas.spec.ts` |
| `/api/sesion` | `scripts/verify-local.mjs`, `tests/e2e/audit-security-links.spec.ts`, `tests/e2e/bugs.spec.ts` |
