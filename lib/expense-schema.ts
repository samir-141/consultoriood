import type { Sql } from "./db";

// F3a is additive; existing collection and manual payment records are untouched.
export const expenseSchema = `
  ALTER TABLE financial_movements DROP CONSTRAINT IF EXISTS financial_movements_source_type_check;
  ALTER TABLE financial_movements ADD CONSTRAINT financial_movements_source_type_check CHECK(source_type IN ('MANUAL_PAYMENT','COLLECTION_PAYMENT','EXPENSE','EXPENSE_VOID','CASH_ADJUSTMENT'));
  ALTER TABLE financial_movements ADD COLUMN IF NOT EXISTS category_id text REFERENCES financial_categories(id);
  ALTER TABLE financial_movements ADD COLUMN IF NOT EXISTS concept text NOT NULL DEFAULT '';
  ALTER TABLE finance_movement_links DROP CONSTRAINT IF EXISTS finance_movement_links_source_type_check;
  ALTER TABLE finance_movement_links ADD CONSTRAINT finance_movement_links_source_type_check CHECK(source_type IN ('MANUAL_PAYMENT','COLLECTION_PAYMENT','EXPENSE','EXPENSE_VOID','CASH_ADJUSTMENT'));
  CREATE INDEX IF NOT EXISTS financial_movements_account_date_idx ON financial_movements(account_id,occurred_at DESC);
  CREATE INDEX IF NOT EXISTS financial_movements_location_date_idx ON financial_movements(location_id,occurred_at DESC);
  CREATE TABLE IF NOT EXISTS finance_settings(
    key text PRIMARY KEY, value jsonb NOT NULL, updated_by text REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now()
  );
  INSERT INTO finance_settings(key,value) VALUES('expense_approval_threshold_cents','0'::jsonb) ON CONFLICT DO NOTHING;
  CREATE TABLE IF NOT EXISTS expenses(
    id text PRIMARY KEY, location_id text NOT NULL REFERENCES clinic_locations(id), account_id text NOT NULL REFERENCES financial_accounts(id),
    category_id text NOT NULL REFERENCES financial_categories(id), amount_cents integer NOT NULL CHECK(amount_cents BETWEEN 1 AND 999999999),
    spent_on date NOT NULL, beneficiary text NOT NULL DEFAULT '', concept text NOT NULL, entered_by text NOT NULL REFERENCES users(id),
    status text NOT NULL CHECK(status IN ('REGISTERED','APPROVED','VOIDED')), idempotency_key text NOT NULL UNIQUE,
    proof_name text, proof_mime text CHECK(proof_mime IN ('application/pdf','image/png','image/jpeg')), proof_content bytea,
    proof_hash text, recurring_occurrence_id text UNIQUE, created_at timestamptz NOT NULL DEFAULT now(),
    CHECK((proof_name IS NULL AND proof_mime IS NULL AND proof_content IS NULL AND proof_hash IS NULL) OR
      (proof_name IS NOT NULL AND proof_mime IS NOT NULL AND octet_length(proof_content) BETWEEN 1 AND 10485760 AND proof_hash IS NOT NULL))
  );
  CREATE INDEX IF NOT EXISTS expenses_location_day_idx ON expenses(location_id,spent_on DESC);
  CREATE INDEX IF NOT EXISTS expenses_category_day_idx ON expenses(category_id,spent_on DESC);
  CREATE TABLE IF NOT EXISTS expense_events(
    id text PRIMARY KEY, expense_id text NOT NULL REFERENCES expenses(id), actor_id text NOT NULL REFERENCES users(id),
    action text NOT NULL CHECK(action IN ('REGISTERED','APPROVED','VOIDED')), reason text NOT NULL DEFAULT '',
    movement_id text REFERENCES financial_movements(id), created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS expense_events_expense_idx ON expense_events(expense_id,created_at);
  CREATE OR REPLACE TRIGGER expense_events_append_only BEFORE UPDATE OR DELETE ON expense_events FOR EACH ROW EXECUTE FUNCTION reject_clinical_history_change();
  CREATE OR REPLACE TRIGGER expenses_no_delete BEFORE DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION reject_clinical_history_change();
  CREATE OR REPLACE FUNCTION protect_expense_update() RETURNS trigger AS $$
  BEGIN
    IF (NEW.id,NEW.location_id,NEW.account_id,NEW.category_id,NEW.amount_cents,NEW.spent_on,NEW.beneficiary,NEW.concept,NEW.entered_by,NEW.idempotency_key,NEW.proof_name,NEW.proof_mime,NEW.proof_content,NEW.proof_hash,NEW.recurring_occurrence_id,NEW.created_at)
      IS DISTINCT FROM (OLD.id,OLD.location_id,OLD.account_id,OLD.category_id,OLD.amount_cents,OLD.spent_on,OLD.beneficiary,OLD.concept,OLD.entered_by,OLD.idempotency_key,OLD.proof_name,OLD.proof_mime,OLD.proof_content,OLD.proof_hash,OLD.recurring_occurrence_id,OLD.created_at) THEN
      RAISE EXCEPTION 'Expense facts are immutable' USING ERRCODE='23514';
    END IF;
    IF NOT ((OLD.status='REGISTERED' AND NEW.status IN ('APPROVED','VOIDED')) OR (OLD.status='APPROVED' AND NEW.status='VOIDED')) THEN
      RAISE EXCEPTION 'Invalid expense transition' USING ERRCODE='23514';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM expense_events e WHERE e.expense_id=OLD.id AND e.action=NEW.status) THEN
      RAISE EXCEPTION 'Expense transition requires an event' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END; $$ LANGUAGE plpgsql;
  DROP TRIGGER IF EXISTS expenses_guard_update ON expenses;
  CREATE TRIGGER expenses_guard_update BEFORE UPDATE ON expenses FOR EACH ROW EXECUTE FUNCTION protect_expense_update();
  CREATE TABLE IF NOT EXISTS recurring_expense_templates(
    id text PRIMARY KEY, location_id text NOT NULL REFERENCES clinic_locations(id), account_id text NOT NULL REFERENCES financial_accounts(id),
    category_id text NOT NULL REFERENCES financial_categories(id), amount_cents integer NOT NULL CHECK(amount_cents BETWEEN 1 AND 999999999),
    beneficiary text NOT NULL DEFAULT '', concept text NOT NULL, periodicity text NOT NULL CHECK(periodicity IN ('WEEKLY','MONTHLY','YEARLY')),
    day integer NOT NULL CHECK(day BETWEEN 1 AND 31), month integer, valid_from date NOT NULL, valid_until date,
    requires_approval boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT true, created_by text NOT NULL REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), updated_by text REFERENCES users(id),
    CHECK(valid_until IS NULL OR valid_until>=valid_from)
  );
  ALTER TABLE recurring_expense_templates ADD COLUMN IF NOT EXISTS month integer;
  ALTER TABLE recurring_expense_templates ADD COLUMN IF NOT EXISTS idempotency_key text;
  ALTER TABLE recurring_expense_templates ADD COLUMN IF NOT EXISTS idempotency_payload_hash text;
  UPDATE recurring_expense_templates SET month=extract(month FROM (date '2021-01-01' + (day-1))),day=extract(day FROM (date '2021-01-01' + (day-1))) WHERE periodicity='YEARLY' AND month IS NULL;
  ALTER TABLE recurring_expense_templates DROP CONSTRAINT IF EXISTS recurring_expense_templates_day_check;
  ALTER TABLE recurring_expense_templates ADD CONSTRAINT recurring_expense_templates_day_check CHECK((periodicity='WEEKLY' AND day BETWEEN 1 AND 7 AND month IS NULL) OR (periodicity='MONTHLY' AND day BETWEEN 1 AND 31 AND month IS NULL) OR (periodicity='YEARLY' AND day BETWEEN 1 AND 31 AND month BETWEEN 1 AND 12));
  CREATE UNIQUE INDEX IF NOT EXISTS recurring_templates_idempotency_idx ON recurring_expense_templates(idempotency_key) WHERE idempotency_key IS NOT NULL;
  ALTER TABLE recurring_expense_templates ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
  ALTER TABLE recurring_expense_templates ADD COLUMN IF NOT EXISTS updated_by text REFERENCES users(id);
  CREATE INDEX IF NOT EXISTS recurring_templates_active_idx ON recurring_expense_templates(active,valid_from,valid_until);
  CREATE TABLE IF NOT EXISTS recurring_template_events(
    id text PRIMARY KEY, template_id text NOT NULL REFERENCES recurring_expense_templates(id), actor_id text NOT NULL REFERENCES users(id),
    action text NOT NULL CHECK(action IN ('CREATED','UPDATED','DEACTIVATED')), changes jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS recurring_template_events_template_idx ON recurring_template_events(template_id,created_at);
  CREATE OR REPLACE TRIGGER recurring_template_events_append_only BEFORE UPDATE OR DELETE ON recurring_template_events FOR EACH ROW EXECUTE FUNCTION reject_clinical_history_change();
  CREATE TABLE IF NOT EXISTS expense_occurrences(
    id text PRIMARY KEY, template_id text NOT NULL REFERENCES recurring_expense_templates(id), period_key text NOT NULL,
    due_on date NOT NULL, expected_amount_cents integer NOT NULL CHECK(expected_amount_cents BETWEEN 1 AND 999999999),
    status text NOT NULL CHECK(status IN ('DUE','PAID','OMITTED')), actual_amount_cents integer, reason text NOT NULL DEFAULT '',
    expense_id text UNIQUE REFERENCES expenses(id), generated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(template_id,period_key)
  );
  CREATE INDEX IF NOT EXISTS expense_occurrences_due_idx ON expense_occurrences(due_on,status);
  CREATE TABLE IF NOT EXISTS expense_occurrence_events(
    id text PRIMARY KEY, occurrence_id text NOT NULL REFERENCES expense_occurrences(id), actor_id text NOT NULL REFERENCES users(id),
    action text NOT NULL CHECK(action IN ('GENERATED','PAID','OMITTED')), reason text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE OR REPLACE TRIGGER expense_occurrence_events_append_only BEFORE UPDATE OR DELETE ON expense_occurrence_events FOR EACH ROW EXECUTE FUNCTION reject_clinical_history_change();
  CREATE OR REPLACE TRIGGER expense_occurrences_no_delete BEFORE DELETE ON expense_occurrences FOR EACH ROW EXECUTE FUNCTION reject_clinical_history_change();
  CREATE OR REPLACE FUNCTION protect_expense_occurrence_update() RETURNS trigger AS $$
  BEGIN
    IF (NEW.id,NEW.template_id,NEW.period_key,NEW.due_on,NEW.expected_amount_cents,NEW.generated_at)
      IS DISTINCT FROM (OLD.id,OLD.template_id,OLD.period_key,OLD.due_on,OLD.expected_amount_cents,OLD.generated_at) THEN
      RAISE EXCEPTION 'Occurrence facts are immutable' USING ERRCODE='23514';
    END IF;
    IF NOT ((OLD.status='DUE' AND NEW.status='PAID' AND NEW.expense_id IS NOT NULL AND NEW.actual_amount_cents IS NOT NULL) OR
      (OLD.status='DUE' AND NEW.status='OMITTED' AND NEW.reason<>'')) THEN
      RAISE EXCEPTION 'Invalid occurrence transition' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END; $$ LANGUAGE plpgsql;
  DROP TRIGGER IF EXISTS expense_occurrences_guard_update ON expense_occurrences;
  CREATE TRIGGER expense_occurrences_guard_update BEFORE UPDATE ON expense_occurrences FOR EACH ROW EXECUTE FUNCTION protect_expense_occurrence_update();
  CREATE TABLE IF NOT EXISTS cash_registers(
    id text PRIMARY KEY, location_id text NOT NULL REFERENCES clinic_locations(id), account_id text NOT NULL REFERENCES financial_accounts(id),
    business_day date NOT NULL, opening_cents integer NOT NULL CHECK(opening_cents>=0), status text NOT NULL CHECK(status IN ('OPEN','CLOSED')),
    opened_by text NOT NULL REFERENCES users(id), opened_at timestamptz NOT NULL DEFAULT now(), UNIQUE(location_id,account_id,business_day)
  );
  CREATE TABLE IF NOT EXISTS cash_register_events(
    id text PRIMARY KEY, register_id text NOT NULL REFERENCES cash_registers(id), actor_id text NOT NULL REFERENCES users(id),
    action text NOT NULL CHECK(action IN ('OPENED','CLOSED','REOPENED','ADJUSTED')), opening_cents integer, expected_cents integer,
    counted_cents integer, difference_cents integer, reason text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS cash_register_day_idx ON cash_registers(business_day,location_id);
  CREATE OR REPLACE TRIGGER cash_register_events_append_only BEFORE UPDATE OR DELETE ON cash_register_events FOR EACH ROW EXECUTE FUNCTION reject_clinical_history_change();
  CREATE OR REPLACE FUNCTION protect_cash_register_update() RETURNS trigger AS $$
  BEGIN
    IF (NEW.id,NEW.location_id,NEW.account_id,NEW.business_day,NEW.opening_cents,NEW.opened_at)
      IS DISTINCT FROM (OLD.id,OLD.location_id,OLD.account_id,OLD.business_day,OLD.opening_cents,OLD.opened_at) THEN
      RAISE EXCEPTION 'Cash register facts are immutable' USING ERRCODE='23514';
    END IF;
    IF NOT ((OLD.status='OPEN' AND NEW.status='CLOSED' AND NEW.opened_by=OLD.opened_by) OR
      (OLD.status='CLOSED' AND NEW.status='OPEN' AND NEW.opened_by IS DISTINCT FROM OLD.opened_by AND EXISTS(SELECT 1 FROM cash_register_events e WHERE e.register_id=OLD.id AND e.action='REOPENED'))) THEN
      RAISE EXCEPTION 'Invalid cash register transition' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END; $$ LANGUAGE plpgsql;
  DROP TRIGGER IF EXISTS cash_registers_guard_update ON cash_registers;
  CREATE TRIGGER cash_registers_guard_update BEFORE UPDATE ON cash_registers FOR EACH ROW EXECUTE FUNCTION protect_cash_register_update();
`;

export async function seedExpenseFinance(sql: Sql) {
  const marker="f3_sensitive_salary_categories_v1";
  const {rows}=await sql.query(`INSERT INTO finance_migrations(migration_key) VALUES($1) ON CONFLICT DO NOTHING RETURNING migration_key`,[marker]);
  if(rows.length) await sql.query(`UPDATE financial_categories SET sensitive=true WHERE id IN ('egreso-sueldos','egreso-comisiones')`);
}
