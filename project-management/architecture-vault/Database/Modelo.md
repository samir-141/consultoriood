# Modelo relacional

[[Index]] · [[Backend/lib · db|lib/db.ts]]

| Tabla | Claves foráneas declaradas | Definición |
|---|---|---|
| `clinic_state` |  | [[Backend/lib · schema|lib/schema.ts]] |
| `users` |  | [[Backend/lib · schema|lib/schema.ts]] |
| `sessions` | `user_id → users.id` | [[Backend/lib · schema|lib/schema.ts]] |
| `patients` |  | [[Backend/lib · schema|lib/schema.ts]] |
| `patient_assignments` | `patient_id → patients.id` | [[Backend/lib · schema|lib/schema.ts]] |
| `appointments` | `patient_id → patients.id`, `previous_id → appointments.id` | [[Backend/lib · schema|lib/schema.ts]] |
| `agenda_blocks` |  | [[Backend/lib · schema|lib/schema.ts]] |
| `appointment_events` | `appointment_id → appointments.id`, `actor_id → users.id` | [[Backend/lib · schema|lib/schema.ts]] |
| `whatsapp_jobs` | `appointment_id → appointments.id` | [[Backend/lib · schema|lib/schema.ts]] |
| `clinical_notes` | `patient_id → patients.id`, `appointment_id → appointments.id`, `author_id → users.id`, `amends_id → clinical_notes.id` | [[Backend/lib · clinical-schema|lib/clinical-schema.ts]] |
| `clinical_odontogram` | `patient_id → patients.id`, `author_id → users.id` | [[Backend/lib · clinical-schema|lib/clinical-schema.ts]] |
| `treatment_plans` | `patient_id → patients.id`, `author_id → users.id` | [[Backend/lib · clinical-schema|lib/clinical-schema.ts]] |
| `treatment_plan_items` | `plan_id → treatment_plans.id` | [[Backend/lib · clinical-schema|lib/clinical-schema.ts]] |
| `clinical_consents` | `patient_id → patients.id`, `author_id → users.id` | [[Backend/lib · clinical-schema|lib/clinical-schema.ts]] |
| `clinical_attachments` | `patient_id → patients.id`, `author_id → users.id` | [[Backend/lib · clinical-schema|lib/clinical-schema.ts]] |
| `clinical_audit` | `actor_id → users.id` | [[Backend/lib · clinical-schema|lib/clinical-schema.ts]] |
| `clinical_histories` | `patient_id → patients.id`, `updated_by → users.id` | [[Backend/lib · clinical-schema|lib/clinical-schema.ts]] |
| `clinical_history_revisions` | `patient_id → patients.id`, `author_id → users.id` | [[Backend/lib · clinical-schema|lib/clinical-schema.ts]] |
| `manual_payments` | `patient_id → patients.id`, `appointment_id → appointments.id`, `plan_id → treatment_plans.id`, `entered_by → users.id` | [[Backend/lib · payment-schema|lib/payment-schema.ts]] |
| `manual_payment_events` | `payment_id → manual_payments.id`, `actor_id → users.id` | [[Backend/lib · payment-schema|lib/payment-schema.ts]] |
