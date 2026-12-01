# Contrato de finanzas F3a

F3a agrega egresos, plantillas recurrentes, caja y lectura financiera sobre el ledger F1/F2. Todo el dinero usa enteros PEN en centavos. Los instantes de operación se guardan como `timestamptz`, pero fechas de gasto, periodos, recurrencias y días de caja son fechas de Lima (`America/Lima`). Migración aditiva e idempotente; no reescribe `manual_payments`, eventos ni cobros F2.

## Datos y reglas

- `expenses` captura sede, cuenta origen, categoría EGRESO, fecha, centavos, beneficiario, concepto, comprobante opcional (PDF/PNG/JPG, hasta 10 MiB, SHA-256), actor, clave idempotente y estado. `expense_events` conserva el registro, aprobación o anulación. `financial_movements` recibe el asiento OUT y su enlace en la misma transacción. Anular crea un asiento IN compensatorio exacto, con motivo y actor; no hay borrado ni cambio de monto.
- `financial_categories.sensitive` se configura por categoría; Sueldos se siembra sensible, y Comisiones se trata igual si se crea esa categoría sensible. El administrador conserva sus ediciones al reiniciar.
- `finance_settings.expense_approval_threshold_cents` es configurable por ADMIN y empieza en cero (desactivado). Un egreso mayor al umbral queda `REGISTERED`; un usuario distinto con `expense.approve` puede aprobarlo. Por debajo/incluso en umbral se aprueba y asienta al registrar. La aprobación verifica nuevamente cuenta, sede y caja; ninguna edición de monto está disponible.
- `recurring_expense_templates` tiene categoría, sede, cuenta, importe previsto, periodicidad semanal/mensual/anual, día, vigencia y aprobación requerida. `expense_occurrences` conserva snapshot de monto y período, único por `(template_id,period_key)`. `POST /recurrentes` con `X-Recurring-Action: generate-due` materializa hasta la fecha Lima en transacción; la unicidad evita duplicados simultáneos. La ocurrencia se paga con importe real opcional, se omite con motivo o permanece `DUE` vencida. Cambios posteriores de plantilla solo aplican a nuevas ocurrencias.
- Caja es una por sede, cuenta efectivo y día Lima. Abrir requiere monto inicial. Cerrar captura esperado desde asientos del día, contado y diferencia firmada; el evento de cierre es append-only. Reabrir exige `cash.close` y motivo, deja el cierre anterior intacto y vuelve la caja operable. Los egresos en efectivo exigen caja `OPEN` para la fecha del gasto; pagos F2 aún no están bloqueados por caja y se consideran fuera de F3a.
- Sin `payroll.read`, las consultas quitan filas sensibles de egresos, grupos de categorías, egresos de cuentas y ocurrencias; resumen excluye esas salidas y devuelve `profitCents: null` / `profitVisible: false`. También omite margen y cualquier total bruto que las incluya. `finance.read` por sí solo no concede lectura salarial. ODONTOLOGO no obtiene egresos sensibles. El filtro se aplica antes de agregar en SQL, no después.
- Recurrencias usan materialización al solicitarla explícitamente, sin cron. Se descarta el cron/proceso en segundo plano porque PGlite es embebido y no tiene worker durable; la clave única y transacción serializan reintentos.

## API

Todas las rutas de escritura requieren Origin del mismo origen y responden no-cache. Lecturas y mutaciones respetan `getUserLocations`; ADMIN abarca todas las sedes. Errores `{error}`: 400 formato/cuerpo, 401 sesión, 403 permiso o sede, 404 inexistente, 409 estado/idempotencia/saldo y 500 inesperado.

| Ruta | Contrato | Permiso |
|---|---|---|
| `GET/POST /api/panel/finanzas/egresos` | Lista filtrable por `from,to,locationId,categoryId,accountId,status` (máx. 300); alta `{locationId,accountId,categoryId,amountCents,spentOn,beneficiary?,concept,idempotencyKey,proofName?,proofMime?,proofBase64?}` | `finance.read` / `expense.manage` |
| `GET/PATCH/DELETE /api/panel/finanzas/egresos/:id` | Detalle; PATCH aprueba `{reason?}`; DELETE anula `{reason}` | lectura / `expense.approve` / `expense.manage` |
| `GET /api/panel/finanzas/egresos/:id/comprobante` | Descarga privada del comprobante; aplica los mismos filtros de sensibilidad, aprobación y sede que el detalle | `finance.read` |
| `GET/POST /api/panel/finanzas/recurrentes` | Lista plantillas; alta de plantilla con sede/cuenta/categoría/monto/beneficiario/concepto/periodicidad/día/vigencia/requiere aprobación. `X-Recurring-Action: generate-due` materializa vencidas `{through?}` | `finance.read` / `expense.manage` |
| `PATCH /api/panel/finanzas/recurrentes/:id` | Actualiza campos de plantilla; `{active:false}` la desactiva. Las ocurrencias ya materializadas conservan sus snapshots | `expense.manage` |
| `POST /api/panel/finanzas/recurrentes/ocurrencias/:id` | `{action:"pay",amountCents?}` o `{action:"omit",reason}` | `expense.manage` |
| `GET/POST /api/panel/finanzas/caja` | Lista por `date`; `{action:"open",locationId,accountId,businessDay?,openingCents}`, `close` añade `countedCents`, `reopen` añade `reason` | `finance.read` / `cash.close` |
| `GET /api/panel/finanzas/resumen` | `{from?,to?,locationId?,accountId?}`; total y grupos dinámicos de ingreso/concepto y egreso/categoría, balances, pendientes, revisión, recurrencias y 12 meses | `finance.read` |
| `GET/PUT /api/panel/finanzas/configuracion/umbral-egreso` | Consulta o actualiza `{thresholdCents}` | ADMIN |

`finance.read` es requerido para el resumen financiero; F2 no expone datos de nómina. Pendientes de cita/plan conservan la atribución histórica actual, que aún no tiene sede; por ello el total pendiente no se filtra por sede/cuenta hasta una decisión sobre la sede del cargo. Ingresos de producto/lote F4 se agregan como movimientos y conceptos/categorías abiertos, sin cambiar el wrapper. Comisiones F5 deben registrar su egreso con categoría sensible y no alterar la forma del resumen.

## Decisiones abiertas

- Confirmar si F2 efectivo debe exigir caja abierta: recomendación, integrarlo en F3b al seleccionar cuenta en efectivo y luego bloquear la confirmación si está cerrada.
- Definir imputación de saldos de cita/plan a sede para filtros y cierre por sede; recomendación, agregar `location_id` al cargo antes de restringir esos pendientes.
- La ocurrencia anual usa `day` como ordinal de día del año (1–366); validar con negocio si se prefiere mes y día explícitos.
