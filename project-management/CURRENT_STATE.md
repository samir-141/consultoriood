# Estado actual

**Corte del 2026-11-24.** La versión web local 1.0.1 incorpora la portada rediseñada, el acceso contextual desde servicios a reserva y la consulta del próximo turno. El consultorio todavía debe validar los datos y las reglas para la operación real. [Informe de QA](QA_REPORT.md) · [Hoja de ruta](IMPLEMENTATION_PLAN.md)

## Línea base

- La documentación inicial abarca visión, requisitos, reglas, preguntas, progreso, ADR y modelo de datos. Los diseños de ADE-006 a ADE-008 amplían esa base.
- La arquitectura aprobada en [ADR-001](../docs/decisions/ADR-001-stack-and-architecture.md) es un monolito modular con Next.js, TypeScript estricto, PostgreSQL en Supabase y despliegue previsto en Vercel. Prisma, Tailwind y shadcn/ui forman parte de la decisión documentada.
- El MVP prevé una sede en Perú, varios odontólogos, cobros manuales en PEN y un número de WhatsApp dedicado. El diseño de datos sigue siendo preliminar.
- El repositorio local tiene línea base en `5a3edf4` y worktrees de Orca para ADE-005 y ADE-006. La integración local contiene agenda (`6f75a0c`) y la base Next.js (`6ea2862`).
- La base ejecutable incluye Next.js App Router, TypeScript estricto, Tailwind, una página de arranque en español y scripts reproducibles. Se verificó en Windows con Node.js `v26.12.1` y npm `11.20.0`. [README](../README.md) · [Informe de ADE-005](../reports/ade-005-verification.md)
- El prototipo HTML permite revisar la reserva, la agenda de recepción y la vista del odontólogo con datos sintéticos. Las simulaciones se ejecutan en memoria en el navegador. [Prototipo](../docs/design/wireframes.html)
- La aplicación 1.0.1 conecta la landing, reservas, enlace de gestión, agenda, pacientes, clínica y pagos con persistencia local. La cola de WhatsApp sirve para simular confirmaciones y recordatorios con los datos del entorno de prueba. [Arranque y recorridos](../README.md)

## Agentes y modelos

| Rol | Evidencia e implicación |
| --- | --- |
| GPT | Codex retomó la coordinación del run `run_0f6c0f42c699` en Orca, integró ADE-005 y preparó las propuestas para ADE-007 y ADE-008. |
| Gemini CLI | Ausente del inventario de agentes locales de Orca y del PATH de Windows. Acceso sin verificar. |
| DeepSeek independiente | Ausente del inventario local como agente separado. OpenCode lista `opencode/deepseek-v4.1-flash-free`. |
| OpenCode | Orca lo lista como agente por defecto y el CLI responde. `auth list` devolvió `No authenticated integrations`. ADE-002 completó una revisión con el modelo gratuito listado. |
| Antigravity Chat | La revisión adicional de ADE-006 falló con un error de Orca. El despacho `ctx_9f98a80fa733` está detenido y liberado. |

## Verificaciones

| Verificación | Resultado |
| --- | --- |
| Lectura de los siete documentos, inventario de carpetas y detección del stack | Ejecutada. |
| Guías de Orca, inventario de agentes, modelo disponible y diagnóstico de credenciales sin valores | Ejecutada. |
| Revisión cruzada del diseño y confirmación del resultado del trabajador | Ejecutada. ADE-002 figura como `completed` en Orca. |
| Enlaces relativos, dependencias y estado de los registros de gestión | Verificados localmente. |
| Git y Orca | Línea base, worktrees, ramas y resultados de los trabajadores contrastados. |
| Base integrada | `npm.cmd ci --no-audit --no-fund`, tipos, lint, build y prueba HTTP de producción. npm advierte que ESLint 9.39.5 está fuera de soporte. |
| Prototipo ADE-009 | Se verificaron en Orca el vencimiento y la confirmación de una reserva, la reprogramación con motivo, la cancelación, los bloqueos de agenda y el borrador clínico. Las tres vistas se probaron a 390 px. |
| Experiencia ADE-010 | Reserva en tres pasos y acciones secundarias bajo demanda. Antigravity entregó dos SVG originales. Se comprobó la navegación y la preferencia de movimiento reducido. |
| Verificación 1.0.1 | `npm run verify` prueba concurrencia y vencimiento de turnos, reprogramación, persistencia, permisos clínicos y pagos en PostgreSQL embebido. Las pruebas de despliegue, restauración operativa y envío real requieren el entorno de producción. |

## Riesgos y decisiones abiertas

- El diseño de agenda especifica el reloj, la expiración, el intervalo ocupado y el bloqueo de sede. Quedan por aprobar el margen de limpieza, las excepciones, la política de cancelación y no-show y las transiciones de reprogramación. [ADE-006](../docs/database/scheduling-guarantees.md)
- El diseño de pagos propone confirmar la reserva ordinaria al finalizar el formulario y verificar el abono en un flujo posterior. Faltan aprobación del flujo, política de depósitos y tratamiento de abonos. [ADE-008](../docs/database/appointment-payments-proposal.md)
- La matriz de acceso clínico cubre el alcance por paciente, adjuntos y auditoría. Faltan aprobación de permisos, responsables, retención y operación con copias y menores. [ADE-007](../docs/requirements/clinical-access-proposal.md)
- Faltan catálogo de servicios, horarios, reglas definitivas de reserva y no-show, datos de marca y titularidad de Meta Business. Las preguntas siguen en [el registro del consultorio](../docs/requirements/assumptions-and-open-questions.md).
- El trabajo con expedientes, políticas de acceso, relaciones críticas, servicios con costos y producción se rige por los límites de autorización del usuario.

El [registro de decisiones](DECISIONS.md) conserva las referencias y límites de los hallazgos revisados.

## Auditoría del 28 de noviembre de 2026

En la aplicación integrada en `pleco` (convergiendo `pleco-backend`, `pleco-frontend`, `pleco-visual`, `pleco-qa` y ajustes ARIA), aprobaron `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd run build` (30 rutas), `npm.cmd run test:backend` (`13/13`), `npm.cmd run verify` (`8/8` grupos) y la validación independiente de QA (`36/36` Playwright, `0` violaciones `axe-core` en `/` y `/panel/agenda`, y `12/12` incidencias de `BUG_TRACKER.md` marcadas como `Verificada / Cerrada`). La auditoría visual registró `0` desbordamientos, `0` objetivos táctiles pequeños y `0` problemas de contraste calculado en Chromium (`139` checks) y WebKit (`27` checks). El cierre consolidado se documenta en [FINAL_REPORT.md](FINAL_REPORT.md), junto con los documentos especializados [AUDIT_REPORT.md](AUDIT_REPORT.md), [BUG_TRACKER.md](BUG_TRACKER.md), [TEST_REPORT.md](TEST_REPORT.md), [SECURITY_AUDIT.md](SECURITY_AUDIT.md), [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md), [VISUAL_AUDIT.md](VISUAL_AUDIT.md) y el [Vault de arquitectura](architecture-vault/Index.md).

## Ciclo UX-01 / UX-02 / UX-03 (`run_19a3c6ff5c32`, 2026-11-29 UTC)

- Se integró en `pleco` (`9b06870`, `9440ccb`, `212416e`) el buscador de citas por DNI + verificación telefónica (`POST /api/reservas/buscar` + `/mi-cita`), el ciclo de estados (`Programado`, `Confirmado`, `Asistió`, `No asistió`), la ocultación de citas vencidas en las colas activas de `/panel` con bloque separado de cierre de asistencia, simplificación de paneles por rol, filtros y deduplicación en `/panel/clinica`, control de versión optimista (`patients.version`, `patient_revisions`) y depuración segura (`cleanup_duplicates`).
- En la verificación posterior del coordinador en `pleco` se ejecutan `lint`, `typecheck`, `test:backend`, `build` y `verify` completos. Ver [AGENT_HANDOFF.md](AGENT_HANDOFF.md).


## Ciclo mejoras post-reunión cliente — 2026-12-01 (`run_b119294fe31e`)

- **Rama integrada:** `feat/clinica-mejoras` (desde `main` `a46272a`, sin modificar `feat/live-bot` en el workspace raíz).
- **Reglas implementadas:** reserva en pasos de 15 min de Hora A a Hora B con horarios ya marcados visibles, caja de observaciones, eliminación de "Cirugía" conservando "Horas libres / Días libres", registro de menores de edad con apoderado + asignación de doctor, navegación del recepcionista (`Resumen` → `Agendar paciente` → `Agenda programada`), ocultación de "Cargo clínico", flujo directo `Asistió` / `No asistió`, restricción de cobros/finanzas para `RECEPCION`, potestad de `ODONTOLOGO` para programar citas en su propia agenda y catálogo de 7 servicios (`Consulta`, `Limpieza`, `Ortodoncia`, `Endodoncia`, `Restauraciones`, `Prótesis`, `Blanqueamiento`).
- **Verificación:** `npm run typecheck`, `npm run lint`, `npm run build` y `npm run test:backend` (`90/90`) en verde.
