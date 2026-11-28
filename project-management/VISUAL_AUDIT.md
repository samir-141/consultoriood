# Auditoría visual A04 — UI/UX y QA visual

**Estado: Pendiente verificación QA**

Fecha: 2026-11-28  
Worktree: `pleco-visual` (A04), sobre `789b52b Documentar línea base y mapa de arquitectura de la auditoría`.

## 1. Objetivo y alcance

Verificar la presentación de rutas públicas y privadas en los viewports requeridos, conservar evidencia ANTES/DESPUÉS, corregir defectos **solo de presentación/CSS** y dejar una auditoría reproducible.

Controles respetados:

- Chromium **HEADed visible** para la matriz principal; WebKit HEADed como segundo motor.
- Servidor aislado en `http://127.0.0.1:3324`, `DENTAL_DATA_DIR` temporal, sin heredar `.env*`.
- Sin DB real, credenciales reales, proveedores reales, tráfico externo, deploys ni pushes.
- RENIEC simulado por interceptación; hosts externos bloqueados (`maps.google.com` observado).
- Datos sintéticos: `Paciente Auditoria Visual`, DNI/teléfono/correo de prueba, `YAPE-DEMO-3324`.
- Roles demo: `admin@demo.test`, `recepcion@demo.test`, `odontologia@demo.test` con contraseña demo.
- Las trazas se detienen **antes de iniciar sesión con los roles privados**; incluyen la ruta pública `/ingresar` y su error de login inválido, con credenciales sintéticas saneadas.
- **No se modificó JSX, TS/TSX, backend ni configuración de producción.** Los hallazgos semánticos se derivan a A02 vía A00.

## 2. Reproducción

Requisito previo: el script toma las fuentes tipográficas compiladas de `../pleco/.next/static` para evitar tráfico externo a Google Fonts.

```powershell
# Servidor aislado; dejar vivo durante las corridas y detenerlo al terminar.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests\visual\start-local.ps1

# Línea base (ejecutada antes de los cambios CSS) y fase final.
node tests\visual\audit-runner.mjs --phase=before --browser=chromium
node tests\visual\audit-runner.mjs --phase=after --browser=chromium
node tests\visual\audit-runner.mjs --phase=after --browser=webkit

# Verificación automática independiente.
node tests\visual\axe-check.mjs

# Saneamiento idempotente de trazas públicas.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests\visual\sanitize-traces.ps1 -Phase before
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests\visual\sanitize-traces.ps1 -Phase after
```

Usar `npm.cmd` en Windows y un solo navegador/worker a la vez. Se revisaron `node_modules/next/dist/docs/01-app/01-getting-started/11-css.md` y `.../02-guides/local-development.md`, además de la guía `modern-web-guidance` de accesibilidad/HTML, antes de editar CSS.

## 3. Resoluciones y rutas cubiertas

### Resoluciones

| Resolución | Chromium before | Chromium after | WebKit after |
|---|---:|---:|---:|
| `320x568` | ✓ | ✓ | ✓ |
| `375x812` | ✓ | ✓ | — |
| `430x932` | ✓ | ✓ | — |
| `768x1024` | ✓ | ✓ | ✓ |
| `1024x768` | ✓ | ✓ | — |
| `1280x800` (intermedia) | ✓ | ✓ | — |
| `1366x768` | ✓ | ✓ | ✓ |
| `1920x1080` | ✓ | ✓ | — |
| `2560x1440` | ✓ | ✓ | — |

Matriz: **130 checks before**, **139 after** (incluye `/mi-cita/[REDACTED_TOKEN]`), **27 WebKit after**.

### Rutas y flujos

| Grupo | Cobertura |
|---|---|
| Públicas (Chromium + WebKit) | `/`, `/servicios/evaluacion`, `/privacidad`, `/mi-cita`, `/mi-cita/token-invalido-000`, `/ruta-inexistente-visual`, `/ingresar`, `/reservar` |
| Reserva (Chromium + WebKit) | paso 1 con disponibilidad, paso 2 con validación vacía, RENIEC simulado, paso 3 confirmado y `/mi-cita/[REDACTED_TOKEN]`; formulario de reprogramación |
| Privadas (solo Chromium) | `/panel`, `/panel/agenda`, `/panel/citas`, `/panel/pacientes`, `/panel/mensajes`, `/panel/clinica?paciente=paciente-demo-1`, `/panel/pagos?paciente=paciente-demo-1` |
| Roles (solo Chromium) | panel de recepción, panel de odontología, acceso restringido de recepción a clínica y de odontología a pagos |
| Interacción (Chromium) | menú móvil con `Escape`, 3–8 paradas `Tab` por ruta, error de login inválido, agenda vista semana/crear cita, pagos registrar abono/disclosure, clínica odontograma/visor |
| Interacción (WebKit) | menú móvil, error de login y reserva hasta `/mi-cita/[REDACTED_TOKEN]`; sin cobertura de rutas privadas |
| Estados | carga de agenda observada mediante espera, validación vacía con captura, errores 401/404 y paneles/formularios con captura |

WebKit registra `tabStopsChecked: 0` en varias rutas; la afirmación de 3–8 paradas de teclado corresponde a Chromium.

## 4. Comparativa ANTES vs DESPUÉS

| Métrica | Chromium before | Chromium after | WebKit after |
|---|---:|---:|---:|
| Overflow documento/body | 1 | **0** | **0** |
| Elementos con overflow | 6 | **0** | **0** |
| Objetivos táctiles pequeños | 49 | **0** | **0** |
| Contraste calculado (heurística DOM) | 9 | **0** | **0** |
| Texto recortado | 0 | 0 | 0 |
| Rutas sin anillo de foco | 16 | **0** | 0 (con `tabStopsChecked: 0` en algunas rutas) |
| Errores de consola | 42 | 9 (8 × 404, 1 × 401 — esperados) | 4 (404 y fallos RSC/hot-update de dev) |
| Errores de página | 3 | **0** | 14 (RSC dev-mode, hot-update y `ResizeObserver`; sin desbordamiento) |
| Hosts externos bloqueados | `maps.google.com` | `maps.google.com` | — |

Causa raíz de la línea base: selectores impuros `summary:focus-visible` en `clinica.module.css` y `pagos.module.css` rompían la compilación de CSS Modules en `next dev` y propagaban errores a otras rutas. La corrección eliminó 3 errores de página y los fallos interactivos de clinica/pagos.

Todas las comprobaciones interactivas finales de Chromium pasaron: menú móvil, error de login, reserva → `/mi-cita/[token]`, agenda semana/crear, pagos registrar y clínica odontograma/visor.

### Overflow residual de WebKit

En `/reservar` a `320x568`, WebKit propagaba el ancho intrínseco del `<select>` nativo (`scrollWidth: 338` frente a `vw: 320`) aunque el control mide 262px. La cadena era `select → .selectorBlock → .selectorsBar → .stepCard → .flowContainer → main`.

Corrección CSS aplicada:

- `.selectorsBar` usa `grid-template-columns: minmax(0, 1fr)` y dos columnas mediante `@container (min-width: 520px)`.
- `.stepCard` usa `overflow-x: clip` para contener el ancho intrínseco dentro de su padding, sin afectar el desplegable nativo ni los anillos de foco.

Reejecución: `after-webkit-audit.json` quedó con `docOverflowCount: 0`, `elementOverflowCount: 0` y `smallTargetCount: 0`. La reejecución de Chromium after mantuvo `0/0/0` y 0 errores de página.

## 5. Correcciones CSS aplicadas

| Archivo | Correcciones |
|---|---|
| `app/globals.css` | `max-width: 100%` en lugar de `overflow-x: clip` global; `overflow-wrap`/`text-wrap`; ajustes de `.shell`, marca y enlaces en pantallas estrechas. |
| `app/landing.module.css` | Header flexible sin `white-space: nowrap` forzado; CTA y enlaces de footer con 44px mínimos; glow decorativo contenido. |
| `app/reservar/booking.module.css` | Flujo responsive, estilos de confirmación/`mi-cita`, rejilla de selectores segura y contención del ancho intrínseco del `<select>` en WebKit. |
| `app/reservar/calendar.module.css` | Foco visible, `aspect-ratio` condicional, disabled legible e input nativo a 44px. |
| `app/ingresar/login.module.css` | `summary` y botones de rol con altura táctil y borde visible. |
| `app/panel/agenda/staff.module.css` | Enlaces, chips, segmentos y mini-botones con altura táctil; rejilla adaptable y una columna bajo 31rem. |
| `app/panel/clinica/clinica.module.css` | `summary` scoped al contenedor; foco reforzado; pestañas envolventes; botones/disclosures táctiles. |
| `app/panel/pagos/pagos.module.css` | `summary` scoped a `.disclosure`; anillo de foco; botones/disclosures táctiles. |

Diff final: **8 archivos CSS, 366 inserciones, 72 eliminaciones**.

## 6. Verificación adicional con axe-core

`axe-core 4.14.1`, **29 escaneos, 0 fallos de ejecución**, sobre 7 rutas públicas + error de login + 7 rutas privadas en `320x568` y `1366x768`. Detalle: `logs/axe-audit.json` (solo resúmenes, sin DOM ni datos sensibles).

| Regla | Impacto | Resultado |
|---|---|---|
| `aria-allowed-role`, `aria-prohibited-attr`, `region` | minor / serious / moderate | Violaciones en `/` y `/panel/agenda`; requieren cambios JSX/ARIA → A02 vía A00 |
| `color-contrast` | serious, `incomplete` | Requiere revisión manual; es candidato de presentación, no se auto-corregió en A04 |
| `label-content-name-mismatch` | serious, `incomplete` | Revisión manual de etiquetas/nombre accesible en `/reservar` |

`incomplete` significa “necesita revisión humana”, no un fallo confirmado ni una corrección aplicada.

## 7. Índice de evidencia

| Ruta | Contenido |
|---|---|
| `evidence/before/` | 64 capturas Chromium de la línea base (10.7 MB) |
| `evidence/after/` | 64 capturas Chromium posteriores (12.3 MB) |
| `evidence/screenshots/` | 43 capturas compartidas de flujos; 16 llevan prefijo `after-webkit-` (7.5 MB) |
| `evidence/logs/before-chromium-audit.json` | Métricas y errores ANTES |
| `evidence/logs/after-chromium-audit.json` | Métricas, flujos y errores esperados DESPUÉS |
| `evidence/logs/after-webkit-audit.json` | Cobertura WebKit y resultado del fix de overflow |
| `evidence/logs/axe-audit.json` | 29 escaneos axe-core |
| `evidence/logs/firefox-compatibility-limitation.json` | Intento y decisión de no descargar Firefox |
| `evidence/logs/trace-sanitization-before.json` | Verificación final de traza pública saneada |
| `evidence/logs/trace-sanitization-after.json` | Verificación final de traza pública saneada |
| `evidence/logs/validation-lint.txt` | Salida real de `npm.cmd run lint` |
| `evidence/logs/validation-typecheck.txt` | Salida real de `npm.cmd run typecheck` |
| `evidence/traces/public-before.zip` | Traza pública saneada (1.48 MB) |
| `evidence/traces/public-after.zip` | Traza pública saneada (1.42 MB) |
| `tests/visual/` | Runner, axe, saneador, arranque aislado y preload de bloqueo |

### Saneamiento

`sanitize-traces.ps1` elimina `screencast/*.jpeg`, reemplaza tokens de 64 hexadecimales y rutas `/mi-cita/...`, nombres, DNI, teléfono, correo, operación y credenciales demo por marcadores, y vuelve a abrir el ZIP para verificar que no queden patrones sensibles. Es idempotente.

Los reportes retenidos registran `result: "clean"` con `verification: {}`. La última pasada de `after` eliminó 1.873 frames y enmascaró 1 token; los JSON `before` finales muestran `0/0` porque el artefacto ya había sido saneado en una pasada anterior. Las credenciales sintéticas de `/ingresar` fueron añadidas al saneador y confirmadas ausentes en ambos ZIPs. Los errores de consola/página de rutas privadas y los textos capturados por la matriz pasan por `sanitizeText`; el log `before` existente fue saneado para sustituir datos de contacto por `[FIXTURE_PHONE]` / `[FIXTURE_EMAIL]`.

## 8. Compatibilidad entre navegadores

- **Chromium**: cobertura completa, 9 resoluciones, trazas públicas y matriz interactiva.
- **WebKit**: 3 resoluciones clave, rutas públicas y flujo de reserva. Sin overflow, objetivos pequeños ni contraste calculado. Permanecen errores de página de `next dev` (RSC/hot-update/`ResizeObserver`), propios del entorno de desarrollo; se recomienda repetir sobre `next build && next start`.
- **Firefox**: no viable. Playwright 1.65.1 requiere `firefox-1572`, no instalado; el ejecutable local `firefox-1543` falla con `Protocol error (Browser.setDownloadOptions)`. No se descargó nada por la prohibición de tráfico externo. El segundo intento fue manual y no reproducible desde el runner; el hallazgo se documenta en el JSON correspondiente.

## 9. Validación y estado

- `npm.cmd run lint`: correcto, sin errores ni advertencias (`validation-lint.txt`).
- `npm.cmd run typecheck`: correcto, incluye `next typegen` (`validation-typecheck.txt`).
- Matriz DOM, flujos interactivos, axe-core y saneamiento: ejecutados contra el servidor aislado.
- Revisión visual humana: **pendiente**; este agente no puede leer PNG/JPEG. No se afirma aprobación visual subjetiva.

**Estado final: Pendiente verificación QA.** No se cerraron incidencias ni se realizó deploy, push ni modificación de datos reales. Las excepciones abiertas son la revisión visual humana, los hallazgos semánticos de axe derivados a A02/A00, la repetición WebKit en modo producción y Firefox en un entorno con el navegador correcto.
