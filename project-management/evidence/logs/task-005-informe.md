# TASK-005 · Páginas de error y de carga en español

- Estado: **COMPLETADO** (con un punto no verificado en ejecución: `global-error.tsx`, ver §9).
- Rama: `ui-errores`, base `main @ 20c821e` (verificado con `git log -1 --format=%h`).
- Fecha: 2026-11-30.
- Alcance: solo archivos nuevos. Ningún archivo existente fue modificado.

## 1. Commits

| Hash | Título |
| --- | --- |
| `824ddcf` | `feat(ui): paginas de error y estados de carga en espanol` |
| `a53eeb5` | `style(ui): evitar !important en el codigo de referencia` |

## 2. Archivos creados

| Ruta | Motivo |
| --- | --- |
| `app/error.tsx` | Error de segmento con «Reintentar» e «Ir al inicio». |
| `app/global-error.tsx` | Error del layout raíz con `<html>`/`<body>` propios. |
| `app/panel/loading.tsx` | Estado de carga del panel. |
| `app/reservar/loading.tsx` | Estado de carga de la reserva. |
| `app/status-pages.module.css` | Estilos nuevos (autocontenidos) de error y carga. |
| `project-management/evidence/screenshots/task-005/*.png` | 8 capturas de evidencia. |
| `project-management/evidence/logs/task-005-informe.md` | Este informe. |

## 3. Convención de Next 16 aplicada (leído antes de escribir código)

Fuentes leídas en `node_modules/next/dist/docs/`:

- `01-app/03-api-reference/03-file-conventions/error.md`
- `01-app/03-api-reference/03-file-conventions/loading.md`
- `01-app/01-getting-started/10-error-handling.md`

Puntos que cambiaron respecto a versiones anteriores y se aplicaron:

- El componente de error **debe** ser Client Component y recibe `error: unknown` y `retry()`.
  `retry` es estable desde **16.3.0** (`unstable_retry` desde 16.2.0); `reset()` existe pero
  **no vuelve a pedir los datos**, así que se usa `retry()`.
- `error` llega como `unknown` (un valor lanzado en cliente puede no ser `Error`): se estrecha
  con `instanceof Error` antes de leer `digest`.
- `error.message` puede contener datos internos → **no se muestra**. Solo se pinta `error.digest`.
- `global-error` **reemplaza** al layout raíz: debe definir `<html>` y `<body>` propios, **no
  hereda `globals.css`** y no admite `metadata` (el título va con el componente `<title>` de React).
- `loading.js` no acepta parámetros, se anida dentro del `layout.js` del segmento y envuelve
  `page.js` en un `<Suspense>`. Si el layout lee datos de runtime (`cookies()`) el fallback no
  cubre al layout, solo a la página.

Comprobado además en el paquete instalado: `node_modules/next/dist/client/components/error-boundary.js`
pasa al componente de error `{ error, reset, retry }` (líneas 112-114), lo que confirma la API.

## 4. Decisiones tomadas

1. **`error.tsx` reutiliza la estructura de `app/not-found.tsx`**: `ClinicBrand`, `main.shell`,
   `article.panel`, `button` / `button-secondary`. Del módulo nuevo solo usa `.detail`, `.actions`,
   `.hint` y `.digest`, de modo que la página de error se ve exactamente como el resto del sitio.
2. **`global-error.tsx` es autocontenido**: como no hereda `globals.css`, todos los colores usan
   `var(--token, #valor)` con el valor real de la paleta como respaldo, y la marca es texto
   (no `ClinicBrand`, cuyos estilos viven en `globals.css`).
3. **`<Link>` en vez de `<a href="/">`** en `global-error.tsx`: `@next/next/no-html-link-for-pages`
   de `eslint-config-next` lo exige, y el router sigue montado cuando falla el layout raíz.
4. **`role="status"` en un `<div>`, no en `<main>`**: con el rol sobre `<main>` axe reportaba
   `aria-allowed-role` y `landmark-one-main` (el rol anulaba el landmark). Se corrigió y se
   re-verificó.
5. **`<h1>` visible en ambos estados de carga**: axe reportaba `page-has-heading-one`.
   El texto es además el mensaje para lectores de pantalla («Cargando el panel…» /
   «Cargando la reserva…»).
6. **Sin animación si el usuario la rechaza**: el pulso de los skeletons está dentro de
   `@media (prefers-reduced-motion: no-preference)`; con `reduce` los bloques quedan estáticos.
7. **Altura reservada** (`min-height: clamp(...)`) en ambos `loading.tsx` para no empujar el
   layout cuando llega el contenido real (mitigación de CLS).
8. **Objetivos táctiles**: los botones de `global-error` usan `min-height: 44px`; en `error.tsx`
   los aporta la clase global `.button` (`2.75rem`).

## 5. Salidas reales de validación

### `npm run typecheck`

```text
> consultorio-dental@1.0.1 typecheck
> next typegen && tsc --noEmit

Generating route types...
✓ Types generated successfully
```

Sin errores de `tsc --noEmit`.

### `npm run lint`

```text
> consultorio-dental@1.0.1 lint
> eslint .
```

Sin salida: 0 problemas.

### `npm run build`

```text
> consultorio-dental@1.0.1 build
> next build

▲ Next.js 16.4.6 (Turbopack)
✓ Running next.config.ts took 34ms

  Creating an optimized production build ...
✓ Compiled successfully in 827ms
  Running TypeScript ...
  Finished TypeScript in 1767ms ...
  Collecting page data using 11 workers ...
  Generating static pages using 11 workers (31/31) in 357ms
  Finalizing page optimization ...
```

La ruta temporal `/prueba-error` **no** aparece en el build final (se eliminó antes de recompilar).

## 6. Demostración de `error.tsx` y de «Reintentar» (ejecutado)

- Ruta temporal `app/prueba-error/page.tsx` (**nunca commiteada, borrada**): Server Component con
  `dynamic = "force-dynamic"` y un contador de módulo que lanza en las peticiones impares y
  responde en las pares. Así el primer render muestra el error y la nueva petición que dispara
  `retry()` recupera la página.
- Script de verificación **fuera del repo**:
  `C:\Users\PC-SAM\AppData\Local\Temp\opencode\task005\verify.mjs`
  (Playwright + `axe-core` instalados en el proyecto, Chromium headless).
- Servidor: `next start -p 3430` con `DENTAL_DEMO_MODE=true` y `DENTAL_DATA_DIR` en un directorio
  temporal (puerto dentro del rango permitido; servidor detenido al terminar).

Salida literal:

```text
error:390 {"retryVisible":true,"homeVisible":true,"leaksInternalMessage":false,"showsReferenceCode":true,"overflow":{"scrollWidth":390,"clientWidth":390}}
axe:error-390 {"violations":[]}
error-reintentar:390 {"recovered":true}
error:1440 {"retryVisible":true,"homeVisible":true,"leaksInternalMessage":false,"showsReferenceCode":true,"overflow":{"scrollWidth":1440,"clientWidth":1440}}
axe:error-1440 {"violations":[]}
error-reintentar:1440 {"recovered":true}
loading-reservar:390 {"statusRole":"status","statusAriaLive":"polite","text":"Cargando la reserva… Estamos consultando los horarios disponibles.","url":"http://127.0.0.1:3430/reservar","overflow":{"scrollWidth":390,"clientWidth":390}}
axe:loading-reservar-390 {"violations":[]}
loading-reservar:1440 {"statusRole":"status","statusAriaLive":"polite","text":"Cargando la reserva… Estamos consultando los horarios disponibles.","url":"http://127.0.0.1:3430/reservar","overflow":{"scrollWidth":1440,"clientWidth":1440}}
axe:loading-reservar-1440 {"violations":[]}
loading-panel:390 {"statusRole":"status","statusAriaLive":"polite","text":"Cargando el panel… Estamos reuniendo la agenda y los pacientes de hoy.","url":"http://127.0.0.1:3430/panel/agenda","overflow":{"scrollWidth":390,"clientWidth":390}}
axe:loading-panel-390 {"violations":[]}
loading-panel:1440 {"statusRole":"status","statusAriaLive":"polite","text":"Cargando el panel… Estamos reuniendo la agenda y los pacientes de hoy.","url":"http://127.0.0.1:3430/panel/agenda","overflow":{"scrollWidth":1440,"clientWidth":1440}}
axe:loading-panel-1440 {"violations":[]}
RESUMEN {"comprobaciones":14,"axeConViolaciones":0,"desbordamientos":0}
```

- `leaksInternalMessage: false` → el texto del error interno («Fallo temporal de prueba») **no**
  aparece en el DOM.
- `recovered: true` → tras pulsar «Reintentar» se renderiza «Recuperado tras reintentar».
- `showsReferenceCode: true` → se muestra el `digest` como «Código de referencia».

## 7. `loading.tsx` visibles al navegar (ejecutado)

Con el CDP de Chromium (`Network.emulateNetworkConditions`: 150 ms de latencia, 10 KB/s) y
navegación de cliente:

- `/` → clic en «Agenda tu cita» → `/reservar` muestra `role="status"` con
  «Cargando la reserva…».
- `/panel` (login `admin@demo.test`) → clic en «Agenda» → `/panel/agenda` muestra
  «Cargando el panel…» dentro del shell del panel.

Nota metodológica: sin red lenta el fallback no llega a pintarse porque la respuesta del servidor
es más rápida que el primer frame; es el comportamiento esperado de un `<Suspense>` que se
resuelve antes de pintar. Con red lenta el estado de carga es claramente visible.

## 8. Capturas

`project-management/evidence/screenshots/task-005/`

- `error-390.png`, `error-1440.png` — estado de error.
- `error-reintentar-390.png`, `error-reintentar-1440.png` — tras pulsar «Reintentar».
- `loading-reservar-390.png`, `loading-reservar-1440.png` — carga de la reserva.
- `loading-panel-390.png`, `loading-panel-1440.png` — carga del panel.

## 9. Criterios de aceptación

| Criterio | Estado | Evidencia |
| --- | --- | --- |
| `typecheck`, `lint`, `build` en verde | **Cumplido** | §5 (salidas reales) |
| `error.tsx` se muestra y «Reintentar» funciona | **Cumplido** | Ruta temporal + §6 (`recovered: true`) + capturas |
| `loading.tsx` visibles al navegar | **Cumplido** | §7 + capturas con URL y `role="status"` |
| 0 violaciones nuevas de axe-core | **Cumplido** | 6 escaneos con `violations: []` (§6) |
| 390 px y 1440 px sin desbordamiento horizontal | **Cumplido** | `scrollWidth === clientWidth` en los 8 escenarios |
| No modificar archivos existentes | **Cumplido** | `git status --short` vacío; solo altas (`A`) |
| `global-error.tsx` según la guía de Next 16 | **Cumplido en código y build**; **no verificado en ejecución** | Presente en `.next/static/chunks` y `.next/server/chunks`; probarlo exige romper `app/layout.tsx`, que está prohibido |
| `prefers-reduced-motion` | **Implementado**; no verificado con emulación | El pulso solo existe dentro de `@media (prefers-reduced-motion: no-preference)` |

No se ejecutó `npm run test:e2e` (prohibido por la tarea).

## 10. Pendiente y recomendación

1. Verificar `global-error.tsx` en ejecución rompiendo el layout raíz en una rama de prueba y
   confirmar que el `<title>` de React se iza a `<head>`.
2. Valorar un `app/panel/error.tsx` para que un fallo en el panel no expulse al personal al sitio
   público (fuera del alcance de TASK-005).

## 10. Revisión posterior (Director Técnico)

- **`global-error.tsx` probado en ejecución** (build de producción, `next start` en :3431, `DENTAL_DATA_DIR`
  desechable, layout raíz roto temporalmente sin commitear y restaurado con `git restore`), a 390 y 1440 px:
  se ve «La web no está disponible» (HTTP 500), «Reintentar» recupera la web al quitar el fallo y
  «Ir al inicio» navega con el layout roto. Capturas: `screenshots/task-005/global-error-*.png`.
- **`Link` sustituido por `<a href="/">`**: con `Link`, el clic solo cambiaba la URL (0 peticiones de
  documento) y la página no se recuperaba ni con el layout ya arreglado. Con `<a>` hay navegación completa y
  se recupera. Se desactiva `@next/next/no-html-link-for-pages` solo en esa línea, con comentario.
- **Promesa retirada**: «Tu cita no se ha modificado» se sustituye en `error.tsx` y `global-error.tsx` por
  «Si estabas reservando o gestionando una cita, comprueba su estado antes de volver a intentarlo».
- Pendiente (no tocado): el `<title>` de `global-error.tsx` queda vacío en ejecución (`page.title()` = "")
  y axe marca `document-title`.

## 11. Título de `global-error.tsx` (corregido y verificado)

- Causa: el `<title>` dentro de `<body>` no llegaba al `<head>` en este documento (`page.title()` = "" y axe
  `document-title` grave, WCAG 2.4.2). Corrección: `<head><title>…</title></head>` explícito dentro de
  `<html>`, antes de `<body>`, con el texto en una sola cadena.
- Verificado en ejecución (build de producción, :3432, layout raíz roto temporalmente y restaurado), a 390 y
  1440 px: `page.title()` = «La web no está disponible · Gómez Delgado Clínica Dental»; 1 `<title>` en `head`,
  0 en `body`; **axe: 0 violaciones** (antes: `document-title`); sin violaciones nuevas.
- Consola: solo el 500 esperado y el error React #441 («An error occurred in the Server Components
  render»), que es el fallo que lanza a propósito el layout de prueba. Sin avisos de hidratación ni de `head`.
