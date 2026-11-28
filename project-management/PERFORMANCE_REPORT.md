# Informe de auditoría frontend A02 — medidas, fuente, condiciones y brechas

## 1. Alcance y condiciones de la medición

- **Repositorio:** `pleco-frontend`, rama `pleco-frontend`, commit base `789b52b` (sobre `4efafc2`).
- **Entorno local:** Windows, Node.js 26.12.1, npm 11.20.0, Next.js 16.4.6 (Turbopack), React 19.3.1, TypeScript 5.9.3, PGlite 0.6.0, Playwright 1.65.1.
- **Base de datos:** PGlite embebida en `DENTAL_DATA_DIR` temporal privado (directorio temporal del sistema o `.dental-local/postgres`). Nunca base de usuario, nunca proveedores reales, nunca despliegues.
- **Red:** servidor solo en localhost. Puerto 3322 si se levanta servidor de desarrollo. Tráfico externo (RENIEC `api.apis.net.pe`, Google Maps, WhatsApp `wa.me`, redes sociales) se bloquea o simula; no hay credenciales heredadas en el proceso.
- **RAM:** 12 CPU, poca RAM libre: un navegador/worker a la vez, sin builds simultáneas.
- **Fuente de medidas:** informes de laboratorio existentes (`docs/performance/BASELINE_REPORT.md`, `docs/performance/OPTIMIZATION_REPORT.md`, `docs/performance/SEO_REPORT.md`), ejecución de `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd run build`, y revisión estática de `app/**/*.tsx`, `lib/**/*.ts`, `tests/e2e/*.spec.ts`.
- **Reverificación A02 (28/11/2026, sesión `251768f4`):** se repitieron `lint`, `typecheck` y `build` con el árbol de trabajo actual; se inspeccionó `git diff` de los cinco TSX modificados y la guía local de Next 16.4.6 (`dist/docs/.../next-config-js/turbopack.md`, `server-and-client-components.md`, `metadata-and-og-images.md`, `error-handling.md`). Guías de skills aplicadas: `modern-web-guidance` (`forms`, `performance`) y `vercel-react-best-practices` (`async-*`, `client-*`, `rerender-*`, `rendering-*`, `js-*`). No se ejecutó navegador ni servidor: la compilación está bloqueada (sección 2).

## 2. Estado de la línea base ejecutable

| Verificación | Resultado | Fuente / condición |
|---|---|---|
| `npm.cmd run lint` | ✅ Salida 0 | ESLint 9.39.5 sobre la copia de trabajo actual; reverificado por A02 |
| `npm.cmd run typecheck` | ❌ Falla esperada | `TS2307: Cannot find module '@/lib/demo-mode'` en `app/ingresar/page.tsx:4`. El módulo viene de `pleco-backend` y está pendiente de integrar; está prohibido duplicarlo en este repositorio (instrucción de reasignación del coordinador) |
| `npm.cmd run build` | ❌ Falla | `Could not find the Next.js package (next/package.json)` resuelto desde `./app`. Causa verificada: `node_modules` es un *junction* de Windows a `...\consultorioDENTAL\pleco\node_modules`, fuera de la raíz que Turbopack detecta. La guía local `next-config-js/turbopack.md` indica que la raíz se detecta por el lockfile más cercano, que no se resuelven archivos fuera de esa raíz y que existe la opción `turbopack.root` (absoluta). No se atribuye ya a un conflicto de lockfile, sino al enlace fuera de raíz |
| `npm.cmd run verify` | No ejecutado | Requiere build previo; no se ejecutó para no interferir con QA antes de la reproducción |

Consecuencia: la aplicación no compila en la copia de trabajo actual. QA no puede reproducir flujos de navegación ni renderizado hasta que se restablezca la compilación. Cualquier arreglo de `turbopack.root`, del junction de dependencias o de la integración de `demo-mode` requiere autorización del coordinador (no se aplicó en esta auditoría).

## 3. Brechas funcionales detectadas (diagnóstico y estado tras correcciones autorizadas)

### 3.1 Importación rota (bloqueante de compilación)
- `app/ingresar/page.tsx` importa `isDemoEnabled` de `@/lib/demo-mode`, archivo que no existe en `lib/`.
- `app/ingresar/SignInForm.tsx` y `app/ingresar/page.tsx` tienen cambios no commitados (modo demo condicional) que dependen de ese módulo faltante.
- Interfaz afectada: página de acceso `/ingresar` y componente `SignInForm`.

### 3.2 Tráfico externo no simulado (RENIEC y enlaces de terceros)
- `app/api/reniec/route.ts` (línea ~86): intenta `fetch` real a `https://api.apis.net.pe/v1/dni?numero=${dni}` sin token cuando no hay `RENIEC_API_URL` ni token configurado. Debería bloquearse/simularse en localhost.
- `config/site.ts`: `mapUrl` (`https://share.google/...`) y `mapEmbedUrl` (`https://maps.google.com/...`) apuntan a Google Maps.
- `app/public-content.ts`: `whatsappUrl()` genera enlaces a `https://wa.me/...`.
- `app/page.tsx`: enlaces a `facebook.com` e `instagram.com` en el pie de página.
- Interfaces afectadas: `/api/reniec`, portada (`/`), ubicación/mapa, flujos de reserva por WhatsApp.

### 3.3 SEO e indexación
- `app/layout.tsx`: `robots: { index: false, follow: false }` en todo el sitio.
- `app/robots.ts`: `disallow: "/"` para todos los agentes.
- `app/sitemap.ts`: devuelve lista vacía si no existe `DENTAL_PUBLIC_URL` con origen `https:`.
- `app/mi-cita/[token]/page.tsx`: `robots: { index: false, follow: false }`.
- Puntaje SEO de laboratorio: 63 (demo) / 66 (post-rediseño), limitado por `noindex`.
- Pendiente: dominio definitivo, nombre legal, ubicación, horario, contacto autorizados, imágenes reales, validación de tipo `Dentist`, Search Console y Google Business Profile.
- Interfaces afectadas: metadatos de todas las rutas públicas, sitemap, robots.

### 3.4 Condiciones de carrera y estados del cliente (reserva y gestión de cita)
- `app/reservar/reserva.ts` `useSlots`: reejecuta el efecto al cambiar `attempt` (mediante `refresh()`); hay una ventana en la que dos efectos pueden estar en vuelo y el resultado entrante se descarta por `request !== matching.request`. No hay bloqueo de doble envío más allá de la bandera `submitting` en `handleSubmitBooking`.
- `app/reservar/reserva.ts` `useMonthAvailability`: cuando existe `initialData` válida, `loading` es `false` aunque una petición nueva esté en vuelo → posible flash de datos obsoletos.
- `app/mi-cita/[token]/appointment-management.tsx`: `useSlots` se activa con `rescheduling`; `date` y `professionalId` provienen de estado que puede no estar sincronizado cuando el efecto se dispara.
- `app/panel/page.tsx`: `setInterval` del reloj cada 30 s provoca re-render periódico; `Promise.all` de agenda y pacientes falla en conjunto si cualquiera de las dos peticiones falla.
- Interfaces afectadas: `/reservar` (flujo de reserva), `/mi-cita/[token]` (gestión de cita), `/panel` (resumen del panel).

### 3.5 Validación
- Cliente (`app/reservar/booking-flow.tsx`): nombre ≥ 2 caracteres, teléfono 7–15 dígitos, correo con formato. DNI no se valida estrictamente en cliente (se delega a RENIEC).
- Servidor (`lib/scheduling.ts`, `lib/http.ts`, `lib/reservas-validation.ts`): validación completa de campos, cuerpo acotado (256 KB), verificación de origen (`verifyOrigin`), límites de velocidad por alcance (`request-limit.ts`).
- Las pruebas `bugs.spec.ts` y `audit-security-links.spec.ts` cubren parámetros inválidos, XSS neutralizado, CSRF/origen cruzado (403), cuerpo excesivo (413), tipo de contenido inválido (415) y doble reserva (409).
- Interfaces afectadas: `/api/reservas`, `/api/disponibilidad`, `/api/reniec`.

### 3.6 Rendimiento de laboratorio (medidas existentes, sin inventar porcentajes)
Fuente: `docs/performance/BASELINE_REPORT.md` y `docs/performance/OPTIMIZATION_REPORT.md` (Lighthouse 13.6, Chrome 158, 24/11/2026, localhost). Las seis mediciones están por debajo de 2,5 s de LCP, CLS 0, accesibilidad 100, mejores prácticas 100. Transferencia ≤ ~211 KB, JS ≤ ~173 KB. No hay datos de campo (INP, percentiles de usuario reales).

| Ruta | Perfil | Rendimiento | LCP (ms) | TBT (ms) | CLS | Transferencia (bytes) |
|---|---|---|---|---|---|---|
| `/` | Móvil | 98 | 2288 | 21 | 0 | 210740 |
| `/` | Escritorio | 100 | 506 | 0 | 0 | 205415 |
| `/reservar` | Móvil | 98 | 2336 | 42 | 0 | 196550 |
| `/reservar` | Escritorio | 100 | 539 | 0 | 0 | 196550 |
| `/mi-cita` | Móvil | 100 | 932 | 75 | 0 | 181203 |
| `/mi-cita` | Escritorio | 100 | 259 | 0 | 0 | 181201 |

Imagen principal: WebP de 107.518 bytes, `next/image` con `priority` y `fetchPriority="high"`. Fuentes autohospedadas con `next/font/google` (Merriweather, Montserrat). No se añadieron bibliotecas de cliente.

### 3.7 Navegación y guarda de sesiones
- `app/panel/layout.tsx`: guarda de autenticación en servidor; redirige a `/ingresar` sin sesión.
- `app/ingresar/page.tsx`: redirige a `/panel` si ya hay sesión (guarda bidireccional).
- `lib/auth.ts` `sanitizePanelRedirect`: bloquea open redirects (solo rutas bajo `/panel`).
- `app/components/site-navbar.tsx`: menú móvil con Popover API y `ResizeObserver`; fallback sin popover en navegadores antiguos.
- Interfaces afectadas: `/ingresar`, `/panel/*`, navegación pública.

### 3.8 Correcciones autorizadas aplicadas en esta sesión (verificación estática, sin navegador)

Tras la reiteración expresa del coordinador (`msg_fe07e7f5c2d2`) se conservaron los cambios parciales previos y se completaron las correcciones autorizadas. No se editaron `**/*.css`, `app/api/**` ni `lib/**`, y no se duplicó `lib/demo-mode.ts`.

| Ítem | Estado aplicado | Evidencia / condición |
|---|---|---|
| FE-01 `ClinicaPanel` | Verificado, sin cambios nuevos | `activePatientIdRef`, `writeAbortRef`, abort en `openPatientById`, comprobación de paciente activo antes de refrescar y botones deshabilitados con `saving` (`app/panel/clinica/ClinicaPanel.tsx:53-56,125-141,153-225,248,267,290`) |
| FE-02 RENIEC en `/reservar` y `/panel/pacientes` | Completado | `invalidateReniecLookup()` incrementa `seq`, aborta y libera `reniecBusy` ante cualquier edición manual de DNI o nombre; `finally` solo libera el estado si el `AbortController` sigue siendo el dueño del ref (`booking-flow.tsx`, `pacientes/page.tsx`) |
| FE-02 RENIEC en `history-editor.tsx` | Completado | `consultReniecForHistory` recibe `signal`, usa `reniecSeqRef`/`reniecAbortRef` y `updateFiliation` invalida la consulta al editar DNI o nombre (`history-editor.tsx`) |
| FE-03 portapapeles | Completado | `copiedLink` solo se fija si `navigator.clipboard.writeText` existe y resuelve; si no existe o falla, mensaje visible y enlace `<Link href="/mi-cita/[token]">` sigue disponible (`booking-flow.tsx`) |
| FE-04 texto de horario | Completado | «se reservará al confirmar en el siguiente paso» y «al confirmar la reserva se reservarán 2 bloques consecutivos»; ya no se promete bloqueo al elegir hora (`booking-flow.tsx`) |
| FE-05 `booking-flow` | Regresión P0 corregida | El candado `submitLockRef` se toma después de `validatePatientClient()`, por lo que una salida temprana por validación ya no bloquea envíos posteriores; se libera en `finally` (`booking-flow.tsx`) |
| FE-05 resto de formularios | Completado | Candado síncrono `useRef<boolean>` en `SignInForm.signIn`, `PatientForm.save`, `AppointmentManagement.update` y `PagosPanel.submitRegister/updatePayment`, liberado en `finally` |
| FE-06 carreras/resiliencia cliente | Completado | `useSlots`/`useMonthAvailability` descartan el resultado anterior en la limpieza del efecto al abortar la petición; `app/panel/page.tsx` usa `Promise.allSettled` y conserva la respuesta que sí llegó (`reserva.ts`, `panel/page.tsx`) |
| QA-N02-GAP portada | Completado | `app/page.tsx` importa y renderiza `<NextAppointment />` en una sección accesible con `aria-labelledby`, sin editar CSS |
| OPS-01 E2E portabilidad | Verificado, sin cambios nuevos | `tests/e2e/audit-security-links.spec.ts:274` usa origen dinámico |

Verificación ejecutada después de los cambios: `npm.cmd run lint` ✅ salida 0; `npx.cmd tsc --noEmit` ❌ con **único** error esperado `TS2307: Cannot find module '@/lib/demo-mode'` en `app/ingresar/page.tsx:4` (módulo pendiente de integrar desde `pleco-backend`). No se reejecutó `npm.cmd run build`: sigue bloqueado por el junction de `node_modules` descrito en la sección 2. No se ejecutó navegador ni servidor, por lo que estos estados son de revisión estática; QA debe validarlos en cuanto la compilación esté disponible.

## 4. Pruebas propias existentes

| Suite | Archivo | Cobertura |
|---|---|---|
| Funcionalidad | `tests/e2e/functionality.spec.ts` | Flujo completo de reserva, reglas de doctor único, 15 min de anticipación, 45 min / 2 bloques, panel de recepción y odontólogo, historia clínica |
| Bugs / robustez | `tests/e2e/bugs.spec.ts` | Errores de consola, 404, validación de API, doble reserva, mes inválido, regla de 15 min, día libre del doctor, rate-limit de RENIEC |
| Tolerancia a fallos | `tests/e2e/fault-tolerance-citas.spec.ts` | Fechas bloqueadas, XSS neutralizado, CSRF, 413/415/404, concurrencia e idempotencia, PII minimizada en enlace público, vencimiento de retención |
| Seguridad / enlaces | `tests/e2e/audit-security-links.spec.ts` | Aislamiento por rol, tabla Admin/Recepción, fuzzing de parámetros, protección bidireccional de sesiones |
| Visual | `tests/e2e/visual.spec.ts` | Responsive en 5 viewports, sin overflow horizontal, botones táctiles ≥ 44 px, paleta de color |

Todas las suites usan `workers: 1` y `baseURL` desde `PLAYWRIGHT_BASE_URL` o `http://127.0.0.1:3000`.

## 5. Brechas pendientes (sin cuantificar, sin inventar mejoras)

- Restablecer compilación: integrar `@/lib/demo-mode` desde `pleco-backend` (sin duplicar el módulo aquí) y decidir la configuración de Turbopack para el junction de `node_modules` (`turbopack.root` u otra opción autorizada).
- QA debe validar, con build disponible, la regresión FE-05 del candado de envío y el bloqueo de `reniecBusy` tras editar DNI/nombre durante una consulta en vuelo: ya están corregidos en código, pero no hay reproducción en navegador.
- Bloquear o simular tráfico externo: RENIEC sin token, Google Maps, WhatsApp `wa.me`, redes sociales.
- Definir `DENTAL_PUBLIC_URL` para canónicos, Open Graph y sitemap no vacíos; decidir política de indexación para la demo.
- Alinear los tratamientos de la portada (`landingTreatments`, 6 servicios) con el catálogo reservable (`services`, 3 servicios) o documentar que son solo informativos.
- Añadir pruebas de campo (Core Web Vitals reales, lectores de pantalla, pacientes) antes de datos reales.
- Revisar transiciones de agenda, márgenes de limpieza, cancelaciones/no-show y retención (pendientes de validación del consultorio, ADE-006/ADE-007/ADE-008).

## 6. Interfaces afectadas reportadas al coordinador

- `app/ingresar/page.tsx`, `app/ingresar/SignInForm.tsx` (importación rota, modo demo)
- `app/api/reniec/route.ts` (tráfico externo RENIEC)
- `app/layout.tsx`, `app/robots.ts`, `app/sitemap.ts`, `app/page.tsx`, `app/mi-cita/[token]/page.tsx` (SEO/indexación)
- `app/reservar/reserva.ts` (ganchos `useSlots`/`useMonthAvailability`, condiciones de carrera)
- `app/panel/clinica/history-editor.tsx` (RENIEC sin señal de cancelación)
- `app/panel/pacientes/page.tsx` (RENIEC, doble envío)
- `app/reservar/booking-flow.tsx` (envío de reserva, doble clic, idempotencia, RENIEC)
- `app/mi-cita/[token]/appointment-management.tsx` (gestión de cita, re-scheduling, doble acción)
- `app/panel/page.tsx` (reloj, carga de agenda/pacientes)
- `app/panel/pagos/PagosPanel.tsx` (doble envío de pagos)
- `app/page.tsx` (portada sin `<NextAppointment />`)
- `tests/e2e/audit-security-links.spec.ts` (origen dinámico)
- `app/public-content.ts`, `config/site.ts` (enlaces externos, tratamientos vs catálogo)
- `lib/http.ts`, `lib/scheduling.ts`, `lib/auth.ts`, `lib/request-limit.ts` (validación, límites, origen)

## Siguiente acción

Se completaron FE-01…FE-05, la resiliencia de hooks/panel y QA-N02-GAP/OPS-01 con autorización expresa del coordinador. Queda pendiente restablecer la compilación (integración de `@/lib/demo-mode` y decisión sobre `turbopack.root` para el junction de `node_modules`) antes de que QA pueda validar en navegador. No se cerraron incidencias, no se usaron proveedores reales y no se inventaron métricas de rendimiento.
