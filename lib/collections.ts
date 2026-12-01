import { createHash, randomUUID } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { getDb } from "@/lib/db";
import { HttpError, readJson, verifyOrigin } from "@/lib/http";
import { privateJson } from "@/lib/clinical-files";
import { integerBetween, optionalId, optionalText, requiredId, requiredText } from "@/lib/clinical-validation";
import { requirePermission, requireUser } from "@/lib/auth";
import { getUserLocations } from "@/lib/finance-store";
import { limaDate } from "@/lib/clinic-time";
import { appointmentEligibilityPredicate, planEligibilityPredicate } from "@/lib/appointment-eligibility";
import { readPaymentBody, readPaymentProof, type PrivateFile } from "@/lib/clinical-files";

type Staff = Awaited<ReturnType<typeof requireUser>>;
type Collection = { id:string;patientId:string;patientName:string;enteredBy:string;appointmentId:string|null;planId:string|null;conceptType:string;conceptLabel:string;locationId:string;accountId:string;methodId:string;amountCents:number;reference:string;status:"PENDING"|"CONFIRMED"|"REJECTED"|"REFUNDED";reason:string;createdAt:Date;reviewedAt:Date|null;reviewerName:string|null;proofName:string|null };
const projection = `c.id,c.patient_id AS "patientId",p.name AS "patientName",c.entered_by AS "enteredBy",c.appointment_id AS "appointmentId",c.plan_id AS "planId",c.concept_type AS "conceptType",c.concept_label AS "conceptLabel",c.location_id AS "locationId",c.account_id AS "accountId",c.method_id AS "methodId",c.amount_cents AS "amountCents",c.reference,c.status,c.reason,c.created_at AS "createdAt",ev.created_at AS "reviewedAt",u.name AS "reviewerName",c.proof_name AS "proofName"`;
const eventJoin = `LEFT JOIN LATERAL(SELECT actor_id,created_at FROM collection_payment_events WHERE payment_id=c.id AND status='CONFIRMED' ORDER BY created_at DESC LIMIT 1) ev ON true LEFT JOIN users u ON u.id=ev.actor_id`;
const methodSelect = `id,name,kind,reference_required AS "referenceRequired",proof_required AS "proofRequired",default_account_id AS "defaultAccountId",active,sort_order AS "sortOrder"`;

export async function listCollectionOptions(request:Request) {
  const user=await requireUser(request,["ADMIN","RECEPCION"]);await requirePermission(request,"finance.read");const visible=user.role==="ADMIN"?null:await getUserLocations(user.id), db=await getDb();
  const [methods,accounts,locations]=await Promise.all([
    db.query<Record<string,unknown>>(`SELECT ${methodSelect} FROM payment_methods WHERE active=true ORDER BY sort_order,id`),
    visible===null?db.query<{id:string;locationId:string;name:string;type:string;currency:string}>(`SELECT id,location_id AS "locationId",name,type,currency FROM financial_accounts WHERE active=true ORDER BY sort_order,id`):db.query<{id:string;locationId:string;name:string;type:string;currency:string}>(`SELECT id,location_id AS "locationId",name,type,currency FROM financial_accounts WHERE active=true AND location_id=ANY($1::text[]) ORDER BY sort_order,id`,[visible]),
    visible===null?db.query(`SELECT id,name FROM clinic_locations WHERE active=true ORDER BY sort_order,id`):db.query(`SELECT id,name FROM clinic_locations WHERE active=true AND id=ANY($1::text[]) ORDER BY sort_order,id`,[visible]),
  ]);
  const accountIds=new Set(accounts.rows.map((account:{id:string})=>account.id));
  return privateJson({methods:methods.rows.map(method=>{const accountId=method.defaultAccountId;return {...method,defaultAccountId:typeof accountId==="string"&&accountIds.has(accountId)?accountId:null};}),accounts:accounts.rows,locations:locations.rows});
}

async function audit(tx:Transaction, entityType:string, entityId:string, action:string, actor:string, changes:Record<string,unknown>) {
  await tx.query(`INSERT INTO payment_audit_log(id,entity_type,entity_id,action,actor_id,changes) VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[randomUUID(),entityType,entityId,action,actor,JSON.stringify(changes)]);
}
async function appendMovement(tx:Transaction, sourceType:"COLLECTION_PAYMENT"|"MANUAL_PAYMENT", sourceId:string, eventKey:string, direction:"IN"|"OUT", amount:number, locationId:string|null, accountId:string|null, actor:string, memo:string) {
  const key=`${sourceType.toLowerCase()}:${sourceId}:${eventKey}`;
  const {rows}=await tx.query<{id:string}>(`INSERT INTO financial_movements(id,direction,amount_cents,location_id,account_id,source_type,source_id,event_key,status,actor_id,idempotency_key,memo)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,'CONFIRMED',$9,$10,$11) ON CONFLICT(idempotency_key) DO NOTHING RETURNING id`,[randomUUID(),direction,amount,locationId,accountId,sourceType,sourceId,eventKey,actor,key,memo]);
  const movementId=rows[0]?.id ?? (await tx.query<{id:string}>(`SELECT id FROM financial_movements WHERE idempotency_key=$1`,[key])).rows[0].id;
  await tx.query(`INSERT INTO finance_movement_links(source_type,source_id,event_key,movement_id) VALUES($1,$2,$3,$4) ON CONFLICT(source_type,source_id,event_key) DO NOTHING`,[sourceType,sourceId,eventKey,movementId]);
}
async function requireCashOpen(tx:Transaction,locationId:string,accountId:string){const a=await tx.query<{type:string}>(`SELECT type FROM financial_accounts WHERE id=$1`,[accountId]);if(a.rows[0]?.type!=="efectivo")return;const opened=await tx.query(`SELECT 1 FROM cash_registers WHERE location_id=$1 AND account_id=$2 AND business_day=$3::date AND status='OPEN'`,[locationId,accountId,limaDate()]);if(!opened.rows.length)throw new HttpError(409,"La caja no estÃ¡ abierta para esta sede, cuenta y dÃ­a.");}
async function addEvent(tx:Transaction,id:string,user:Staff,status:string,reason:string) {
  await tx.query(`INSERT INTO collection_payment_events(id,payment_id,actor_id,status,reason) VALUES($1,$2,$3,$4,$5)`,[randomUUID(),id,user.id,status,reason]);
}
async function confirmedFor(tx:Transaction, kind:"APPOINTMENT"|"PLAN", target:string) {
  const column=kind==="APPOINTMENT"?"appointment_id":"plan_id";
  const manual=await tx.query<{sum:string}>(`SELECT COALESCE(sum(amount_cents),0)::text AS sum FROM manual_payments WHERE ${column}=$1 AND status='CONFIRMED'`,[target]);
  const newer=await tx.query<{sum:string}>(`SELECT COALESCE(sum(amount_cents),0)::text AS sum FROM collection_payments WHERE ${column}=$1 AND status='CONFIRMED'`,[target]);
  return Number(manual.rows[0].sum)+Number(newer.rows[0].sum);
}
async function validateTarget(tx:Transaction,patientId:string,conceptType:string,appointmentId:string|null,planId:string|null) {
  if(conceptType==="APPOINTMENT"){
    const r=await tx.query<{label:string;total:number}>(`SELECT service_name || ' Â· ' || to_char(starts_at AT TIME ZONE 'America/Lima','DD/MM/YYYY') AS label,price_cents AS total FROM appointments WHERE id=$1 AND patient_id=$2 AND ${appointmentEligibilityPredicate("appointments.status")} FOR SHARE`,[appointmentId,patientId]);
    if(!r.rows[0])throw new HttpError(400,"Selecciona una cita activa del paciente."); return {label:r.rows[0].label,total:r.rows[0].total};
  }
  if(conceptType==="PLAN"){
    const plan=await tx.query<{label:string}>(`SELECT title AS label FROM treatment_plans WHERE id=$1 AND patient_id=$2 AND ${planEligibilityPredicate("treatment_plans.status")} FOR SHARE`,[planId,patientId]);
    if(!plan.rows[0])throw new HttpError(400,"Selecciona un plan vigente del paciente.");
    const total=await tx.query<{total:number}>(`SELECT COALESCE(sum(price_cents),0)::int AS total FROM treatment_plan_items WHERE plan_id=$1`,[planId]);
    return {label:plan.rows[0].label,total:total.rows[0].total};
  }
  return null;
}

async function register(tx:Transaction,user:Staff,body:Record<string,unknown>,proof:PrivateFile|null,proofHash:string|null,visible:string[]|null) {
  const idempotencyKey=requiredText(body.idempotencyKey,"la clave de idempotencia",120);
  const patientId=requiredId(body.patientId,"el paciente"), locationId=requiredId(body.locationId,"la sede"),accountId=requiredId(body.accountId,"la cuenta"),methodId=requiredId(body.methodId,"el medio de pago");
  const conceptType=body.conceptType; if(!["APPOINTMENT","PLAN","OTHER"].includes(String(conceptType)))throw new HttpError(400,"Revisa el concepto del cobro.");
  const appointmentId=optionalId(body.appointmentId,"la cita"),planId=optionalId(body.planId,"el plan"),amountCents=integerBetween(body.amountCents,"el monto en centavos",1,999999999);
  if(conceptType==="APPOINTMENT"?(!appointmentId||!!planId):conceptType==="PLAN"?(!planId||!!appointmentId):!!(planId||appointmentId))throw new HttpError(400,"La referencia del concepto no coincide con su tipo.");
  if(visible!==null&&!visible.includes(locationId))throw new HttpError(403,"Tu cuenta no tiene acceso a esa sede.");
  const otherLabel=String(conceptType)==="OTHER"?requiredText(body.conceptLabel,"el detalle del concepto",160):null;
  const reference=optionalText(body.reference,"la referencia",120),referenceKey=reference.normalize("NFKC").toLowerCase().replace(/\s+/g,"");
  const replay=await tx.query<Collection&{proofHash:string|null}>(`SELECT ${projection},c.proof_hash AS "proofHash" FROM collection_payments c JOIN patients p ON p.id=c.patient_id ${eventJoin} WHERE c.idempotency_key=$1`,[idempotencyKey]);
  if(replay.rows[0]){
    const {proofHash:storedProofHash,...payment}=replay.rows[0];
    if(payment.patientId!==patientId||payment.locationId!==locationId||payment.accountId!==accountId||payment.methodId!==methodId||payment.amountCents!==amountCents||payment.conceptType!==conceptType||(otherLabel!==null&&payment.conceptLabel!==otherLabel)||payment.appointmentId!==appointmentId||payment.planId!==planId||payment.reference!==reference||storedProofHash!==proofHash)throw new HttpError(409,"La clave ya se usÃ³ con datos distintos.");
    return privateJson({payment});
  }
  const loc=await tx.query(`SELECT 1 FROM clinic_locations WHERE id=$1 AND active=true`,[locationId]); if(!loc.rows.length)throw new HttpError(404,"La sede no existe o estÃ¡ inactiva.");
  const account=await tx.query(`SELECT 1 FROM financial_accounts WHERE id=$1 AND location_id=$2 AND active=true`,[accountId,locationId]);if(!account.rows.length)throw new HttpError(400,"Elige una cuenta activa de la sede seleccionada.");
  const patient=await tx.query(`SELECT 1 FROM patients WHERE id=$1`,[patientId]);if(!patient.rows.length)throw new HttpError(404,"No se encontrÃ³ al paciente.");
  const method=await tx.query<{referenceRequired:boolean;proofRequired:boolean;name:string;kind:string}>(`SELECT name,kind,reference_required AS "referenceRequired",proof_required AS "proofRequired" FROM payment_methods WHERE id=$1 AND active=true`,[methodId]);if(!method.rows[0])throw new HttpError(400,"El medio de pago no estÃ¡ disponible.");
  if((method.rows[0].referenceRequired||method.rows[0].kind==="DIGITAL")&&!reference)throw new HttpError(400,"Este medio de pago requiere referencia."); if(method.rows[0].proofRequired&&!proof)throw new HttpError(400,"Este medio requiere comprobante.");
  if(referenceKey&&["YAPE","PLIN","TRANSFERENCIA"].includes(methodId.toUpperCase())){
    const duplicate=await tx.query(`SELECT 1 FROM manual_payments WHERE method=$1 AND reference_key=$2 UNION ALL SELECT 1 FROM collection_payments WHERE upper(method_id)=$1 AND reference_key=$2 AND status<>'REJECTED' LIMIT 1`,[methodId.toUpperCase(),referenceKey]);if(duplicate.rows.length)throw new HttpError(409,"La referencia ya fue registrada en otro cobro.");
  }
  const target=await validateTarget(tx,patientId,String(conceptType),appointmentId,planId);
  const label=String(conceptType)==="OTHER"?otherLabel!:target!.label;
  const id=randomUUID();
  const inserted=await tx.query<{id:string}>(`INSERT INTO collection_payments(id,patient_id,entered_by,appointment_id,plan_id,concept_type,concept_label,location_id,account_id,method_id,amount_cents,reference,reference_key,idempotency_key,proof_name,proof_mime,proof_content,proof_hash)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,[id,patientId,user.id,appointmentId,planId,conceptType,label,locationId,accountId,methodId,amountCents,reference,referenceKey,idempotencyKey,proof?.name??null,proof?.mime??null,proof?.content??null,proofHash]);
  await addEvent(tx,id,user,"PENDING",""); await audit(tx,"collection_payment",id,"created",user.id,{patientId,conceptType,conceptLabel:label,locationId,accountId,methodId,amountCents});
  return privateJson({payment:(await tx.query<Collection>(`SELECT ${projection} FROM collection_payments c JOIN patients p ON p.id=c.patient_id ${eventJoin} WHERE c.id=$1`,[inserted.rows[0].id])).rows[0]},201);
}

async function review(tx:Transaction,user:Staff,body:Record<string,unknown>,visible:string[]|null) {
  const id=requiredId(body.id,"el cobro"),action=body.action;if(!["approve","reject","refund"].includes(String(action)))throw new HttpError(400,"Revisa la acciÃ³n.");if(action==="refund"&&user.role!=="ADMIN")throw new HttpError(403,"Solo administraciÃ³n puede reembolsar.");
  const reason=action==="approve"?optionalText(body.reason,"el motivo",500):requiredText(body.reason,"el motivo",500),destination=({approve:"CONFIRMED",reject:"REJECTED",refund:"REFUNDED"} as const)[action as "approve"|"reject"|"refund"];
  const {rows}=await tx.query<Collection>(`SELECT ${projection} FROM collection_payments c JOIN patients p ON p.id=c.patient_id ${eventJoin} WHERE c.id=$1 FOR UPDATE OF c`,[id]);const payment=rows[0];if(!payment)throw new HttpError(404,"No se encontrÃ³ el cobro.");if(visible!==null&&!visible.includes(payment.locationId))throw new HttpError(403,"Tu cuenta no tiene acceso a esa sede.");
  if(action==="approve"&&user.role!=="ADMIN"&&payment.enteredBy===user.id)throw new HttpError(403,"Quien registra un cobro no puede aprobarlo.");
  if(action==="approve"&&payment.status==="REFUNDED")throw new HttpError(409,"Un cobro reembolsado no se puede volver a aprobar.");
  const prior=await tx.query<{reason:string}>(`SELECT reason FROM collection_payment_events WHERE payment_id=$1 AND status=$2`,[id,destination]);if(prior.rows[0]){if(prior.rows[0].reason!==reason)throw new HttpError(409,"La operaciÃ³n ya se registrÃ³ con otro motivo.");return privateJson({payment:{...payment,status:destination,reason}});}
  if(payment.status!==(action==="refund"?"CONFIRMED":"PENDING"))throw new HttpError(409,"El estado del cobro no admite esta operaciÃ³n.");
  if(action==="approve"){
    const account=await tx.query(`SELECT 1 FROM financial_accounts a JOIN clinic_locations l ON l.id=a.location_id WHERE a.id=$1 AND a.location_id=$2 AND a.active=true AND l.active=true`,[payment.accountId,payment.locationId]);
    if(!account.rows.length)throw new HttpError(409,"La cuenta o sede del cobro estÃ¡ inactiva.");
  }
  if(action==="approve"||action==="refund")await requireCashOpen(tx,payment.locationId,payment.accountId);
  if(action==="approve"&&payment.conceptType!=="OTHER"){
    const column=payment.conceptType==="APPOINTMENT"?"appointments":"treatment_plans",targetId=payment.appointmentId??payment.planId!;await tx.query(`SELECT id FROM ${column} WHERE id=$1 FOR UPDATE`,[targetId]);
    const total=payment.conceptType==="APPOINTMENT"?(await tx.query<{total:number}>(`SELECT price_cents AS total FROM appointments WHERE id=$1`,[targetId])).rows[0]?.total:Number((await tx.query<{total:string}>(`SELECT COALESCE(sum(price_cents),0)::text AS total FROM treatment_plan_items WHERE plan_id=$1`,[targetId])).rows[0].total);
    if(await confirmedFor(tx,payment.conceptType as "APPOINTMENT"|"PLAN",targetId)+payment.amountCents>total)throw new HttpError(409,"El importe supera el saldo pendiente del cargo.");
  }
  await addEvent(tx,id,user,destination,reason);
  if(action==="approve")await appendMovement(tx,"COLLECTION_PAYMENT",id,"confirm","IN",payment.amountCents,payment.locationId,payment.accountId,user.id,`Cobro: ${payment.conceptLabel}`);
  if(action==="refund")await appendMovement(tx,"COLLECTION_PAYMENT",id,"refund","OUT",payment.amountCents,payment.locationId,payment.accountId,user.id,`Reembolso: ${reason}`);
  await tx.query(`UPDATE collection_payments SET status=$2,reason=$3,updated_at=now() WHERE id=$1`,[id,destination,reason]);
  await audit(tx,"collection_payment",id,destination.toLowerCase(),user.id,{reason,amountCents:payment.amountCents});
  const updated=(await tx.query<Collection>(`SELECT ${projection} FROM collection_payments c JOIN patients p ON p.id=c.patient_id ${eventJoin} WHERE c.id=$1`,[id])).rows[0];
  return privateJson({payment:updated});
}

export async function listCollections(request:Request) {
  const user=await requireUser(request,["ADMIN","RECEPCION"]);await requirePermission(request,"finance.read");const visible=user.role==="ADMIN"?null:await getUserLocations(user.id),patientId=optionalId(new URL(request.url).searchParams.get("patientId"),"el paciente"),db=await getDb();
  const rows=visible===null?await db.query<Collection>(`SELECT ${projection} FROM collection_payments c JOIN patients p ON p.id=c.patient_id ${eventJoin} WHERE($1::text IS NULL OR c.patient_id=$1) ORDER BY c.created_at DESC,c.id LIMIT 300`,[patientId]):await db.query<Collection>(`SELECT ${projection} FROM collection_payments c JOIN patients p ON p.id=c.patient_id ${eventJoin} WHERE c.location_id=ANY($1::text[]) AND($2::text IS NULL OR c.patient_id=$2) ORDER BY c.created_at DESC,c.id LIMIT 300`,[visible,patientId]);
  return privateJson({payments:rows.rows});
}
export async function writeCollection(request:Request) {
  await requireUser(request,["ADMIN","RECEPCION"]);
  const actionHeader=request.headers.get("x-payment-action");
  verifyOrigin(request);
  if(actionHeader==="register")await requirePermission(request,"payments.collect");else if(["approve","reject","refund"].includes(actionHeader??""))await requirePermission(request,"payments.review");else throw new HttpError(400,"Indica la acciÃ³n del cobro antes de enviar los datos.");
  const body=await readPaymentBody(request),action=body.action;
  if(actionHeader&&actionHeader!==action)throw new HttpError(400,"La acciÃ³n no coincide con la solicitud.");
  if(action==="register"){
    const user=await requirePermission(request,"payments.collect"),proof=readPaymentProof(body),proofHash=proof?createHash("sha256").update(proof.content).digest("hex"):null,visible=user.role==="ADMIN"?null:await getUserLocations(user.id),db=await getDb();
    return db.transaction(tx=>register(tx,user,body,proof,proofHash,visible));
  }
  if(!["approve","reject","refund"].includes(String(action)))throw new HttpError(400,"Revisa la acciÃ³n del cobro.");
  const reviewer=await requirePermission(request,"payments.review"),visible=reviewer.role==="ADMIN"?null:await getUserLocations(reviewer.id),db=await getDb();return db.transaction(tx=>review(tx,reviewer,body,visible));
}

export async function configurePaymentMethod(request:Request,methodId?:string) {
  const user=await requireUser(request,["ADMIN","RECEPCION"]);await requirePermission(request,"finance.manage");const body=await readJson(request),db=await getDb();
  const allowed=["id","name","kind","referenceRequired","proofRequired","defaultAccountId","active","sortOrder"];
  if(Object.keys(body).some(k=>!allowed.includes(k)))throw new HttpError(400,"Hay campos no admitidos.");
  if(methodId){
    if(Object.keys(body).length===0)throw new HttpError(400,"No hay cambios para guardar.");
    const set:Record<string,unknown>={};for(const [key,col] of [["name","name"],["kind","kind"],["referenceRequired","reference_required"],["proofRequired","proof_required"],["defaultAccountId","default_account_id"],["active","active"],["sortOrder","sort_order"]])if(body[key]!==undefined)set[col]=body[key];
    if(set.name!==undefined)set.name=requiredText(set.name,"el nombre",80);if(set.kind!==undefined&&!(["CASH","DIGITAL","CARD","OTHER"].includes(String(set.kind))))throw new HttpError(400,"Revisa el tipo de medio.");
    for(const k of ["reference_required","proof_required","active"])if(set[k]!==undefined&&typeof set[k]!=="boolean")throw new HttpError(400,"Revisa los campos booleanos.");if(set.sort_order!==undefined)set.sort_order=integerBetween(set.sort_order,"el orden",0,100000);if(set.default_account_id!==undefined)set.default_account_id=optionalId(set.default_account_id,"la cuenta");
    const keys=Object.keys(set),result=await db.transaction(async tx=>{if(set.default_account_id){const a=await tx.query(`SELECT 1 FROM financial_accounts WHERE id=$1 AND active=true`,[set.default_account_id]);if(!a.rows.length)throw new HttpError(400,"La cuenta predeterminada no estÃ¡ disponible.");}const r=await tx.query(`UPDATE payment_methods SET ${keys.map((k,i)=>`${k}=$${i+2}`).join(",")},updated_at=now(),updated_by=$1 WHERE id=$${keys.length+2} RETURNING ${methodSelect}`,[user.id,...keys.map(k=>set[k]),methodId]);if(!r.rows[0])throw new HttpError(404,"El medio de pago no existe.");await audit(tx,"payment_method",methodId,"updated",user.id,set);return r.rows[0];});return privateJson({method:result});
  }
  const id=requiredId(body.id,"el id"),name=requiredText(body.name,"el nombre",80),kind=body.kind;if(!["CASH","DIGITAL","CARD","OTHER"].includes(String(kind)))throw new HttpError(400,"Revisa el tipo de medio.");for(const key of ["referenceRequired","proofRequired","active"])if(body[key]!==undefined&&typeof body[key]!=="boolean")throw new HttpError(400,"Revisa los campos booleanos.");const referenceRequired=body.referenceRequired===true,proofRequired=body.proofRequired===true,defaultAccountId=optionalId(body.defaultAccountId,"la cuenta"),active=body.active===undefined?true:body.active,sortOrder=body.sortOrder===undefined?0:integerBetween(body.sortOrder,"el orden",0,100000);if(typeof active!=="boolean"||Object.keys(body).some(k=>!allowed.includes(k)))throw new HttpError(400,"Revisa los campos enviados.");
  const row=await db.transaction(async tx=>{if(defaultAccountId){const a=await tx.query(`SELECT 1 FROM financial_accounts WHERE id=$1 AND active=true`,[defaultAccountId]);if(!a.rows.length)throw new HttpError(400,"La cuenta predeterminada no estÃ¡ disponible.");}const r=await tx.query(`INSERT INTO payment_methods(id,name,kind,reference_required,proof_required,default_account_id,active,sort_order,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${methodSelect}`,[id,name,kind,referenceRequired,proofRequired,defaultAccountId,active,sortOrder,user.id]);await audit(tx,"payment_method",id,"created",user.id,{name,kind,referenceRequired,proofRequired,defaultAccountId,active,sortOrder});return r.rows[0];});return privateJson({method:row},201);
}

export async function reconcileLegacyPayments(request:Request) {
  const user=await requireUser(request,["ADMIN","RECEPCION"]);await requirePermission(request,"finance.manage");if(user.role!=="ADMIN")throw new HttpError(403,"Solo administraciÃ³n puede conciliar cobros histÃ³ricos.");
  const db=await getDb();
  const rows=await db.query(`SELECT m.id,m.patient_id AS "patientId",p.name AS "patientName",m.amount_cents AS "amountCents",m.method,m.reference,m.status,m.created_at AS "createdAt",a.location_id AS "locationId",a.account_id AS "accountId",a.assigned_at AS "assignedAt"
    FROM manual_payments m JOIN patients p ON p.id=m.patient_id LEFT JOIN LATERAL(SELECT id,location_id,account_id,assigned_at FROM legacy_payment_assignments WHERE payment_id=m.id ORDER BY assigned_at DESC,id DESC LIMIT 1)a ON true
    WHERE a.id IS NULL OR $1::boolean ORDER BY m.created_at DESC,m.id LIMIT 500`,[new URL(request.url).searchParams.get("assigned")==="true"]);
  return privateJson({payments:rows.rows});
}
export async function assignLegacyPayment(request:Request) {
  const user=await requireUser(request,["ADMIN","RECEPCION"]);await requirePermission(request,"finance.manage");if(user.role!=="ADMIN")throw new HttpError(403,"Solo administraciÃ³n puede conciliar cobros histÃ³ricos.");const body=await readJson(request),paymentId=requiredId(body.paymentId,"el cobro"),locationId=requiredId(body.locationId,"la sede"),accountId=requiredId(body.accountId,"la cuenta"),idempotencyKey=requiredText(body.idempotencyKey,"la clave de idempotencia",120),db=await getDb();
  return db.transaction(async tx=>{
    const payment=await tx.query<{status:string}>(`SELECT status FROM manual_payments WHERE id=$1 FOR UPDATE`,[paymentId]);if(!payment.rows[0])throw new HttpError(404,"No se encontrÃ³ el cobro histÃ³rico.");
    const prior=await tx.query<{id:string;paymentId:string;locationId:string;accountId:string}>(`SELECT id,payment_id AS "paymentId",location_id AS "locationId",account_id AS "accountId" FROM legacy_payment_assignments WHERE idempotency_key=$1`,[idempotencyKey]);
    if(prior.rows[0]){const existing=prior.rows[0];if(existing.paymentId!==paymentId||existing.locationId!==locationId||existing.accountId!==accountId)throw new HttpError(409,"La clave de conciliaciÃ³n ya se usÃ³ con otros datos.");return privateJson({assignmentId:existing.id});}
    const alreadyAssigned=await tx.query(`SELECT 1 FROM legacy_payment_assignments WHERE payment_id=$1 LIMIT 1`,[paymentId]);if(alreadyAssigned.rows.length)throw new HttpError(409,"El cobro histÃ³rico ya fue conciliado.");
    const account=await tx.query(`SELECT 1 FROM financial_accounts WHERE id=$1 AND location_id=$2 AND active=true`,[accountId,locationId]);if(!account.rows.length)throw new HttpError(400,"La cuenta activa no pertenece a la sede seleccionada.");
    const id=randomUUID();await tx.query(`INSERT INTO legacy_payment_assignments(id,payment_id,location_id,account_id,actor_id,idempotency_key) VALUES($1,$2,$3,$4,$5,$6)`,[id,paymentId,locationId,accountId,user.id,idempotencyKey]);
    await audit(tx,"legacy_reconciliation",paymentId,"assigned",user.id,{locationId,accountId});
    return privateJson({assignmentId:id},201);
  });
}
