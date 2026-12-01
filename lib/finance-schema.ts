import { clinics, clinic } from "@/config/site";
import type { Sql } from "./db";

// Aditivo e idempotente: no cambia ni reinterpreta pagos existentes.
export const financeSchema = `
  CREATE TABLE IF NOT EXISTS clinic_locations (
    id text PRIMARY KEY, name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
    address text, phone text, active boolean NOT NULL DEFAULT true, is_default boolean NOT NULL DEFAULT false,
    sort_order integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(), updated_by text
  );
  CREATE UNIQUE INDEX IF NOT EXISTS clinic_locations_single_default_idx ON clinic_locations (is_default) WHERE is_default;
  CREATE TABLE IF NOT EXISTS financial_accounts (
    id text PRIMARY KEY, location_id text NOT NULL REFERENCES clinic_locations(id), name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
    type text NOT NULL CHECK(type IN ('efectivo','yape','plin','banco','pos','otro')), titular text,
    detail text, currency text NOT NULL DEFAULT 'PEN' CHECK(currency ~ '^[A-Z]{3}$'), active boolean NOT NULL DEFAULT true,
    sort_order integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(), updated_by text
  );
  CREATE TABLE IF NOT EXISTS financial_categories (
    id text PRIMARY KEY, type text NOT NULL CHECK(type IN ('INGRESO','EGRESO')),
    name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120), active boolean NOT NULL DEFAULT true, sensitive boolean NOT NULL DEFAULT false,
    is_system boolean NOT NULL DEFAULT false, sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), updated_by text
  );
  ALTER TABLE financial_categories ADD COLUMN IF NOT EXISTS sensitive boolean NOT NULL DEFAULT false;
  CREATE TABLE IF NOT EXISTS role_permissions (
    role text NOT NULL CHECK(role IN ('ADMIN','RECEPCION','ODONTOLOGO')),
    permission text NOT NULL CHECK(permission IN ('finance.read','finance.dashboard','finance.manage','expense.manage','expense.approve','payroll.read','commission.read','cash.close','locations.manage','accounts.manage','payments.collect','payments.review')),
    enabled boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now(), updated_by text,
    PRIMARY KEY(role, permission)
  );
  ALTER TABLE role_permissions DROP CONSTRAINT IF EXISTS role_permissions_permission_check;
  ALTER TABLE role_permissions ADD CONSTRAINT role_permissions_permission_check CHECK(permission IN ('finance.read','finance.dashboard','finance.manage','expense.manage','expense.approve','payroll.read','commission.read','cash.close','locations.manage','accounts.manage','payments.collect','payments.review'));
  CREATE TABLE IF NOT EXISTS user_locations (
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    location_id text NOT NULL REFERENCES clinic_locations(id), created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(user_id, location_id)
  );
  CREATE TABLE IF NOT EXISTS finance_audit_log (
    id text PRIMARY KEY, entity_type text NOT NULL CHECK(entity_type IN ('location','account','category','role_permission','user_locations','expense','recurring_template','cash_register','finance_setting')),
    entity_id text NOT NULL, action text NOT NULL CHECK(action IN ('created','updated','deactivated')),
    actor_id text NOT NULL, changed_at timestamptz NOT NULL DEFAULT now(), changes jsonb NOT NULL DEFAULT '{}'::jsonb
  );
  CREATE INDEX IF NOT EXISTS finance_audit_entity_idx ON finance_audit_log(entity_type, entity_id, changed_at DESC);
  ALTER TABLE finance_audit_log DROP CONSTRAINT IF EXISTS finance_audit_log_entity_type_check;
  ALTER TABLE finance_audit_log ADD CONSTRAINT finance_audit_log_entity_type_check
    CHECK(entity_type IN ('location','account','category','role_permission','user_locations','expense','recurring_template','cash_register','finance_setting'));
  CREATE OR REPLACE TRIGGER finance_audit_log_append_only BEFORE UPDATE OR DELETE ON finance_audit_log
    FOR EACH ROW EXECUTE FUNCTION reject_clinical_history_change();
  CREATE TABLE IF NOT EXISTS finance_migrations(migration_key text PRIMARY KEY, migrated_at timestamptz NOT NULL DEFAULT now());
`;

export const FINANCE_PERMISSIONS = ["finance.read", "finance.dashboard", "finance.manage", "expense.manage", "expense.approve", "payroll.read", "commission.read", "cash.close", "locations.manage", "accounts.manage", "payments.collect", "payments.review"] as const;
export type FinancePermission = (typeof FINANCE_PERMISSIONS)[number];
const defaults: Record<string, readonly FinancePermission[]> = {
  ADMIN: FINANCE_PERMISSIONS,
  RECEPCION: [],
  ODONTOLOGO: ["finance.read", "commission.read"],
};

export async function seedFinance(sql: Sql) {
  const defaultLocation=await sql.query(`SELECT 1 FROM clinic_locations WHERE is_default=true LIMIT 1`);
  let hasDefault=defaultLocation.rows.length>0;
  for (const [index, location] of clinics.entries()) {
    await sql.query(
      `INSERT INTO clinic_locations(id,name,address,phone,is_default,sort_order) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
      [location.id, location.name, location.address, clinic.phone, index === 0 && !hasDefault, (index + 1) * 10],
    );
    if(index===0)hasDefault=true;
  }
  const categories: Array<[string, string, string, number]> = [
    ["ingreso-consulta-tratamiento", "INGRESO", "Consulta y tratamiento", 10],
    ["ingreso-producto", "INGRESO", "Producto", 20],
    ["egreso-sueldos", "EGRESO", "Sueldos", 10], ["egreso-alquiler", "EGRESO", "Alquiler", 20],
    ["egreso-servicios", "EGRESO", "Servicios", 30], ["egreso-laboratorio", "EGRESO", "Laboratorio", 40],
    ["egreso-insumos", "EGRESO", "Insumos", 50], ["egreso-impuestos", "EGRESO", "Impuestos", 60],
    ["egreso-otros", "EGRESO", "Otros", 70],
  ];
  for (const [id, type, name, order] of categories) {
    await sql.query(`INSERT INTO financial_categories(id,type,name,is_system,sort_order) VALUES($1,$2,$3,true,$4) ON CONFLICT(id) DO NOTHING`, [id, type, name, order]);
  }
  await sql.query(`UPDATE financial_categories SET sensitive=true WHERE id='egreso-sueldos' AND updated_by IS NULL`);
  for (const [role, permissions] of Object.entries(defaults)) {
    for (const permission of FINANCE_PERMISSIONS) {
      await sql.query(`INSERT INTO role_permissions(role,permission,enabled) VALUES($1,$2,$3) ON CONFLICT(role,permission) DO NOTHING`, [role, permission, permissions.includes(permission)]);
    }
  }
  // Migración única e idempotente: revoca permisos financieros heredados de RECEPCION sin bloquear cambios posteriores de ADMIN.
  const financeMigrated = await sql.query<{ migration_key: string }>(
    `INSERT INTO finance_migrations(migration_key) VALUES('recepcion-no-cobra-finanzas-v1')
     ON CONFLICT(migration_key) DO NOTHING RETURNING migration_key`,
  );
  if (financeMigrated.rows.length > 0) {
    await sql.query(`UPDATE role_permissions SET enabled=false WHERE role='RECEPCION'`);
  }
  // El administrador puede ver todas las sedes aunque no tenga filas de asignación.
  await sql.query(`INSERT INTO user_locations(user_id,location_id) SELECT u.id,l.id FROM users u CROSS JOIN clinic_locations l WHERE u.role='ADMIN' ON CONFLICT DO NOTHING`);
}
