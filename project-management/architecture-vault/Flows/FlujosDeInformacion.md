# Flujos de información y puntos críticos

[[Index]] · [[Database/Modelo]] · [[Flows/Consumidores]] · [[Dependencies/AcoplamientoYCobertura]]

## Flujo de reserva, confirmación y cola de mensajes

```mermaid
flowchart LR
  U["Paciente (/reservar)"] -->|"GET /api/disponibilidad*"| S["lib/scheduling.ts"]
  U -->|"GET /api/reniec"| R["app/api/reniec/route.ts"]
  U -->|"POST /api/reservas (Idempotency-Key)"| S
  S -->|"EXCLUDE gist + hold 10m"| DB[("PGlite / Postgres")]
  U -->|"POST /api/reservas/[token] (/mi-cita/[token])"| S
  S -->|"CONFIRMED -> whatsapp_jobs"| DB
  Rec["Recepción (/panel/mensajes)"] -->|"GET/POST /api/panel/mensajes"| DB
```

## Flujo clínico, asignaciones y pagos manuales

```mermaid
flowchart TD
  Staff["Personal (/ingresar)"] -->|"POST /api/sesion"| Auth["lib/auth.ts"]
  Auth -->|"Cookie HttpOnly dental_session"| DB[("users + sessions")]
  Rec["Recepción / Admin (/panel/citas, /panel/pacientes)"] -->|"POST /api/panel/asignaciones"| DB
  Od["Odontólogo / Admin (/panel/clinica)"] -->|"GET/POST /api/panel/clinica/[id]"| Clin["lib/clinical.ts"]
  Clin -->|"requireAssignment + clinical_audit"| DB
  Rec -->|"GET/POST /api/panel/pagos"| Pay["lib/payments.ts"]
  Pay -->|"balances + manual_payment_events"| DB
```

## Puntos críticos del sistema

- **Exclusión de solapamientos y retenciones:** [[Backend/lib · schema|lib/schema.ts]] (`EXCLUDE USING gist` en `appointments` y `agenda_blocks`), [[Backend/lib · scheduling|lib/scheduling.ts]].
- **Autenticación y modo demo:** [[Backend/lib · auth|lib/auth.ts]], [[Backend/lib · db|lib/db.ts]], [[APIs/app · api · sesion · route|app/api/sesion/route.ts]].
- **Consulta externa de identidad:** [[APIs/app · api · reniec · route|app/api/reniec/route.ts]], [[Frontend/app · components · reniec-lookup|app/components/reniec-lookup.ts]].
- **Aislamiento clínico y auditoría:** [[Backend/lib · clinical|lib/clinical.ts]], [[Backend/lib · clinical-files|lib/clinical-files.ts]].
- **Integridad de saldos y comprobantes:** [[Backend/lib · payments|lib/payments.ts]].
