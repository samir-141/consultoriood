# Contrato de finanzas F3a

F3a agrega egresos, plantillas recurrentes, caja y lectura financiera sobre el ledger F1/F2. Todo el dinero usa enteros PEN en centavos. Los instantes de operación se guardan como `timestamptz`, pero fechas de gasto, periodos, recurrencias y días de caja son fechas de Lima (`America/Lima`). Migración aditiva e idempotente; no reescribe `manual_payments`, eventos ni cobros F2.

## Datos y reglas

- `expenses` captura sede, cuenta origen, categoría EGRESO, fecha, centavos, beneficiario, concepto, comprobante opcional (PDF/PNG/JPG, hasta 10 MiB, SHA-256), actor, clave idempotente y estado. `expense_events` conserva el registro, aprobación o anulación. `financial_movements` recibe el asiento OUT y su enlace en la misma transacción. Anular crea un asiento IN compensatorio exacto, con motivo y actor; no hay borrado ni cambio de monto.
- `financial_categories.sensitive` se configura por categoría; Sueldos se siembra sensible, y Comisiones se trata igual si se crea esa categoría sensible. El administrador conserva sus ediciones al reiniciar.
- `finance_settings.expense_approval_threshold_cents` es configurable por ADMIN y empieza en cero (desactivado). Un egreso mayor al umbral queda `REGISTERED`; un usuario distinto con `expense.approve` puede aprobarlo. Por debajo/incluso en umbral se aprueba y asienta al registrar. La aprobación verifica nuevamente cuenta, sede y caja; ninguna edición de monto está disponible.
- `recurring_expense_templates` tiene categoría, sede, cuenta, importe previsto, periodicidad semanal/mensual/anual, día, vigencia y aprobación requerida. `expense_occurrences` conserva snapshot de monto y período, único por `(template_id,period_key)`. `POST /recurrentes` con `X-Recurring-Action: generate-due` materializa hasta la fecha Lima en transacción; la unicidad evita duplicados simultáneos. La ocurrencia se paga con importe real opcional, se omite con motivo o permanece `DUE` vencida. Cambios posteriores de plantilla solo aplican a nuevas ocurrencias.
- Caja es una por sede, cuenta efectivo y día Lima. Abrir requiere monto inicial. Cerrar captura esperado desde asientos del día, contado y diferencia firmada; el evento de cierre es append-only. Reabrir exige `cash.close` y motivo, deja el cierre anterior intacto y vuelve la caja operable. Egresos en efectivo exigen caja `OPEN` para la fecha del gasto; cobros F2 requieren caja abierta en Lima al aprobarse y los reembolsos F2 en el día Lima del reembolso.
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

- Definir imputación de saldos de cita/plan a sede para filtros y cierre por sede; recomendación, agregar `location_id` al cargo antes de restringir esos pendientes.
- La ocurrencia anual usa `day` como ordinal de día del año (1–366); validar con negocio si se prefiere mes y día explícitos.

## Correcciones de auditor�a F3 (contrato vigente)

`GET /api/panel/finanzas/resumen` requiere `finance.dashboard` (se siembra solo para ADMIN); `finance.read` no concede acceso al tablero ni series. El payload agrega `income.grossCents` y `income.refundsCents`; `income.totalCents` y sus agrupaciones son netos. Agrega `pendingTotalsScope` (`GLOBAL` o `RESTRICTED_BY_LOCATION`): sin sede propia en citas/planes, `pendingReceivablesCents` y `pendingReviewCount` son `null` al filtrar sede o con alcance parcial. `balancesByAccount[].balanceCents` es `null` y `balanceRestricted:true` si hay movimiento salarial oculto; en otro caso `balanceRestricted:false`. Utilidad sigue `null` y se omiten los datos sensibles sin `payroll.read`.

La sensibilidad de categor�as solo puede cambiarla ADMIN o `payroll.read` y la auditor�a registra `{sensitive:{before,after}}`. Accesos por id a egresos/comprobantes, reintento idempotente, plantillas y ocurrencias sensibles responden 404 sin `payroll.read`. Anular asienta la compensaci�n en fecha Lima actual y exige caja abierta para efectivo; el mensaje de conflicto de cierre es gen�rico. ADMIN est� exento de maker-checker.

Plantillas anuales usan `month` y `day`; el 29-feb ajusta al 28-feb en a�os no bisiestos. Materializaci�n comienza como m�ximo 12 meses antes de hoy, contin�a sin tope de 48 meses hacia delante hasta `through` y rechaza fechas futuras; las cuotas antiguas no generadas se omiten porque no existe monto hist�rico. `GET /recurrentes` tiene m�ximo expl�cito de 200 filas. La semilla sensible se controla por versi�n en `finance_migrations`, no por `updated_by`. Triggers protegen montos y claves de caja/ocurrencias; las transiciones requieren evento append-only. Citas/planes mantienen alcance global solo para ADMIN o alcance total; el modelo carece de sede hist�rica. Productos/lotes F4 y comisiones F5 entran por movimientos, categor�as y conceptos abiertos, sin cambiar el wrapper.
The threshold update writes an append-only `finance_audit_log` record in the same transaction with `{before,after}` cents; changing this setting remains ADMIN-only.

### Contrato para la pantalla F3b

`POST /api/panel/finanzas/recurrentes` requiere `Idempotency-Key` (clave estable del borrador), que la pantalla conserva durante reintentos. Repetir clave y payload devuelve `200` con la plantilla ya creada; reutilizar la clave con otro payload devuelve `409`. La plantilla anual envia ambos campos, por ejemplo `{ "periodicity":"YEARLY", "month":2, "day":29 }`.

Extracto del resumen para una cuenta con movimiento salarial oculto y alcance limitado por sede:

```json
{
  "income": { "totalCents": 12000, "grossCents": 15000, "refundsCents": 3000 },
  "balancesByAccount": [{ "accountId": "caja-1", "balanceCents": null, "balanceRestricted": true }],
  "pendingReceivablesCents": null,
  "pendingReviewCount": null,
  "pendingTotalsScope": "RESTRICTED_BY_LOCATION",
  "profitCents": null,
  "profitVisible": false
}
```

El permiso `finance.dashboard` habilita resumen y series. Con alcance global, los totales pendientes estan informados y `pendingTotalsScope` es `GLOBAL`; las cuentas sin movimientos sensibles llevan `balanceRestricted:false` y un entero en `balanceCents`.

## Aclaraciones de la revision final

- Los comprobantes aceptan solo PDF, PNG o JPEG; el archivo decodificado no supera 10 MiB. El cuerpo JSON de alta admite hasta 15,000,000 bytes para contener el base64 y sus campos. La descarga incluye `filename` ASCII de respaldo y `filename*=UTF-8''...`.
- La lista de egresos limita a 300 y responde `hasMore` y `total`; la UI debe avisar cuando el resultado esta truncado. Plantillas limitan a 200 y declaran el total y `hasMore`.
- Sin `payroll.read`, los saldos y movimientos de caja se restringen para todas las cuentas: se devuelve `null` y una marca uniforme, sin revelar que cuentas o fechas tienen actividad salarial. Esto oculta tambien saldos no sensibles; es el costo elegido para evitar inferencia por comparacion.
- El resumen conserva todas las cuentas visibles en `income.byAccount`; los movimientos sensibles se excluyen en el `LEFT JOIN`, por lo que una cuenta que solo tenga esos movimientos muestra cero en el desglose de ingresos. Este grupo no incluye balance.
- Reabrir requiere `cash.close` y motivo, no cambia `opened_at` ni `opened_by`; la auditoria del evento `REOPENED` guarda actor, fecha y motivo. Si ya esta abierta responde 409.
- El predicado de elegibilidad de planes pendientes es compartido con cobros F2. No se consideran planes en borrador ni cancelados.
- Las ocurrencias nunca se fabrican antes de `created_at` ni `validFrom`, porque el importe actual no representa un monto historico. Para periodos anteriores no hay ocurrencia que pagar.
- Las rutas por id de categorias sensibles responden 404 sin `payroll.read`, incluida lectura de historial, cambio y desactivacion. La actualizacion de categoria aplica todos los campos admitidos o responde 400.
