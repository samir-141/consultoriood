# Informe Final Consolidado de Auditoría Integral — `consultorio-dental` (`pleco`)

**Fecha:** 2026-11-28  
**Run de Orquestación Orca:** `run_861943961f8d`  
**Rama integrada:** `pleco` (sobre línea base `4efafc2` / `789b52b`)  
**Dictamen:** **Auditoría completada y verificada independientemente por QA** (`12/12` incidencias `Verificada / Cerrada`, `36/36` Playwright aprobadas, `13/13` pruebas backend aprobadas, `8/8` grupos de integración `verify-local.mjs` aprobados, `0` errores de `lint`/`typecheck`/`build`, `0` violaciones `axe-core` en verificación final).

---

## 1. Estado inicial vs Estado final del proyecto

| Dimensión | Estado inicial (`4efafc2` / `789b52b`) | Estado final (integrado en `pleco`) |
| --- | --- | --- |
| Compilación / estáticos | `lint`, `typecheck`, `build` (Turbopack) y `verify` en `0`; `next build --webpack` fallaba por selectores impuros CSS en `clinica.module.css` y `pagos.module.css`. | `lint`, `typecheck`, `next build` (Turbopack 30/30 rutas) y `next build --webpack` (en `pleco-qa`) aprueban con salida `0`. |
| Seguridad (`RENIEC` y modo demo) | `/api/reniec` hacía llamadas externas sin configurar (`v1`) y fallback externo ante `503`; cuentas demo activas en `NODE_ENV=production` sin opt-in; rate limit evadible con `x-forwarded-for`; DNI duplicado posible al editar paciente o guardar historia; filtro `status` de `/api/panel/citas` desfasado de `effectiveStatus`. | Cero egresos RENIEC sin configuración, máximo 1 proveedor validado y `redirect: "error"`; modo demo desactivado en `NODE_ENV=production` salvo `DENTAL_DEMO_MODE=true` preservando datos reales; DNI único validado en transacción (`409`); cabeceras proxy ignoradas sin `TRUSTED_PROXY_HEADERS=true`/`VERCEL=1`; filtro SQL efectivo en `/api/panel/citas`. |
| Pruebas QA Playwright (`tests/qa/run.mjs`) | **`33` ejecutadas:** `19 passed`, `13 failed`, `1 timedOut` (plus `audit-security-links.spec.ts:240` excluida por `:3000` fijo). | **`36` ejecutadas:** **`36 passed`, `0 failed`, `0 timedOut`** (incluye `legacy-auth` sobre `audit-security-links.spec.ts:240`). |
| Pruebas unitarias/servicio backend (`npm.cmd run test:backend`) | Inexistentes (`0`). | **`13/13 passed`** (`reniec`, `demo-mode`, `patients`, `clinical-dni`, `request-limit`, `panel-citas`). |
| Integración E2E (`npm.cmd run verify`) | `8/8` grupos aprobados (con modo demo implícito). | `8/8` grupos aprobados (con `DENTAL_DEMO_MODE=true` explícito en el script de verificación). |
| Auditoría visual (`pleco-visual`) | Chromium `before` (`130` checks): `1` docOverflow, `6` elemOverflow, `49` objetivos táctiles `< 44px`, `9` incidencias de contraste, `3` `pageError`. | Chromium `after` (`139` checks en 9 viewports): **`0` docOverflow, `0` elemOverflow, `0` objetivos táctiles pequeños, `0` incidencias de contraste, `0` `pageError`**. WebKit `after` (`27` checks en 3 viewports): **`0` docOverflow, `0` elemOverflow, `0` objetivos pequeños, `0` contraste**. |
| Accesibilidad (`axe-core 4.14.1`) | `aria-allowed-role`, `aria-prohibited-attr` y `region` en `/` y `/panel/agenda`. | Corregidos en `app/page.tsx`, `testimonials-carousel.tsx` y `panel/agenda/page.tsx`; `QA-AXE-01` confirmó **`0` violaciones**. |

---

## 2. Agentes, plataformas, modelos utilizados y contingencias

La ejecución combinó **Orca ADE**, **Google Antigravity**, **OpenCode**, **Playwright 1.65.1** y **Obsidian**:

| Rol | Herramienta | Modelo(s) | Complejidad | Justificación y contingencias |
| --- | --- | --- | --- | --- |
| **AGENTE 00** Arquitecto y Orquestador | Orca ADE + Google Antigravity | Gemini 4 Hydrogen (High) | L4/L5 | Supervisión, partición de archivos sin conflictos, gestión de RAM (~0,9–2,8 GiB libres operando en oleadas de ≤2 agentes), Vault Obsidian e integración final. |
| **AGENTE 01** Senior QA Engineer | Google Antigravity (`pleco-qa`) | `gemini-4-hydrogen` (`high`) | L3/L4 | Relevó al trabajador previo de Codex que alcanzó su límite de sesión (`ctx_141d6ea4e4a2`). Ejecutó diagnóstico independiente, ampliación de suite y validación final independiente en 3 ciclos (`ctx_b42ce4688c45`, `ctx_1549ca4310a0`, `ctx_4630005e9d1a`, `ctx_65b44a296e52`). |
| **AGENTE 02** Senior Frontend Developer | OpenCode (`pleco-frontend`) | `opencode/nemotron-3.5-super-vl-free` → `opencode/big-pickle` | L3/L4 | Relevó a Codex (`ctx_58d8696af80d`). `nemotron-3.5-super-vl-free` (`ctx_2bd9bfddf92f`) completó el diagnóstico y avanzó 5 archivos antes de agotar cuota gratuita; se sondearon alternativas (`deepseek-v4.1-flash-free` y `mimo-v2.6-flash-free` también sin cuota) y se reasignó a `opencode/big-pickle` (`ctx_d7e7b90926f6`), que detectó y reparó 2 regresiones parciales y cerró todos los bugs frontend (`5d1ae12`). |
| **AGENTE 03** Senior Backend Developer | OpenCode (`pleco-backend`) | `opencode/big-pickle` | L4/L5 | Relevó a Codex (`ctx_8dd8f22fe8c0`). Implementó `SEC-01`, `SEC-02`, `BE-01`, `BE-01-CLI` (`18b4f62`) y posteriormente `BE-02` + `OPS-01` (`9cbedf3`) con `13/13` pruebas de servicio. |
| **AGENTE 04** Senior UI/UX y Visual QA | Google Antigravity (`pleco-visual`) + OpenCode | `gemini-4-hydrogen` (`high`) → `opencode/big-pickle` | L2/L3 | Relevó a Codex (`ctx_fa4c82e1c8bd`). Antigravity (`ctx_32bce854775c`) capturó `before/` y `after/`, corrigió los 8 CSS y corrió `axe-core`; al alcanzar límite temporal de cuota individual, `opencode/big-pickle` (`ctx_f85b97cb0bef`) resolvió el overflow residual WebKit a `320×568` en `/reservar`, validó y redactó `VISUAL_AUDIT.md` (`11f709e`). |

*Nota sobre telemetría:* ni OpenCode ni Antigravity exponen métricas uniformes de tokens o costo en los recibos locales de Orca; se registra el uso efectivo por despacho y modelo sin inventar cifras.

---

## 3. Incidencias detectadas, solucionadas y verificadas (`12 / 12`)

Detalle completo con los 12 campos obligatorios en [`BUG_TRACKER.md`](BUG_TRACKER.md):

| ID | Gravedad | Resumen | Responsable | Estado final (QA) |
| --- | --- | --- | --- | --- |
| `SEC-01` | P0 | Fuga externa no configurada y fallback externo en `GET /api/reniec` | A03 | `Verificada / Cerrada` |
| `FE-01` | P0 | Guardado clínico asíncrono sobrescribía otro paciente al cambiar rápido (`ClinicaPanel.tsx`) | A02 | `Verificada / Cerrada` |
| `SEC-02` | P1 | Cuentas y accesos demo sembrados/habilitados en producción sin opt-in | A03 + A02 | `Verificada / Cerrada` |
| `FE-02` | P1 | Respuestas tardías de RENIEC sobrescribían ediciones manuales en 3 formularios | A02 | `Verificada / Cerrada` |
| `FE-03` | P1 | Botón copiar declaraba `"✓ Enlace copiado"` ante rechazo del portapapeles | A02 | `Verificada / Cerrada` |
| `FE-04` | P1 | Paso 1 de `/reservar` prometía bloqueo en servidor sin retención real | A02 | `Verificada / Cerrada` |
| `BE-01` | P1 | Edición de paciente (`POST /api/panel/pacientes`) permitía DNI duplicado sin `409` | A03 | `Verificada / Cerrada` |
| `BE-02` | P1 | Confianza en `x-forwarded-for` sin proxy confiable y filtro `status` desfasado en `/api/panel/citas` | A03 | `Verificada / Cerrada` |
| `BE-01-CLI` | P2 | `action=history` (`lib/clinical.ts`) actualizaba `patients.dni` sin validar duplicado | A03 | `Verificada / Cerrada` |
| `QA-N02-GAP` | P2 | Componente `NextAppointment` desconectado de `/` tras rediseño | A02 | `Verificada / Cerrada` |
| `FE-05` | P2 | Formularios sin candado síncrono `useRef` emitían doble `POST` en mismo frame | A02 | `Verificada / Cerrada` |
| `OPS-01` | P3 | Timeout >5 s en login frío (`FE-01` pasó en `4387 ms`) y `:3000` fijo en `audit-security-links.spec.ts:274` | A00 + A03 | `Verificada / Cerrada` |

- **Incidencias detectadas:** `12` (`2` P0, `6` P1, `3` P2, `1` P3).
- **Solucionadas:** `12`.
- **Verificadas y cerradas por QA independiente:** `12`.
- **Pendientes en tracker:** `0`.

---

## 4. Vulnerabilidades y riesgos de seguridad tratados y residuales

Documentación completa en [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md):
- **Mitigadas:** egreso RENIEC no autorizado + redirecciones + URLs con credenciales (`SEC-01`), cuentas demo activas por defecto en producción (`SEC-02`), duplicación de DNI en edición y ficha clínica (`BE-01`, `BE-01-CLI`), evasión de rate limit por cabeceras `x-forwarded-for`/`x-real-ip` sin proxy confiable y desfase de estados vencidos en `/api/panel/citas` (`BE-02`).
- **Riesgos residuales documentados (sin cambios destructivos):**
  1. `patients_dni_idx` sigue como índice parcial no `UNIQUE` (protegido transaccionalmente de forma secuencial; requiere deduplicación histórica antes de migrar a `UNIQUE`).
  2. `lib/request-limit.ts` usa memoria por proceso (no distribuido entre múltiples réplicas; `tests/e2e/fault-tolerance-citas.spec.ts` sección 6 requiere `TRUSTED_PROXY_HEADERS=true` si se ejecuta probando múltiples IP por cabecera).
  3. `GET /api/disponibilidad*` público carece de rate limit propio (delegable a gateway/CDN).
  4. `.github/workflows/deploy.yml` referencia `appleboy/ssh-action@v1.2.0` por tag flotante en lugar de SHA fijado.
  5. `app/api/panel/asignaciones/route.ts` realiza lectura previa y escritura idempotente sin transacción explícita.
  6. `RENIEC_API_URL` permite `http:` por compatibilidad contractual local; se recomienda exigir `https:` en producción.

---

## 5. Cobertura de rutas, pruebas y accesibilidad

- **Rutas App Router cubiertas (`14/14`):** `/`, `/servicios/[servicio]`, `/reservar`, `/mi-cita`, `/mi-cita/[token]`, `/privacidad`, `/ingresar`, `/panel`, `/panel/agenda`, `/panel/citas`, `/panel/pacientes`, `/panel/clinica`, `/panel/pagos`, `/panel/mensajes` (además de `/robots.txt`, `/sitemap.xml` y `/not-found`).
- **Endpoints API cubiertos (`17/17`):** todos los handlers bajo `app/api/**` validados con matriz de roles (`Anónimo`, `RECEPCION`, `ODONTOLOGO`, `ADMIN`) y `status >= 500 = 0`.
- **Resoluciones probadas en Playwright (Chromium HEADed):** `320×568`, `375×812`, `430×932`, `768×1024`, `1024×768`, `1280×800` (intermedia), `1366×768`, `1920×1080`, `2560×1440`. **WebKit HEADed:** `320×568`, `768×1024`, `1366×768` sobre rutas públicas y reserva.
- **Limitación documentada de navegador:** Firefox no fue viable localmente sin descargas externas porque Playwright 1.65.1 requiere `firefox-1572` y la caché local solo tenía `firefox-1543` (`Protocol error Browser.setDownloadOptions`), documentado en `project-management/evidence/logs/firefox-compatibility-limitation.json`.
- **Rendimiento:** medidas reales de laboratorio y bundle documentadas en [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md) (LCP móvil `<= 2336 ms`, escritorio `<= 539 ms`, CLS `0`, sin librerías pesadas nuevas).

---

## 6. Cambios arquitectónicos, archivos modificados y Vault de Obsidian

- **Obsidian Vault (`project-management/architecture-vault/`):** Obsidian 1.15.1 verificado instalado; Vault actualizado con [`update-architecture-vault.mjs`](../scripts/update-architecture-vault.mjs) incluyendo nodos de módulo, claves foráneas ([`Modelo.md`](architecture-vault/Database/Modelo.md)), imports sin ciclos ([`Imports.md`](architecture-vault/Dependencies/Imports.md)), consumidores API ([`Consumidores.md`](architecture-vault/Flows/Consumidores.md)), diagramas Mermaid de flujos y puntos críticos ([`FlujosDeInformacion.md`](architecture-vault/Flows/FlujosDeInformacion.md)) y matriz de acoplamiento/cobertura ([`AcoplamientoYCobertura.md`](architecture-vault/Dependencies/AcoplamientoYCobertura.md)).
- **Nuevos módulos compartidos:** [`lib/reniec.ts`](../lib/reniec.ts), [`lib/demo-mode.ts`](../lib/demo-mode.ts), [`lib/patients.ts`](../lib/patients.ts).
- **Archivos funcionales modificados:** `app/api/reniec/route.ts`, `app/api/panel/pacientes/route.ts`, `app/api/panel/citas/route.ts`, `lib/auth.ts`, `lib/db.ts`, `lib/clinical.ts`, `lib/http.ts`, `lib/request-limit.ts`, `app/ingresar/{page,SignInForm}.tsx`, `app/page.tsx`, `app/components/testimonials-carousel.tsx`, `app/panel/page.tsx`, `app/panel/agenda/page.tsx`, `app/panel/clinica/{ClinicaPanel,history-editor}.tsx`, `app/panel/pacientes/page.tsx`, `app/panel/pagos/PagosPanel.tsx`, `app/mi-cita/[token]/appointment-management.tsx`, `app/reservar/{booking-flow.tsx,reserva.ts}`, y 8 hojas CSS (`app/globals.css`, `app/**/*.module.css`).
- **Suites y evidencias agregadas:** `tests/backend/*`, `tests/qa/*`, `tests/visual/*`, `project-management/{BUG_TRACKER,TEST_REPORT,SECURITY_AUDIT,PERFORMANCE_REPORT,VISUAL_AUDIT}.md` y `project-management/evidence/{before,after,screenshots,traces,logs}`.

---

## 7. Deuda técnica pendiente y recomendaciones futuras

1. **Validación de negocio del consultorio (ADE-006/007/008):** definir catálogo definitivo, horarios, reglas de no-show/cancelación, depósitos, retención clínica y titularidad de Meta Business / WhatsApp antes de producción.
2. **Base de datos productiva:** migrar `patients_dni_idx` a índice único parcial tras saneamiento de datos históricos y planificar Postgres administrado (Supabase) con copias y migraciones versionadas.
3. **SEO y salida a producción:** definir `DENTAL_PUBLIC_URL`, retirar `noindex`/`Disallow: /` cuando el consultorio apruebe la publicación pública, y alinear si los 6 tratamientos informativos de portada deben tener todos reserva directa en catálogo.
4. **Infraestructura y pruebas complementarias:** mover rate limiting a capa distribuida/gateway, fijar SHA en `.github/workflows/deploy.yml`, ejecutar revisión visual humana de las capturas `before/` vs `after/` y validar Firefox + WebKit en build de producción en CI.
