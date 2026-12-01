# Registro de decisiones

## ADE-D001 · Usar el ADR aprobado como referencia del stack

- **Fecha y responsable.** 2026-11-23. GPT registró la decisión previa del propietario y el responsable técnico.
- **Motivación.** El ADR declara la aprobación y la tabla de aprobaciones de progreso la corrobora. Algunos estados narrativos de progreso conservaban la etapa previa.
- **Alternativas.** Mantener la aprobación pendiente o reconciliar el estado con la evidencia explícita.
- **Resultado.** Se alineó progreso con el ADR y se marcó el ER como preliminar. Q-02 y Q-08 quedaron parciales porque la titularidad y alta de Meta Business y la responsabilidad de mantenimiento siguen pendientes. El número dedicado y la modalidad de desarrollo constan como aprobados.
- **Evidencia.** [ADR-001](../docs/decisions/ADR-001-stack-and-architecture.md) y [progreso](../docs/progress.md).

## ADE-D002 · Revisar documentos con un trabajador de Orca

- **Fecha y responsables.** 2026-11-23. GPT coordinó. OpenCode con DeepSeek V4.1 Flash recibió ADE-002.
- **Motivación.** La revisión documental es acotada y permite comprobar un modelo ligero con evidencias de origen. Orca y OpenCode fueron verificados en la máquina local.
- **Alternativas.** Revisión exclusiva de GPT, otro modelo del catálogo gratuito o un agente separado con acceso verificado.
- **Resultado.** Se completó una revisión de solo lectura con `opencode/deepseek-v4.1-flash-free`. Cuenta como una única ejecución de revisión independiente del coordinador. El espacio actual sirvió para leer los documentos porque todavía carece de Git y el trabajador recibió una tarea sin escritura.
- **Evidencia.** `orca agent installed`, `opencode models`, ayuda de `orca orchestration worker-start` y recibo del despacho `ctx_d7a6f3e61028`.

## ADE-D003 · Registrar selección y desempeño de modelos

- **Fecha y responsable.** 2026-11-23. GPT.
- **Motivación.** La elección depende de qué agente está disponible, del riesgo de la tarea y de sus criterios de aceptación.
- **Alternativas.** Usar un modelo fijo o seleccionar por tarea según el inventario verificado.
- **Resultado.** Para tareas simples se empieza con un modelo ligero. Para tareas intermedias se valora el costo total de implementación y corrección. Para tareas críticas se escala cuando la complejidad o las pruebas lo justifican. La falta de acceso de un proveedor se trata como una condición del entorno. Cada evaluación registra los datos que exponga el proveedor y su evidencia de calidad.
- **Evidencia.** [Registro de trabajo y uso](AGENT_HANDOFF.md).

## ADE-D004 · Resolver las transiciones de agenda y pagos antes del esquema definitivo

- **Fecha y responsables.** 2026-11-23. OpenCode con DeepSeek propuso los hallazgos. GPT contrastó las fuentes y priorizó las salidas de diseño.
- **Motivación y evidencia.** La revisión acordó registrar los siguientes hallazgos.
  1. El `EXCLUDE` de ejemplo incluye `PENDING`. El modelo y BR-AG-04 describen vencimiento y liberación programada, pero no detallan la transición del hold ni qué sucede entre el vencimiento y la liberación. [Modelo de datos](../docs/database/er-diagram.md), [reglas de negocio](../docs/requirements/business-rules.md).
  2. Los documentos fijan un hold de diez minutos y contemplan que la verificación manual tome días. Queda por definir si la cita se confirma independientemente del pago y qué ocurre si hay un depósito requerido. [FR-004 y FR-014](../docs/requirements/functional-requirements.md), [supuestos operativos](../docs/requirements/assumptions-and-open-questions.md).
  3. Se verificó la aprobación del ADR frente a estados desactualizados. El ajuste documental se registró en ADE-D001. [ADR-001](../docs/decisions/ADR-001-stack-and-architecture.md), [progreso](../docs/progress.md).
  4. El SQL ilustrativo compara rangos de citas. Queda por demostrar cómo incorpora los márgenes de limpieza, los bloqueos de `time_off` y la validación de límites temporales. El diccionario ya especifica `starts_at < ends_at`. [Modelo de datos](../docs/database/er-diagram.md), [BR-AG-02 y BR-AG-11](../docs/requirements/business-rules.md).
  5. BR-PAY-04 permite asociar un pago a una cita o plan. El ER resumido solo muestra la relación a paciente y el comprobante. Queda por precisar asociaciones, saldos y si se debe conservar el precio histórico. [Modelo de datos](../docs/database/er-diagram.md), [BR-PAY-03 y BR-PAY-04](../docs/requirements/business-rules.md).
- **Alternativas.** Evaluar un estado de expiración o una entidad separada para holds. Comparar la confirmación independiente de la cita con una ventana de pago explícita si el consultorio requiere depósito.
- **Resultado.** ADE-006 y ADE-008 registran los criterios de diseño y casos de regresión. Las reglas críticas y las relaciones se mantienen como decisiones pendientes de validación. La evidencia es documental.

## ADE-D005 · Integrar las entregas del ciclo de base local

- **Fecha y responsable.** 2026-11-23. GPT, coordinador.
- **Resultado.** Se verificó la línea base `5a3edf4` y el aislamiento en Orca. La rama de coordinación integró la base de Next.js en `6ea2862` sobre el diseño de agenda integrado en `6f75a0c`. Se repitieron instalación, tipos, lint, build y arranque.
- **Evidencia.** [Estado actual](CURRENT_STATE.md) · [Resultados y despachos](AGENT_HANDOFF.md)

## ADE-D006 · Llevar acceso clínico y pagos a validación del consultorio

- **Fecha y responsable.** 2026-11-23. GPT preparó los diseños. El consultorio valida las políticas.
- **Propuesta.** Alcance clínico por recurso y paciente, con auditoría de lecturas y escrituras. Confirmación de la reserva ordinaria al cerrar el formulario antes del vencimiento y validación posterior del abono.
- **Pendiente.** Acordar responsables, permisos, reglas de retención y operación con adjuntos. Aprobar depósitos, cancelaciones y tratamiento de saldos antes de convertir los diseños en reglas del sistema.

## ADE-D007 · Presentación y disponibilidad de la demostración

24 de noviembre de 2026. La portada conserva la identidad de Gómez Delgado y usa una escena original identificada como ilustrativa. La reserva es la acción principal y los detalles del catálogo preservan el servicio elegido al continuar. Las preguntas frecuentes se abren con HTML nativo. La consulta del primer turno se activa por solicitud del paciente, consultando la agenda sin retener el horario. [Benchmark](../docs/research/DENTAL_WEBSITE_BENCHMARK.md) · [Auditoría UX](../docs/design/UX_AUDIT.md)

## ADE-D008 · Retención, gestión e idempotencia de prueba

24 de noviembre de 2026. La retención vence al inicio de la cita o al llegar a diez minutos, lo que ocurra primero. La gestión pública de cambios termina al iniciar la cita y el enlace vence 24 horas después de su fin. La versión demo guarda la huella inicial para que editar el contacto no cambie el resultado de un reintento. La columna añadida mantiene compatibilidad con las reservas anteriores. El plazo definitivo del enlace requiere validación del consultorio. [Auditoría defensiva](../docs/security/SECURITY_AUDIT.md)
- **Evidencia.** [Acceso clínico](../docs/requirements/clinical-access-proposal.md) · [Confirmación y pagos](../docs/database/appointment-payments-proposal.md)

## Auditoría del 28 de noviembre de 2026

- Mantener separado el directorio de datos de cada proceso y restringir los recorridos a fixtures locales. RENIEC se evalúa con transporte simulado.
- Para SEC-01 se acordó un único proveedor configurado por consulta, sin redirecciones ni credenciales en URL. Para SEC-02 se acordó un modo demo explícito en producción (`DENTAL_DEMO_MODE=true`), habilitado por defecto únicamente en desarrollo y pruebas; `scripts/verify-local.mjs` y `tests/qa/run.mjs` activan ese opt-in explícito, mientras `QA-SEC02` verifica el arranque en producción sin opt-in (`401`).
- Para `BE-01` / `BE-01-CLI` se validó unicidad de DNI transaccionalmente en `lib/patients.ts` y `lib/clinical.ts` sin agregar índices `UNIQUE` destructivos sobre datos previos.
- Para `BE-02` se restringió la lectura de `x-forwarded-for`/`x-real-ip` en `lib/request-limit.ts` a `TRUSTED_PROXY_HEADERS=true` o `VERCEL=1`, y se alineó `GET /api/panel/citas` mediante `EFFECTIVE_STATUS_SQL`.
- Para `QA-N02-GAP` se reintegró `<NextAppointment />` en `app/page.tsx` y se resolvieron los 3 hallazgos ARIA (`aria-allowed-role`, `aria-prohibited-attr`, `region`) junto a `role="group"` en `app/panel/agenda/page.tsx`.
- Contingencias multiagente: ante límites de sesión/cuota en Codex, `opencode/nemotron-3.5-super-vl-free` y Google Antigravity, se conservaron todos los avances previos en sus worktrees y se completaron las tareas de forma heterogénea con Google Antigravity (`pleco-qa`, `pleco-visual` inicial) y OpenCode `opencode/big-pickle` (`pleco-backend`, `pleco-frontend`, cierre de `pleco-visual`).
- Mantener el workflow de despliegue bajo revisión estática. La integración se limita a la rama local `pleco`, con verificación independiente final de QA cerrando `12/12` incidencias.


## CLINICA-D001 · Mejoras operativas post-reunión con cliente (`run_b119294fe31e`)

- **Fecha y responsable:** 2026-12-01. Coordinador (Antigravity) + `codex` (`w1-backend`, `w4-review`) + `opencode` (`w3-ui-pacientes`).
- **Decisiones:**
  1. Las citas del panel aceptan `time` (Hora A) y `endTime` (Hora B) alineados a múltiplos de 15 minutos, manteniendo `service.duration` como valor por defecto para reservas públicas `/reservar`.
  2. La revocación financiera de `RECEPCION` se ejecuta mediante la migración única `recepcion-no-cobra-finanzas-v1` en `finance_migrations` y el bloqueo explícito de `RECEPCION` en `lib/payments.ts`, `lib/collections.ts` y `app/panel/finanzas/page.tsx`.
  3. El catálogo de 7 servicios (`consulta`, `limpieza`, `ortodoncia`, `endodoncia`, `restauraciones`, `protesis`, `blanqueamiento`) desactiva por única vez `evaluacion` y `control` mediante `catalog_migrations`, conservando alias legados en `svc()` para enlaces antiguos.
  4. Para pacientes menores de 18 años por `birthDate`, el servidor impide guardar con `isMinor: false` y exige datos del apoderado.
