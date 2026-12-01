import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const origin="http://127.0.0.1:3324";
async function setup(t){
  const dir=await mkdtemp(path.join(tmpdir(),"dental-f2-"));process.env.DENTAL_DATA_DIR=dir;process.env.NODE_ENV="test";process.env.DENTAL_DEMO_MODE="true";
  const {getDb}=await import("../../lib/db.ts"),db=await getDb();t.after(async()=>{await db.close();delete globalThis.dentalDatabase101;await rm(dir,{recursive:true,force:true});});return db;
}
async function cookie(email){const {login}=await import("../../lib/auth.ts"),r=await login(new Request(origin+"/api/sesion"),email,"DemoDental!101");return r.headers.get("set-cookie").split(";")[0];}
function req(method,url,auth,body){return new Request(origin+url,{method,headers:{cookie:auth,origin, ...(body===undefined?{}:{"content-type":"application/json","x-payment-action":body.action})},...(body===undefined?{}:{body:JSON.stringify(body)})});}
function observedPost(url,auth,requestOrigin=origin,action="register"){const body=new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode("{}"));controller.close();}}),request=new Request(origin+url,{method:"POST",headers:{...(auth?{cookie:auth}:{}),origin:requestOrigin,"content-type":"application/json","x-payment-action":action},body,duplex:"half"});return {request,consumed:()=>request.bodyUsed};}
async function account(db,id="cash-main",location="huamanga"){await db.query(`INSERT INTO financial_accounts(id,location_id,name,type) VALUES($1,$2,'Caja de prueba','efectivo')`,[id,location]);const day=(await import("../../lib/clinic-time.ts")).limaDate();await db.query(`INSERT INTO cash_registers(id,location_id,account_id,business_day,opening_cents,status,opened_by) VALUES($1,$2,$3,$4::date,0,'OPEN','demo-admin')`,[`cash-register-${id}`,location,id,day]);}
function payload(extra={}){return {action:"register",idempotencyKey:"req-1",patientId:"paciente-demo-1",conceptType:"APPOINTMENT",appointmentId:"cita-demo-1",locationId:"huamanga",accountId:"cash-main",methodId:"efectivo",amountCents:1000,...extra};}

test("F2a migration is additive/idempotent; cash, idempotency, status movements, refund, reference rules and scope",async t=>{
  const db=await setup(t),admin=await cookie("admin@clinicagd.pe"),reception=await cookie("recepcion@clinicagd.pe"),{collectionSchema,seedCollectionFinance}=await import("../../lib/collection-schema.ts");
  await db.query(`INSERT INTO manual_payments(id,patient_id,entered_by,amount_cents,method,reference,reference_key) VALUES('pre-f2','paciente-demo-1','demo-admin',100,'PLIN','histórico','historico')`);
  await db.query(`INSERT INTO manual_payments(id,patient_id,entered_by,amount_cents,method,reference,reference_key) VALUES('pre-f2-off','paciente-demo-1','demo-admin',100,'PLIN','histórico-off','historico-off')`);
  await db.query(`INSERT INTO financial_accounts(id,location_id,name,type,active) VALUES('cash-inactive','huamanga','Caja inactiva','efectivo',false)`);
  await db.transaction(tx=>tx.exec(collectionSchema));await db.transaction(tx=>tx.exec(collectionSchema));await seedCollectionFinance(db);await seedCollectionFinance(db);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM manual_payments WHERE id='pre-f2'`)).rows[0].n,1);
  const deadColumns=await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='manual_payments' AND column_name=ANY($1::text[])`,[['location_id','account_id','method_id','concept_type','concept_label']]);assert.deepEqual(deadColumns.rows,[]);
  const methods=await db.query(`SELECT count(*)::int AS n FROM payment_methods`);assert.equal(methods.rows[0].n,5);
  const referenceIndex=await db.query(`SELECT pg_get_indexdef(indexrelid) AS definition FROM pg_index WHERE indexrelid='collection_payments_method_reference_idx'::regclass`);assert.match(referenceIndex.rows[0].definition,/status <> 'REJECTED'/);
  const checks=await db.query(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid='manual_payments'::regclass AND contype='c'`);assert.ok(checks.rows.some(r=>r.def.includes("YAPE")));
  await account(db);const {setUserLocations}=await import("../../lib/finance-store.ts");await setUserLocations("demo-frontdesk",["huamanga"],"demo-admin");const {POST}=await import("../../app/api/panel/cobros/route.ts");
  const created=await POST(req("POST","/api/panel/cobros",reception,payload()));assert.equal(created.status,201);const payment=(await created.json()).payment;assert.match(payment.conceptLabel,/Evaluación dental · \d{2}\/\d{2}\/\d{4}/);
  const legacyPost=(await import("../../app/api/panel/pagos/route.ts")).POST;assert.equal((await legacyPost(req("POST","/api/panel/pagos",reception,{action:"register"}))).status,409);
  await db.query(`UPDATE financial_accounts SET active=false WHERE id='cash-main'`);await db.query(`UPDATE payment_methods SET active=false WHERE id='efectivo'`);
  const retry=await POST(req("POST","/api/panel/cobros",reception,payload()));assert.equal(retry.status,200);assert.equal((await db.query(`SELECT count(*)::int AS n FROM collection_payments`)).rows[0].n,1);
  await assert.rejects(()=>db.query(`UPDATE collection_payments SET amount_cents=amount_cents+1 WHERE id=$1`,[payment.id]));
  await assert.rejects(()=>db.query(`UPDATE collection_payments SET status='CONFIRMED' WHERE id=$1`,[payment.id]));
  await assert.rejects(()=>db.query(`DELETE FROM collection_payments WHERE id=$1`,[payment.id]));
  await db.query(`UPDATE financial_accounts SET active=true WHERE id='cash-main'`);await db.query(`UPDATE payment_methods SET active=true WHERE id='efectivo'`);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM financial_movements`)).rows[0].n,0);
  const {GET}=await import("../../app/api/panel/pagos/route.ts");let listed=await GET(req("GET","/api/panel/pagos",reception));let balance=(await listed.json()).balances.find(x=>x.id==="cita-demo-1");assert.equal(balance.paidCents,0);
  const rejected=await POST(req("POST","/api/panel/cobros",admin,{action:"reject",id:payment.id,reason:"No coincide"}));assert.equal(rejected.status,200);assert.equal((await db.query(`SELECT count(*)::int AS n FROM financial_movements`)).rows[0].n,0);
  const second=await POST(req("POST","/api/panel/cobros",reception,payload({idempotencyKey:"req-2",amountCents:2000})));assert.equal(second.status,201);const secondId=(await second.json()).payment.id;
  await db.query(`UPDATE financial_accounts SET active=false WHERE id='cash-main'`);assert.equal((await POST(req("POST","/api/panel/cobros",admin,{action:"approve",id:secondId,reason:"Verificado"}))).status,409);await db.query(`UPDATE financial_accounts SET active=true WHERE id='cash-main'`);
  const approved=await POST(req("POST","/api/panel/cobros",admin,{action:"approve",id:secondId,reason:"Verificado"}));assert.equal(approved.status,200);const approvedPayment=(await approved.json()).payment;assert.ok(approvedPayment.reviewedAt);assert.equal(approvedPayment.reviewerName,"Administración Clínica");
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM financial_movements WHERE direction='IN'`)).rows[0].n,1);
  const linkId=(await db.query(`SELECT movement_id FROM finance_movement_links WHERE source_id=$1 AND event_key='confirm'`,[secondId])).rows[0].movement_id;
  await assert.rejects(()=>db.query(`UPDATE finance_movement_links SET event_key='changed' WHERE movement_id=$1`,[linkId]));
  await assert.rejects(()=>db.query(`DELETE FROM finance_movement_links WHERE movement_id=$1`,[linkId]));
  assert.equal((await POST(req("POST","/api/panel/cobros",admin,{action:"approve",id:secondId,reason:"Verificado"}))).status,200);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM financial_movements`)).rows[0].n,1);
  const refund=await POST(req("POST","/api/panel/cobros",admin,{action:"refund",id:secondId,reason:"Devolución al paciente"}));assert.equal(refund.status,200);
  assert.equal((await POST(req("POST","/api/panel/cobros",admin,{action:"approve",id:secondId,reason:"Verificado"}))).status,409);
  const movements=await db.query(`SELECT direction,amount_cents FROM financial_movements ORDER BY occurred_at`);assert.deepEqual(movements.rows.map(x=>[x.direction,x.amount_cents]),[["IN",2000],["OUT",2000]]);
  assert.equal((await POST(req("POST","/api/panel/cobros",reception,payload({idempotencyKey:"req-3",methodId:"yape"})))).status,400);
  await db.query(`UPDATE payment_methods SET reference_required=false WHERE id='yape'`);
  assert.equal((await POST(req("POST","/api/panel/cobros",reception,payload({idempotencyKey:"digital-no-ref",methodId:"yape",reference:""})))).status,400);
  const digital=await POST(req("POST","/api/panel/cobros",reception,payload({idempotencyKey:"digital-ref-1",methodId:"yape",reference:"reuse-ref"})));assert.equal(digital.status,201);const digitalId=(await digital.json()).payment.id;
  const duplicateReference=await POST(req("POST","/api/panel/cobros",reception,payload({idempotencyKey:"digital-ref-duplicate",methodId:"yape",reference:"reuse-ref"})));assert.equal(duplicateReference.status,409);assert.match((await duplicateReference.json()).error,/referencia ya fue registrada/);
  assert.equal((await POST(req("POST","/api/panel/cobros",admin,{action:"reject",id:digitalId,reason:"No coincide"}))).status,200);
  assert.equal((await POST(req("POST","/api/panel/cobros",reception,payload({idempotencyKey:"digital-ref-2",methodId:"yape",reference:"reuse-ref"})))).status,201);
  await db.query(`INSERT INTO clinic_locations(id,name,is_default,sort_order) VALUES('sede-b','Sede B',false,20)`);await account(db,"cash-b","sede-b");
  assert.equal((await POST(req("POST","/api/panel/cobros",reception,payload({idempotencyKey:"req-4",locationId:"sede-b",accountId:"cash-b"})))).status,403);
  const {GET:reconcileList,POST:reconcile}=await import("../../app/api/panel/cobros/conciliacion/route.ts");
  assert.equal((await reconcileList(req("GET","/api/panel/cobros/conciliacion",admin))).status,200);
  const assigned=await reconcile(req("POST","/api/panel/cobros/conciliacion",admin,{paymentId:"pre-f2",locationId:"huamanga",accountId:"cash-main",idempotencyKey:"reconcile-pre-f2"}));assert.equal(assigned.status,201);
  assert.equal((await reconcile(req("POST","/api/panel/cobros/conciliacion",admin,{paymentId:"pre-f2",locationId:"huamanga",accountId:"cash-main",idempotencyKey:"reconcile-pre-f2"}))).status,200);
  assert.equal((await reconcile(req("POST","/api/panel/cobros/conciliacion",admin,{paymentId:"pre-f2",locationId:"sede-b",accountId:"cash-b",idempotencyKey:"reconcile-pre-f2"}))).status,409);
  assert.equal((await reconcile(req("POST","/api/panel/cobros/conciliacion",admin,{paymentId:"pre-f2",locationId:"huamanga",accountId:"cash-main",idempotencyKey:"reconcile-pre-f2-again"}))).status,409);
  assert.equal((await reconcile(req("POST","/api/panel/cobros/conciliacion",admin,{paymentId:"pre-f2-off",locationId:"huamanga",accountId:"cash-inactive",idempotencyKey:"reconcile-inactive"}))).status,400);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM legacy_payment_assignments WHERE payment_id='pre-f2'`)).rows[0].n,1);
});

test("F2a balances combine historical manual and new confirmed collections without counting pending/rejected",async t=>{
  const db=await setup(t),reception=await cookie("recepcion@clinicagd.pe"),admin=await cookie("admin@clinicagd.pe");await account(db);await (await import("../../lib/finance-store.ts")).setUserLocations("demo-frontdesk",["huamanga"],"demo-admin");
  await db.query(`INSERT INTO manual_payments(id,patient_id,appointment_id,entered_by,amount_cents,method,reference,reference_key,status) VALUES('old-pay','paciente-demo-1','cita-demo-1','demo-admin',1200,'YAPE','old-voucher','old-voucher','CONFIRMED')`);
  const {POST}=await import("../../app/api/panel/cobros/route.ts");const p=await POST(req("POST","/api/panel/cobros",reception,payload({idempotencyKey:"sum-test",amountCents:1800})));const id=(await p.json()).payment.id;
  assert.equal((await POST(req("POST","/api/panel/cobros",admin,{action:"approve",id,reason:"OK"}))).status,200);
  const listed=await (await import("../../app/api/panel/pagos/route.ts")).GET(req("GET","/api/panel/pagos",reception));const balance=(await listed.json()).balances.find(x=>x.id==="cita-demo-1");assert.equal(balance.paidCents,3000);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM financial_movements WHERE source_type='MANUAL_PAYMENT' AND source_id='old-pay'`)).rows[0].n,0);
});

test("F2a plan collections register, approve, reject overpayment, and refund",async t=>{
  const db=await setup(t),admin=await cookie("admin@clinicagd.pe");await account(db);
  await db.query(`INSERT INTO treatment_plans(id,patient_id,author_id,title,status) VALUES('plan-f2','paciente-demo-1','demo-dentist','Plan F2','IN_PROGRESS')`);
  await db.query(`INSERT INTO treatment_plan_items(id,plan_id,position,procedure,price_cents,status) VALUES('item-f2-a','plan-f2',1,'Primera parte',3000,'PENDING'),('item-f2-b','plan-f2',2,'Segunda parte',2000,'PENDING')`);
  const {POST}=await import("../../app/api/panel/cobros/route.ts"),planPayload={action:"register",patientId:"paciente-demo-1",conceptType:"PLAN",planId:"plan-f2",locationId:"huamanga",accountId:"cash-main",methodId:"efectivo",amountCents:3000,idempotencyKey:"plan-part-1"};
  const created=await POST(req("POST","/api/panel/cobros",admin,planPayload));assert.equal(created.status,201);const id=(await created.json()).payment.id;
  assert.equal((await POST(req("POST","/api/panel/cobros",admin,{action:"approve",id,reason:"Conforme"}))).status,200);
  const extra=await POST(req("POST","/api/panel/cobros",admin,{...planPayload,idempotencyKey:"plan-part-2",amountCents:3000}));assert.equal(extra.status,201);
  assert.equal((await POST(req("POST","/api/panel/cobros",admin,{action:"approve",id:(await extra.json()).payment.id,reason:"Sobrepago"}))).status,409);
  assert.equal((await POST(req("POST","/api/panel/cobros",admin,{action:"refund",id,reason:"Devolución"}))).status,200);
  const movements=await db.query(`SELECT direction,amount_cents FROM financial_movements WHERE source_id=$1 ORDER BY direction`,[id]);assert.deepEqual(movements.rows.map(r=>[r.direction,r.amount_cents]),[["IN",3000],["OUT",3000]]);
});

test("payment reads require front desk role, filter balances by assigned locations, and keep unassigned legacy admin-only",async t=>{
  const db=await setup(t),admin=await cookie("admin@clinicagd.pe"),reception=await cookie("recepcion@clinicagd.pe"),dentist=await cookie("odontologia@clinicagd.pe");await account(db);
  const {setUserLocations}=await import("../../lib/finance-store.ts");await setUserLocations("demo-frontdesk",["huamanga"],"demo-admin");
  await db.query(`INSERT INTO manual_payments(id,patient_id,entered_by,amount_cents,method,reference,reference_key,proof_name,proof_mime,proof_content,proof_hash) VALUES('unassigned-proof','paciente-demo-1','demo-admin',100,'YAPE','legacy','legacy','proof.pdf','application/pdf',decode('255044462d','hex'),'hash')`);
  const {GET}=await import("../../app/api/panel/pagos/route.ts"),{GET:proof}=await import("../../app/api/panel/pagos/[id]/comprobante/route.ts");
  assert.equal((await GET(req("GET","/api/panel/pagos",dentist))).status,403);
  assert.equal((await proof(req("GET","/api/panel/pagos/unassigned-proof/comprobante",dentist),{params:Promise.resolve({id:"unassigned-proof"})})).status,403);
  const frontdesk=await GET(req("GET","/api/panel/pagos",reception)),frontBody=await frontdesk.json();assert.equal(frontBody.payments.some(p=>p.id==="unassigned-proof"),false);assert.equal(frontBody.balances.some(b=>b.id==="cita-demo-1"),true);
  const adminBody=await (await GET(req("GET","/api/panel/pagos",admin))).json();assert.equal(adminBody.payments.some(p=>p.id==="unassigned-proof"),true);assert.equal(adminBody.balances.some(b=>b.id==="cita-demo-1"),true);
});

test("legacy confirmed payments get one unassigned inbound movement after two idempotent startups and refunds compensate it",async t=>{
  const db=await setup(t),admin=await cookie("admin@clinicagd.pe");
  await db.query(`INSERT INTO manual_payments(id,patient_id,entered_by,amount_cents,method,reference,reference_key,status) VALUES('legacy-confirmed','paciente-demo-1','demo-admin',2500,'YAPE','legacy-confirmed-ref','legacy-confirmed-ref','CONFIRMED')`);
  await db.query(`INSERT INTO manual_payment_events(id,payment_id,actor_id,status,reason,created_at) VALUES('legacy-confirm-event','legacy-confirmed','demo-frontdesk','CONFIRMED','validado',now()-interval '8 days')`);
  const {seedLegacyConfirmedMovements}=await import("../../lib/collection-schema.ts");
  await seedLegacyConfirmedMovements(db);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM financial_movements WHERE source_type='MANUAL_PAYMENT' AND source_id='legacy-confirmed' AND event_key='confirm'`)).rows[0].n,1);
  await seedLegacyConfirmedMovements(db);assert.equal((await db.query(`SELECT count(*)::int AS n FROM financial_movements WHERE source_type='MANUAL_PAYMENT' AND source_id='legacy-confirmed'`)).rows[0].n,1);
  const row=(await db.query(`SELECT direction,location_id,account_id,idempotency_key,actor_id,occurred_at FROM financial_movements WHERE source_id='legacy-confirmed'`)).rows[0];assert.deepEqual([row.direction,row.location_id,row.account_id,row.idempotency_key,row.actor_id],["IN",null,null,"manual_payment:legacy-confirmed:confirm","demo-frontdesk"]);assert.ok(Math.abs(new Date(row.occurred_at).getTime()-(Date.now()-8*24*60*60*1000))<2000);
  const {POST}=await import("../../app/api/panel/pagos/route.ts");assert.equal((await POST(req("POST","/api/panel/pagos",admin,{action:"refund",id:"legacy-confirmed",reason:"Reembolso"}))).status,200);
  const movements=await db.query(`SELECT direction,amount_cents FROM financial_movements WHERE source_id='legacy-confirmed' ORDER BY direction`);assert.deepEqual(movements.rows.map(r=>[r.direction,r.amount_cents]),[["IN",2500],["OUT",2500]]);
});

test("cobro and legacy payment handlers authenticate and check Origin before consuming POST bodies",async t=>{
  await setup(t);const admin=await cookie("admin@clinicagd.pe"),reception=await cookie("recepcion@clinicagd.pe"),collections=await import("../../app/api/panel/cobros/route.ts"),legacy=await import("../../app/api/panel/pagos/route.ts");
  for(const [url,handler] of [["/api/panel/cobros",collections.POST],["/api/panel/pagos",legacy.POST]]){
    const unauth=observedPost(url,null),unauthResponse=await handler(unauth.request);assert.equal(unauthResponse.status,401);assert.equal(unauth.consumed(),false);
    const crossSite=observedPost(url,admin,"https://attacker.test"),originResponse=await handler(crossSite.request);assert.equal(originResponse.status,403);assert.equal(crossSite.consumed(),false);
  }
  const unauthorizedReview=observedPost("/api/panel/cobros",reception,origin,"approve"),permissionResponse=await collections.POST(unauthorizedReview.request);assert.equal(permissionResponse.status,403);assert.equal(unauthorizedReview.consumed(),false);
});

test("RECEPCION collects by default but cannot review; explicit review grant still forbids self approval",async t=>{
  const db=await setup(t),admin=await cookie("admin@clinicagd.pe"),reception=await cookie("recepcion@clinicagd.pe");await account(db);await (await import("../../lib/finance-store.ts")).setUserLocations("demo-frontdesk",["huamanga"],"demo-admin");
  const perms=await db.query(`SELECT permission,enabled FROM role_permissions WHERE role='RECEPCION' AND permission IN ('payments.collect','payments.review') ORDER BY permission`);assert.deepEqual(perms.rows.map(r=>[r.permission,r.enabled]),[["payments.collect",true],["payments.review",false]]);
  const {POST}=await import("../../app/api/panel/cobros/route.ts"),created=await POST(req("POST","/api/panel/cobros",reception,payload({idempotencyKey:"maker-checker"})));assert.equal(created.status,201);const id=(await created.json()).payment.id;
  assert.equal((await POST(req("POST","/api/panel/cobros",reception,{action:"approve",id,reason:"Mismo registrador"}))).status,403);
  await (await import("../../lib/finance-store.ts")).setRolePermissions("RECEPCION",["finance.read","payments.collect","payments.review"],"demo-admin");
  assert.equal((await POST(req("POST","/api/panel/cobros",reception,{action:"approve",id,reason:"Mismo registrador"}))).status,403);
  assert.equal((await POST(req("POST","/api/panel/cobros",admin,{action:"approve",id,reason:"Revisión admin"}))).status,200);
});

test("F2 Cobros routes deny ODONTOLOGO regardless of finance permissions",async t=>{
  await setup(t);const dentist=await cookie("odontologia@clinicagd.pe");
  const collections=await import("../../app/api/panel/cobros/route.ts"),options=await import("../../app/api/panel/cobros/opciones/route.ts"),methods=await import("../../app/api/panel/cobros/metodos/route.ts"),methodId=await import("../../app/api/panel/cobros/metodos/[id]/route.ts"),reconcile=await import("../../app/api/panel/cobros/conciliacion/route.ts"),payments=await import("../../app/api/panel/pagos/route.ts"),proof=await import("../../app/api/panel/pagos/[id]/comprobante/route.ts");
  const calls=[
    ()=>collections.GET(req("GET","/api/panel/cobros",dentist)),
    ()=>collections.POST(req("POST","/api/panel/cobros",dentist,{action:"register"})),
    ()=>options.GET(req("GET","/api/panel/cobros/opciones",dentist)),
    ()=>methods.GET(req("GET","/api/panel/cobros/metodos",dentist)),
    ()=>methods.POST(req("POST","/api/panel/cobros/metodos",dentist,{})),
    ()=>methodId.PATCH(req("PATCH","/api/panel/cobros/metodos/efectivo",dentist,{}),{params:Promise.resolve({id:"efectivo"})}),
    ()=>reconcile.GET(req("GET","/api/panel/cobros/conciliacion",dentist)),
    ()=>reconcile.POST(req("POST","/api/panel/cobros/conciliacion",dentist,{})),
    ()=>payments.GET(req("GET","/api/panel/pagos",dentist)),
    ()=>payments.POST(req("POST","/api/panel/pagos",dentist,{action:"approve"})),
    ()=>proof.GET(req("GET","/api/panel/pagos/private/comprobante",dentist),{params:Promise.resolve({id:"private"})}),
  ];
  for(const invoke of calls)assert.equal((await invoke()).status,403);
});

test("limited receptionist sees first unpaid appointments and plans but cannot review legacy unassigned payments",async t=>{
  const db=await setup(t),admin=await cookie("admin@clinicagd.pe"),reception=await cookie("recepcion@clinicagd.pe");
  await db.query(`INSERT INTO treatment_plans(id,patient_id,author_id,title,status) VALUES('plan-demo-reception','paciente-demo-1','demo-dentist','Plan recepcion','IN_PROGRESS')`);
  await db.query(`INSERT INTO treatment_plan_items(id,plan_id,position,procedure,price_cents,status) VALUES('plan-demo-reception-item','plan-demo-reception',1,'Consulta',2500,'PENDING')`);
  await db.query(`INSERT INTO clinic_locations(id,name,is_default,sort_order) VALUES('sede-b','Sede B',false,20)`);
  await (await import("../../lib/finance-store.ts")).setUserLocations("demo-frontdesk",["sede-b"],"demo-admin");
  const list=(await import("../../app/api/panel/pagos/route.ts")).GET;
  const balances=(await (await list(req("GET","/api/panel/pagos",reception))).json()).balances;
  assert.ok(balances.some(item=>item.id==="cita-demo-1"&&item.balanceCents>0));
  assert.ok(balances.some(item=>item.id==="plan-demo-reception"&&item.balanceCents>0));
  await db.query(`INSERT INTO manual_payments(id,patient_id,entered_by,amount_cents,method,reference,reference_key,status) VALUES('scope-legacy','paciente-demo-1','demo-admin',100,'YAPE','scope','scope','CONFIRMED')`);
  await db.query(`INSERT INTO manual_payment_events(id,payment_id,actor_id,status,reason,created_at) VALUES('scope-confirm','scope-legacy','demo-admin','CONFIRMED','confirmado',now()-interval '3 days')`);
  const review=(await import("../../app/api/panel/pagos/route.ts")).POST;
  await (await import("../../lib/finance-store.ts")).setRolePermissions("RECEPCION",["finance.read","payments.collect","payments.review"],"demo-admin");
  assert.equal((await review(req("POST","/api/panel/pagos",reception,{action:"approve",id:"scope-legacy",reason:"Revisado"}))).status,403);
  const adminRows=(await (await list(req("GET","/api/panel/pagos",admin))).json()).payments;
  assert.ok(adminRows.some(item=>item.id==="scope-legacy"));
});

test("new collection insert rejects pre-confirmed rows without confirmation event and movement",async t=>{
  const db=await setup(t);await account(db);
  await assert.rejects(()=>db.query(`INSERT INTO collection_payments(id,patient_id,entered_by,appointment_id,concept_type,concept_label,location_id,account_id,method_id,amount_cents,status,idempotency_key) VALUES('direct-confirm','paciente-demo-1','demo-admin','cita-demo-1','APPOINTMENT','Consulta','huamanga','cash-main','efectivo',100,'CONFIRMED','direct-confirm')`),/must be inserted pending/);
});
