# Contrato de finanzas F2a: cobros

## Modelo y reglas

F2a conserva `manual_payments` y `manual_payment_events` como registro histórico y vía de cobro legado. La migración crea `payment_methods`, `collection_payments`, `collection_payment_events`, `financial_movements`, `finance_movement_links`, `legacy_payment_assignments` y `payment_audit_log`; los datos de sede/cuenta conciliados de pagos legados viven en la tabla lateral `legacy_payment_assignments`. No se relajan los checks, la unicidad `(method, reference_key)`, el XOR cita/plan ni el trigger append-only existente. La segunda familia de cobros cubre efectivo, tarjeta y los medios digitales configurados; permite concepto `APPOINTMENT`, `PLAN` u `OTHER` sin tocar las restricciones antiguas.

Todos los importes son enteros en centavos PEN. Una clave `idempotencyKey` identifica cada alta; repetirla con los mismos datos devuelve el cobro y con datos distintos responde 409. Una referencia digital normalizada es única por medio; efectivo admite referencia vacía. Métodos guardan tipo, solicitud de referencia/comprobante, cuenta predeterminada opcional, estado y orden. Semillas idempotentes agregan Efectivo, Yape, Plin, Transferencia y Tarjeta/POS y no pisan cambios de configuración.

Alta crea cobro `PENDING` y evento auditable, sin movimiento ni efecto sobre saldo. La clave de idempotencia se resuelve antes de validar si el método/cuenta siguen activos, de modo que un reintento idéntico devuelve el cobro original; datos distintos dan 409. Todo medio `DIGITAL` requiere referencia aunque la bandera de configuración `referenceRequired` esté en falso; la bandera permite exigir referencia para otros tipos. Aprobar exige que cuenta y sede sigan activas y confirma en la misma transacción que agrega evento, asiento `IN` y vínculo con clave única; reintentar no duplica. Rechazar no crea asiento. Reembolsar (solo ADMIN) agrega evento y asiento `OUT` compensatorio; nunca edita ni elimina el original. Un cobro reembolsado no se puede aprobar de nuevo. La base impide borrar cobros y solo permite transiciones `PENDING→CONFIRMED|REJECTED` y `CONFIRMED→REFUNDED`, con sus eventos y asientos presentes; monto, paciente, cuenta, sede, concepto, método y respaldo son inmutables. Eventos, movimientos, vínculos y auditoría son append-only. Cobros confirmados a cita/plan se suman junto a los pagos legados; el bloqueo de cita/plan y la suma de ambas tablas evitan sobrepasar el saldo al aprobar.

Se permiten pagos parciales y un plan puede pagarse con varios cobros al saldo del plan. Por defecto no se permite sobrepago de cita/plan, que se valida al aprobar para manejar pendientes concurrentes; `OTHER` no se coteja contra un saldo clínico. El arranque siembra, de forma idempotente, una entrada con sede/cuenta `NULL` por cada cobro legado ya confirmado (y una salida compensatoria para los ya reembolsados). Un reembolso legado exige esa entrada. No se inventa la sede ni la cuenta: la conciliación append-only registra la asignación y auditoría separadas del pago original.

Permisos nuevos `payments.collect` y `payments.review`; por defecto RECEPCION recibe solo `payments.collect`, ADMIN recibe ambos y ODONTOLOGO ninguno. La matriz de permisos permite a ADMIN conceder `payments.review` a otros roles; quien no sea ADMIN nunca puede aprobar un cobro que registró. La siembra revoca únicamente el permiso `payments.review` de RECEPCION que hubiera quedado de la semilla anterior, sin pisar concesiones explícitas guardadas por ADMIN. Toda ruta nueva consulta `getUserLocations`; cuentas y cobros solo operan dentro del alcance. Configurar métodos y conciliar legado requiere ADMIN/`finance.manage`. Toda mutación valida Origin y autentica/verifica Origin antes de leer el cuerpo. Errores usan `{error}`: 400 inválido, 401 sin sesión, 403 permiso/alcance, 404 inexistente, 409 idempotencia/estado/saldo y 500 inesperado; respuestas no-cache usan wrappers `{payments}`, `{methods,accounts,locations}`, `{payment}`, `{method}` o `{assignmentId}`.

La lectura de pagos y descarga de comprobantes exige rol ADMIN/RECEPCION además de `finance.read`; ODONTOLOGO recibe 403 aunque tenga lectura financiera. Pagos legados sin sede/cuenta solo los ve ADMIN. Como citas/planes aún no tienen sede propia, un usuario limitado por sede solo ve saldos de cargos ligados a cobros de sus sedes (incluidos legados conciliados); los cargos sin ningún vínculo de sede quedan solo en el alcance de ADMIN hasta que puedan asignarse.

La conciliación histórica acepta una sola asignación por pago. La misma `idempotencyKey` con el mismo pago/sede/cuenta devuelve el resultado previo; si cambia algún dato responde 409. Una clave nueva no permite reasignar el mismo pago, y la cuenta elegida debe seguir activa. Las referencias digitales solo son únicas entre cobros no rechazados, por lo que un voucher rechazado se puede reutilizar tras corregir el cobro.

## API

| Ruta | Contrato | Permiso |
|---|---|---|
| `GET /api/panel/cobros/opciones` | `{methods,accounts,locations}` activas y dentro del alcance | `finance.read` |
| `GET /api/panel/cobros` | `{payments}` cobros F2a, opcional `?patientId=` | `finance.read` |
| `POST /api/panel/cobros` | `action=register`: paciente, concepto/ID o etiqueta, sede, cuenta, método, centavos, `idempotencyKey`, respaldo; o `approve/reject/refund` con `id`/motivo | `payments.collect` y para revisión `payments.review`; refund ADMIN |
| `POST /api/panel/cobros/metodos`, `PATCH /api/panel/cobros/metodos/:id` | Alta/edición de medios configurables | ADMIN/`finance.manage` |
| `GET/POST /api/panel/cobros/conciliacion` | Listar pagos legados sin asignar; `paymentId,locationId,accountId,idempotencyKey` agrega asignación auditable | ADMIN/`finance.manage` |
| `GET /api/panel/pagos` | Mantiene pagos legados visibles, incluye cobros F2a y devuelve saldos combinados; filtros opcionales `patientId`, `appointmentId`, `planId` | ADMIN/RECEPCION |

Comprobantes se envían con los campos privados `proofName`, `proofMime`, `proofBase64`; se mantienen tipos PDF/PNG/JPG, 10 MB y SHA-256. `referenceRequired` y `proofRequired` se validan en el servidor. Los planes se tratan como un cargo agregado sin asignación a partida individual. `POST /api/panel/pagos` rechaza nuevas altas con 409 para que no se creen cobros sin sede/cuenta/concepto; las acciones sobre cobros legados siguen disponibles para cerrar revisiones históricas. La pantalla actual queda intacta en esta fase y necesita apuntar a `/api/panel/cobros` en F2b.

## Alternativa descartada

Descarto ampliar `manual_payments` con `EFECTIVO`, `TARJETA`, conceptos abiertos y referencias opcionales. Aunque reduciría tablas, debilitaría sus checks/unicidad y mezclaría los cobros nuevos con un historial cuyo destino y eventos deben seguir intactos. La tabla paralela mantiene contratos y reglas antiguas, y el cálculo agrega ambos orígenes sin duplicarlos.

## Decisiones abiertas

- **Reserva de saldo para cobros pendientes:** recomendación por defecto: no reservarlo; solo el primer pendiente aprobado ocupa el saldo, y el siguiente recibe 409 si excede. La revisión operativa puede rechazar pendientes sobrantes.
- **Imputación de un cobro de plan a sus partidas:** recomendación por defecto: dejarlo ligado al total del plan; F2a no decide orden/prorrateo contable ni clínico.
- **Comprobante exigido por medio:** Transferencia y Tarjeta/POS se siembran como requeridos y Yape/Plin solo requieren referencia; administración puede configurarlo. Confirmar con negocio si Yape/Plin también deben exigir imagen.
- **Reembolso parcial:** F2a solo admite reverso total del cobro; pagos parciales se representan como cobros separados. Recomiendo acordar flujos de reverso parcial antes de habilitarlos.
