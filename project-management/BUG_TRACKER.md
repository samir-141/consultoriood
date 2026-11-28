# Registro de Incidencias (BUG_TRACKER) — Auditoría QA Independiente (A01)

- **Proyecto:** Consultorio Dental Gómez Delgado (`consultorio-dental` v1.0.1)
- **Rama / Base auditada:** `pleco-qa` sobre `4efafc2` (`789b52b`)
- **Fecha de corte:** 2026-11-28
- **Entorno QA aislado:** `http://127.0.0.1:3321`, `DENTAL_DATA_DIR` temporal privado, `NODE_ENV=production`, tráfico externo bloqueado, `/api/reniec` simulado en `503`.
- **Política de estados:** QA independiente reporta incidencias en estado `Abierta` y no cierra incidencias personalmente. Al corregirse una incidencia en desarrollo, su estado transiciona a **`QA independiente pendiente`** hasta que la próxima revisión QA independiente verifique la corrección en un entorno limpio.

## Flujo de estados reservado

| Estado | Significado | Responsable |
| --- | --- | --- |
| `Abierta` | Defecto reproducido por QA independiente con regresión aislada. | QA independiente |
| `En progreso` | Corrección en curso en rama de implementación. | Desarrollo |
| `QA independiente pendiente` | Corrección integrada; pendiente de verificación y re-ejecución independiente. | Desarrollo → QA |
| `Verificada / Cerrada` | Regresión aprobada tras nueva corrida QA independiente (reservado para próxima revisión). | QA independiente |

## Resumen de incidencias

| ID | Título | Severidad | Prioridad | Estado | Módulo / Archivo | Regresión aislada |
| --- | --- | --- | --- | --- | --- | --- |
| `BUG-001` | Fuga externa no configurada y fallback externo en `GET /api/reniec` | Crítica | P0 | `Abierta` | `app/api/reniec/route.ts` | `SEC-01-off`, `SEC-01-config` |
| `BUG-002` | Guardado clínico asíncrono sobrescribe la ficha del paciente seleccionado al cambiar rápido | Alta | P0 | `Abierta` | `app/panel/clinica/ClinicaPanel.tsx` | `QA-FE01-R` (y `FE-01`) |
| `BUG-003` | Respuesta tardía de RENIEC sobrescribe ediciones manuales posteriores en DNI y/o nombre | Alta | P1 | `Abierta` | `app/reservar/booking-flow.tsx`, `app/panel/pacientes/page.tsx`, `app/panel/clinica/history-editor.tsx` | `FE-02-reserva`, `FE-02-directorio`, `FE-02-historia` |
| `BUG-004` | Botón de copia declara éxito aunque `navigator.clipboard.writeText` sea denegado o falle | Media | P1 | `Abierta` | `app/reservar/booking-flow.tsx` | `FE-03` |
| `BUG-005` | Paso 1 de reserva promete bloqueo de horario sin retención real en servidor | Alta | P1 | `Abierta` | `app/reservar/booking-flow.tsx` | `QA-C01` |
| `BUG-006` | Componente `NextAppointment` desconectado de la portada `/` (`QA-N02` sin elemento en DOM) | Media | P2 | `Abierta` | `app/page.tsx`, `app/components/next-appointment.tsx` | `QA-N02` |
| `BUG-007` | Falta de candado síncrono (`useRef`) en envío de formularios ante doble clic en el mismo frame | Baja | P2 | `Abierta` | `app/reservar/booking-flow.tsx`, `app/panel/pacientes/page.tsx` | Observación `QA-R01` |
| `BUG-008` | Inicialización fría de PGlite/scrypt en primer `POST /api/sesion` excede 5 s (`FE-01` timeout) y URL `:3000` fija en suite heredada | Baja | P2 | `Abierta` | `lib/db.ts`, `tests/e2e/audit-security-links.spec.ts` | `FE-01` (línea 15) |

---

## Detalle de incidencias (12 campos)

### BUG-001

1. **ID:** `BUG-001`
2. **Título:** Fuga externa no configurada y fallback externo no autorizado en `GET /api/reniec`
3. **Severidad:** Crítica
4. **Prioridad:** P0
5. **Estado:** `Abierta` (próximo estado tras fix: `QA independiente pendiente`)
6. **Área / Módulo / Archivo:** API Pública / Consulta DNI — [`app/api/reniec/route.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/api/reniec/route.ts#L59-L98)
7. **Entorno / Commit:** `pleco-qa` (`4efafc2` / `789b52b`), Node.js v26.12.1, Next 16.4.6, transporte `fetch` interceptado
8. **Descripción:** El handler `GET /api/reniec` ejecuta incondicionalmente `queryProvider("https://api.apis.net.pe/v1/dni?numero=" + dni, {})` en la línea 86 aun cuando no están configuradas `RENIEC_API_URL`, `RENIEC_API_TOKEN` ni `APIS_NET_PE_TOKEN`. Adicionalmente, si `RENIEC_API_URL` sí está configurada y responde con error (ej. `503`), la ejecución continúa hasta la línea 86 e intenta contactar al proveedor externo `api.apis.net.pe`, filtrando el DNI consultado fuera del entorno local.
9. **Pasos para reproducir:**
   1. Asegurar que `RENIEC_API_URL`, `RENIEC_API_TOKEN` y `APIS_NET_PE_TOKEN` estén ausentes.
   2. Invocar `GET` de `app/api/reniec/route.ts` con `?dni=00000000` interceptando `globalThis.fetch`.
   3. Repetir configurando `RENIEC_API_URL` apuntando a un endpoint local que devuelva HTTP `503`.
10. **Resultado actual:** En modo sin configurar realiza `1` llamada saliente a `https://api.apis.net.pe` (esperado: `0`). En modo configurado con `503` realiza `2` llamadas hacia `2` orígenes distintos (esperado: `1` llamada al origen configurado únicamente).
11. **Resultado esperado:** Sin configuración (`RENIEC_API_URL` ni token) no debe realizar llamadas salientes (`calls === 0`) y debe responder con `{ ok: false, configured: false }`. Cuando `RENIEC_API_URL` esté configurada, nunca debe hacer fallback a un dominio externo distinto.
12. **Evidencia / Regresión aislada:** [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts#L72-L93) (`SEC-01-off` y `SEC-01-config` fallan en línea 86). Log saneado en [`evidence/logs/qa-playwright.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log).

---

### BUG-002

1. **ID:** `BUG-002`
2. **Título:** Condición de carrera en guardado clínico sobrescribe el paciente activo al cambiar de ficha
3. **Severidad:** Alta
4. **Prioridad:** P0
5. **Estado:** `Abierta` (próximo estado tras fix: `QA independiente pendiente`)
6. **Área / Módulo / Archivo:** Panel Clínico — [`app/panel/clinica/ClinicaPanel.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/clinica/ClinicaPanel.tsx#L119-L195)
7. **Entorno / Commit:** `pleco-qa` (`4efafc2` / `789b52b`), Chromium Playwright 1.65.1, `http://127.0.0.1:3321`
8. **Descripción:** `postAction` y `uploadAttachment` capturan `patientId` en su closure al iniciar `POST /api/panel/clinica/[id]` sin deshabilitar los botones de cambio rápido de paciente (`quickPatientList`, líneas 255-264) ni el botón `Cambiar paciente` (línea 218). Al finalizar el `POST` mientras el usuario ya cambió al paciente B (`?paciente=beta`), `refreshRecord(patientId, resetDraft)` consulta el paciente A (`alfa`) y sobrescribe `record` y `draft` con los datos de A, dejando desincronizados la URL (`?paciente=beta`) y el expediente mostrado (`Ficha Alfa`).
9. **Pasos para reproducir:**
   1. Iniciar sesión como `Administración` y abrir `/panel/clinica?paciente=alfa`.
   2. Pulsar `Guardar historia clínica` manteniendo en vuelo el `POST` hacia `/api/panel/clinica/alfa`.
   3. Pulsar el botón de acceso rápido `Ficha Beta` (habilitado durante `saving`) y esperar que cargue `Ficha Beta`.
   4. Liberar la respuesta del `POST` previo de `alfa`.
10. **Resultado actual:** La URL permanece en `?paciente=beta`, pero el encabezado y los datos de la ficha cambian a `Ficha Alfa` tras concluir el `POST` tardío.
11. **Resultado esperado:** O bien se bloquea el cambio de paciente mientras existe un guardado en curso, o bien la respuesta tardía del guardado previo descarta actualizar el estado visual cuando `patientId` ya cambió a `beta`.
12. **Evidencia / Regresión aislada:** [`tests/qa/audit-extra.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/audit-extra.spec.ts#L31-L82) (`QA-FE01-R` falla en línea 81) y [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts#L95-L112) (`FE-01`). Log saneado en [`evidence/logs/qa-playwright.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log).

---

### BUG-003

1. **ID:** `BUG-003`
2. **Título:** Respuesta tardía de consulta RENIEC sobrescribe ediciones posteriores en DNI y/o nombre (reserva, directorio e historia)
3. **Severidad:** Alta
4. **Prioridad:** P1
5. **Estado:** `Abierta` (próximo estado tras fix: `QA independiente pendiente`)
6. **Área / Módulo / Archivo:** Formularios con autocompletado RENIEC — [`app/reservar/booking-flow.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/booking-flow.tsx#L173-L202), [`app/panel/pacientes/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/pacientes/page.tsx#L311-L332), [`app/panel/clinica/history-editor.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/clinica/history-editor.tsx#L105-L132)
7. **Entorno / Commit:** `pleco-qa` (`4efafc2` / `789b52b`), Chromium Playwright 1.65.1, `http://127.0.0.1:3321`
8. **Descripción:**
   - En `/reservar` (`booking-flow.tsx`), `reniecSeqRef` solo se incrementa dentro de `consultReniec`, no al editar manualmente `#patient-dni` o `#patient-name`; además `setPatient` fuerza `dni: clean` del lookup antiguo, pisando un DNI editado posteriormente (`"123"` vuelve a `"00000000"`).
   - En `/panel/pacientes` (`PatientForm.consultReniec`), no hay `AbortController` ni guard de secuencia y la condición `!name.trim()` evalúa el closure antiguo, sobrescribiendo `"Edición vigente"` con `"Respuesta anterior"`.
   - En `/panel/clinica` (`HistoryEditor.consultReniecForHistory`), no hay guard de secuencia/abort y escribe `filiation: { ...draft.filiation, dni: clean, fullName: res.fullName }` con el `draft` del closure antiguo, pisando tanto el DNI (`"123"`) como el nombre editado.
9. **Pasos para reproducir:**
   1. Abrir `/reservar` (Paso 2), `/panel/pacientes` (Nuevo paciente) o `/panel/clinica?paciente=alfa` (Filiación con nombre vacío).
   2. Ingresar `00000000` en el campo DNI para disparar `GET /api/reniec?dni=00000000` (manteniéndolo en vuelo).
   3. Editar el DNI a `123` y escribir `Edición vigente` en el campo de nombre.
   4. Liberar la respuesta tardía de `/api/reniec` con `fullName: "Respuesta anterior"`.
10. **Resultado actual:** En `reserva` e `historia` el campo DNI regresa a `00000000` (y en `historia`/`directorio` el nombre puede quedar pisado por `"Respuesta anterior"`).
11. **Resultado esperado:** Toda edición manual posterior del DNI o del nombre invalida o aborta la consulta RENIEC en vuelo y nunca sobrescribe los valores vigentes del usuario.
12. **Evidencia / Regresión aislada:** [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts#L114-L151) (`FE-02-reserva` falla en línea 148; `FE-02-directorio` falla en línea 149; `FE-02-historia` falla en línea 148). Log saneado en [`evidence/logs/qa-playwright.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log).

---

### BUG-004

1. **ID:** `BUG-004`
2. **Título:** Confirmación falsa `"✓ Enlace copiado"` cuando `navigator.clipboard.writeText` es rechazado
3. **Severidad:** Media
4. **Prioridad:** P1
5. **Estado:** `Abierta` (próximo estado tras fix: `QA independiente pendiente`)
6. **Área / Módulo / Archivo:** Confirmación de Reserva — [`app/reservar/booking-flow.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/booking-flow.tsx#L885-L895)
7. **Entorno / Commit:** `pleco-qa` (`4efafc2` / `789b52b`), Chromium Playwright 1.65.1, `http://127.0.0.1:3321`
8. **Descripción:** El manejador `onClick` del botón `Copiar enlace de mi cita` captura y silencia cualquier error de `navigator.clipboard?.writeText(fullUrl)` (`.catch(() => undefined)`) e inmediatamente ejecuta `setCopiedLink(true)`, cambiando el texto del botón a `"✓ Enlace copiado"` incluso cuando el navegador deniega el permiso (`NotAllowedError`) o la API de portapapeles no está disponible.
9. **Pasos para reproducir:**
   1. Interceptar `navigator.clipboard.writeText` para que lance `DOMException("QA", "NotAllowedError")`.
   2. Completar una reserva en `/reservar` hasta el Paso 3.
   3. Pulsar el botón `Copiar enlace de mi cita`.
10. **Resultado actual:** El botón cambia a `"✓ Enlace copiado"` sin informar el fallo ni ofrecer alternativa visible.
11. **Resultado esperado:** Si la escritura al portapapeles falla o no está disponible, no debe mostrarse `"✓ Enlace copiado"`; debe informarse al usuario o mantenerse visible/copiable la ruta alternativa (`/mi-cita/[token]`).
12. **Evidencia / Regresión aislada:** [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts#L153-L166) (`FE-03` falla en línea 165). Log saneado en [`evidence/logs/qa-playwright.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log).

---

### BUG-005

1. **ID:** `BUG-005`
2. **Título:** El Paso 1 de `/reservar` muestra `"Horario seleccionado y bloqueado para ti"` sin bloqueo real en el servidor
3. **Severidad:** Alta
4. **Prioridad:** P1
5. **Estado:** `Abierta` (próximo estado tras fix: `QA independiente pendiente`)
6. **Área / Módulo / Archivo:** Flujo de Reserva Pública — [`app/reservar/booking-flow.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/booking-flow.tsx#L591-L599)
7. **Entorno / Commit:** `pleco-qa` (`4efafc2` / `789b52b`), Chromium Playwright 1.65.1, `http://127.0.0.1:3321`
8. **Descripción:** Al hacer clic en un horario disponible en el Paso 1, la interfaz guarda solo estado local (`setSelectedSlot`) y muestra `"Horario seleccionado y bloqueado para ti: ..."`. Sin embargo, no existe ninguna retención (`hold`) en PostgreSQL hasta que el paciente envía el formulario del Paso 2 (`POST /api/reservas`). Si un segundo paciente reserva ese mismo turno mientras el primero llena sus datos, el segundo obtiene `201` y el primero falla con `409` al confirmar, contradiciendo la promesa explícita de bloqueo mostrada en pantalla.
9. **Pasos para reproducir:**
   1. Abrir `/reservar`, elegir una fecha futura y hacer clic en un horario disponible; observar el banner `"Horario seleccionado y bloqueado para ti:"`.
   2. Avanzar al Paso 2.
   3. Desde otra sesión o API, enviar `POST /api/reservas` para esa misma fecha/hora.
   4. Completar los datos en el Paso 2 del navegador y pulsar `Confirmar reserva`.
10. **Resultado actual:** La segunda reserva (vía API) devuelve `201` y la del navegador que mostraba el horario "bloqueado para ti" falla con `409` y regresa al Paso 1.
11. **Resultado esperado:** No afirmar que el horario está bloqueado para el paciente mientras no exista una retención real en servidor (indicar p. ej. `"Horario seleccionado"` sujeto a confirmación), o bien crear una retención real temporal al elegir el turno.
12. **Evidencia / Regresión aislada:** [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts#L168-L181) (`QA-C01` falla en línea 180). Log saneado en [`evidence/logs/qa-playwright.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log).

---

### BUG-006

1. **ID:** `BUG-006`
2. **Título:** Componente `NextAppointment` desconectado de la portada `/` tras rediseño (`7e5bbd6`)
3. **Severidad:** Media
4. **Prioridad:** P2
5. **Estado:** `Abierta` (próximo estado tras fix: `QA independiente pendiente`)
6. **Área / Módulo / Archivo:** Portada Pública — [`app/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/page.tsx), [`app/components/next-appointment.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/components/next-appointment.tsx), [`project-management/QA_REPORT.md`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/project-management/QA_REPORT.md#L13)
7. **Entorno / Commit:** `pleco-qa` (`4efafc2` / `789b52b`), Chromium Playwright 1.65.1, `http://127.0.0.1:3321`
8. **Descripción:** El componente `NextAppointment` (`Consultar próximo turno` -> `GET /api/disponibilidad/proxima`) existe en `app/components/next-appointment.tsx` y la documentación previa (`QA_REPORT.md`, `CURRENT_STATE.md`, `DECISIONS.md`) lo reporta como parte activa de la portada, pero el rediseño introducido en `7e5bbd6` retiró su importación e instanciación de `app/page.tsx` sin actualizar el componente ni la documentación.
9. **Pasos para reproducir:**
   1. Navegar a `/`.
   2. Buscar el botón accesible `"Consultar próximo turno"`.
10. **Resultado actual:** El botón no existe en `/` (código huérfano en `app/components/next-appointment.tsx`) y la prueba de regresión `QA-N02` vence por timeout (35 s).
11. **Resultado esperado:** O bien reintegrar `<NextAppointment />` en la portada `/` (si sigue siendo requisito funcional), o bien retirar el componente huérfano y actualizar `QA_REPORT.md` / `CURRENT_STATE.md` / `DECISIONS.md` y la prueba `QA-N02`.
12. **Evidencia / Regresión aislada:** [`tests/qa/baseline.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/baseline.spec.ts#L202-L209) (`QA-N02` `timedOut` 35 s). Log saneado en [`evidence/logs/qa-playwright.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log).

---

### BUG-007

1. **ID:** `BUG-007`
2. **Título:** Formularios sin candado síncrono (`useRef`) envían peticiones duplicadas ante doble clic en el mismo frame
3. **Severidad:** Baja
4. **Prioridad:** P2
5. **Estado:** `Abierta` (próximo estado tras fix: `QA independiente pendiente`)
6. **Área / Módulo / Archivo:** Formularios Cliente — [`app/reservar/booking-flow.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/reservar/booking-flow.tsx#L222-L228), [`app/panel/pacientes/page.tsx`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/app/panel/pacientes/page.tsx#L334-L353)
7. **Entorno / Commit:** `pleco-qa` (`4efafc2` / `789b52b`), Chromium Playwright 1.65.1, `http://127.0.0.1:3321`
8. **Descripción:** Los handlers de envío (`handleSubmitBooking` en `booking-flow.tsx`, `save` en `PatientForm`) dependen únicamente de estado React (`submitting` / `busy`), cuyo `setState` es asíncrono en React 19. Dos clics síncronos en el mismo frame antes del re-render disparan dos `POST` simultáneos. En `/api/reservas` el servidor mitiga el efecto mediante `Idempotency-Key` (ambos devuelven la misma cita), pero en `/api/panel/pacientes` (alta sin `id` ni `dni`) no existe `Idempotency-Key`, lo que puede insertar dos pacientes idénticos.
9. **Pasos para reproducir:**
   1. En `/reservar` (Paso 2) con datos válidos, disparar dos clics síncronos en el botón `Confirmar reserva` dentro del mismo tick (`el.click(); el.click();`).
   2. Observar el número de peticiones `POST /api/reservas` emitidas en red.
10. **Resultado actual:** Se emiten `2` peticiones `POST` en red desde el navegador aunque `submitting` debería bloquear la segunda (observado al fallar `postCount === 1` en diagnóstico inicial de `QA-R01`; el backend deduplicó la cita por `Idempotency-Key`).
11. **Resultado esperado:** Usar un bloqueo síncrono (`useRef`) además del estado visual `submitting`/`busy` para emitir como máximo `1` petición por intento de envío.
12. **Evidencia / Regresión aislada:** Reproducción inicial en diagnóstico de `QA-R01` (`tests/qa/audit-extra.spec.ts`, corrida previa `task-245` falló `expect(postCount).toBe(1)` en línea 436); en la suite actual `QA-R01` verifica el invariante de idempotencia del backend (`ids.size === 1`).

---

### BUG-008

1. **ID:** `BUG-008`
2. **Título:** Arranque en frío de PGlite/scrypt en primer `POST /api/sesion` excede 5 s (`FE-01` timeout) y suite heredada acoplada a `:3000`
3. **Severidad:** Baja
4. **Prioridad:** P2
5. **Estado:** `Abierta` (próximo estado tras fix: `QA independiente pendiente`)
6. **Área / Módulo / Archivo:** Arranque BD / Suite heredada — [`lib/db.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/lib/db.ts#L30-L79), [`tests/e2e/audit-security-links.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/e2e/audit-security-links.spec.ts#L274)
7. **Entorno / Commit:** `pleco-qa` (`4efafc2` / `789b52b`), Node.js v26.12.1, `http://127.0.0.1:3321`
8. **Descripción:**
   - En un servidor recién iniciado con `DENTAL_DATA_DIR` vacío, el primer `POST /api/sesion` dispara `initialize()` (carga WASM de PGlite, DDL completo y 3× `scryptSync` de `seed()` más `scrypt` de verificación). Medido en entorno local: `5854 ms` desde el clic hasta la navegación a `/panel`, superando el timeout por defecto de 5 s de Playwright en `baseline.spec.ts:15` (`FE-01` falla en línea 15 antes de alcanzar la condición de carrera real de línea 111).
   - Adicionalmente, `tests/e2e/audit-security-links.spec.ts:274` fija `url: "http://127.0.0.1:3000"` al inyectar cookie de prueba, rompiendo su portabilidad contra servidores aislados en otro puerto (como `:3321`).
9. **Pasos para reproducir:**
   1. Iniciar servidor limpio con `DENTAL_DATA_DIR` vacío y ejecutar `node tests/qa/run.mjs FE-01`.
   2. Revisar línea 274 de `tests/e2e/audit-security-links.spec.ts`.
10. **Resultado actual:** `FE-01` falla en línea 15 (`expect(page).toHaveURL` a 5 s) a los ~5.7–6.4 s en arranque frío; `audit-security-links.spec.ts` no es portable fuera del puerto `3000`.
11. **Resultado esperado:** Considerar precarga/calentamiento de `getDb()` o timeout adecuado en pruebas de primer login, y usar `baseURL` relativo en `tests/e2e/audit-security-links.spec.ts` (la prueba `QA-S01` en `audit-extra.spec.ts` ya usa `origin` aislado y reproduce la cobertura de forma segura).
12. **Evidencia / Regresión aislada:** [`evidence/logs/qa-playwright.log`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/evidence/logs/qa-playwright.log) (`FE-01 failed ... assertion-line=15`), diagnóstico en frío (`5854 ms`), y [`tests/qa/audit-extra.spec.ts`](file:///C:/Users/PC-SAM/orca/workspaces/consultorioDENTAL/pleco-qa/tests/qa/audit-extra.spec.ts#L31-L82) (`QA-FE01-R` con timeout de login 15 s alcanza y reproduce la línea 81).
