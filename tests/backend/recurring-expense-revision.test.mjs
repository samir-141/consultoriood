import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const origin = "http://127.0.0.1:3341";
async function login(email) { const { login } = await import("../../lib/auth.ts"); return (await login(new Request(`${origin}/api/session`), email, "DemoDental!101")).headers.get("set-cookie").split(";")[0]; }
function req(cookie, body, headers = {}) { return new Request(`${origin}/api/panel/finanzas/recurrentes`, { method: "POST", headers: { cookie, origin, "content-type": "application/json", ...headers }, body: JSON.stringify(body) }); }

test("recurring annual edits persist month/day, inactive accounts can be paused, and hidden templates do not affect generation counters", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "recurring-revision-"));
  process.env.DENTAL_DATA_DIR = dir; process.env.NODE_ENV = "test"; process.env.DENTAL_DEMO_MODE = "true";
  const { getDb } = await import("../../lib/db.ts"), db = await getDb();
  t.after(async () => { await db.close(); delete globalThis.dentalDatabase101; await rm(dir, { recursive: true, force: true }); });
  const { setRolePermissions, setUserLocations } = await import("../../lib/finance-store.ts");
  await setRolePermissions("RECEPCION", ["finance.read", "expense.manage"], "demo-admin");
  await setUserLocations("demo-frontdesk", ["huamanga"], "demo-admin");
  await db.query(`INSERT INTO financial_accounts(id,location_id,name,type) VALUES('recurring-revision-account','huamanga','Cuenta recurrente','yape')`);
  const admin = await login("admin@demo.test"), reception = await login("recepcion@demo.test"), today = (await import("../../lib/clinic-time.ts")).limaDate();
  const { POST } = await import("../../app/api/panel/finanzas/recurrentes/route.ts");
  const annual = { locationId: "huamanga", accountId: "recurring-revision-account", categoryId: "egreso-insumos", amountCents: 1200, concept: "Seguro anual sintetico", periodicity: "YEARLY", month: 2, day: 28, validFrom: today };
  const created = await POST(req(admin, annual, { "Idempotency-Key": "annual-edit-draft" })); assert.equal(created.status, 201);
  const annualId = (await created.json()).template.id, update = await import("../../app/api/panel/finanzas/recurrentes/[id]/route.ts");
  const changed = await update.PATCH(new Request(`${origin}/api/panel/finanzas/recurrentes/${annualId}`, { method: "PATCH", headers: { cookie: admin, origin, "content-type": "application/json" }, body: JSON.stringify({ periodicity: "YEARLY", month: 3, day: 30 }) }), { params: Promise.resolve({ id: annualId }) });
  assert.equal(changed.status, 200); assert.deepEqual((await db.query(`SELECT month,day FROM recurring_expense_templates WHERE id=$1`, [annualId])).rows[0], { month: 3, day: 30 });
  await db.query(`UPDATE financial_accounts SET active=false WHERE id='recurring-revision-account'`);
  const paused = await update.PATCH(new Request(`${origin}/api/panel/finanzas/recurrentes/${annualId}`, { method: "PATCH", headers: { cookie: admin, origin, "content-type": "application/json" }, body: JSON.stringify({ active: false }) }), { params: Promise.resolve({ id: annualId }) });
  assert.equal(paused.status, 200);
  await db.query(`UPDATE financial_accounts SET active=true WHERE id='recurring-revision-account'`);
  const salary = { ...annual, categoryId: "egreso-sueldos", concept: "Sueldo privado sintetico", periodicity: "MONTHLY", day: Number(today.slice(-2)), month: undefined };
  const hidden = await POST(req(admin, salary, { "Idempotency-Key": "salary-template-draft" })); assert.equal(hidden.status, 201);
  const visible = await POST(req(admin, { ...salary, categoryId: "egreso-insumos", concept: "Servicio visible sintetico" }, { "Idempotency-Key": "visible-template-draft" })); assert.equal(visible.status, 201);
  const generated = await POST(req(reception, { through: today }, { "x-recurring-action": "generate-due" })); assert.equal(generated.status, 200);
  const result = await generated.json(); assert.equal(result.templatesSeen, 1); assert.equal(result.generated, 1);
});
