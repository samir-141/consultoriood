# Contrato del catálogo de servicios (T1 → T2/T3)

Módulo: `lib/catalog-store.ts` (**solo servidor**). `lib/catalog.ts` conserva sus exports estáticos (`clinic`, `clinics`, `professionals`, `schedule`, `services`) y sigue siendo seguro para componentes cliente (`ClinicBrand` lo importa). **No** importes `catalog-store` desde `"use client"`.

## Tipos
```ts
type PublicService = { id; name; description: string; duration: number /*min*/; priceCents: number;
  icon: "evaluacion"|"limpieza"|"control"|null; intent: string; visit: string }   // lista explícita
type AdminService = PublicService & { active: boolean; sortOrder: number; updatedAt: Date|null; updatedBy: string|null }
type ServiceChanges = { name?; description?; duration?; priceCents?; active?; sortOrder? }   // parcial
type ServicePriceChange = { id; serviceId; oldPriceCents; newPriceCents; changedBy: string|null; changedByName: string|null; changedAt: Date }
```
Nombres iguales a `config/site.ts` (`description`, `duration`, `priceCents`) para migrar páginas sin cambios. `icon/intent/visit` son contenido de presentación no editable, tomado de config por id (`null`/`""` si el servicio es nuevo). La BD guarda `short_description`, `duration_minutes`, `price_cents`. Futuras columnas de costo/margen **no** entran en `PublicService` salvo que se agreguen a mano en `toPublic`.

## Funciones
| Función | Notas |
|---|---|
| `getPublicServices(): Promise<PublicService[]>` | Solo `active`, orden `sort_order, id`. Cae a config solo si falta la tabla o está vacía; otros errores de BD se propagan. |
| `findPublicService(id, {includeInactive?, sql?}): Promise<PublicService\|null>` | `includeInactive` para reprogramar citas de un servicio dado de baja. Dentro de una transacción pasa `sql` (el tx): llamar `getDb()` dentro de un tx se bloquea. |
| `getAdminServices(): Promise<AdminService[]>` | Todos, incluidos inactivos. **No autoriza**: el llamador debe exigir rol ADMIN/ODONTOLOGO. Mismo criterio de fallback/propagación que `getPublicServices`. |
| `getServicePriceHistory(serviceId): Promise<ServicePriceChange[]>` | Más reciente primero. `LEFT JOIN users` aporta `changedByName` (null si el usuario ya no existe); nunca expone email/hash. Puede lanzar si la BD falla. |
| `getServicePriceHistories(serviceIds, limit = 20)` | Historiales de varios servicios en **una** consulta (`row_number()` por servicio) con tope por servicio; el panel usa esta variante en lugar de una consulta por servicio. Devuelve `[]` para servicios sin cambios. |
| `updateService(id, changes, userId): Promise<AdminService>` | Una transacción (`SELECT … FOR UPDATE` + `UPDATE` + historial). Escribe historial **solo** si `price_cents` cambió. Devuelve el servicio actualizado. |

`userId` = `user.id` de la sesión (se guarda en `updated_by`/`changed_by`, sin FK).

## Validación y errores (`HttpError` de `lib/http`, status 400/404; `api()` los convierte en JSON)
- `priceCents`: entero 0…999 999 999. `duration`: entero 1…480. `name`: texto no vacío ≤120. `description`: texto ≤500. `active`: boolean. `sortOrder`: entero 0…100 000.
- 400: campo inválido, clave desconocida (p. ej. `costCents`), objeto sin cambios, `id`/`userId` inválido. 404: el servicio no existe en BD (`updateService` **no** usa fallback). Una violación de CHECK de BD saldría como error genérico (no debería ocurrir tras validar).

## Fallback (lecturas)
Si la tabla `services` está vacía o no existe todavía (SQLSTATE 42P01/42703/3F000, se registra con `console.error`), `getPublicServices/getAdminServices/findPublicService` devuelven el arreglo de `config/site.ts` (todos activos, `updatedAt/updatedBy = null`). Cualquier otro error de BD (caída, timeout) se **propaga**: caer a config resucitaría servicios dados de baja y mostraría precios viejos. Si la tabla tiene filas pero todas inactivas, la lista pública es `[]` (decisión deliberada del dentista).

## Esquema y semilla
`lib/catalog-schema.ts`: `services`, `service_price_history`; `CREATE … IF NOT EXISTS` ejecutado en `initialize()` de `lib/db.ts` (también en producción, no solo demo). `seedCatalog` usa `ON CONFLICT (id) DO NOTHING`: agrega servicios nuevos de config pero jamás pisa ediciones. Consecuencia: **tras la semilla, editar precios en `config/site.ts` ya no tiene efecto**; se editan vía `updateService`.

## Ya integrado en T1
`lib/scheduling.ts` resuelve el servicio (duración, nombre, precio) desde este catálogo. Las citas siguen guardando `price_cents` al reservar; reprogramar conserva el precio original. Pendiente para T2: `app/api/catalogo`, `app/reservar/page.tsx`, `app/public-content.ts` aún leen `services` estático.
