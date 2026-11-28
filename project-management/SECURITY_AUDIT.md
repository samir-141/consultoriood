# Auditoría defensiva de seguridad del backend

Fecha: 2026-11-28  
Rama: `pleco-backend`  
Alcance: revisión estática de `app/api/**`, `lib/**` y `.github/workflows/deploy.yml`, con pruebas locales de servicio. No se realizaron explotaciones, fuzzing, escaneos activos, credenciales reales, proveedores reales ni escrituras en bases de datos de usuario.

## 1. Correcciones aplicadas

### SEC-01 — Consulta RENIEC (`app/api/reniec/route.ts`, `lib/reniec.ts`)

- Se extrajo la lógica a `lookupReniec()` y `reniecEndpoint()`.
- Sin `RENIEC_API_TOKEN` / `APIS_NET_PE_TOKEN` ni `RENIEC_API_URL`, la función devuelve `configured: false` y realiza **cero** llamadas externas.
- Con configuración, se consulta **como máximo un** proveedor: la URL personalizada si existe; si no, el proveedor HTTPS por defecto. Se eliminó el antiguo tercer intento público no configurado.
- `reniecEndpoint()` valida esquema `http:` / `https:` y rechaza URLs con usuario o contraseña incrustados.
- Las peticiones usan `redirect: "error"`, `cache: "no-store"`, cabecera `Accept: application/json` y timeout de 4 s.
- Se conserva la validación GET de DNI de 8 dígitos, el límite local por solicitud y la respuesta de entrada manual (`ok: false` + `message`). La respuesta correcta mantiene `ok`, `dni`, `fullName`, `firstName`, `paternalSurname`, `maternalSurname` y `source`; se añade `configured: true`, campo adicional compatible con el cliente actual.

### SEC-02 — Modo demo (`lib/demo-mode.ts`, `lib/auth.ts`, `lib/db.ts`, `scripts/verify-local.mjs`)

- `isDemoEnabled()` devuelve `false` en `NODE_ENV=production` salvo habilitación explícita `DENTAL_DEMO_MODE=true`; en `development` / `test` sigue activo por defecto.
- `lib/db.ts` sólo siembra usuarios, pacientes, asignaciones y citas demo cuando `isDemoEnabled()` es verdadero.
- `lib/auth.ts` bloquea identidades demo durante autenticación y resolución de sesión cuando el modo demo está desactivado, sin alterar usuarios reales ni registros almacenados.
- `scripts/verify-local.mjs` conserva `DENTAL_DEMO_MODE: "true"` únicamente en el proceso del servidor de verificación; cambio autorizado por coordinación y documentado aquí. No se modificó el script en esta sesión.

### BE-01 — DNI duplicado (`app/api/panel/pacientes/route.ts`, `lib/patients.ts`, `lib/clinical.ts`)

- `savePatient()` centraliza alta y edición en una transacción y usa `assertDniAvailable()` antes del `UPDATE` / `INSERT`.
- En edición la consulta excluye el propio paciente con `id <> $2`; si otro paciente tiene el DNI, se devuelve `409` y no se muta el registro.
- Si el cliente omite la clave `dni`, se conserva el valor almacenado mediante `COALESCE($5, p.dni)`. Si la envía, se propaga a las citas activas del paciente dentro de la misma transacción.
- `lib/clinical.ts` (`action: "history"`) aplica la misma validación dentro de su transacción antes de actualizar `patients.dni`. Si hay conflicto, se revierten también la historia y la revisión insertadas.
- No se agregó un índice `UNIQUE` destructivo, según la restricción recibida; se mantuvo `patients_dni_idx` como índice parcial no único.

### BE-02 A — Confianza de proxy en el límite local (`lib/request-limit.ts`)

- `clientKey()` usa la clave fija `"local"` salvo que exista proxy confiable explícito: `TRUSTED_PROXY_HEADERS === "true"` o `VERCEL === "1"`.
- Con proxy confiable se conserva el comportamiento anterior: primer valor de `x-forwarded-for`, o `x-real-ip` si aquél falta, truncado a 64 caracteres.
- Sin esa configuración, rotar `x-forwarded-for` ya no crea cubetas nuevas; el vigésimo quinto intento de `login` devuelve `429` con `Retry-After`.
- Nota para QA: `tests/e2e/fault-tolerance-citas.spec.ts`, sección 6 (líneas 182-196), inyecta `x-forwarded-for` para simular un proxy. Si se ejecuta esa prueba específica, el proceso del servidor debe iniciarse con `TRUSTED_PROXY_HEADERS=true` (o `VERCEL=1`). No se modificó esa suite E2E.

### BE-02 B — Estado efectivo y profesional heredado (`app/api/panel/citas/route.ts`)

- La proyección y el filtro SQL usan la misma expresión: `CASE WHEN a.status = 'PENDING' AND LEAST(a.hold_expires_at, a.starts_at) <= now() THEN 'EXPIRED' ELSE a.status END`.
- En consecuencia, `?status=PENDING` excluye las retenciones vencidas y `?status=EXPIRED` las incluye; el campo `status` devuelto coincide con el filtro aplicado.
- Las referencias heredadas a `"odonto-b"` en la validación del filtro y en la etiqueta de `assignedDoctors` sólo se aceptan cuando `isDemoEnabled()` es verdadero. Fuera de demo el filtro se rechaza con `400` y el identificador se muestra sin la etiqueta de demostración.
- Se eliminó el cálculo duplicado de expiración en JavaScript; la base de datos es ahora la única fuente del estado efectivo.
- La opción visual `<option value="odonto-b">Odontólogo B (demo)</option>` en `app/panel/citas/page.tsx` queda fuera del alcance de este fix de backend; se recomienda ocultarla cuando `isDemoEnabled()` sea falso en una revisión de frontend.

### OPS-01 — Arranque en frío (`lib/db.ts`, `lib/password.ts`)

- No se debilitaron los parámetros de `scrypt`: la semilla mantiene `randomBytes(16)` como salt y `scryptSync(..., 64)` por cuenta; la verificación mantiene `scrypt(..., 64)` y comparación en tiempo constante.
- Medición local: tres tandas de las tres llamadas de `seed()` tardaron 245 / 271 / 290 ms (mediana 271 ms, ~90 ms por hash). Es menos del 5 % de los ~5.8 s que QA midió en el primer login en frío; el costo dominante es la inicialización de PGlite WASM/DDL y la verificación asíncrona, no los tres `scryptSync`.
- Reutilizar un único `hashPassword("DemoDental!101")` ahorraría ~180 ms una sola vez y compartiría salt/hash entre las tres cuentas demo. Se descarta: cada semilla conserva un salt aleatorio único y el ahorro es mínimo.
- El `url: "http://127.0.0.1:3000"` fijo en `tests/e2e/audit-security-links.spec.ts` queda fuera del alcance de `pleco-backend`. Recomendación coordinada: usar `baseURL`, precalentar `getDb()` o ajustar el timeout de `signIn` en la suite base. Sin cambios en este repositorio.

### Soporte de pruebas

- `package.json`: nuevo script `test:backend` con `node --test` y un hook local de resolución.
- `tests/backend/register-ts-loader.mjs`: resuelve imports extensionless y el alias `@/` de Next para las pruebas; no modifica la configuración ni el build de la aplicación.
- `lib/http.ts`: `HttpError` pasa de parámetros de propiedad de TypeScript a campos asignados explícitamente. Comportamiento idéntico (`status`, `message`, `retryAfter`); permite que Node 26 haga strip-only de TypeScript en las pruebas.

## 2. Hallazgos estáticos y disposición

| Área | Hallazgo | Disposición |
| --- | --- | --- |
| `lib/reniec.ts`, `app/api/reniec/route.ts` | Múltiples proveedoras en cascada, redirecciones y URLs sin validar en el código parcial previo. | Corregido y cubierto por pruebas. |
| `lib/demo-mode.ts`, `lib/auth.ts`, `lib/db.ts` | Arranque en producción podía sembrar/autenticar identidades demo. | Corregido y cubierto por pruebas. |
| `app/api/panel/pacientes/route.ts`, `lib/patients.ts` | Comprobación de DNI duplicado sólo en alta; índice no único. | Corregido para alta y edición; riesgo de concurrencia documentado abajo. |
| `lib/clinical.ts` | `action=history` podía escribir un DNI ya usado por otro paciente. | Corregido con la misma validación transaccional; cubierto por prueba de integración de servicio. |
| `lib/request-limit.ts` | Límite en memoria por proceso; antes las claves provenían sin condición de cabeceras de proxy. | Corregido: cabeceras sólo con proxy confiable explícito. Queda el riesgo residual de no ser distribuido; requiere coordinación de infraestructura. |
| `lib/scheduling.ts` | Escritura serializada con `SELECT ... FOR UPDATE`, transacciones, `EXISTS` en SQL en lugar de N+1 y proyección pública sin teléfono, DNI ni motivo. `chooseSlot()` consulta por profesional, pero el conjunto está acotado al catálogo. | Sin hallazgos de seguridad bloqueantes. Sin cambios. |
| `lib/clinical.ts`, `lib/clinical-files.ts` | Ficha clínica con permisos por rol y asignación, auditoría, transacciones, adjuntos scoped al paciente, `Cache-Control: private, no-store`, `nosniff`, límite de 10 MB y validación de cabeceras mágicas. | Sin cambios. Queda fuera de alcance un análisis antivirus de contenidos. |
| `lib/payments.ts` | Registros y revisiones en transacción, bloqueo `FOR UPDATE` del pago y del cargo, idempotencia por `(method, reference_key)`, verificación de saldo antes de confirmar y devolución restringida a ADMIN. | Sin hallazgos de integridad de saldo. Sin cambios. |
| `app/api/panel/citas/route.ts` | Acceso restringido a ADMIN/RECEPCIÓN; el filtro SQL usaba `a.status` mientras la respuesta calculaba `effectiveStatus`, y aceptaba `"odonto-b"` de forma incondicional. | Corregido: filtro y proyección comparten el estado efectivo; `"odonto-b"` queda limitado a demo. Se mantiene la exposición de teléfono/DNI sólo al personal autorizado. |
| `app/api/panel/mensajes/route.ts` | Acceso restringido a ADMIN/RECEPCIÓN; transición de estado atómica con `UPDATE ... RETURNING`. | Sin cambios. |
| `app/api/panel/asignaciones/route.ts` | Roles, identificadores y profesional validados. La lectura previa y la escritura no están en una transacción. | Riesgo residual de baja criticidad: operaciones idempotentes sobre asignaciones. Sin cambios. |
| `app/api/reservas/**`, `lib/reservas-validation.ts` | Esquemas Zod para consulta y creación, normalización bilingüe, límite en POST y en gestión por token, token de 64 hex con gracia temporal. La disponibilidad pública GET no tiene límite propio. | Riesgo residual de carga sobre endpoint público. Sin cambios. |
| `lib/http.ts` | Respuestas de error genéricas; códigos internos de DB se registran en servidor, sin stack ni PII al cliente; `private, no-store` en todas las respuestas API. | Sin cambios funcionales. |
| `.github/workflows/deploy.yml` | La acción SSH se referencia por tag flotante `appleboy/ssh-action@v1.2.0` en lugar de SHA fijo. | Riesgo residual de cadena de suministro; requiere decisión de infraestructura. Sin cambios. |
| `lib/db.ts`, `lib/password.ts` (OPS-01) | Primer login en frío ~5.8 s por PGlite + hashing; suite E2E heredada fija el puerto 3000. | Evaluado: no se reutiliza el hash demo ni se debilita scrypt; el ahorro sería ~180 ms una vez y compartiría salts. Sin cambios en backend; recomendación de suite/precalentado coordinada. |

## 3. Pruebas ejecutadas

Comandos ejecutados en `pleco-backend`, con datos sintéticos, directorios temporales privados bajo `C:\Users\PC-SAM\AppData\Local\Temp\opencode`, servidor mock RENIEC en `127.0.0.1` y puerto de prueba `3323`:

- `npm.cmd run lint` — correcto, sin avisos.
- `npm.cmd run typecheck` — correcto (`next typegen && tsc --noEmit`).
- `npm.cmd run test:backend` — **13 pruebas, 13 correctas, 0 fallidas**:
  - SEC-01: sin proveedor configurado no hay llamada externa.
  - SEC-01: se rechazan URLs con credenciales incrustadas.
  - SEC-01: se rechazan esquemas que no sean http/https.
  - SEC-01: proveedor local simulado, una sola llamada con `Authorization` y mapeo de nombre.
  - SEC-01: una redirección del proveedor no se sigue.
  - SEC-02: en producción sin `DENTAL_DEMO_MODE` no se siembran ni autentican identidades demo; la identidad real y sus registros permanecen intactos.
  - BE-01: alta y edición de paciente rechazan DNI duplicado con `409`, no borran registros, propagan el DNI a citas activas y conservan el DNI cuando el campo se omite.
  - BE-01: `action=history` no asigna un DNI ajeno; la transacción se revierte y un DNI libre sí se guarda.
  - BE-02 A: sin proxy confiable, rotar `x-forwarded-for` no evita el `429` tras 24 intentos de `login`.
  - BE-02 A: con `TRUSTED_PROXY_HEADERS=true` y con `VERCEL=1`, las cabeceras de proxy sí separan las cubetas.
  - BE-02 B: `?status=PENDING` y `?status=EXPIRED` devuelven conjuntos disjuntos y coherentes con un hold `PENDING` vencido.
  - BE-02 B: `odonto-b` se acepta y se etiqueta en demo, pero se rechaza con `400` en producción sin demo.

Además se intentó `npm.cmd run build` dos veces en la entrega anterior. Falló antes de compilar por una limitación del entorno: `node_modules` es un junction fuera de la raíz del workspace y Turbopack no resuelve `next/package.json` desde `./app`. El fallback `next build --webpack` alcanzó la compilación pero falló por errores CSS preexistentes y no relacionados con este cambio (`selector ... is not pure`) en `app/panel/clinica/clinica.module.css` y `app/panel/pagos/pagos.module.css`. En consecuencia **no se ejecutó `scripts/verify-local.mjs`**, porque depende de un build de producción previo. El alcance de esta entrega queda cubierto por lint, typecheck y las pruebas de servicio locales.

## 4. Riesgos residuales y recomendaciones coordinadas

1. `patients_dni_idx` no es `UNIQUE`. La validación transaccional evita el caso secuencial, pero dos escrituras concurrentes podrían eludirla. Recomendación: tras deduplicar datos históricos, crear un índice único parcial en una migración coordinada.
2. `lib/request-limit.ts` es local a cada proceso. Ahora ignora las cabeceras de proxy salvo configuración explícita, pero sigue sin ser distribuido. Recomendación: mover el límite a una capa distribuida de confianza.
3. Cuando se habilita `TRUSTED_PROXY_HEADERS=true` o `VERCEL=1`, las cabeceras se usan sin validar su contenido; debe garantizarse que sólo un proxy de confianza puede establecerlas.
4. `RENIEC_API_URL` permite `http:` por requisito contractual. Recomendación: exigir HTTPS en Desarrollo/Producción cuando el proveedor lo soporte.
5. `appleboy/ssh-action@v1.2.0` debería fijarse a un SHA de commit verificado.
6. La disponibilidad pública de reservas no tiene límite propio; puede necesitar protección en el gateway.
7. La validación de archivos clínicos comprueba tipo y cabecera mágica, no contenido malicioso; se recomienda un escaneo externo si se amplía el conjunto de formatos.
8. OPS-01: el primer login en frío sigue dominado por la inicialización de PGlite. No se debilitó scrypt ni se compartió el salt demo; coordinar precalentado de `getDb()`, `baseURL` en la suite heredada o un timeout de login adecuado.
9. La opción visual de `"odonto-b"` en `app/panel/citas/page.tsx` sigue existiendo; la API ya la rechaza fuera de demo, pero la UI debería ocultarla en una revisión de frontend.

## 5. Archivos modificados

- `app/api/panel/citas/route.ts`
- `app/api/panel/pacientes/route.ts`
- `app/api/reniec/route.ts`
- `lib/auth.ts` (trabajo SEC-02 parcial conservado y verificado)
- `lib/clinical.ts`
- `lib/db.ts` (trabajo SEC-02 parcial conservado y verificado)
- `lib/demo-mode.ts` (nuevo, trabajo parcial conservado)
- `lib/http.ts`
- `lib/patients.ts` (nuevo)
- `lib/reniec.ts` (nuevo)
- `lib/request-limit.ts`
- `package.json`
- `scripts/verify-local.mjs` (cambio preexistente de `DENTAL_DEMO_MODE: "true"`, conservado)
- `tests/backend/register-ts-loader.mjs`
- `tests/backend/reniec.test.mjs`
- `tests/backend/patients.test.mjs`
- `tests/backend/demo-mode.test.mjs`
- `tests/backend/clinical-dni.test.mjs`
- `tests/backend/panel-citas.test.mjs` (nuevo)
- `tests/backend/request-limit.test.mjs` (nuevo)
- `project-management/SECURITY_AUDIT.md`

No se usaron credenciales ni DNI reales, ni se contactó a proveedores externos, ni se modificaron contratos de respuesta de forma rompiente.
