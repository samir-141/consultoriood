import { randomUUID } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { requirePermission, requireUser } from "@/lib/auth";
import { getUserLocations } from "@/lib/finance-store";
import { getDb } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { privateDownload, privateJson, readPaymentBody, type PrivateFile } from "@/lib/clinical-files";
import { oneOf, optionalId, optionalText, requiredId, requiredText } from "@/lib/clinical-validation";

type Staff = Awaited<ReturnType<typeof requireUser>>;
type PaymentStatus = "PENDING" | "CONFIRMED" | "REJECTED" | "REFUNDED";
type Payment = {
  id: string; patientId: string; patientName: string; enteredBy?:string; appointmentId: string | null; planId: string | null;
  amountCents: number; method: string; reference: string; status: PaymentStatus;
  proofName: string | null; createdAt: Date; reason: string; conceptType?:string; conceptLabel?:string; locationId?:string|null; accountId?:string|null;
  reviewedAt?:Date|null; reviewerName?:string|null;
};
type Amounts = { totalCents: string; paidCents: string };
type BalanceRow = Amounts & {
  id: string; kind: "APPOINTMENT" | "PLAN"; label: string; patientId: string; patientName: string;
};

const reviewActions = ["register", "approve", "reject", "refund"] as const;
const paymentProjection = `
  m.id, m.patient_id AS "patientId", p.name AS "patientName",m.entered_by AS "enteredBy", m.appointment_id AS "appointmentId",
  m.plan_id AS "planId", m.amount_cents AS "amountCents", m.method, m.reference, m.status,
  m.proof_name AS "proofName", m.created_at AS "createdAt", m.reason
`;

export async function readPayments(request: Request) {
  const user=await requireUser(request,["ADMIN","RECEPCION"]);await requirePermission(request,"finance.read");const visible=user.role==="ADMIN"?null:await getUserLocations(user.id);
  const patientId = optionalId(new URL(request.url).searchParams.get("patientId"), "el paciente");
  const appointmentId=optionalId(new URL(request.url).searchParams.get("appointmentId"),"la cita");
  const planId=optionalId(new URL(request.url).searchParams.get("planId"),"el plan");
  const db = await getDb();
  return db.transaction(async (tx) => {
    const oldPayments = visible===null?await tx.query<Payment>(`
      SELECT ${paymentProjection},a.location_id AS "locationId",a.account_id AS "accountId",ev.created_at AS "reviewedAt",u.name AS "reviewerName",
        CASE WHEN m.appointment_id IS NOT NULL THEN 'APPOINTMENT' WHEN m.plan_id IS NOT NULL THEN 'PLAN' ELSE 'OTHER' END AS "conceptType",
        '' AS "conceptLabel"
      FROM manual_payments m JOIN patients p ON p.id = m.patient_id
      LEFT JOIN LATERAL(SELECT location_id,account_id FROM legacy_payment_assignments WHERE payment_id=m.id ORDER BY assigned_at DESC,id DESC LIMIT 1)a ON true
      LEFT JOIN LATERAL(SELECT actor_id,created_at FROM manual_payment_events WHERE payment_id=m.id AND status='CONFIRMED' ORDER BY created_at DESC LIMIT 1)ev ON true LEFT JOIN users u ON u.id=ev.actor_id
      WHERE ($1::text IS NULL OR m.patient_id = $1) ORDER BY m.created_at DESC, m.id LIMIT 300
    `,[patientId]):await tx.query<Payment>(`
      SELECT ${paymentProjection},a.location_id AS "locationId",a.account_id AS "accountId",ev.created_at AS "reviewedAt",u.name AS "reviewerName",
        CASE WHEN m.appointment_id IS NOT NULL THEN 'APPOINTMENT' WHEN m.plan_id IS NOT NULL THEN 'PLAN' ELSE 'OTHER' END AS "conceptType",
        '' AS "conceptLabel"
      FROM manual_payments m JOIN patients p ON p.id = m.patient_id
      LEFT JOIN LATERAL(SELECT location_id,account_id FROM legacy_payment_assignments WHERE payment_id=m.id ORDER BY assigned_at DESC,id DESC LIMIT 1)a ON true
      LEFT JOIN LATERAL(SELECT actor_id,created_at FROM manual_payment_events WHERE payment_id=m.id AND status='CONFIRMED' ORDER BY created_at DESC LIMIT 1)ev ON true LEFT JOIN users u ON u.id=ev.actor_id
      WHERE ($1::text IS NULL OR m.patient_id = $1) AND a.location_id=ANY($2::text[]) ORDER BY m.created_at DESC,m.id LIMIT 300
    `,[patientId,visible]);
    const newPayments=visible===null?await tx.query<Payment>(`SELECT c.id,c.patient_id AS "patientId",p.name AS "patientName",c.appointment_id AS "appointmentId",c.plan_id AS "planId",c.amount_cents AS "amountCents",c.method_id AS method,c.reference,c.status,c.proof_name AS "proofName",c.created_at AS "createdAt",c.reason,c.concept_type AS "conceptType",c.concept_label AS "conceptLabel",c.location_id AS "locationId",c.account_id AS "accountId",ev.created_at AS "reviewedAt",u.name AS "reviewerName" FROM collection_payments c JOIN patients p ON p.id=c.patient_id LEFT JOIN LATERAL(SELECT actor_id,created_at FROM collection_payment_events WHERE payment_id=c.id AND status='CONFIRMED' ORDER BY created_at DESC LIMIT 1)ev ON true LEFT JOIN users u ON u.id=ev.actor_id WHERE($1::text IS NULL OR c.patient_id=$1) ORDER BY c.created_at DESC,c.id LIMIT 300`,[patientId]):await tx.query<Payment>(`SELECT c.id,c.patient_id AS "patientId",p.name AS "patientName",c.appointment_id AS "appointmentId",c.plan_id AS "planId",c.amount_cents AS "amountCents",c.method_id AS method,c.reference,c.status,c.proof_name AS "proofName",c.created_at AS "createdAt",c.reason,c.concept_type AS "conceptType",c.concept_label AS "conceptLabel",c.location_id AS "locationId",c.account_id AS "accountId",ev.created_at AS "reviewedAt",u.name AS "reviewerName" FROM collection_payments c JOIN patients p ON p.id=c.patient_id LEFT JOIN LATERAL(SELECT actor_id,created_at FROM collection_payment_events WHERE payment_id=c.id AND status='CONFIRMED' ORDER BY created_at DESC LIMIT 1)ev ON true LEFT JOIN users u ON u.id=ev.actor_id WHERE($1::text IS NULL OR c.patient_id=$1) AND c.location_id=ANY($2::text[]) ORDER BY c.created_at DESC,c.id LIMIT 300`,[patientId,visible]);
    const payments=[...oldPayments.rows,...newPayments.rows].sort((a,b)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()).slice(0,300);
    const { rows: amounts } = await tx.query<BalanceRow>(`
      WITH charged_items AS (
        SELECT id, patient_id, 'APPOINTMENT' AS kind,
          service_name || ' · ' || to_char(starts_at AT TIME ZONE 'America/Lima', 'DD/MM/YYYY') AS label,
          price_cents::bigint AS total_cents, starts_at AS sort_date
        FROM appointments a
        WHERE status NOT IN ('PENDING','EXPIRED','CANCELLED','RESCHEDULED')
          OR EXISTS (SELECT 1 FROM manual_payments m WHERE m.appointment_id = a.id)
          OR EXISTS (SELECT 1 FROM collection_payments c WHERE c.appointment_id = a.id)
        UNION ALL
        SELECT q.id, q.patient_id, 'PLAN', q.title, COALESCE(sum(i.price_cents), 0), q.created_at
        FROM treatment_plans q LEFT JOIN treatment_plan_items i ON i.plan_id = q.id
        WHERE q.status NOT IN ('DRAFT', 'CANCELLED')
          OR EXISTS (SELECT 1 FROM manual_payments m WHERE m.plan_id = q.id)
          OR EXISTS (SELECT 1 FROM collection_payments c WHERE c.plan_id = q.id)
        GROUP BY q.id
      ), posted_payments AS (
        SELECT COALESCE(appointment_id, plan_id) AS target,
          CASE WHEN appointment_id IS NOT NULL THEN 'APPOINTMENT' ELSE 'PLAN' END AS kind,
          sum(amount_cents) AS paid_cents
        FROM manual_payments WHERE status = 'CONFIRMED' AND (appointment_id IS NOT NULL OR plan_id IS NOT NULL)
        GROUP BY target, kind
        UNION ALL
        SELECT COALESCE(appointment_id, plan_id) AS target,
          CASE WHEN appointment_id IS NOT NULL THEN 'APPOINTMENT' ELSE 'PLAN' END AS kind,
          sum(amount_cents) AS paid_cents
        FROM collection_payments WHERE status = 'CONFIRMED' AND (appointment_id IS NOT NULL OR plan_id IS NOT NULL)
        GROUP BY target, kind
      ), posted_totals AS (
        SELECT target,kind,sum(paid_cents) AS paid_cents FROM posted_payments GROUP BY target,kind
      )
      SELECT c.id, c.kind, c.label, c.patient_id AS "patientId", p.name AS "patientName",
        c.total_cents::text AS "totalCents", COALESCE(pay.paid_cents, 0)::text AS "paidCents"
      FROM charged_items c JOIN patients p ON p.id = c.patient_id
      LEFT JOIN posted_totals pay ON pay.target = c.id AND pay.kind = c.kind
      WHERE ($1::text IS NULL OR c.patient_id = $1) AND ($2::text IS NULL OR (c.kind='APPOINTMENT' AND c.id=$2))
        AND ($3::text IS NULL OR (c.kind='PLAN' AND c.id=$3))
        ORDER BY c.sort_date DESC, c.id LIMIT 300
    `, [patientId,appointmentId,planId]);
    const balances = amounts.map((row) => {
      const totalCents = Number(row.totalCents);
      const paidCents = Number(row.paidCents);
      return { ...row, totalCents, paidCents, balanceCents: totalCents - paidCents };
    });
    return privateJson({ payments, balances });
  });
}

async function addPaymentEvent(
  tx: Transaction,
  id: string,
  user: Staff,
  status: PaymentStatus,
  reason: string,
) {
  await tx.query(`
    INSERT INTO manual_payment_events (id,payment_id,actor_id,status,reason)
    VALUES ($1,$2,$3,$4,$5)
  `, [randomUUID(), id, user.id, status, reason]);
}

async function checkPaymentLimit(tx: Transaction, payment: Payment) {
  if (!payment.appointmentId && !payment.planId) return;
  if (payment.appointmentId) {
    await tx.query("SELECT id FROM appointments WHERE id = $1 FOR UPDATE", [payment.appointmentId]);
  } else {
    await tx.query("SELECT id FROM treatment_plans WHERE id = $1 FOR UPDATE", [payment.planId]);
  }
  const { rows } = payment.appointmentId
    ? await tx.query<Amounts>(`
        SELECT a.price_cents::text AS "totalCents",
          ((SELECT COALESCE(sum(amount_cents),0) FROM manual_payments WHERE appointment_id=a.id AND status='CONFIRMED') +
           (SELECT COALESCE(sum(amount_cents),0) FROM collection_payments WHERE appointment_id=a.id AND status='CONFIRMED'))::text AS "paidCents"
        FROM appointments a WHERE a.id = $1
      `, [payment.appointmentId])
    : await tx.query<Amounts>(`
        SELECT (SELECT COALESCE(sum(price_cents),0)::text FROM treatment_plan_items WHERE plan_id = p.id) AS "totalCents",
          ((SELECT COALESCE(sum(amount_cents),0) FROM manual_payments WHERE plan_id=p.id AND status='CONFIRMED') +
           (SELECT COALESCE(sum(amount_cents),0) FROM collection_payments WHERE plan_id=p.id AND status='CONFIRMED'))::text AS "paidCents"
        FROM treatment_plans p WHERE p.id = $1
      `, [payment.planId]);
  const charge = rows[0];
  if (!charge || Number(charge.paidCents) + payment.amountCents > Number(charge.totalCents)) {
    throw new HttpError(409, "El importe supera el saldo pendiente del cargo.");
  }
}

async function reviewPayment(
  tx: Transaction,
  user: Staff,
  action: Exclude<(typeof reviewActions)[number], "register">,
  body: Record<string, unknown>,
  visible: string[] | null,
) {
  if (action === "refund" && user.role !== "ADMIN") {
    throw new HttpError(403, "Solo administración puede registrar una devolución.");
  }
  const id = requiredId(body.id, "el pago");
  const reason = action === "approve" ? optionalText(body.reason, "el motivo", 500) : requiredText(body.reason, "el motivo", 500);
  const destination = { approve: "CONFIRMED", reject: "REJECTED", refund: "REFUNDED" }[action] as PaymentStatus;
  const { rows } = await tx.query<Payment>(`
    SELECT ${paymentProjection},a.location_id AS "locationId",a.account_id AS "accountId" FROM manual_payments m JOIN patients p ON p.id = m.patient_id
    LEFT JOIN LATERAL(SELECT location_id,account_id FROM legacy_payment_assignments WHERE payment_id=m.id ORDER BY assigned_at DESC,id DESC LIMIT 1)a ON true
    WHERE m.id = $1 FOR UPDATE OF m
  `, [id]);
  const payment = rows[0];
  if (!payment) throw new HttpError(404, "No se encontró el pago.");

  if(visible!==null&&(payment.locationId==null||!visible.includes(payment.locationId)))throw new HttpError(403,"Tu cuenta no tiene acceso a esa sede.");
  if(action==="approve"&&user.role!=="ADMIN"&&payment.enteredBy===user.id)throw new HttpError(403,"Quien registra un cobro no puede aprobarlo.");
  const { rows: existing } = await tx.query<{ reason: string }>(`
    SELECT reason FROM manual_payment_events WHERE payment_id = $1 AND status = $2
  `, [id, destination]);
  if (existing[0]) {
    if (existing[0].reason !== reason) throw new HttpError(409, "El movimiento ya se registró con otro motivo.");
    return privateJson({ payment: { ...payment, status: destination, reason } });
  }
  if (payment.status !== (action === "refund" ? "CONFIRMED" : "PENDING")) {
    throw new HttpError(409, "El estado del pago no admite esta operación.");
  }
  if(action==="refund"){
    const inbound=await tx.query(`SELECT 1 FROM financial_movements WHERE source_type='MANUAL_PAYMENT' AND source_id=$1 AND event_key='confirm' AND direction='IN'`,[id]);
    if(!inbound.rows.length)throw new HttpError(409,"No existe el asiento de entrada que corresponde a este reembolso.");
  }
  if (action === "approve") await checkPaymentLimit(tx, payment);
  await tx.query("UPDATE manual_payments SET status = $2, reason = $3 WHERE id = $1", [id, destination, reason]);
  await addPaymentEvent(tx, id, user, destination, reason);
  if (action === "approve" || action === "refund") {
    const eventKey = action === "approve" ? "confirm" : "refund";
    const direction = action === "approve" ? "IN" : "OUT";
    const idempotencyKey = `manual_payment:${id}:${eventKey}`;
    const movement = await tx.query<{id:string}>(`INSERT INTO financial_movements(id,direction,amount_cents,location_id,account_id,source_type,source_id,event_key,status,actor_id,idempotency_key,memo)
      VALUES($1,$2,$3,NULL,NULL,'MANUAL_PAYMENT',$4,$5,'CONFIRMED',$6,$7,$8) ON CONFLICT(idempotency_key) DO NOTHING RETURNING id`,
      [randomUUID(),direction,payment.amountCents,id,eventKey,user.id,idempotencyKey,action === "approve" ? "Cobro histórico sin sede/cuenta asignada" : `Reembolso: ${reason}`]);
    const movementId=movement.rows[0]?.id ?? (await tx.query<{id:string}>(`SELECT id FROM financial_movements WHERE idempotency_key=$1`,[idempotencyKey])).rows[0].id;
    await tx.query(`INSERT INTO finance_movement_links(source_type,source_id,event_key,movement_id) VALUES('MANUAL_PAYMENT',$1,$2,$3) ON CONFLICT DO NOTHING`,[id,eventKey,movementId]);
  }
  return privateJson({ payment: { ...payment, status: destination, reason } });
}

export async function writePayment(request: Request) {
  await requireUser(request,["ADMIN","RECEPCION"]);
  const body = await readPaymentBody(request);
  const action = oneOf(body.action, reviewActions, "la operación del pago");
  if(action === "register") throw new HttpError(409, "El registro nuevo usa /api/panel/cobros con concepto, sede y cuenta destino.");
  const user = await requirePermission(request, "payments.review"), visible = user.role === "ADMIN" ? null : await getUserLocations(user.id);
  const db = await getDb();
  return db.transaction((tx) => reviewPayment(tx, user, action, body, visible));
}

export async function downloadPaymentProof(request: Request, value: string) {
  const user=await requireUser(request,["ADMIN","RECEPCION"]);await requirePermission(request,"finance.read");const visible=user.role==="ADMIN"?null:await getUserLocations(user.id);
  const id = requiredId(value, "el pago");
  const db = await getDb();
  const { rows } = await db.query<PrivateFile & {locationId:string|null}>(`
    SELECT m.proof_name AS name, m.proof_mime AS mime, m.proof_content AS content,a.location_id AS "locationId"
    FROM manual_payments m LEFT JOIN LATERAL(SELECT location_id FROM legacy_payment_assignments WHERE payment_id=m.id ORDER BY assigned_at DESC,id DESC LIMIT 1)a ON true
    WHERE m.id = $1 AND m.proof_content IS NOT NULL
  `, [id]);
  if(rows[0]){if(visible!==null&&(rows[0].locationId===null||!visible.includes(rows[0].locationId)))throw new HttpError(403,"Tu cuenta no tiene acceso a esa sede.");return privateDownload(rows[0]);}
  const newer=await db.query<PrivateFile & {locationId:string}>(`SELECT proof_name AS name,proof_mime AS mime,proof_content AS content,location_id AS "locationId" FROM collection_payments WHERE id=$1 AND proof_content IS NOT NULL`,[id]);
  if(!newer.rows[0])throw new HttpError(404,"El pago no tiene comprobante.");if(visible!==null&&!visible.includes(newer.rows[0].locationId))throw new HttpError(403,"Tu cuenta no tiene acceso a esa sede.");return privateDownload(newer.rows[0]);
}
