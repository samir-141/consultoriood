import { randomUUID } from "node:crypto";
import type { Sql } from "./db";

// F2a adds a parallel collection ledger. Legacy manual_payments constraints and history stay intact.
export const collectionSchema = `
  CREATE TABLE IF NOT EXISTS payment_methods (
    id text PRIMARY KEY, name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 80),
    kind text NOT NULL CHECK(kind IN ('CASH','DIGITAL','CARD','OTHER')),
    reference_required boolean NOT NULL DEFAULT false, proof_required boolean NOT NULL DEFAULT false,
    default_account_id text REFERENCES financial_accounts(id), active boolean NOT NULL DEFAULT true,
    sort_order integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(), updated_by text REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS collection_payments (
    id text PRIMARY KEY, patient_id text NOT NULL REFERENCES patients(id), entered_by text NOT NULL REFERENCES users(id),
    appointment_id text REFERENCES appointments(id), plan_id text REFERENCES treatment_plans(id),
    concept_type text NOT NULL CHECK(concept_type IN ('APPOINTMENT','PLAN','OTHER')),
    concept_label text NOT NULL CHECK(length(btrim(concept_label)) BETWEEN 1 AND 160),
    location_id text NOT NULL REFERENCES clinic_locations(id), account_id text NOT NULL REFERENCES financial_accounts(id),
    method_id text NOT NULL REFERENCES payment_methods(id), amount_cents integer NOT NULL CHECK(amount_cents BETWEEN 1 AND 999999999),
    reference text NOT NULL DEFAULT '', reference_key text NOT NULL DEFAULT '', idempotency_key text NOT NULL UNIQUE,
    status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CONFIRMED','REJECTED','REFUNDED')),
    reason text NOT NULL DEFAULT '', proof_name text, proof_mime text CHECK(proof_mime IN ('application/pdf','image/png','image/jpeg')),
    proof_content bytea CHECK(octet_length(proof_content) BETWEEN 1 AND 10485760), proof_hash text,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK((concept_type='APPOINTMENT' AND appointment_id IS NOT NULL AND plan_id IS NULL) OR
      (concept_type='PLAN' AND plan_id IS NOT NULL AND appointment_id IS NULL) OR
      (concept_type='OTHER' AND appointment_id IS NULL AND plan_id IS NULL)),
    CHECK((proof_name IS NULL AND proof_mime IS NULL AND proof_hash IS NULL AND proof_content IS NULL) OR
      (proof_name IS NOT NULL AND proof_mime IS NOT NULL AND proof_hash IS NOT NULL AND proof_content IS NOT NULL)),
    UNIQUE(method_id, reference_key, idempotency_key)
  );
  DROP INDEX IF EXISTS collection_payments_method_reference_idx;
  CREATE UNIQUE INDEX collection_payments_method_reference_idx
    ON collection_payments(method_id,reference_key) WHERE reference_key <> '' AND status <> 'REJECTED';
  CREATE INDEX IF NOT EXISTS collection_payments_patient_idx ON collection_payments(patient_id,created_at DESC);
  CREATE INDEX IF NOT EXISTS collection_payments_appointment_idx ON collection_payments(appointment_id) WHERE appointment_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS collection_payments_plan_idx ON collection_payments(plan_id) WHERE plan_id IS NOT NULL;
  CREATE TABLE IF NOT EXISTS collection_payment_events (
    id text PRIMARY KEY, payment_id text NOT NULL REFERENCES collection_payments(id), actor_id text NOT NULL REFERENCES users(id),
    status text NOT NULL CHECK(status IN ('PENDING','CONFIRMED','REJECTED','REFUNDED')), reason text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(payment_id,status)
  );
  CREATE OR REPLACE TRIGGER collection_payment_events_append_only BEFORE UPDATE OR DELETE ON collection_payment_events
    FOR EACH ROW EXECUTE FUNCTION reject_clinical_history_change();
  CREATE TABLE IF NOT EXISTS financial_movements (
    id text PRIMARY KEY, direction text NOT NULL CHECK(direction IN ('IN','OUT')),
    amount_cents integer NOT NULL CHECK(amount_cents BETWEEN 1 AND 999999999), currency text NOT NULL DEFAULT 'PEN',
    location_id text REFERENCES clinic_locations(id), account_id text REFERENCES financial_accounts(id),
    source_type text NOT NULL CHECK(source_type IN ('MANUAL_PAYMENT','COLLECTION_PAYMENT')),
    source_id text NOT NULL, event_key text NOT NULL, status text NOT NULL CHECK(status='CONFIRMED'),
    actor_id text NOT NULL REFERENCES users(id), occurred_at timestamptz NOT NULL DEFAULT now(),
    idempotency_key text NOT NULL UNIQUE, memo text NOT NULL DEFAULT '',
    UNIQUE(source_type,source_id,event_key)
  );
  CREATE TABLE IF NOT EXISTS finance_movement_links (
    source_type text NOT NULL CHECK(source_type IN ('MANUAL_PAYMENT','COLLECTION_PAYMENT')), source_id text NOT NULL,
    event_key text NOT NULL, movement_id text NOT NULL UNIQUE REFERENCES financial_movements(id),
    linked_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(source_type,source_id,event_key)
  );
  CREATE OR REPLACE FUNCTION protect_collection_payment_update() RETURNS trigger AS $$
  BEGIN
    IF (NEW.id,NEW.patient_id,NEW.entered_by,NEW.appointment_id,NEW.plan_id,NEW.concept_type,NEW.concept_label,NEW.location_id,NEW.account_id,NEW.method_id,NEW.amount_cents,NEW.reference,NEW.reference_key,NEW.idempotency_key,NEW.proof_name,NEW.proof_mime,NEW.proof_content,NEW.proof_hash,NEW.created_at)
      IS DISTINCT FROM
       (OLD.id,OLD.patient_id,OLD.entered_by,OLD.appointment_id,OLD.plan_id,OLD.concept_type,OLD.concept_label,OLD.location_id,OLD.account_id,OLD.method_id,OLD.amount_cents,OLD.reference,OLD.reference_key,OLD.idempotency_key,OLD.proof_name,OLD.proof_mime,OLD.proof_content,OLD.proof_hash,OLD.created_at) THEN
      RAISE EXCEPTION 'Collection payment facts are immutable' USING ERRCODE='23514';
    END IF;
    IF NOT ((OLD.status='PENDING' AND NEW.status IN ('CONFIRMED','REJECTED')) OR (OLD.status='CONFIRMED' AND NEW.status='REFUNDED')) THEN
      RAISE EXCEPTION 'Invalid collection payment status transition' USING ERRCODE='23514';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM collection_payment_events e WHERE e.payment_id=OLD.id AND e.status=NEW.status) THEN
      RAISE EXCEPTION 'Collection payment status requires its audit event' USING ERRCODE='23514';
    END IF;
    IF NEW.status='CONFIRMED' AND NOT EXISTS(SELECT 1 FROM finance_movement_links l JOIN financial_movements m ON m.id=l.movement_id WHERE l.source_type='COLLECTION_PAYMENT' AND l.source_id=OLD.id AND l.event_key='confirm' AND m.direction='IN') THEN
      RAISE EXCEPTION 'Confirmed collection requires its inbound movement' USING ERRCODE='23514';
    END IF;
    IF NEW.status='REFUNDED' AND NOT EXISTS(SELECT 1 FROM finance_movement_links l JOIN financial_movements m ON m.id=l.movement_id WHERE l.source_type='COLLECTION_PAYMENT' AND l.source_id=OLD.id AND l.event_key='refund' AND m.direction='OUT') THEN
      RAISE EXCEPTION 'Refunded collection requires its outbound movement' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql;
  DROP TRIGGER IF EXISTS collection_payments_guard_update ON collection_payments;
  CREATE TRIGGER collection_payments_guard_update BEFORE UPDATE ON collection_payments
    FOR EACH ROW EXECUTE FUNCTION protect_collection_payment_update();
  CREATE OR REPLACE FUNCTION protect_collection_payment_insert() RETURNS trigger AS $$
  BEGIN
    IF NEW.status <> 'PENDING' THEN
      RAISE EXCEPTION 'Collection payment must be inserted pending' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql;
  DROP TRIGGER IF EXISTS collection_payments_guard_insert ON collection_payments;
  CREATE TRIGGER collection_payments_guard_insert BEFORE INSERT ON collection_payments
    FOR EACH ROW EXECUTE FUNCTION protect_collection_payment_insert();
  CREATE OR REPLACE TRIGGER collection_payments_no_delete BEFORE DELETE ON collection_payments
    FOR EACH ROW EXECUTE FUNCTION reject_clinical_history_change();
  CREATE OR REPLACE TRIGGER finance_movement_links_append_only BEFORE UPDATE OR DELETE ON finance_movement_links
    FOR EACH ROW EXECUTE FUNCTION reject_clinical_history_change();
  CREATE TABLE IF NOT EXISTS legacy_payment_assignments (
    id text PRIMARY KEY, payment_id text NOT NULL REFERENCES manual_payments(id),
    location_id text NOT NULL REFERENCES clinic_locations(id), account_id text NOT NULL REFERENCES financial_accounts(id),
    actor_id text NOT NULL REFERENCES users(id), assigned_at timestamptz NOT NULL DEFAULT now(),
    idempotency_key text NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS payment_audit_log (
    id text PRIMARY KEY, entity_type text NOT NULL CHECK(entity_type IN ('payment_method','collection_payment')),
    entity_id text NOT NULL, action text NOT NULL, actor_id text NOT NULL REFERENCES users(id),
    changed_at timestamptz NOT NULL DEFAULT now(), changes jsonb NOT NULL DEFAULT '{}'::jsonb
  );
  ALTER TABLE payment_audit_log DROP CONSTRAINT IF EXISTS payment_audit_log_entity_type_check;
  ALTER TABLE payment_audit_log ADD CONSTRAINT payment_audit_log_entity_type_check
    CHECK(entity_type IN ('payment_method','collection_payment','legacy_reconciliation'));
  CREATE OR REPLACE TRIGGER financial_movements_append_only BEFORE UPDATE OR DELETE ON financial_movements
    FOR EACH ROW EXECUTE FUNCTION reject_clinical_history_change();
  CREATE OR REPLACE TRIGGER legacy_payment_assignments_append_only BEFORE UPDATE OR DELETE ON legacy_payment_assignments
    FOR EACH ROW EXECUTE FUNCTION reject_clinical_history_change();
  CREATE INDEX IF NOT EXISTS payment_audit_entity_idx ON payment_audit_log(entity_type,entity_id,changed_at DESC);
  CREATE OR REPLACE TRIGGER payment_audit_log_append_only BEFORE UPDATE OR DELETE ON payment_audit_log
    FOR EACH ROW EXECUTE FUNCTION reject_clinical_history_change();
`;

export async function seedCollectionFinance(sql: Sql) {
  const methods = [
    ["efectivo", "Efectivo", "CASH", false, false, 10],
    ["yape", "Yape", "DIGITAL", true, false, 20],
    ["plin", "Plin", "DIGITAL", true, false, 30],
    ["transferencia", "Transferencia", "DIGITAL", true, true, 40],
    ["tarjeta-pos", "Tarjeta / POS", "CARD", false, true, 50],
  ] as const;
  for (const [id,name,kind,referenceRequired,proofRequired,sortOrder] of methods) {
    await sql.query(`INSERT INTO payment_methods(id,name,kind,reference_required,proof_required,sort_order)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO NOTHING`,[id,name,kind,referenceRequired,proofRequired,sortOrder]);
  }
}

export async function seedLegacyConfirmedMovements(sql:Sql) {
  const {rows}=await sql.query<{id:string;amountCents:number;enteredBy:string;status:string;confirmedBy:string;confirmedAt:Date}>(`SELECT m.id,m.amount_cents AS "amountCents",m.entered_by AS "enteredBy",m.status,e.actor_id AS "confirmedBy",e.created_at AS "confirmedAt" FROM manual_payments m JOIN LATERAL(SELECT actor_id,created_at FROM manual_payment_events WHERE payment_id=m.id AND status='CONFIRMED' ORDER BY created_at LIMIT 1)e ON true WHERE m.status IN ('CONFIRMED','REFUNDED') ORDER BY m.id`);
  for(const payment of rows){
    const inboundKey=`manual_payment:${payment.id}:confirm`;
    const inbound=await sql.query<{id:string}>(`INSERT INTO financial_movements(id,direction,amount_cents,location_id,account_id,source_type,source_id,event_key,status,actor_id,idempotency_key,memo,occurred_at)
      VALUES($1,'IN',$2,NULL,NULL,'MANUAL_PAYMENT',$3,'confirm','CONFIRMED',$4,$5,'Cobro histórico sin sede/cuenta asignada',$6) ON CONFLICT(idempotency_key) DO NOTHING RETURNING id`,[randomUUID(),payment.amountCents,payment.id,payment.confirmedBy,inboundKey,payment.confirmedAt]);
    const inboundId=inbound.rows[0]?.id??(await sql.query<{id:string}>(`SELECT id FROM financial_movements WHERE idempotency_key=$1`,[inboundKey])).rows[0].id;
    await sql.query(`INSERT INTO finance_movement_links(source_type,source_id,event_key,movement_id) VALUES('MANUAL_PAYMENT',$1,'confirm',$2) ON CONFLICT DO NOTHING`,[payment.id,inboundId]);
    if(payment.status==="REFUNDED"){
      const event=await sql.query<{actorId:string;reason:string}>(`SELECT actor_id AS "actorId",reason FROM manual_payment_events WHERE payment_id=$1 AND status='REFUNDED'`,[payment.id]);
      const actor=event.rows[0]?.actorId??payment.enteredBy,refundKey=`manual_payment:${payment.id}:refund`;
      const outbound=await sql.query<{id:string}>(`INSERT INTO financial_movements(id,direction,amount_cents,location_id,account_id,source_type,source_id,event_key,status,actor_id,idempotency_key,memo)
        VALUES($1,'OUT',$2,NULL,NULL,'MANUAL_PAYMENT',$3,'refund','CONFIRMED',$4,$5,$6) ON CONFLICT(idempotency_key) DO NOTHING RETURNING id`,[randomUUID(),payment.amountCents,payment.id,actor,refundKey,`Reembolso histórico: ${event.rows[0]?.reason??""}`]);
      const outboundId=outbound.rows[0]?.id??(await sql.query<{id:string}>(`SELECT id FROM financial_movements WHERE idempotency_key=$1`,[refundKey])).rows[0].id;
      await sql.query(`INSERT INTO finance_movement_links(source_type,source_id,event_key,movement_id) VALUES('MANUAL_PAYMENT',$1,'refund',$2) ON CONFLICT DO NOTHING`,[payment.id,outboundId]);
    }
  }
}
