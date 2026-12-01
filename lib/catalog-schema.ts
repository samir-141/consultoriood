import { services } from "@/config/site";
import type { Sql } from "./db";

// Aditivo e idempotente: solo CREATE ... IF NOT EXISTS. Nada de DROP ni ALTER destructivo.
export const catalogSchema = `
  CREATE TABLE IF NOT EXISTS services (
    id text PRIMARY KEY,
    name text NOT NULL CHECK (length(btrim(name)) > 0),
    short_description text NOT NULL DEFAULT '',
    duration_minutes integer NOT NULL CHECK (duration_minutes > 0),
    price_cents integer NOT NULL CHECK (price_cents BETWEEN 0 AND 999999999),
    active boolean NOT NULL DEFAULT true,
    sort_order integer NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by text
  );
  CREATE TABLE IF NOT EXISTS service_price_history (
    id text PRIMARY KEY,
    service_id text NOT NULL REFERENCES services(id),
    old_price_cents integer NOT NULL CHECK (old_price_cents BETWEEN 0 AND 999999999),
    new_price_cents integer NOT NULL CHECK (new_price_cents BETWEEN 0 AND 999999999),
    changed_by text,
    changed_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS service_price_history_service_idx ON service_price_history (service_id, changed_at DESC);
  CREATE TABLE IF NOT EXISTS catalog_migrations (
    migration_key text PRIMARY KEY,
    migrated_at timestamptz NOT NULL DEFAULT now()
  );
`;

/**
 * Siembra el catálogo desde config/site.ts. ON CONFLICT DO NOTHING: nunca pisa
 * precios ni ediciones ya hechas por la clínica; solo agrega ids que aún no existen.
 */
export async function seedCatalog(sql: Sql) {
  for (const [index, service] of services.entries()) {
    await sql.query(
      `INSERT INTO services (id, name, short_description, duration_minutes, price_cents, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
      [service.id, service.name, service.description, service.duration, service.priceCents, (index + 1) * 10],
    );
  }
  const migrated = await sql.query<{ migration_key: string }>(
    `INSERT INTO catalog_migrations (migration_key) VALUES ('deactivate-legacy-evaluacion-control-v1')
     ON CONFLICT (migration_key) DO NOTHING RETURNING migration_key`,
  );
  if (migrated.rows.length > 0) {
    await sql.query(`UPDATE services SET active = false WHERE id IN ('evaluacion', 'control')`);
  }
}
