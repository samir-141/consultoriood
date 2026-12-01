import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const origin = "http://127.0.0.1:3323";
async function setup(t) {
  const base = path.join(tmpdir(), "opencode"); await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, "dental-finance-f1-"));
  process.env.DENTAL_DATA_DIR = directory; process.env.NODE_ENV = "test"; process.env.DENTAL_DEMO_MODE = "true";
  const { getDb } = await import("../../lib/db.ts"); const db = await getDb();
  t.after(async () => { await db.close(); delete globalThis.dentalDatabase101; await rm(directory, { recursive: true, force: true }); });
  return db;
}
async function cookie(email) { const { login } = await import("../../lib/auth.ts"); const r = await login(new Request(origin + "/api/sesion"), email, "DemoDental!101"); return r.headers.get("set-cookie").split(";")[0]; }
function req(method, url, auth, body, reqOrigin = origin) { return new Request(origin + url, { method, headers: { cookie: auth, origin: reqOrigin, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }

test("F1: semillas financieras idempotentes, editables y con una sola sede por defecto", async t => {
  const db = await setup(t); const { seedFinance } = await import("../../lib/finance-schema.ts");
  const initial = await db.query("SELECT count(*)::int AS count FROM clinic_locations WHERE is_default"); assert.equal(initial.rows[0].count, 1);
  await db.query("UPDATE financial_categories SET name='Ingreso personalizado' WHERE id='ingreso-producto'");
  await seedFinance(db); await seedFinance(db);
  const locations = await db.query("SELECT count(*)::int AS count FROM clinic_locations"); assert.equal(locations.rows[0].count, 1);
  const categories = await db.query("SELECT count(*)::int AS count FROM financial_categories"); assert.equal(categories.rows[0].count, 9);
  const changed = await db.query("SELECT name FROM financial_categories WHERE id='ingreso-producto'"); assert.equal(changed.rows[0].name, "Ingreso personalizado");
  const {clinics}=await import("../../config/site.ts"); const originalId=clinics[0].id; clinics[0].id="huamanga-renombrada";
  try { await seedFinance(db); } finally { clinics[0].id=originalId; }
  const defaults=await db.query("SELECT id FROM clinic_locations WHERE is_default=true"); assert.deepEqual(defaults.rows.map(row=>row.id),["huamanga"]);
  const renamed=await db.query("SELECT is_default FROM clinic_locations WHERE id='huamanga-renombrada'"); assert.equal(renamed.rows[0].is_default,false);
});

test("F1: validación, auditoría, permisos, Origin y no se revoca acceso ADMIN", async t => {
  const db = await setup(t); const admin = await cookie("admin@clinicagd.pe"), receptionist = await cookie("recepcion@clinicagd.pe");
  const { POST: createLocation } = await import("../../app/api/panel/finanzas/sedes/route.ts");
  const created = await createLocation(req("POST", "/api/panel/finanzas/sedes", admin, { id: "sede-test", name: "Sede prueba", address: "Av. Uno", phone: "999", active: true }));
  assert.equal(created.status, 201); const location = (await created.json()).location;
  const { PATCH: patchLocation, DELETE: deleteLocation, GET: history } = await import("../../app/api/panel/finanzas/sedes/[id]/route.ts");
  const changed = await patchLocation(req("PATCH", "/api/panel/finanzas/sedes/sede-test", admin, { name: "Sede editada" }), { params: Promise.resolve({ id: "sede-test" }) });
  assert.equal(changed.status, 200);
  const deactivated = await deleteLocation(req("DELETE", "/api/panel/finanzas/sedes/sede-test", admin), { params: Promise.resolve({ id: "sede-test" }) });
  assert.equal((await deactivated.json()).location.active, false);
  const audit = await history(req("GET", "/api/panel/finanzas/sedes/sede-test", admin), { params: Promise.resolve({ id: "sede-test" }) });
  const historyRows = (await audit.json()).history;
  assert.deepEqual(historyRows.map(row => row.action).sort(), ["created", "deactivated", "updated"]);
  assert.ok(historyRows.every(row => row.actorId === "demo-admin"));
  assert.equal(location.updatedBy, "demo-admin");
  await assert.rejects(() => db.query("UPDATE finance_audit_log SET action='updated' WHERE id=$1", [historyRows[0].id]));
  await assert.rejects(() => db.query("DELETE FROM finance_audit_log WHERE id=$1", [historyRows[0].id]));

  const { POST: createAccount } = await import("../../app/api/panel/finanzas/cuentas/route.ts");
  assert.equal((await createAccount(req("POST", "/api/panel/finanzas/cuentas", admin, { locationId: "huamanga", name: "Caja", type: "bitcoin", detail: "1234" }))).status, 400);
  assert.equal((await createAccount(req("POST", "/api/panel/finanzas/cuentas", admin, { locationId: "huamanga", name: "Cuenta", type: "banco", detail: "1234567890123456" }))).status, 400);
  assert.equal((await createAccount(req("POST", "/api/panel/finanzas/cuentas", admin, { locationId: "huamanga", name: "Cuenta", type: "banco", detail: "191-12345678-0-12" }))).status, 400);
  assert.equal((await createAccount(req("POST", "/api/panel/finanzas/cuentas", admin, { locationId: "huamanga", name: "Cuenta", type: "banco", detail: "4557 8801 2345 6789" }))).status, 400);
  assert.equal((await createAccount(req("POST", "/api/panel/finanzas/cuentas", admin, { locationId: "huamanga", name: "Cuenta", type: "banco", detail: "１２３４５６７８９０１２３４" }))).status, 400);
  assert.equal((await createAccount(req("POST", "/api/panel/finanzas/cuentas", admin, { locationId: "huamanga", name: "Cuenta", type: "banco", detail: "١٢٣٤٥٦٧٨٩٠١٢٣٤" }))).status, 400);
  assert.equal((await createAccount(req("POST", "/api/panel/finanzas/cuentas", admin, { locationId: "huamanga", name: "Caja", type: "efectivo", detail: "****1234" }))).status, 201);
  const { POST: createCategory } = await import("../../app/api/panel/finanzas/categorias/route.ts");
  assert.equal((await createCategory(req("POST", "/api/panel/finanzas/categorias", admin, { type: "OTRO", name: "Mala" }))).status, 400);

  const { requirePermission } = await import("../../lib/auth.ts");
  await assert.rejects(() => requirePermission(new Request(origin + "/api/panel/finanzas/sedes", { headers: { cookie: receptionist } }), "expense.manage"), e => e.status === 403);
  const { POST: blockedCreate } = await import("../../app/api/panel/finanzas/sedes/route.ts");
  assert.equal((await blockedCreate(req("POST", "/api/panel/finanzas/sedes", receptionist, { name: "No" }))).status, 403);
  assert.equal((await blockedCreate(req("POST", "/api/panel/finanzas/sedes", admin, { name: "No", id: "no-origin" }, "https://evil.example"))).status, 403);
  await db.query("UPDATE role_permissions SET enabled=false WHERE role='ADMIN'");
  assert.equal((await requirePermission(new Request(origin + "/api/panel/finanzas/sedes", { headers: { cookie: admin } }), "payroll.read")).role, "ADMIN");
  const { setRolePermissions } = await import("../../lib/finance-store.ts");
  await assert.rejects(() => setRolePermissions("ADMIN", [], "demo-admin"), e => e.status === 400);
});

test("F1 revisión: las escrituras de cuentas y sedes respetan el alcance asignado", async t => {
  const db=await setup(t); const admin=await cookie("admin@clinicagd.pe"), receptionist=await cookie("recepcion@clinicagd.pe");
  const {createLocation,createAccount,setRolePermissions,setUserLocations}=await import("../../lib/finance-store.ts");
  await createLocation({id:"sede-b",name:"Sede B"},"demo-admin");
  await createAccount({id:"cuenta-a",locationId:"huamanga",name:"Caja A",type:"efectivo"},"demo-admin");
  await createAccount({id:"cuenta-b",locationId:"sede-b",name:"Caja B",type:"efectivo"},"demo-admin");
  await setUserLocations("demo-frontdesk",["huamanga"],"demo-admin");
  await setRolePermissions("RECEPCION",["finance.read","accounts.manage","locations.manage"],"demo-admin");
  const financeAudits=(await db.query("SELECT entity_type,actor_id FROM finance_audit_log WHERE entity_type IN ('role_permission','user_locations')")).rows;
  assert.ok(financeAudits.some(row=>row.entity_type==="role_permission"&&row.actor_id==="demo-admin"));
  assert.ok(financeAudits.some(row=>row.entity_type==="user_locations"&&row.actor_id==="demo-admin"));
  const {POST}=await import("../../app/api/panel/finanzas/cuentas/route.ts");
  assert.equal((await POST(req("POST","/api/panel/finanzas/cuentas",receptionist,{locationId:"huamanga",name:"Nueva A",type:"efectivo"}))).status,201);
  assert.equal((await POST(req("POST","/api/panel/finanzas/cuentas",receptionist,{locationId:"sede-b",name:"Nueva B",type:"efectivo"}))).status,403);
  const accountRoute=await import("../../app/api/panel/finanzas/cuentas/[id]/route.ts");
  assert.equal((await accountRoute.PATCH(req("PATCH","/api/panel/finanzas/cuentas/cuenta-a",receptionist,{locationId:"sede-b"}),{params:Promise.resolve({id:"cuenta-a"})})).status,403);
  assert.equal((await accountRoute.PATCH(req("PATCH","/api/panel/finanzas/cuentas/cuenta-b",receptionist,{name:"Intrusa"}),{params:Promise.resolve({id:"cuenta-b"})})).status,403);
  assert.equal((await accountRoute.DELETE(req("DELETE","/api/panel/finanzas/cuentas/cuenta-b",receptionist),{params:Promise.resolve({id:"cuenta-b"})})).status,403);
  const locationRoute=await import("../../app/api/panel/finanzas/sedes/[id]/route.ts");
  assert.equal((await locationRoute.PATCH(req("PATCH","/api/panel/finanzas/sedes/sede-b",receptionist,{name:"Intrusa"}),{params:Promise.resolve({id:"sede-b"})})).status,403);
  assert.equal((await locationRoute.DELETE(req("DELETE","/api/panel/finanzas/sedes/sede-b",receptionist),{params:Promise.resolve({id:"sede-b"})})).status,403);
  assert.equal((await accountRoute.GET(req("GET","/api/panel/finanzas/cuentas/no-existe",admin),{params:Promise.resolve({id:"no-existe"})})).status,404);
  assert.equal((await accountRoute.GET(req("GET","/api/panel/finanzas/cuentas/cuenta-b",receptionist),{params:Promise.resolve({id:"cuenta-b"})})).status,403);
  assert.equal((await accountRoute.PATCH(req("PATCH","/api/panel/finanzas/cuentas/cuenta-b",admin,{name:"Admin OK",sortOrder:30}),{params:Promise.resolve({id:"cuenta-b"})})).status,200);
  const accountHistory=await accountRoute.GET(req("GET","/api/panel/finanzas/cuentas/cuenta-b",admin),{params:Promise.resolve({id:"cuenta-b"})});
  const changes=(await accountHistory.json()).history.find(row=>row.action==="updated").changes;
  assert.equal(changes.sortOrder,30); assert.equal(Object.hasOwn(changes,"sort_order"),false);
  const {DELETE:deleteCategory}=await import("../../app/api/panel/finanzas/categorias/[id]/route.ts");
  const categoryResponse=await deleteCategory(req("DELETE","/api/panel/finanzas/categorias/egreso-sueldos",admin),{params:Promise.resolve({id:"egreso-sueldos"})});
  assert.equal(categoryResponse.status,200); const category=(await categoryResponse.json()).category;
  assert.equal(category.isSystem,true); assert.equal(category.active,false);
  const persisted=await db.query("SELECT active,is_system FROM financial_categories WHERE id='egreso-sueldos'"); assert.deepEqual(persisted.rows[0],{active:false,is_system:true});
  const assignments=await import("../../app/api/panel/finanzas/permisos/usuarios/[id]/sedes/route.ts");
  assert.equal((await assignments.GET(req("GET","/api/panel/finanzas/permisos/usuarios/unknown/sedes",admin),{params:Promise.resolve({id:"unknown"})})).status,404);
  const adminLocations=await assignments.GET(req("GET","/api/panel/finanzas/permisos/usuarios/demo-admin/sedes",admin),{params:Promise.resolve({id:"demo-admin"})});
  assert.deepEqual(new Set((await adminLocations.json()).locationIds),new Set(["huamanga","sede-b"]));
  assert.equal((await assignments.PUT(req("PUT","/api/panel/finanzas/permisos/usuarios/demo-frontdesk/sedes",admin,{locationIds:["huamanga"],extra:true}),{params:Promise.resolve({id:"demo-frontdesk"})})).status,400);
  const roleRoute=await import("../../app/api/panel/finanzas/permisos/[role]/route.ts");
  assert.equal((await roleRoute.PUT(req("PUT","/api/panel/finanzas/permisos/RECEPCION",admin,{permissions:["finance.read"],extra:true}),{params:Promise.resolve({role:"RECEPCION"})})).status,400);
});

test("F1 revisión: sede por defecto solo se desactiva transfiriendo el default", async t => {
  const db=await setup(t),admin=await cookie("admin@clinicagd.pe"),{createLocation}=await import("../../lib/finance-store.ts");
  await createLocation({id:"sede-reemplazo",name:"Sede reemplazo"},"demo-admin");
  const route=await import("../../app/api/panel/finanzas/sedes/[id]/route.ts");
  assert.equal((await route.DELETE(req("DELETE","/api/panel/finanzas/sedes/huamanga",admin),{params:Promise.resolve({id:"huamanga"})})).status,409);
  const moved=await route.PATCH(req("PATCH","/api/panel/finanzas/sedes/huamanga",admin,{active:false,replacementDefaultId:"sede-reemplazo"}),{params:Promise.resolve({id:"huamanga"})});
  assert.equal(moved.status,200);
  const defaults=await db.query("SELECT id FROM clinic_locations WHERE is_default=true"); assert.deepEqual(defaults.rows.map(row=>row.id),["sede-reemplazo"]);
  const oldAudit=await db.query("SELECT changes FROM finance_audit_log WHERE entity_type='location' AND entity_id='huamanga' ORDER BY changed_at DESC LIMIT 1");
  assert.equal(oldAudit.rows[0].changes.isDefault,false);
});

test("F1 UI: PUT de sede predeterminada transfiere y audita las dos sedes", async t => {
  const db=await setup(t),admin=await cookie("admin@clinicagd.pe"),receptionist=await cookie("recepcion@clinicagd.pe");
  const {createLocation,setRolePermissions,setUserLocations}=await import("../../lib/finance-store.ts"); await createLocation({id:"sede-nueva",name:"Sede nueva"},"demo-admin");
  await setUserLocations("demo-frontdesk",["huamanga"],"demo-admin");
  await setRolePermissions("RECEPCION",["finance.read","locations.manage"],"demo-admin");
  const {PUT}=await import("../../app/api/panel/finanzas/sedes/[id]/predeterminada/route.ts");
  assert.equal((await PUT(req("PUT","/api/panel/finanzas/sedes/sede-nueva/predeterminada",receptionist,{}),{params:Promise.resolve({id:"sede-nueva"})})).status,403);
  const {PATCH}=await import("../../app/api/panel/finanzas/sedes/[id]/route.ts");
  assert.equal((await PATCH(req("PATCH","/api/panel/finanzas/sedes/huamanga",receptionist,{active:false,replacementDefaultId:"sede-nueva"}),{params:Promise.resolve({id:"huamanga"})})).status,403);
  const unchanged=await db.query("SELECT id FROM clinic_locations WHERE is_default=true"); assert.deepEqual(unchanged.rows.map(row=>row.id),["huamanga"]);
  assert.equal((await PUT(req("PUT","/api/panel/finanzas/sedes/sede-nueva/predeterminada",admin,{unexpected:true}),{params:Promise.resolve({id:"sede-nueva"})})).status,400);
  assert.equal((await PUT(req("PUT","/api/panel/finanzas/sedes/sede-nueva/predeterminada",admin,{}),{params:Promise.resolve({id:"sede-nueva"})})).status,200);
  const rows=await db.query("SELECT id FROM clinic_locations WHERE is_default=true"); assert.deepEqual(rows.rows.map(row=>row.id),["sede-nueva"]);
  const audit=await db.query("SELECT entity_id,changes FROM finance_audit_log WHERE entity_type='location' AND changes ? 'isDefault' ORDER BY changed_at");
  assert.deepEqual(audit.rows.map(row=>[row.entity_id,row.changes.isDefault]),[["huamanga",false],["sede-nueva",true]]);
});

test("F1 revisión: default rechaza destinos inválidos, no audita no-op y serializa cambios concurrentes", async t => {
  const db=await setup(t),admin=await cookie("admin@clinicagd.pe");
  const {createLocation}=await import("../../lib/finance-store.ts");
  await createLocation({id:"sede-b",name:"Sede B"},"demo-admin");
  await createLocation({id:"sede-c",name:"Sede C"},"demo-admin");
  await createLocation({id:"sede-off",name:"Sede inactiva",active:false},"demo-admin");
  const {PUT}=await import("../../app/api/panel/finanzas/sedes/[id]/predeterminada/route.ts");
  assert.equal((await PUT(req("PUT","/api/panel/finanzas/sedes/desconocida/predeterminada",admin,{}),{params:Promise.resolve({id:"desconocida"})})).status,404);
  assert.equal((await PUT(req("PUT","/api/panel/finanzas/sedes/sede-off/predeterminada",admin,{}),{params:Promise.resolve({id:"sede-off"})})).status,409);
  const before=Number((await db.query("SELECT count(*)::int AS n FROM finance_audit_log WHERE entity_type='location'")).rows[0].n);
  assert.equal((await PUT(req("PUT","/api/panel/finanzas/sedes/huamanga/predeterminada",admin,{}),{params:Promise.resolve({id:"huamanga"})})).status,200);
  const after=Number((await db.query("SELECT count(*)::int AS n FROM finance_audit_log WHERE entity_type='location'")).rows[0].n); assert.equal(after,before);
  const responses=await Promise.all(["sede-b","sede-c"].map(id=>PUT(req("PUT",`/api/panel/finanzas/sedes/${id}/predeterminada`,admin,{}),{params:Promise.resolve({id})})));
  assert.deepEqual(responses.map(response=>response.status),[200,200]);
  const defaults=await db.query("SELECT id FROM clinic_locations WHERE is_default=true"); assert.equal(defaults.rows.length,1); assert.ok(["sede-b","sede-c"].includes(defaults.rows[0].id));
});

test("F1 UI: lista usuarios solo para ADMIN y devuelve campos mínimos", async t => {
  await setup(t); const admin=await cookie("admin@clinicagd.pe"),receptionist=await cookie("recepcion@clinicagd.pe");
  const {setRolePermissions}=await import("../../lib/finance-store.ts");
  await setRolePermissions("RECEPCION",["finance.read","locations.manage"],"demo-admin");
  const {GET}=await import("../../app/api/panel/finanzas/permisos/usuarios/route.ts");
  assert.equal((await GET(req("GET","/api/panel/finanzas/permisos/usuarios",receptionist))).status,403);
  const response=await GET(req("GET","/api/panel/finanzas/permisos/usuarios",admin)); assert.equal(response.status,200);
  const body=await response.json(); assert.equal(body.users.length,3);
  assert.deepEqual(Object.keys(body.users[0]).sort(),["id","locationIds","name","role"]);
  assert.deepEqual(body.users.find(user=>user.id==="demo-admin").locationIds,["huamanga"]);
  assert.ok(!JSON.stringify(body).includes("@clinicagd.pe")); assert.ok(!JSON.stringify(body).includes("password_hash"));
});

test("F1 revisión: no se crean ni mueven cuentas hacia una sede inactiva", async t => {
  await setup(t); const admin=await cookie("admin@clinicagd.pe");
  const {createLocation,createAccount}=await import("../../lib/finance-store.ts");
  await createLocation({id:"sede-off",name:"Sede inactiva",active:false},"demo-admin");
  const {POST}=await import("../../app/api/panel/finanzas/cuentas/route.ts");
  assert.equal((await POST(req("POST","/api/panel/finanzas/cuentas",admin,{locationId:"sede-off",name:"Caja",type:"efectivo"}))).status,409);
  await createAccount({id:"cuenta-activa",locationId:"huamanga",name:"Caja activa",type:"efectivo"},"demo-admin");
  const {PATCH}=await import("../../app/api/panel/finanzas/cuentas/[id]/route.ts");
  assert.equal((await PATCH(req("PATCH","/api/panel/finanzas/cuentas/cuenta-activa",admin,{locationId:"sede-off"}),{params:Promise.resolve({id:"cuenta-activa"})})).status,409);
});

test("F1 revisión: no se desactiva una sede con cuentas activas", async t => {
  await setup(t); const admin=await cookie("admin@clinicagd.pe");
  const {createLocation,createAccount}=await import("../../lib/finance-store.ts");
  await createLocation({id:"sede-caja",name:"Sede con caja"},"demo-admin");
  await createAccount({id:"cuenta-caja",locationId:"sede-caja",name:"Caja activa",type:"efectivo"},"demo-admin");
  const locations=await import("../../app/api/panel/finanzas/sedes/[id]/route.ts");
  assert.equal((await locations.DELETE(req("DELETE","/api/panel/finanzas/sedes/sede-caja",admin),{params:Promise.resolve({id:"sede-caja"})})).status,409);
  const accounts=await import("../../app/api/panel/finanzas/cuentas/[id]/route.ts");
  assert.equal((await accounts.DELETE(req("DELETE","/api/panel/finanzas/cuentas/cuenta-caja",admin),{params:Promise.resolve({id:"cuenta-caja"})})).status,200);
  assert.equal((await locations.DELETE(req("DELETE","/api/panel/finanzas/sedes/sede-caja",admin),{params:Promise.resolve({id:"sede-caja"})})).status,200);
});
