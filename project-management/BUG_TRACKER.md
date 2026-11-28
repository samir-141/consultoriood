# Registro de Incidencias (BUG_TRACKER) — Auditoría QA Independiente (A01)

- **Proyecto:** Consultorio Dental Gómez Delgado (`consultorio-dental` v1.0.1)
- **Rama / Base inicial:** `pleco-qa` sobre `4efafc2` (`789b52b`)
- **Rama / Integración validada:** `pleco-qa` tras merge `fb5bac2` (`pleco` + `1d705b3`)
- **Fecha de validación final:** 2026-11-28
- **Entorno QA aislado:** `http://127.0.0.1:3321` (`DENTAL_DEMO_MODE=true`), `http://127.0.0.1:3325` (`NODE_ENV=production` sin opt-in demo para `QA-SEC02`), `http://127.0.0.1:3326` (hold expirado para `QA-BE02-CITAS`), `DENTAL_DATA_DIR` temporal privado, tráfico externo bloqueado.
- **Política de cierre:** Solo QA independiente cierra incidencias tras verificar su regresión en entorno limpio (`Verificada / Cerrada`). Cualquier incidencia con verificación pendiente o reserva parcial documentada permanece `Abierta`.

## Resumen ejecutivo de incidencias (Antes vs Después)

| Identificador | Título breve | Ubicación principal | Gravedad | Responsable | Estado inicial | Estado final | Regresión verificada |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `SEC-01` | Fuga externa no configurada y fallback externo en `/api/reniec` | `app/api/reniec/route.ts`, `lib/reniec.ts` | P0 | A03 | `Abierta` | `Verificada / Cerrada` | `SEC-01-off`, `SEC-01-config`, `reniec.test.mjs` |
| `SEC-02` | Cuentas y accesos demo sembrados/habilitados en producción sin opt-in | `lib/db.ts`, `lib/demo-mode.ts`, `app/ingresar/page.tsx`, `SignInForm.tsx` | P1 | A03 / A02 | `Abierta` | `Verificada / Cerrada` | `QA-SEC02`, `demo-mode.test.mjs` |
| `FE-01` | Guardado clínico asíncrono sobrescribe paciente seleccionado al cambiar rápido | `app/panel/clinica/ClinicaPanel.tsx` | P0 | A02 | `Abierta` | `Verificada / Cerrada` | `FE-01`, `QA-FE01-R` |
| `FE-02` | Respuesta tardía de RENIEC sobrescribe ediciones manuales posteriores | `booking-flow.tsx`, `pacientes/page.tsx`, `history-editor.tsx` | P1 | A02 | `Abierta` | `Verificada / Cerrada` | `FE-02-reserva`, `FE-02-directorio`, `FE-02-historia` |
| `FE-03` | Botón de copia declara `"✓ Enlace copiado"` ante rechazo del portapapeles | `app/reservar/booking-flow.tsx` | P1 | A02 | `Abierta` | `Verificada / Cerrada` | `FE-03` |
| `FE-04` | Paso 1 de `/reservar` promete bloqueo de horario sin retención real en servidor | `app/reservar/booking-flow.tsx` | P1 | A02 | `Abierta` | `Verificada / Cerrada` | `QA-C01` |
| `BE-01` | Edición de paciente (`POST /api/panel/pacientes`) permite DNI duplicado sin `409` | `app/api/panel/pacientes/route.ts`, `lib/patients.ts` | P1 | A03 | `Abierta` | `Verificada / Cerrada` | `QA-BE01-PAC`, `patients.test.mjs` |
| `BE-01-CLI` | Guardado de historia clínica (`action=history`) permite DNI duplicado sin `409` | `lib/clinical.ts`, `lib/patients.ts` | P2 | A03 | `Abierta` | `Verificada / Cerrada` | `QA-BE01-HIS`, `clinical-dni.test.mjs` |
| `BE-02` | Confianza ciega en `x-forwarded-for`/`x-real-ip` y filtro `status` desfasado en `/api/panel/citas` | `lib/request-limit.ts`, `app/api/panel/citas/route.ts` | P1 | A03 | `Abierta` | `Verificada / Cerrada` | `QA-BE02-RL`, `QA-BE02-CITAS`, `request-limit.test.mjs`, `panel-citas.test.mjs` |
| `QA-N02-GAP` | Componente `NextAppointment` desconectado de portada `/` tras rediseño | `app/page.tsx`, `app/components/next-appointment.tsx` | P2 | A02 / A00 | `Abierta` | `Verificada / Cerrada` | `QA-N02` |
| `FE-05` | Formularios sin candado síncrono `useRef` envían doble `POST` en mismo frame | `app/reservar/booking-flow.tsx`, `app/panel/pacientes/page.tsx` | P2 | A02 | `Abierta` | `Verificada / Cerrada` | `QA-R01` (doble clic en `/reservar` y `/panel/pacientes`) |
| `OPS-01` | Arranque en frío de PGlite/scrypt >5 s en primer login y `:3000` fijo en suite heredada | `lib/db.ts`, `tests/e2e/audit-security-links.spec.ts` | P3 | A03 / A00 | `Abierta` | `Abierta` (reserva parcial) | `FE-01` pasó en `3988 ms`; línea 274 de `audit-security-links.spec.ts` sigue con `:3000` fijo |

---

## Detalle de incidencias (12 campos obligatorios)

### 1. SEC-01 — Fuga externa no configurada y fallback externo en `GET /api/reniec`

1. **Identificador único:** `SEC-01`
2. **Ubicación:** [`app/api/reniec/route.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/api/reniec/route.ts), [`lib/reniec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/reniec.ts#L39-L117)
3. **Descripción:** `GET /api/reniec` ejecutaba `fetch` hacia `https://api.apis.net.pe/v1/dni` sin configuración y como fallback cuando `RENIEC_API_URL` devolvía error.
4. **Evidencia:** [`project-management/evidence/logs/qa-baseline.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-baseline.log) (antes) y [`project-management/evidence/logs/qa-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) (después: `SEC-01-off passed 7ms`, `SEC-01-config passed 2ms`, `reniec.test.mjs` 5/5).
5. **Pasos de reproducción:** Ejecutar `SEC-01-off` y `SEC-01-config` en `tests/qa/baseline.spec.ts` y `npm.cmd run test:backend`.
6. **Resultado esperado:** `0` llamadas salientes sin configuración y `1` única llamada al origen configurado sin fallback ni redirecciones.
7. **Resultado obtenido:** Inicialmente fallaba en línea 86 (`calls=1` sin config y `calls=2` con config en `503`). Tras la corrección en `lib/reniec.ts`, ambas pruebas pasan (`SEC-01-off passed 7ms`, `SEC-01-config passed 2ms`).
8. **Gravedad (P0-P4):** `P0`
9. **Posible causa raíz:** Ausencia de retorno temprano y fallback hardcodeado a `api.apis.net.pe/v1`.
10. **Agente responsable:** `A03` (Backend / Seguridad)
11. **Criterios de aceptación:** `SEC-01-off`, `SEC-01-config` y `tests/backend/reniec.test.mjs` aprobados.
12. **Estado actual:** `Verificada / Cerrada`

---

### 2. SEC-02 — Cuentas demo sembradas y habilitadas en producción sin opt-in explícito

1. **Identificador único:** `SEC-02`
2. **Ubicación:** [`lib/db.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/db.ts#L66), [`lib/demo-mode.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/demo-mode.ts), [`app/ingresar/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/ingresar/page.tsx#L27), [`app/ingresar/SignInForm.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/ingresar/SignInForm.tsx)
3. **Descripción:** En `NODE_ENV=production` sin opt-in se sembraban cuentas `@demo.test` y se mostraba el bloque `"Accesos de demostración"` en `/ingresar`.
4. **Evidencia:** [`project-management/evidence/logs/qa-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) (`QA-SEC02 passed 4701ms` en servidor `:3325` sin `DENTAL_DEMO_MODE`, `demo-mode.test.mjs` passed).
5. **Pasos de reproducción:** Iniciar servidor `NODE_ENV=production` sin `DENTAL_DEMO_MODE` en `:3325`, visitar `/ingresar` y enviar `POST /api/sesion` con cuenta `@demo.test`.
6. **Resultado esperado:** Ausencia de `"Accesos de demostración"` en `/ingresar` y respuesta `401` en `POST /api/sesion`.
7. **Resultado obtenido:** Inicialmente falló en línea 454 (`Accesos de demostración` visible). Tras la corrección (`isDemoEnabled()`), `QA-SEC02` pasó en `4701 ms`.
8. **Gravedad (P0-P4):** `P1`
9. **Posible causa raíz:** Semilla y formulario demo ejecutándose sin comprobar `DENTAL_DEMO_MODE === "true"` en producción.
10. **Agente responsable:** `A03` / `A02`
11. **Criterios de aceptación:** `QA-SEC02` y `tests/backend/demo-mode.test.mjs` aprobados.
12. **Estado actual:** `Verificada / Cerrada`

---

### 3. FE-01 — Guardado clínico asíncrono sobrescribe la ficha seleccionada al cambiar rápido

1. **Identificador único:** `FE-01`
2. **Ubicación:** [`app/panel/clinica/ClinicaPanel.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/clinica/ClinicaPanel.tsx#L125-L268)
3. **Descripción:** Al guardar `Ficha Alfa` y cambiar a `Ficha Beta` antes de concluir el `POST`, la respuesta tardía de `Alfa` sobrescribía `Ficha Beta` manteniendo `?paciente=beta` en la URL.
4. **Evidencia:** [`project-management/evidence/logs/qa-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) (`FE-01 passed 3988ms`, `QA-FE01-R passed 1078ms`).
5. **Pasos de reproducción:** Ejecutar `FE-01` (`baseline.spec.ts`) y `QA-FE01-R` (`audit-extra.spec.ts`).
6. **Resultado esperado:** La ficha activa y visible coincide con `paciente=beta` y el guardado previo se aborta o descarta al cambiar de paciente.
7. **Resultado obtenido:** Inicialmente fallaba en línea 81 (`Ficha Alfa` visible con `?paciente=beta`). Tras `writeAbortRef` + `activePatientIdRef` + deshabilitar botones durante `saving`, ambas pruebas pasan.
8. **Gravedad (P0-P4):** `P0`
9. **Posible causa raíz:** Closure sin `AbortController` ni validación de paciente vigente tras resolver `POST`.
10. **Agente responsable:** `A02` (Frontend Clínica)
11. **Criterios de aceptación:** `FE-01` y `QA-FE01-R` aprobados.
12. **Estado actual:** `Verificada / Cerrada`

---

### 4. FE-02 — Respuesta tardía de RENIEC sobrescribe ediciones manuales posteriores

1. **Identificador único:** `FE-02`
2. **Ubicación:** [`app/reservar/booking-flow.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/booking-flow.tsx#L192-L223), [`app/panel/pacientes/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/pacientes/page.tsx#L315-L356), [`app/panel/clinica/history-editor.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/clinica/history-editor.tsx)
3. **Descripción:** Consultas lentas a `/api/reniec` pisaban ediciones posteriores de DNI o nombre en reserva, directorio de pacientes e historia clínica.
4. **Evidencia:** [`project-management/evidence/logs/qa-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) (`FE-02-reserva passed 1372ms`, `FE-02-directorio passed 613ms`, `FE-02-historia passed 682ms`).
5. **Pasos de reproducción:** Ejecutar `FE-02-reserva`, `FE-02-directorio` y `FE-02-historia` en `tests/qa/baseline.spec.ts`.
6. **Resultado esperado:** DNI `"123"` y nombre `"Edición vigente"` permanecen intactos al resolverse la consulta antigua.
7. **Resultado obtenido:** Inicialmente fallaron las tres áreas en líneas 148/149. Tras invalidar secuencia y abortar `AbortController` al editar manualmente, las tres pruebas pasan.
8. **Gravedad (P0-P4):** `P1`
9. **Posible causa raíz:** Falta de invalidación y `AbortController` al editar inputs y uso de closures obsoletos.
10. **Agente responsable:** `A02` (Frontend)
11. **Criterios de aceptación:** `FE-02-reserva`, `FE-02-directorio` y `FE-02-historia` aprobados.
12. **Estado actual:** `Verificada / Cerrada`

---

### 5. FE-03 — Confirmación falsa de copia al portapapeles cuando la operación es denegada

1. **Identificador único:** `FE-03`
2. **Ubicación:** [`app/reservar/booking-flow.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/booking-flow.tsx#L919-L934)
3. **Descripción:** Al denegarse `navigator.clipboard.writeText`, el botón mostraba igualmente `"✓ Enlace copiado"`.
4. **Evidencia:** [`project-management/evidence/logs/qa-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) (`FE-03 passed 1720ms`).
5. **Pasos de reproducción:** Ejecutar `FE-03` con `navigator.clipboard.writeText` rechazando `NotAllowedError`.
6. **Resultado esperado:** No activar `"✓ Enlace copiado"`, conservar enlace `/mi-cita/[token]` e informar alternativa.
7. **Resultado obtenido:** Inicialmente falló en línea 165. Tras capturar el error e informar mensaje de alternativa sin activar `copiedLink`, `FE-03` pasa.
8. **Gravedad (P0-P4):** `P1`
9. **Posible causa raíz:** `.catch(() => undefined)` silenciaba el rechazo antes de `setCopiedLink(true)`.
10. **Agente responsable:** `A02` (Frontend Reservas)
11. **Criterios de aceptación:** `FE-03` aprobado.
12. **Estado actual:** `Verificada / Cerrada`

---

### 6. FE-04 — Paso 1 de `/reservar` promete bloqueo de horario sin retención real en servidor

1. **Identificador único:** `FE-04`
2. **Ubicación:** [`app/reservar/booking-flow.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/booking-flow.tsx#L618-L625)
3. **Descripción:** En Paso 1 se mostraba `"Horario seleccionado y bloqueado para ti:"` antes de existir hold real en servidor, fallando con `409` en Paso 2 si otro paciente reservaba antes.
4. **Evidencia:** [`project-management/evidence/logs/qa-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) (`QA-C01 passed 1239ms`).
5. **Pasos de reproducción:** Ejecutar `QA-C01` en `tests/qa/baseline.spec.ts`.
6. **Resultado esperado:** Copy honesto sin prometer bloqueo previo (`"Horario seleccionado (se reservará al confirmar en el siguiente paso):"`), manteniendo rechazo `409` claro al colisionar.
7. **Resultado obtenido:** Inicialmente falló en línea 180 (`promisedHold === true`). Tras actualizar el texto de Paso 1, `QA-C01` pasa.
8. **Gravedad (P0-P4):** `P1`
9. **Posible causa raíz:** Texto heredado de versión previa con hold en Paso 1.
10. **Agente responsable:** `A02` (Frontend Reservas)
11. **Criterios de aceptación:** `QA-C01` aprobado.
12. **Estado actual:** `Verificada / Cerrada`

---

### 7. BE-01 — Edición de paciente (`POST /api/panel/pacientes`) permite DNI duplicado sin `409`

1. **Identificador único:** `BE-01`
2. **Ubicación:** [`app/api/panel/pacientes/route.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/api/panel/pacientes/route.ts), [`lib/patients.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/patients.ts#L25-L60)
3. **Descripción:** Al editar un paciente existente (`id` presente), `POST /api/panel/pacientes` omitía verificar duplicidad de `dni` y respondía `200 OK` permitiendo DNIs duplicados.
4. **Evidencia:** [`project-management/evidence/logs/qa-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) (`QA-BE01-PAC passed 511ms`, `patients.test.mjs` passed).
5. **Pasos de reproducción:** Ejecutar `QA-BE01-PAC` (`audit-extra.spec.ts`) y `npm.cmd run test:backend`.
6. **Resultado esperado:** HTTP `409` cuando el DNI pertenece a otro paciente distinto (`id <> $2`).
7. **Resultado obtenido:** Inicialmente devolvió `200`. Tras centralizar `savePatient` / `assertDniAvailable` en `lib/patients.ts`, devuelve `409` y pasa.
8. **Gravedad (P0-P4):** `P1`
9. **Posible causa raíz:** Condición `if (!id && dni)` excluía ediciones.
10. **Agente responsable:** `A03` (Backend / BD)
11. **Criterios de aceptación:** `QA-BE01-PAC` y `tests/backend/patients.test.mjs` aprobados.
12. **Estado actual:** `Verificada / Cerrada`

---

### 8. BE-01-CLI — Guardado de historia clínica (`action=history`) permite DNI duplicado sin `409`

1. **Identificador único:** `BE-01-CLI`
2. **Ubicación:** [`lib/clinical.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/clinical.ts), [`lib/patients.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/patients.ts#L25-L36)
3. **Descripción:** `POST /api/panel/clinica/[id]` con `action: "history"` actualizaba `patients.dni` con `filiation.dni` sin comprobar si pertenecía a otro paciente.
4. **Evidencia:** [`project-management/evidence/logs/qa-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) (`QA-BE01-HIS passed 555ms`, `clinical-dni.test.mjs` passed).
5. **Pasos de reproducción:** Ejecutar `QA-BE01-HIS` (`audit-extra.spec.ts`) y `npm.cmd run test:backend`.
6. **Resultado esperado:** HTTP `409` sin sobrescribir `patients.dni`.
7. **Resultado obtenido:** Inicialmente devolvió `201`. Tras validar `assertDniAvailable` en `lib/clinical.ts`, devuelve `409` y pasa.
8. **Gravedad (P0-P4):** `P2`
9. **Posible causa raíz:** Falta de validación de unicidad antes del `UPDATE patients` en `writeClinicalRecord`.
10. **Agente responsable:** `A03` (Backend / Clínica)
11. **Criterios de aceptación:** `QA-BE01-HIS` y `tests/backend/clinical-dni.test.mjs` aprobados.
12. **Estado actual:** `Verificada / Cerrada`

---

### 9. BE-02 — Confianza ciega en cabeceras proxy para rate limit y filtro `status` desfasado en `/api/panel/citas`

1. **Identificador único:** `BE-02`
2. **Ubicación:** [`lib/request-limit.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/request-limit.ts#L8-L17), [`app/api/panel/citas/route.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/api/panel/citas/route.ts#L130-L148)
3. **Descripción:** `lib/request-limit.ts` confiaba incondicionalmente en `x-forwarded-for` permitiendo evadir límites locales; y `app/api/panel/citas/route.ts` filtraba `a.status = $3` antes de evaluar vencimientos `PENDING -> EXPIRED` (además de exponer `"odonto-b"` fuera de modo demo).
4. **Evidencia:** [`project-management/evidence/logs/qa-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) (`QA-BE02-RL passed 442ms`, `QA-BE02-CITAS passed 5460ms`, `request-limit.test.mjs` 3/3, `panel-citas.test.mjs` 2/2).
5. **Pasos de reproducción:** Ejecutar `QA-BE02-RL`, `QA-BE02-CITAS` y `npm.cmd run test:backend`.
6. **Resultado esperado:** Sin `TRUSTED_PROXY_HEADERS=true`/`VERCEL=1`, rotar `x-forwarded-for` no evade `429`; `?status=PENDING` excluye holds vencidos y `?status=EXPIRED` los incluye con `status: "EXPIRED"`.
7. **Resultado obtenido:** Inicialmente `QA-BE02-RL` no devolvía `429`. Tras el fix en `lib/request-limit.ts` y `EFFECTIVE_STATUS_SQL` + guardia `demoEnabled` en `citas/route.ts`, todas las pruebas pasan.
8. **Gravedad (P0-P4):** `P1`
9. **Posible causa raíz:** Uso no condicionado de `x-forwarded-for` y discrepancia entre predicado SQL y mapeo JS.
10. **Agente responsable:** `A03` (Backend / Seguridad)
11. **Criterios de aceptación:** `QA-BE02-RL`, `QA-BE02-CITAS`, `request-limit.test.mjs` y `panel-citas.test.mjs` aprobados.
12. **Estado actual:** `Verificada / Cerrada`

---

### 10. QA-N02-GAP — Componente `NextAppointment` desconectado de la portada `/` tras rediseño

1. **Identificador único:** `QA-N02-GAP`
2. **Ubicación:** [`app/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/page.tsx#L176-L186), [`app/components/next-appointment.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/components/next-appointment.tsx)
3. **Descripción:** `NextAppointment` (`Consultar próximo turno`) había quedado fuera de `app/page.tsx`, causando timeout en `QA-N02`.
4. **Evidencia:** [`project-management/evidence/logs/qa-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) (`QA-N02 passed 481ms`, `QA-AXE-01 passed 1391ms`).
5. **Pasos de reproducción:** Ejecutar `QA-N02` en `tests/qa/baseline.spec.ts`.
6. **Resultado esperado:** Botón `Consultar próximo turno` presente en `/`, manejo limpio de `503` y recuperación al actualizar disponibilidad.
7. **Resultado obtenido:** Inicialmente venció por timeout (`35076 ms`). Tras reintegrar `<NextAppointment />` en `app/page.tsx`, `QA-N02` pasa en `481 ms`.
8. **Gravedad (P0-P4):** `P2`
9. **Posible causa raíz:** Rediseño previo omitió reintegrar el componente en portada.
10. **Agente responsable:** `A02` / `A00`
11. **Criterios de aceptación:** `QA-N02` aprobado y sin violaciones ARIA en `/`.
12. **Estado actual:** `Verificada / Cerrada`

---

### 11. FE-05 — Formularios sin candado síncrono `useRef` emiten doble `POST` ante doble clic en el mismo frame

1. **Identificador único:** `FE-05`
2. **Ubicación:** [`app/reservar/booking-flow.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/booking-flow.tsx#L243-L253), [`app/panel/pacientes/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/pacientes/page.tsx#L358-L364)
3. **Descripción:** Doble clic síncrono en el mismo frame disparaba dos `POST` antes del render de `disabled={submitting|busy}`.
4. **Evidencia:** [`project-management/evidence/logs/qa-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) (`QA-R01 passed 2035ms` verificando `reservaPostCount === 1` y `patientPostCount === 1`).
5. **Pasos de reproducción:** Ejecutar `QA-R01` (`tests/qa/audit-extra.spec.ts`) disparando doble clic síncrono vía `evaluate` en `/reservar` y `/panel/pacientes`.
6. **Resultado esperado:** Exactamente `1` petición `POST` emitida desde el navegador por cada envío válido.
7. **Resultado obtenido:** Inicialmente emitía `2` peticiones `POST`. Tras añadir `submitLockRef` síncrono en ambos formularios, emite `1` único `POST` y `QA-R01` pasa.
8. **Gravedad (P0-P4):** `P2`
9. **Posible causa raíz:** Dependencia exclusiva de `setState` asíncrono para bloquear el botón.
10. **Agente responsable:** `A02` (Frontend)
11. **Criterios de aceptación:** `QA-R01` aprobado con `1` solo `POST` tanto en `/reservar` como en `/panel/pacientes`.
12. **Estado actual:** `Verificada / Cerrada`

---

### 12. OPS-01 — Arranque en frío de PGlite/scrypt en primer login y `:3000` fijo en suite heredada

1. **Identificador único:** `OPS-01`
2. **Ubicación:** [`lib/db.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/db.ts#L30-L79), [`tests/e2e/audit-security-links.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/audit-security-links.spec.ts#L274)
3. **Descripción:** Dos hallazgos menores de observabilidad/portabilidad: (a) en arranque en frío `FE-01` (`baseline.spec.ts:15`, timeout 5 s) expiró en la línea base (`5770 ms`); (b) `tests/e2e/audit-security-links.spec.ts:274` fija `url: "http://127.0.0.1:3000"` al inyectar cookie de prueba.
4. **Evidencia:** [`project-management/evidence/logs/qa-final.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/evidence/logs/qa-final.log) (`FE-01 passed 3988ms`) e inspección directa de [`tests/e2e/audit-security-links.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/audit-security-links.spec.ts#L271-L275).
5. **Pasos de reproducción:**
   1. Ejecutar `FE-01` en `node tests/qa/run.mjs`.
   2. Revisar línea 274 de `tests/e2e/audit-security-links.spec.ts`.
6. **Resultado esperado:** Primer login bajo 5 s y ausencia de URL `:3000` fija en suites E2E heredadas.
7. **Resultado obtenido:** **Reserva parcial:** `FE-01` ahora pasó en `3988 ms` (< 5 s), pero `tests/e2e/audit-security-links.spec.ts:274` continúa fijando `url: "http://127.0.0.1:3000"`, por lo que la suite heredada sigue sin ser portable contra `:3321`.
8. **Gravedad (P0-P4):** `P3`
9. **Posible causa raíz:** Cookie de prueba en suite E2E heredada escrita con origen fijo `:3000` en lugar de usar `baseURL` relativo.
10. **Agente responsable:** `A00` / mantenimiento E2E
11. **Criterios de aceptación:** Reemplazar `url: "http://127.0.0.1:3000"` en `tests/e2e/audit-security-links.spec.ts:274` por origen derivado de `baseURL` y verificar su ejecución portable contra `:3321`.
12. **Estado actual:** `Abierta` (reserva parcial documentada: sub-ítem `FE-01` < 5 s verificado en `3988 ms`; resta portabilidad `:3000` en `audit-security-links.spec.ts:274`)
