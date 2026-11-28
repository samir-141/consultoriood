# Registro de Incidencias (BUG_TRACKER) — Auditoría QA Independiente (A01)

- **Proyecto:** Consultorio Dental Gómez Delgado (`consultorio-dental` v1.0.1)
- **Rama / Base auditada:** `pleco-qa` sobre `4efafc2` (`789b52b`)
- **Fecha de corte:** 2026-11-28
- **Entorno QA aislado:** `http://127.0.0.1:3321`, `DENTAL_DATA_DIR` temporal privado, `NODE_ENV=production`, tráfico externo bloqueado, `/api/reniec` simulado en `503`.
- **Política de estados:** QA independiente reporta incidencias en estado `Abierta` y **nunca cierra incidencias personalmente**. Tras la corrección por el agente responsable, el estado debe pasar a **`Pendiente verificación QA`** (`QA independiente pendiente`) para su validación en la siguiente ronda independiente.

## Resumen ejecutivo de incidencias

| Identificador | Título breve | Ubicación principal | Gravedad | Responsable | Estado actual | Regresión aislada |
| --- | --- | --- | --- | --- | --- | --- |
| `SEC-01` | Fuga externa no configurada y fallback externo en `/api/reniec` | `app/api/reniec/route.ts` | P0 | A03 | `Abierta` | `SEC-01-off`, `SEC-01-config` |
| `SEC-02` | Cuentas y accesos demo sembrados/habilitados en producción sin opt-in | `lib/db.ts`, `app/ingresar/SignInForm.tsx` | P1 | A03 / A02 | `Abierta` | `QA-SEC02` |
| `FE-01` | Guardado clínico asíncrono sobrescribe paciente seleccionado al cambiar rápido | `app/panel/clinica/ClinicaPanel.tsx` | P0 | A02 | `Abierta` | `QA-FE01-R`, `FE-01` |
| `FE-02` | Respuesta tardía de RENIEC sobrescribe ediciones manuales posteriores | `booking-flow.tsx`, `pacientes/page.tsx`, `history-editor.tsx` | P1 | A02 | `Abierta` | `FE-02-reserva`, `FE-02-directorio`, `FE-02-historia` |
| `FE-03` | Botón de copia declara `"✓ Enlace copiado"` ante rechazo del portapapeles | `app/reservar/booking-flow.tsx` | P1 | A02 | `Abierta` | `FE-03` |
| `FE-04` | Paso 1 de `/reservar` promete bloqueo de horario sin retención real en servidor | `app/reservar/booking-flow.tsx` | P1 | A02 | `Abierta` | `QA-C01` |
| `BE-01` | Edición de paciente (`POST /api/panel/pacientes`) permite DNI duplicado sin `409` | `app/api/panel/pacientes/route.ts`, `lib/schema.ts` | P1 | A03 | `Abierta` | `QA-BE01-PAC` |
| `BE-01-CLI` | Guardado de historia clínica (`action=history`) permite DNI duplicado sin `409` | `lib/clinical.ts` | P2 | A03 | `Abierta` | `QA-BE01-HIS` |
| `BE-02` | Confianza ciega en `x-forwarded-for`/`x-real-ip` y filtro `status` desfasado en `/api/panel/citas` | `lib/request-limit.ts`, `app/api/panel/citas/route.ts` | P1 | A03 | `Abierta` | `QA-BE02-RL` |
| `QA-N02-GAP` | Componente `NextAppointment` desconectado de portada `/` tras rediseño | `app/page.tsx`, `app/components/next-appointment.tsx` | P2 | A02 / A00 | `Abierta` | `QA-N02` |
| `FE-05` | Formularios sin candado síncrono `useRef` envían doble `POST` en mismo frame | `app/reservar/booking-flow.tsx`, `app/panel/pacientes/page.tsx` | P2 | A02 | `Abierta` | Diagnóstico `QA-R01` |
| `OPS-01` | Arranque en frío de PGlite/scrypt excede 5 s en primer login y `:3000` fijo en suite heredada | `lib/db.ts`, `tests/e2e/audit-security-links.spec.ts` | P3 | A03 / A00 | `Abierta` | `FE-01` (línea 15) |

---

## Detalle de incidencias (12 campos obligatorios)

### 1. SEC-01 — Fuga externa no configurada y fallback externo en `GET /api/reniec`

1. **Identificador único:** `SEC-01`
2. **Ubicación:** [`app/api/reniec/route.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/api/reniec/route.ts#L59-L98)
3. **Descripción:** `GET /api/reniec` ejecuta incondicionalmente `queryProvider("https://api.apis.net.pe/v1/dni?numero=" + dni, {})` aunque no exista `RENIEC_API_URL`, `RENIEC_API_TOKEN` ni `APIS_NET_PE_TOKEN`. Además, cuando `RENIEC_API_URL` está configurada y responde `503`, continúa hasta la línea 86 y consulta el dominio externo `api.apis.net.pe`, filtrando el DNI fuera del entorno local.
4. **Evidencia:** [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts#L72-L93) (`SEC-01-off`, `SEC-01-config`) y [`project-management/evidence/logs/qa-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log).
5. **Pasos de reproducción:**
   1. Ejecutar `GET /api/reniec?dni=00000000` sin `RENIEC_API_URL` ni tokens configurados, interceptando `globalThis.fetch`.
   2. Repetir con `RENIEC_API_URL=http://127.0.0.1:3321/qa-provider` devolviendo `503`.
6. **Resultado esperado:** Sin configuración: `0` llamadas salientes (`calls === 0`) y respuesta `{ ok: false, configured: false }`. Con `RENIEC_API_URL` configurada: `1` llamada únicamente al origen configurado, sin fallback a `api.apis.net.pe`.
7. **Resultado obtenido:** `SEC-01-off failed 11ms assertion-line=86` (`1` llamada saliente en lugar de `0`) y `SEC-01-config failed 19ms assertion-line=86` (`2` llamadas a `2` orígenes distintos en lugar de `1`).
8. **Gravedad (P0-P4):** `P0`
9. **Posible causa raíz:** Falta de retorno temprano cuando `customUrl` está definido (o cuando no hay proveedor habilitado), dejando el bloque público `v1` sin `return` previo ni bandera de habilitación explícita.
10. **Agente responsable:** `A03` (Backend / Seguridad)
11. **Criterios de aceptación:** `SEC-01-off` y `SEC-01-config` pasan en `node tests/qa/run.mjs`; sin configuración no se realiza ningún `fetch` externo y con `RENIEC_API_URL` no hay fallback a terceros.
12. **Estado actual:** `Abierta` (transición esperada tras fix: `Pendiente verificación QA`)

---

### 2. SEC-02 — Cuentas demo sembradas y habilitadas en producción sin opt-in explícito

1. **Identificador único:** `SEC-02`
2. **Ubicación:** [`lib/db.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/db.ts#L14-L54) y [`app/ingresar/SignInForm.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/ingresar/SignInForm.tsx#L8-L12)
3. **Descripción:** En compilación/ejecución `NODE_ENV=production` sin ninguna variable de opt-in, `seed()` inserta las tres cuentas demo (`admin@demo.test`, `recepcion@demo.test`, `odontologia@demo.test` con contraseña fija `DemoDental!101`) y `SignInForm.tsx` renderiza el desplegable `"Accesos de demostración"` que rellena credenciales en un clic.
4. **Evidencia:** [`tests/qa/audit-extra.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/audit-extra.spec.ts#L452-L459) (`QA-SEC02`) y [`project-management/evidence/logs/qa-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log).
5. **Pasos de reproducción:**
   1. Arrancar servidor con `NODE_ENV=production` y sin variables de entorno demo.
   2. Abrir `GET /ingresar` y verificar la presencia de `"Accesos de demostración"`.
   3. Enviar `POST /api/sesion` con una cuenta `@demo.test` y su contraseña de demo.
6. **Resultado esperado:** En `NODE_ENV=production` sin opt-in explícito, `/ingresar` no debe exponer accesos demo y `POST /api/sesion` con cuentas demo no debe autenticar (`401`).
7. **Resultado obtenido:** `QA-SEC02 failed 5187ms assertion-line=454` — el desplegable `"Accesos de demostración"` está visible en producción y las cuentas demo quedan sembradas y activas.
8. **Gravedad (P0-P4):** `P1`
9. **Posible causa raíz:** `seed()` en `lib/db.ts` y `SignInForm.tsx` no condicionan las cuentas de demostración a una variable explícita de entorno (o exclusión en producción sin opt-in).
10. **Agente responsable:** `A03` (Backend/BD) y `A02` (UI `/ingresar`)
11. **Criterios de aceptación:** En producción sin opt-in, las cuentas demo no se siembran ni se muestran en `/ingresar`; el modo demo local/QA queda controlado por opt-in explícito documentado.
12. **Estado actual:** `Abierta` (transición esperada tras fix: `Pendiente verificación QA`)

---

### 3. FE-01 — Guardado clínico asíncrono sobrescribe la ficha seleccionada al cambiar rápido

1. **Identificador único:** `FE-01`
2. **Ubicación:** [`app/panel/clinica/ClinicaPanel.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/clinica/ClinicaPanel.tsx#L119-L195)
3. **Descripción:** `postAction` y `uploadAttachment` capturan `patientId` en su closure al disparar un `POST /api/panel/clinica/[id]` sin deshabilitar los botones de cambio rápido de paciente (`quickPatientList`, líneas 255-264) ni `Cambiar paciente` (línea 218). Si el usuario cambia a otro paciente (`Beta`) antes de concluir el `POST` de `Alfa`, `refreshRecord("alfa", resetDraft)` sobrescribe `record` y `draft` con los datos de `Alfa` mientras la URL indica `?paciente=beta`.
4. **Evidencia:** [`tests/qa/audit-extra.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/audit-extra.spec.ts#L31-L82) (`QA-FE01-R`) y [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts#L95-L112) (`FE-01`).
5. **Pasos de reproducción:**
   1. Iniciar sesión como `Administración` y abrir `/panel/clinica?paciente=alfa`.
   2. Pulsar `Guardar historia clínica` manteniendo en vuelo `POST /api/panel/clinica/alfa`.
   3. Pulsar `Ficha Beta` y esperar que renderice `Ficha Beta`.
   4. Completar el `POST` tardío de `alfa`.
6. **Resultado esperado:** El cambio de paciente se bloquea durante el guardado o el `POST` previo no sobrescribe la vista ni el borrador de `Ficha Beta`.
7. **Resultado obtenido:** `QA-FE01-R failed 6528ms assertion-line=81` — URL muestra `?paciente=beta`, pero el encabezado y los datos mostrados revierten a `Ficha Alfa`.
8. **Gravedad (P0-P4):** `P0`
9. **Posible causa raíz:** Falta de `ref` de paciente activo o secuencia de solicitud en `postAction`/`uploadAttachment` y botones de cambio rápido sin `disabled={saving}`.
10. **Agente responsable:** `A02` (Frontend Clínica)
11. **Criterios de aceptación:** `QA-FE01-R` y `FE-01` pasan; la ficha visible siempre coincide con `paciente=` en la URL tras concluir cualquier guardado previo.
12. **Estado actual:** `Abierta` (transición esperada tras fix: `Pendiente verificación QA`)

---

### 4. FE-02 — Respuesta tardía de RENIEC sobrescribe ediciones manuales posteriores

1. **Identificador único:** `FE-02`
2. **Ubicación:** [`app/reservar/booking-flow.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/booking-flow.tsx#L173-L202), [`app/panel/pacientes/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/pacientes/page.tsx#L311-L332), [`app/panel/clinica/history-editor.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/clinica/history-editor.tsx#L105-L132)
3. **Descripción:** En las tres pantallas con autocompletado RENIEC, una consulta lenta en vuelo sobrescribe datos editados después por el usuario: en `booking-flow.tsx` `reniecSeqRef` no se invalida al editar `dni` o `name` y `setPatient` reescribe `dni: clean`; en `pacientes/page.tsx` y `history-editor.tsx` faltan `AbortController`/secuencia y se usan closures obsoletos (`!name.trim()` y `draft`).
4. **Evidencia:** [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts#L114-L151) (`FE-02-reserva`, `FE-02-directorio`, `FE-02-historia`) y [`project-management/evidence/logs/qa-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log).
5. **Pasos de reproducción:**
   1. En `/reservar` (Paso 2), `/panel/pacientes` (Nuevo paciente) o `/panel/clinica` (Filiación), escribir `00000000` en DNI para disparar `GET /api/reniec?dni=00000000` (manteniéndolo pendiente).
   2. Editar DNI a `123` y escribir `"Edición vigente"` en nombre.
   3. Liberar la respuesta de RENIEC con `"Respuesta anterior"`.
6. **Resultado esperado:** Ninguna respuesta RENIEC tardía debe modificar el DNI o nombre ya editados (`dni="123"`, `name="Edición vigente"`).
7. **Resultado obtenido:** `FE-02-reserva failed 6754ms assertion-line=148` (`dni` vuelve a `00000000`), `FE-02-directorio failed 7106ms assertion-line=149` (`name` sobrescrito), `FE-02-historia failed 6605ms assertion-line=148` (`dni` vuelve a `00000000`).
8. **Gravedad (P0-P4):** `P1`
9. **Posible causa raíz:** Falta de invalidación de secuencia y `AbortController` al editar manualmente DNI/nombre, y uso de closures obsoletos al aplicar `res.fullName`.
10. **Agente responsable:** `A02` (Frontend)
11. **Criterios de aceptación:** `FE-02-reserva`, `FE-02-directorio` y `FE-02-historia` pasan en `node tests/qa/run.mjs`.
12. **Estado actual:** `Abierta` (transición esperada tras fix: `Pendiente verificación QA`)

---

### 5. FE-03 — Confirmación falsa de copia al portapapeles cuando la operación es denegada

1. **Identificador único:** `FE-03`
2. **Ubicación:** [`app/reservar/booking-flow.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/booking-flow.tsx#L885-L895)
3. **Descripción:** El botón `Copiar enlace de mi cita` ejecuta `await navigator.clipboard?.writeText(fullUrl).catch(() => undefined); setCopiedLink(true);`, silenciando cualquier error de permisos (`NotAllowedError`) o ausencia de `navigator.clipboard` y declarando éxito (`"✓ Enlace copiado"`).
4. **Evidencia:** [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts#L153-L166) (`FE-03`) y [`project-management/evidence/logs/qa-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log).
5. **Pasos de reproducción:**
   1. Simular `navigator.clipboard.writeText` rechazando con `DOMException("QA", "NotAllowedError")`.
   2. Completar una reserva hasta Paso 3 y pulsar `Copiar enlace de mi cita`.
6. **Resultado esperado:** No mostrar `"✓ Enlace copiado"` cuando `writeText` falle o falte; conservar alternativa accesible (`/mi-cita/[token]` visible o seleccionable) e informar al usuario.
7. **Resultado obtenido:** `FE-03 failed 7229ms assertion-line=165` — el botón cambia a `"✓ Enlace copiado"` pese al fallo.
8. **Gravedad (P0-P4):** `P1`
9. **Posible causa raíz:** `.catch(() => undefined)` ignora el rechazo de `writeText` y `setCopiedLink(true)` se ejecuta incondicionalmente (además de no validar si `navigator.clipboard?.writeText` existe).
10. **Agente responsable:** `A02` (Frontend Reservas)
11. **Criterios de aceptación:** `FE-03` pasa; si `writeText` falla o no existe, `copiedLink` no se activa y se muestra mensaje/alternativa sin declarar éxito.
12. **Estado actual:** `Abierta` (transición esperada tras fix: `Pendiente verificación QA`)

---

### 6. FE-04 — Paso 1 de `/reservar` promete bloqueo de horario sin retención real en servidor

1. **Identificador único:** `FE-04`
2. **Ubicación:** [`app/reservar/booking-flow.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/booking-flow.tsx#L591-L599)
3. **Descripción:** Al seleccionar un turno en el Paso 1, la UI muestra `"Horario seleccionado y bloqueado para ti:"` antes de enviar `POST /api/reservas` (que ocurre recién al enviar el Paso 2). Si un tercero reserva ese turno mientras el paciente completa sus datos, el segundo obtiene `201` y el primero falla con `409` al confirmar.
4. **Evidencia:** [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts#L168-L181) (`QA-C01`) y [`project-management/evidence/logs/qa-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log).
5. **Pasos de reproducción:**
   1. En `/reservar`, elegir un turno en Paso 1 (observar mensaje `"bloqueado para ti"`).
   2. Avanzar al Paso 2.
   3. Reservar ese mismo horario mediante `POST /api/reservas` desde otro cliente.
   4. Enviar el formulario en el navegador.
6. **Resultado esperado:** O no prometer que el horario está bloqueado mientras no exista retención en servidor (copy honesto sujeto a confirmación), o crear una retención real en servidor al seleccionar el turno.
7. **Resultado obtenido:** `QA-C01 failed 1836ms assertion-line=180` (`promisedHold` fue `true` pese a que `POST /api/reservas` concurrente devolvió `201` y el navegador falló con `409`).
8. **Gravedad (P0-P4):** `P1`
9. **Posible causa raíz:** El cambio a confirmación directa en 1 paso (`4efafc2`) conservó el copy `"bloqueado para ti"` heredado del diseño previo con hold en Paso 1.
10. **Agente responsable:** `A02` (Frontend Reservas)
11. **Criterios de aceptación:** `QA-C01` pasa; el copy no promete bloqueo inexistente o existe hold real previo que rechaza el segundo intento con `409`.
12. **Estado actual:** `Abierta` (transición esperada tras fix: `Pendiente verificación QA`)

---

### 7. BE-01 — Edición de paciente (`POST /api/panel/pacientes`) permite DNI duplicado sin `409`

1. **Identificador único:** `BE-01`
2. **Ubicación:** [`app/api/panel/pacientes/route.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/api/panel/pacientes/route.ts#L56-L74) y [`lib/schema.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/schema.ts#L73)
3. **Descripción:** Al crear un paciente (`!id`), `POST /api/panel/pacientes` verifica duplicidad de `dni` y responde `409`. Sin embargo, al editar un paciente existente (`id` presente), omite la validación (`if (!id && dni)`) y la tabla `patients` carece de restricción `UNIQUE` sobre `dni`, permitiendo asignar el DNI de otro paciente y generar duplicados en el directorio.
4. **Evidencia:** [`tests/qa/audit-extra.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/audit-extra.spec.ts#L461-L481) (`QA-BE01-PAC`) y [`project-management/evidence/logs/qa-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log).
5. **Pasos de reproducción:**
   1. Como `Recepción`, crear Paciente A con DNI `49xxxxxx` (`201`).
   2. Crear Paciente B sin DNI (`201`).
   3. Enviar `POST /api/panel/pacientes` con `{ id: patientB.id, name, phone, dni: "49xxxxxx" }`.
6. **Resultado esperado:** HTTP `409 Conflict` indicando que ya existe un paciente registrado con ese DNI.
7. **Resultado obtenido:** `QA-BE01-PAC failed 811ms assertion-line=480` — devolvió `200 OK` y duplicó el DNI entre dos pacientes distintos.
8. **Gravedad (P0-P4):** `P1`
9. **Posible causa raíz:** Condición `if (!id && dni)` excluye las actualizaciones (`id` presente) y falta índice único parcial `CREATE UNIQUE INDEX ... ON patients(dni) WHERE dni IS NOT NULL` (o verificación transaccional `WHERE dni = $1 AND id <> $2`).
10. **Agente responsable:** `A03` (Backend / BD)
11. **Criterios de aceptación:** `QA-BE01-PAC` pasa; tanto alta como edición de paciente rechazan con `409` un DNI perteneciente a otro `id`.
12. **Estado actual:** `Abierta` (transición esperada tras fix: `Pendiente verificación QA`)

---

### 8. BE-01-CLI — Guardado de historia clínica (`action=history`) permite DNI duplicado sin `409`

1. **Identificador único:** `BE-01-CLI`
2. **Ubicación:** [`lib/clinical.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/clinical.ts#L347-L355)
3. **Descripción:** Al guardar la historia clínica completa (`POST /api/panel/clinica/[id]` con `action: "history"`), `lib/clinical.ts` actualiza `patients.dni` con `validated.filiation.dni` sin verificar si ese DNI ya pertenece a otro paciente (`id <> $1`), propagando duplicidad de DNI desde la ficha clínica.
4. **Evidencia:** [`tests/qa/audit-extra.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/audit-extra.spec.ts#L483-L505) (`QA-BE01-HIS`) y [`project-management/evidence/logs/qa-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log).
5. **Pasos de reproducción:**
   1. Como `Administración`, crear Paciente A con DNI `48xxxxxx` y Paciente B sin DNI.
   2. Enviar `POST /api/panel/clinica/${patientB.id}` con `action: "history"` y `filiation.dni = "48xxxxxx"`.
6. **Resultado esperado:** HTTP `409 Conflict` sin modificar `patients.dni` ni guardar DNI duplicado.
7. **Resultado obtenido:** `QA-BE01-HIS failed 1061ms assertion-line=504` — devolvió `201 Created` y grabó el DNI duplicado en Paciente B.
8. **Gravedad (P0-P4):** `P2`
9. **Posible causa raíz:** Ausencia de verificación de unicidad de `filiation.dni` contra otros registros en `patients` antes del `UPDATE patients` en `writeClinicalRecord` (y falta de constraint único en esquema).
10. **Agente responsable:** `A03` (Backend / Clínica)
11. **Criterios de aceptación:** `QA-BE01-HIS` pasa; `action=history` devuelve `409` si `filiation.dni` pertenece a otro paciente distinto.
12. **Estado actual:** `Abierta` (transición esperada tras fix: `Pendiente verificación QA`)

---

### 9. BE-02 — Confianza ciega en cabeceras proxy para rate limit y filtro `status` desfasado en `/api/panel/citas`

1. **Identificador único:** `BE-02`
2. **Ubicación:** [`lib/request-limit.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/request-limit.ts#L8-L13) y [`app/api/panel/citas/route.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/api/panel/citas/route.ts#L54,L128,L146,L152)
3. **Descripción:**
   - En `lib/request-limit.ts`, `clientKey()` confía incondicionalmente en `x-forwarded-for` y `x-real-ip` enviados por cualquier cliente sin validar proxy confiable, permitiendo evadir los límites locales (`login: 24/min`, `booking: 60/min`, `reniec: 20/min`, `token: 60/min`) rotando la cabecera en cada petición.
   - En `app/api/panel/citas/route.ts`, el SQL filtra `a.status = $3` (línea 128) antes de calcular la expiración efectiva (`effectiveStatus` en línea 152), por lo que `?status=EXPIRED` omite retenciones `PENDING` ya vencidas no barridas y `?status=PENDING` devuelve registros cuyo estado JSON es `"EXPIRED"`. Además mantiene referencias demo fijas a `"odonto-b"` (líneas 54 y 146; también en [`app/panel/citas/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/citas/page.tsx#L169)).
4. **Evidencia:** [`tests/qa/audit-extra.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/audit-extra.spec.ts#L507-L520) (`QA-BE02-RL`), revisión estática de `citas/route.ts` y [`project-management/evidence/logs/qa-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log).
5. **Pasos de reproducción:**
   1. Enviar 26 `POST /api/sesion` fallidos desde el mismo origen local cambiando `x-forwarded-for: 198.51.100.<10+i>` en cada intento.
   2. En `/api/panel/citas?status=EXPIRED` o `?status=PENDING`, inspeccionar líneas 128 vs 152.
6. **Resultado esperado:** Sin proxy confiable configurado, los límites locales no deben poder evadirse rotando `x-forwarded-for` (`429` tras 24 intentos); y el filtro `status` de `/api/panel/citas` debe ser coherente con `effectiveStatus`.
7. **Resultado obtenido:** `QA-BE02-RL failed 1874ms assertion-line=519` (los 26 intentos devolvieron `401` sin disparar `429`).
8. **Gravedad (P0-P4):** `P1`
9. **Posible causa raíz:** Uso directo de cabeceras reenviadas sin configuración explícita de proxy confiable (`TRUSTED_PROXY`), y divergencia entre predicado SQL y mapeo JS de vencimiento `PENDING -> EXPIRED`.
10. **Agente responsable:** `A03` (Backend / Seguridad)
11. **Criterios de aceptación:** `QA-BE02-RL` pasa en entorno local sin proxy confiable; `GET /api/panel/citas?status=PENDING|EXPIRED` alinea el filtro SQL con la expiración efectiva (y se documenta/limpia `"odonto-b"`).
12. **Estado actual:** `Abierta` (transición esperada tras fix: `Pendiente verificación QA`)

---

### 10. QA-N02-GAP — Componente `NextAppointment` desconectado de la portada `/` tras rediseño

1. **Identificador único:** `QA-N02-GAP`
2. **Ubicación:** [`app/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/page.tsx) y [`app/components/next-appointment.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/components/next-appointment.tsx)
3. **Descripción:** El componente `NextAppointment` (`Consultar próximo turno` -> `/api/disponibilidad/proxima`) permanece implementado y documentado en [`QA_REPORT.md`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/QA_REPORT.md#L13) y [`CURRENT_STATE.md`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/CURRENT_STATE.md#L3), pero fue retirado de `app/page.tsx` en el commit `7e5bbd6`, dejando código huérfano y causando el timeout de `QA-N02`.
4. **Evidencia:** [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts#L202-L209) (`QA-N02`) y [`project-management/evidence/logs/qa-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log).
5. **Pasos de reproducción:**
   1. Navegar a `/`.
   2. Buscar el botón `Consultar próximo turno`.
6. **Resultado esperado:** O el widget `<NextAppointment />` se renderiza en `/` y pasa `QA-N02`, o se confirma su retiro definitivo actualizando documentación y suite QA.
7. **Resultado obtenido:** `QA-N02 timedOut 35076ms` por ausencia del botón en `/`.
8. **Gravedad (P0-P4):** `P2`
9. **Posible causa raíz:** Rediseño de portada en `7e5bbd6` omitió reinsertar `<NextAppointment />` y enlaces a `/servicios/[servicio]`.
10. **Agente responsable:** `A02` (Frontend) / `A00` (Coordinador, decisión de producto)
11. **Criterios de aceptación:** Alineación explícita entre `app/page.tsx`, documentación y resultado verde de `QA-N02` (o retiro formal acordado).
12. **Estado actual:** `Abierta` (transición esperada tras fix: `Pendiente verificación QA`)

---

### 11. FE-05 — Formularios sin candado síncrono `useRef` emiten doble `POST` ante doble clic en el mismo frame

1. **Identificador único:** `FE-05`
2. **Ubicación:** [`app/reservar/booking-flow.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/booking-flow.tsx#L222-L228) y [`app/panel/pacientes/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/pacientes/page.tsx#L334-L353)
3. **Descripción:** El bloqueo de doble envío depende de estado React (`submitting`/`busy`), cuya actualización es asíncrona. Dos clics síncronos en el mismo frame disparan dos `POST`. En `/api/reservas` la clave `Idempotency-Key` evita duplicar la cita en BD (`QA-R01`), pero en `/api/panel/pacientes` (alta sin `id` ni `dni`) no hay `Idempotency-Key` y pueden crearse pacientes duplicados.
4. **Evidencia:** Diagnóstico previo de `QA-R01` (`task-245`, `expect(postCount).toBe(1)` falló al emitirse 2 `POST /api/reservas` antes del render `disabled={submitting}`).
5. **Pasos de reproducción:**
   1. En `/reservar` (Paso 2) con datos válidos, invocar dos clics síncronos sobre `Confirmar reserva` en el mismo tick (`el.click(); el.click();`).
   2. Observar peticiones `POST` salientes en red.
6. **Resultado esperado:** Emitir exactamente `1` petición `POST` por intento mediante candado síncrono `useRef`.
7. **Resultado obtenido:** Se emiten `2` peticiones `POST` desde el cliente (deduplicadas en `/api/reservas` por `Idempotency-Key`, no así en altas sin DNI de `/api/panel/pacientes`).
8. **Gravedad (P0-P4):** `P2`
9. **Posible causa raíz:** Ausencia de guardia síncrona con `useRef` previa al `setState` en handlers `onSubmit`.
10. **Agente responsable:** `A02` (Frontend)
11. **Criterios de aceptación:** Un doble clic síncrono en el botón de envío dispara exactamente `1` petición `POST` tanto en `/reservar` como en `/panel/pacientes`.
12. **Estado actual:** `Abierta` (transición esperada tras fix: `Pendiente verificación QA`)

---

### 12. OPS-01 — Arranque en frío de PGlite/scrypt >5 s en primer `POST /api/sesion` y `:3000` fijo en suite heredada

1. **Identificador único:** `OPS-01`
2. **Ubicación:** [`lib/db.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/db.ts#L30-L79) y [`tests/e2e/audit-security-links.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/audit-security-links.spec.ts#L274)
3. **Descripción:**
   - Con `DENTAL_DATA_DIR` vacío, el primer `POST /api/sesion` ejecuta `initialize()` (PGlite WASM + DDL + 3× `scryptSync` + 1× `scrypt`) y tarda `~5.8 s` (`5854 ms` medidos), provocando que `FE-01` falle en el timeout de 5 s de `signIn` (`baseline.spec.ts:15`) antes de llegar a la aserción real de carrera.
   - `tests/e2e/audit-security-links.spec.ts:274` fija `url: "http://127.0.0.1:3000"` al inyectar cookie de prueba, rompiendo su portabilidad hacia `:3321`.
4. **Evidencia:** [`project-management/evidence/logs/qa-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log) (`FE-01 failed 5770ms assertion-line=15`) y [`tests/qa/audit-extra.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/audit-extra.spec.ts#L22) (`QA-FE01-R` con timeout de login 15 s alcanza la línea 81).
5. **Pasos de reproducción:**
   1. Ejecutar `node tests/qa/run.mjs FE-01` contra servidor recién arrancado con BD temporal vacía.
   2. Revisar línea 274 de `tests/e2e/audit-security-links.spec.ts`.
6. **Resultado esperado:** Primer inicio de sesión bajo 5 s (o precarga de `getDb()` / timeout apropiado en `baseline.spec.ts:15`) y uso de `baseURL` relativo en `tests/e2e/audit-security-links.spec.ts`.
7. **Resultado obtenido:** `FE-01` falla en línea 15 a los `5770 ms` en frío; `audit-security-links.spec.ts` queda acoplado al puerto `3000`.
8. **Gravedad (P0-P4):** `P3`
9. **Posible causa raíz:** Inicialización perezosa de PGlite + hashing `scryptSync` múltiple en el primer request autenticado, y cookie URL fija en prueba E2E heredada.
10. **Agente responsable:** `A03` (BD/arranque) y `A00` (suite base)
11. **Criterios de aceptación:** `FE-01` alcanza su aserción de carrera sin expirar en login inicial; `audit-security-links.spec.ts` no depende de puerto `3000` fijo.
12. **Estado actual:** `Abierta` (transición esperada tras fix: `Pendiente verificación QA`)
