# Contrato de finanzas F1

F1 agrega configuración financiera sin cambiar `manual_payments` ni `manual_payment_events`. Todas las escrituras requieren sesión y `Origin` del mismo origen. IDs son cadenas; fechas se serializan como ISO. Las respuestas de listas incluyen inactivos para administración. No se almacenan números completos de cuentas ni credenciales.

## Datos y reglas

- `clinic_locations`: `id`, `name`, `address?`, `phone?`, `active`, `isDefault`, `sortOrder`, `createdAt`, `updatedAt`, `updatedBy`. Se siembra la primera sede de `config/site.ts`; solo puede haber un `isDefault=true`. La semilla usa `ON CONFLICT DO NOTHING`.
- `financial_accounts`: `id`, `locationId`, `name`, `type` (`efectivo | yape | plin | banco | pos | otro`), `titular?`, `detail?` (detalle enmascarado/visible), `currency` (ISO 4217, por defecto `PEN`), `active`, `sortOrder` y metadatos de actualización.
- `financial_categories`: `id`, `type` (`INGRESO | EGRESO`), `name`, `active`, `isSystem`, `sortOrder` y metadatos. Hay nueve categorías de sistema iniciales; sus nombres y estado se pueden editar. Nunca se borran físicamente.
- `role_permissions`: permiso habilitado por `ADMIN | RECEPCION | ODONTOLOGO`. Claves: `finance.read`, `finance.manage`, `expense.manage`, `payroll.read`, `commission.read`, `locations.manage`, `accounts.manage`. ADMIN siempre tiene todos, aunque filas se alteren; su configuración es ineditable. Semillas no pisan cambios. Por defecto RECEPCION solo tiene `finance.read`; ODONTOLOGO tiene `finance.read` y `commission.read`, sin acceso de nómina.
- `user_locations`: asignación de sedes por usuario. ADMIN ve todas; otros usuarios solo ven las asignadas. Una lista vacía significa ninguna sede.
- `finance_audit_log`: alta, edición y desactivación guardan actor, fecha, entidad, acción y campos cambiados. Las bajas son lógicas (`active=false`).

## API del panel

JSON de entrada; los campos omitidos en PATCH no cambian. POST acepta `id` opcional, si falta se genera UUID. Todos los cuerpos desconocidos o inválidos responden 400.

| Ruta | Métodos y cuerpo | Permiso |
|---|---|---|
| `/api/panel/finanzas/sedes` | GET; POST `{id?,name,address?,phone?,active?,sortOrder?}` | lectura `finance.read`; alta `locations.manage` |
| `/api/panel/finanzas/sedes/:id` | GET historial; PATCH `{name?,address?,phone?,active?,sortOrder?}`; DELETE desactiva | lectura; escritura `locations.manage` |
| `/api/panel/finanzas/cuentas` | GET; POST `{id?,locationId,name,type,titular?,detail?,currency?,active?,sortOrder?}` | lectura; alta `accounts.manage` |
| `/api/panel/finanzas/cuentas/:id` | GET historial; PATCH campos mutables del POST; DELETE desactiva | lectura; escritura `accounts.manage` |
| `/api/panel/finanzas/categorias` | GET; POST `{id?,type,name,active?,sortOrder?}` | lectura; alta `finance.manage` |
| `/api/panel/finanzas/categorias/:id` | GET historial; PATCH `{name?,active?,sortOrder?}`; DELETE desactiva incluso sistema | lectura; escritura `finance.manage` |
| `/api/panel/finanzas/permisos` | GET `{permissions,userLocations}` | `finance.read` |
| `/api/panel/finanzas/permisos/:role` | PUT `{permissions:[claves...]}` reemplaza permisos | solo ADMIN |
| `/api/panel/finanzas/permisos/usuarios/:id/sedes` | GET `{locationIds}`; PUT `{locationIds:[id...]}` reemplaza asignación | lectura propia o ADMIN; escritura ADMIN |

Errores siguen `{error}`: 400 validación, 401 sin sesión, 403 rol/permisos/Origin, 404 ID inexistente, 409 conflicto único/FK, 500 fallo inesperado. Alta responde 201; lectura y cambios responden 200. `finance.read` protege lecturas; permisos de gestión se validan en servidor y no dependen de la UI.
