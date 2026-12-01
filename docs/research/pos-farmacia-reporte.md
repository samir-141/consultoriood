# POS de farmacia: análisis y aplicación a la clínica dental

**Alcance.** Revisión estática del código y esquema Prisma del POS, y de los esquemas/pantallas indicados del proyecto dental. No se consultaron datos operativos, volcados ni valores de configuración sensibles. El POS revisado es Marifarma POS.

## 1. Qué hace el POS de farmacia

**Stack y estructura.** Monorepo con `PosFrontend` (React 19, TypeScript, Vite 8, Tailwind 4, PrimeReact, Zustand, TanStack Query), `AdminGeneralFrontend` (React/TypeScript/Vite) y backend `posBackend/pos-backend` (NestJS 11, Prisma 7, PostgreSQL, Socket.io, Swagger, JWT). El POS documenta carpetas legacy; reutilizar patrones, no código a ciegas.

**Datos clave.** Por botica/tenant: `sucursales`, usuarios/roles/permisos/asignaciones, cajas/movimientos, ventas/detalles/pagos/métodos, productos/presentaciones/lotes/movimientos de inventario, proveedores/compras/detalles y gastos. Venta enlaza caja, usuario, detalles y pagos; cada pago tiene método configurable. Compras abastecen lotes; ventas y movimientos registran el lote consumido. Sucursales tienen cajas, compras, gastos y lotes.

**Flujo y módulos.** Venta valida stock en transacción, acepta varios pagos por métodos parametrizados y guarda caja, usuario e idempotencia. Caja ofrece apertura, movimientos, cierre, resumen y autocierre; usa transacciones y bloqueos. Pago no selecciona cuenta bancaria: hereda la caja de la venta. Gastos son registros separados con categoría, importe, fecha y sucursal opcional.

**Inventario.** Producto comercial conserva tipo, SKU, categoría, unidad, indicador de control de lote/vencimiento y atributos; las referencias sanitarias y farmacológicas son específicas del rubro. Compra captura proveedor, sucursal, producto, cantidad, costo, lote y vencimiento. En venta se consumen lotes con stock en orden FEFO (vencimiento ascendente), se excluyen vencidos para productos que exigen vencimiento, y se deja movimiento por lote. Guarda costo unitario del lote en la asignación de venta, útil para margen histórico. Esta es una de las partes mejor resueltas y más transferibles.

**Reportes, seguridad y límites.** Dashboard informa ventas, costo/ganancia, tendencias y vencimientos. RBAC configurable, aislamiento por botica y asignación de usuarios/sucursales sustentan el multi-local. Bien resueltos: FEFO, trazabilidad de lotes, transacciones y caja. Brechas dentales: sin recurrencia, aprobación ni cuenta de salida en gastos; no se encontraron nómina/comisiones; categoría libre y sucursal opcional. Referencia de movimiento de caja es genérica, sin FK tipada. Multi-sucursal no es contabilidad completa por sede.

## 2. Requisitos frente a lo existente

| Necesidad | POS farmacia | Proyecto dental observado |
|---|---|---|
| Cobro con concepto y destino | Pago ligado a venta y método; caja a venta. No hay destino elegible por pago. | `manual_payments` relaciona paciente y cita **o** plan; la pantalla permite revisar estados y saldos. Falta producto, sede y cuenta/caja. |
| Egresos y recurrencia | `gastos_operativos` cubre egresos puntuales por categoría/sede; no recurrencia ni nómina. | No se ve módulo/esquema financiero de egresos. |
| Productos con lote | Productos, lotes, compra, FEFO, vencimiento, costo y movimientos ya cubiertos. | No consta inventario comercial ni lotes en los esquemas revisados. |
| Dashboard financiero | Ventas/costos/ganancia y vencimientos; cierre de caja. Gastos separados limitan utilidad neta. | No aparece dashboard financiero; pagos sí calcula saldos por cargo. |
| Multi-sede | Sucursales operativas y datos ligados a ellas. | `config/site.ts` exporta `clinics`, hoy configuración estática de una sede; `clinic_state` es singleton y las tablas operativas revisadas no tienen sede. |
| Comisión dental | No se encontraron reglas ni liquidaciones de comisión. | `users` distingue ADMIN/RECEPCION/ODONTOLOGO y relaciona odontólogo con profesional; no define contratos ni pago variable. |
| Sueldos y permisos | RBAC configurable es reutilizable; no existe nómina identificada. | Roles actuales: ADMIN, RECEPCION, ODONTOLOGO. Pagos visibles en panel según permisos de ruta; no existe permiso granular de sueldo/finanzas en los esquemas revisados. |
| Configurable | Método de pago, roles/permisos, sucursales y parte de los tipos/catálogos son datos. Hay campos y decisiones propios de farmacia. | Métodos y montos de cobro están restringidos por checks/UI; sede en `clinics` y servicios/precios en `config/site.ts` son configuración de código. |

`manual_payments` tiene unicidad global por `(method, reference_key)`, admite destino cita o plan excluyente y sus `manual_payment_events` son append-only. El pago principal cambia de estado durante revisión; no se debe reemplazar ni reescribir este historial para crear contabilidad.

## 3. Propuesta para el proyecto dental (sin código)

### Reutilizar, adaptar y excluir

- **Reutilizar como patrón:** compra→líneas→lotes, movimientos de inventario, costo por lote, asignación FEFO, caja con apertura/cierre y resumen, tenant/sede en cada operación, claves de idempotencia, roles/permisos, dashboard agregado.
- **Adaptar:** botica→organización clínica; sucursal→sede/consultorio; clientes→pacientes existentes; venta→cargo por servicio, plan o producto; compras/proveedores→insumos y laboratorio protésico; gastos→egresos y compromisos recurrentes; métodos→efectivo, transferencia, billetera, tarjeta configurable; producto farmacéutico→producto vendible o insumo, con vencimiento opcional según el artículo. La compra de laboratorio debe poder ligarse a tratamiento/paciente para costo y comisión.
- **No trasladar:** registro sanitario, receta, principios activos, formas farmacéuticas, IGV/series y emisión SUNAT, ni comprobantes específicos de farmacia. Requisitos tributarios dentales se definen aparte con asesoría local.

### Modelo conceptual y enlace seguro con pagos existentes

`clinic_locations` (sede) → `financial_accounts` (caja física/cuenta bancaria/billetera); `financial_movements` (entrada/salida/traspaso, importe, moneda, fecha, categoría, sede, cuenta, usuario, estado y reverso); `financial_categories` (configurables); `recurring_expense_templates` → `expense_occurrences` (periodicidad, vigencia, vencimiento, importe previsto y ocurrencia única por periodo). Cada movimiento exige concepto y destino/origen explícito; separar cuenta de caja operativa.

Agregar referencias opcionales de sede/cuenta y enlace único (`manual_payment_ledger`) a movimiento. Confirmación y asiento ocurren **en la misma transacción**; pendientes/rechazados no afectan saldo. Conservar eventos append-only y `(method, reference_key)`. Reembolso/anulación crea asiento compensatorio. Migrar historia sin inventar sede/cuenta; dejarla “por asignar” para conciliar.

Otros datos: `employees` enlaza usuario/profesional; `employment_contracts` versiona sede, vigencia y modalidad (fijo/comisión/mixto); `commission_rules` especifica base, porcentaje/monto, servicio/tratamiento, deducción de laboratorio, topes y vigencia; `commission_calculations` conserva base, fórmula, costos y resultado como snapshot; `products` → `lots` → `inventory_movements`; `suppliers` → `purchases` → líneas/lotes. Una comisión pagada crea egreso financiero, pero el cálculo y el pago son registros distintos.

### Reglas, accesos y etapas

**Comisiones.** Configurar base cobrada/facturada, tratamiento, porcentaje/monto fijo, hito y descuento de laboratorio. Recomiendo por defecto tratamiento completado **y cobrado**, sobre importe recibido atribuible menos laboratorio documentado; regla versionada por contrato y snapshot del cálculo. Prorratear abonos de planes explícitamente para no duplicar comisión. Recalcular solo antes del cierre; después, ajuste auditado.

**Alquiler multi-sede.** Registrar el alquiler como egreso recurrente directo a su sede. Si una factura cubre varias sedes, usar importes por sede o prorrateo configurable (área, días de uso o porcentaje acordado); mostrar método y permitir ajuste manual auditado. No distribuir automáticamente como costo clínico si el dueño solo busca flujo de caja.

**Permisos.** ADMIN ve finanzas, sueldos, contratos y reportes globales. Recepción ve lo necesario para cobros; odontólogo, sus tratamientos/comisiones propias según política, nunca sueldos ajenos. Restringir en servidor y consultas, con permisos separados (`finance.read`, `expense.manage`, `payroll.read`, `commission.read`), sede y auditoría.

**Fases.** 1) Acordar reglas, catálogo y permisos; migración aditiva y pruebas de integridad/historial. 2) Sedes, cuentas, categorías y movimientos; enlazar confirmaciones de `manual_payments` de forma idempotente; conciliación. 3) egresos, recurrencias y caja/cierre; dashboard de flujo. 4) productos, proveedores, lotes y compras; FEFO donde aplique. 5) contratos/comisiones, snapshots y liquidación; validación por sede/odontólogo. Riesgos: atribución ambigua del historial de pagos, doble asiento por reintento, planes con varios tratamientos, reembolsos, permisos de sueldo, cierres concurrentes y asignación histórica de sede. Mantener transacciones, claves únicas y movimientos compensatorios.

**Preguntas para el dueño.** ¿Se cobra por cita, acto/tratamiento, plan, producto y/o laboratorio? ¿Comisión nace al completar, cobrar o ambas cosas; cómo se distribuye un plan y quién absorbe descuentos/devoluciones? ¿Qué sedes, cuentas y medios de pago necesita cada una? ¿Cómo se reparten alquiler y costos comunes? ¿Recepción puede ver saldos globales? ¿Qué gastos recurrentes requieren aprobación y comprobante? ¿Inventario de productos a pacientes e insumos debe compartir catálogo/lotes? ¿Desde qué fecha y cómo se asignan sede/cuenta a pagos históricos?

**Referencias inspeccionadas:** `POS_Farmacia/AGENTS.md`, backend `prisma/schema.prisma` y módulos `ventas`, `cajas`, `compras`, `gastos`, `dashboard`; dental `lib/payment-schema.ts`, `lib/schema.ts`, `lib/clinical-schema.ts`, `app/panel/pagos` y `config/site.ts`. Se describen estructuras y código, no datos de clientes.
