# Diagnóstico visual y UX de `/panel/pagos`

**Alcance y acceso en navegador.** Se abrió `http://127.0.0.1:3001/panel/pagos` en el navegador integrado de Orca; sin sesión iniciada, `app/panel/layout.tsx:11-13` redirigió de inmediato a `/ingresar` ("Acceso del equipo", ver [redireccion-ingresar.png](img/redireccion-ingresar.png)). Conforme a la regla de no buscar ni adivinar credenciales, no se ingresó al panel ni se modificaron datos; el diagnóstico del flujo interno se sustenta en la lectura completa del código fuente y en el contexto de `docs/research/pos-farmacia-reporte.md` (rama `f2-reporte-pos`).

---

## 1. Problemas concretos del flujo actual

| Sev. | Problema | Evidencia |
|---|---|---|
| **Crítica** | **Concepto oculto, opcional y sin productos:** El formulario está bajo un `<details>` ("Registrar abono") y el selector `Cargo asociado` vive dentro de un **segundo** `<details>` ("Asociación y comprobante") con opción por defecto `"Sin cargo asociado"`. Solo admite cita o plan (no productos ni otros conceptos) y la lista de pagos **no muestra** qué cita o plan se pagó aunque el dato exista en la API. | `PagosPanel.tsx:284-306,421,465-482`; `pagos-data.ts:13-14`; `payment-schema.ts:5-6,19` |
| **Crítica** | **No responde dónde entra el dinero ni admite efectivo/tarjeta:** No existe campo de cuenta/caja destino (ej. Caja recepción, Yape clínica, cuenta BCP) ni sede; el método se limita a `YAPE`, `PLIN` o `TRANSFERENCIA` en esquema y UI. | `payment-schema.ts:9`; `payments.ts:22`; `PagosPanel.tsx:24,449-451`; `config/site.ts:56-64` |
| **Alta** | **Jerarquía invertida y móvil hostil:** En escritorio (`.layout`: `1.5fr 1fr`) domina el historial de "Abonos" a la izquierda (hasta 300 pagos mezclados si no hay filtro) y la acción principal queda colapsada al fondo de la columna derecha. En móvil (`<= 56rem`), el usuario debe bajar por todo el historial antes de ver el buscador de paciente, saldos y registro. | `PagosPanel.tsx:268-502`; `pagos.module.css:70-75,340-344`; `payments.ts:37` |
| **Alta** | **Selector de paciente frágil y lenguaje ambiguo:** Usa `<input>` + `<datalist>` que exige coincidencia exacta `"Nombre · Teléfono"` para seleccionar; al tipear dispara búsquedas cada 220 ms y si no coincide limpia el filtro y resetea el formulario. Además dice *"será el destino del abono"*, confundiendo paciente (pagador) con concepto/cuenta. | `PagosPanel.tsx:78-101,133-144,366-383`; `pagos-data.ts:55-57` |
| **Alta** | **Saldos pasivos e incompletos:** Cada tarjeta de saldo no tiene acción "Cobrar este cargo", ni avisa cuando existen pagos `PENDING` asociados (solo descuenta `CONFIRMED`), favoreciendo cobros duplicados. Además, un pago sin cargo no impacta ningún saldo, y el tope del saldo se valida al **confirmar**, no al **registrar**. | `PagosPanel.tsx:250,396-415`; `payments.ts:57,145-169,200` |
| **Alta** | **Terminología ("abono") y revisión ciega:** Se usa "abono" incluso para pagos totales o consultas puntuales. El historial no tiene filtros por estado ni vista previa de comprobantes (solo descarga `<a download>`). Hay inconsistencia entre botón `"Devolver"`, aviso `"devolución"` y badge `"Reembolsado"`. | `PagosPanel.tsx:199,234,258-259,296-306,348`; `pagos-data.ts:64` |
| **Media** | **Fricciones de captura, validación y CSS:** Referencia siempre obligatoria (inviable para efectivo), placeholder `"80,00"` con coma aunque `formatMoney` formatea `S/ 80.00`, sin fecha real del pago ni confirmación antes de aprobar/rechazar/devolver (transiciones de evento único). En `.balanceGrid`, `nth-child(2)` solo alinea a la derecha la 1.ª fila numérica y deja `Abonado`/`Pendiente` alineados a la izquierda. | `PagosPanel.tsx:159,208-243,435,456-464`; `pagos.module.css:322-331` |

---

## 2. Qué preguntas debe responder cada cobro

Para que recepción, odontología y administración auditen un ingreso sin adivinar, **cada cobro visible o por registrar** debe responder explícitamente cinco preguntas:

1. **¿De quién es?** Paciente (nombre, teléfono/DNI) y quién lo registró/confirmó.
2. **¿Qué se está pagando?** Tipo de concepto (**Cita**, **Plan de tratamiento**, **Producto** u **Otro cargo**) con su etiqueta concreta y saldo antes/después del cobro.
3. **¿Dónde entra el dinero?** **Sede** + **Cuenta o caja receptora** (ej. *Caja Recepción · Huamanga*, *Yape · 902 647 773*, *BCP Soles*) junto al **Medio de pago** (*Efectivo, Yape, Plin, Transferencia, Tarjeta*).
4. **¿Con qué respaldo?** Número de operación/referencia (obligatorio en medios digitales, opcional en efectivo), fecha del pago y comprobante previsualizable.
5. **¿En qué estado está?** *Por verificar* (no suma a caja ni salda deuda, pero alerta en el cargo), *Confirmado* (impacta saldo y caja), *Rechazado* o *Reembolsado* (con motivo auditable).

---

## 3. Propuesta de flujo nuevo (Mobile-First, en español)

**Cambio de vocabulario:** reemplazar **"Abono"** por **"Cobro"** (acción: **Registrar cobro**) y **"Destino del abono"** por dos campos separados: **"¿Qué se paga?" (Concepto / Cargo)** y **"¿Dónde entra?" (Cuenta o caja)**.

### Flujo en 3 pasos (una sola columna prioritaria en móvil, 2 columnas en escritorio)

1. **Paso 1 — Elegir paciente (o venta rápida sin cita):** Buscador tipo combobox con botones rápidos (*Limpiar*, *Pacientes de hoy*) que **no borra el formulario** al escribir y muestra resumen superior: `Paciente · Saldo pendiente total · Pagos por verificar`.
2. **Paso 2 — ¿Qué se paga? (Saldos accionables primero):** En lugar de un `<select>` escondido, mostrar tarjetas de cargos pendientes con botón directo **`Cobrar`**, más la opción **`Otro concepto / Producto`** (preparado para lotes/productos futuros). Al pulsar `Cobrar`, se abre el formulario con el concepto y el saldo pendiente precargados.
3. **Paso 3 — ¿Cómo y dónde entra?:** Medio de pago (chips táctiles: `Efectivo | Yape | Plin | Transferencia | Tarjeta`) → **Cuenta / Caja destino** (filtrada por sede y medio) → **Monto (S/)** → **Referencia** (oculta/opcional en Efectivo) → **Comprobante** (subir foto/PDF con miniatura visible antes de enviar).
4. **Revisión y listado (pestañas de estado):** Filtros `Todos | Por verificar (N) | Confirmados | Rechazados/Reembolsados`, mostrando siempre en cada tarjeta: **Concepto + Cuenta destino + Medio + Referencia + Estado** y visor modal del comprobante antes de confirmar/rechazar.

```text
+-----------------------------------------------------------------------+
| Cobros y saldos                            [ + Registrar cobro ]      |
+-----------------------------------------------------------------------+
| 1. PACIENTE                                                           |
| [ Buscar por nombre, teléfono o DNI...                   ] [Limpiar]  |
| Seleccionado: Ana Pérez · Tel 902...  | Pendiente: S/ 200.00          |
+-----------------------------------------------------------------------+
| 2. ¿QUÉ SE PAGA? (Cargos del paciente)     | 3. REGISTRAR COBRO       |
| +----------------------------------------+ | Concepto: [Plan Ortod.]  |
| | Plan Ortodoncia (Plan)                 | | Medio: [Yape][Efect.]... |
| | Total S/ 500 · Confirmado S/ 300       | | Cuenta/Caja: [Yape Sede] |
| | Pendiente: S/ 200  (1 por verificar)   | | Monto S/: [ 200.00 ]     |
| |                        [ Cobrar S/ 200]| | Operación: [ 123456 ]    |
| +----------------------------------------+ | Comprobante: [Subir/Ver] |
| | [+ Cobrar producto / otro concepto ]   | | [ Guardar cobro ]        |
+-----------------------------------------------------------------------+
| HISTORIAL DE COBROS   [Por verificar (1)] [Confirmados] [Todos]       |
| * Ana Pérez — S/ 200.00 · Yape -> Yape Sede · Plan Ortodoncia         |
|   Op. 123456 · [Por verificar]   [Ver comprobante] [Confirmar/Rech.]  |
+-----------------------------------------------------------------------+
```

**Estados vacíos, carga y errores:**
- *Sin paciente elegido:* mostrar bandeja operativa **"Por verificar"** de todos los pacientes y acceso directo a "Pacientes con citas hoy", en lugar de mezclar 300 registros sin contexto.
- *Paciente sin cargos pendientes:* mensaje claro *"Sin deudas de citas ni planes. Puedes cobrar un producto o adelanto"* + botón directo al formulario.
- *Errores:* alerta visible **anclada junto al botón de envío** (y banner superior); validar en cliente y servidor antes de registrar si el monto supera el saldo pendiente del cargo elegido, y pedir confirmación breve antes de `Confirmar`, `Rechazar` o `Reembolsar`.

---

## 4. Reglas de integridad que se deben conservar sin cambios

- **Auditoría append-only (`manual_payment_events`):** Mantener intacta la tabla y el trigger `manual_payment_events_append_only` (`lib/payment-schema.ts:28-38`, `reject_clinical_history_change()`), más `UNIQUE (payment_id, status)`. Ninguna pantalla ni API debe editar o borrar eventos pasados; un reembolso o anulación agrega un evento nuevo y, al integrar caja/egresos, un asiento compensatorio en `manual_payment_ledger` dentro de la misma transacción.
- **Unicidad global e idempotencia (`method, reference_key`):** Conservar `UNIQUE (method, reference_key)` (`lib/payment-schema.ts:22`) y la normalización `NFKC` en `lib/payments.ts:98,122-142` para impedir duplicar vouchers digitales (cuando se agregue `EFECTIVO`, definir regla explícita de referencia opcional o correlativo único de caja sin relajar la unicidad de Yape/Plin/Transferencia).
- **Máquina de estados y límites atómicos:** Preservar las transiciones `PENDING -> CONFIRMED | REJECTED`, `CONFIRMED -> REFUNDED` exclusivo de `ADMIN` (`lib/payments.ts:177-202`), y el bloqueo `FOR UPDATE` en `checkPaymentLimit` (`lib/payments.ts:145-169`).
- **Seguridad de comprobantes:** Mantener el almacenamiento privado con descarga autenticada (`ADMIN`/`RECEPCION`), límite de 10 MB, verificación de *magic bytes* (`PDF`/`PNG`/`JPG`) y `proof_hash` SHA-256 (`lib/clinical-files.ts:5-23,41-52`).
- **Migración aditiva sin reescribir historia:** Toda nueva columna (`location_id`, `account_id`, `product_id`/ítem) debe agregarse de forma compatible dejando los pagos históricos intactos (o etiquetados *"Cuenta por asignar"* para conciliación posterior).
