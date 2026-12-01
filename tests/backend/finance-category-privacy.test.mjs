import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const origin = "http://127.0.0.1:3341";
async function login(email) {
  const { login } = await import("../../lib/auth.ts");
  return (await login(new Request(`${origin}/api/session`), email, "DemoDental!101")).headers.get("set-cookie").split(";")[0];
}
function request(method, url, cookie, body) {
  return new Request(`${origin}${url}`, { method, headers: { cookie, origin, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
}

test("sensitive category IDs and salary approvals are hidden without payroll.read; category PATCH applies name and sensitivity", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "finance-category-privacy-"));
  process.env.DENTAL_DATA_DIR = dir; process.env.NODE_ENV = "test"; process.env.DENTAL_DEMO_MODE = "true";
  const { getDb } = await import("../../lib/db.ts"), db = await getDb();
  t.after(async () => { await db.close(); delete globalThis.dentalDatabase101; await rm(dir, { recursive: true, force: true }); });
  const { setRolePermissions, setUserLocations } = await import("../../lib/finance-store.ts");
  await setRolePermissions("RECEPCION", ["finance.read", "finance.dashboard", "finance.manage", "expense.manage", "expense.approve"], "demo-admin"); await setUserLocations("demo-frontdesk", ["huamanga"], "demo-admin");
  const admin = await login("admin@clinicagd.pe"), reception = await login("recepcion@clinicagd.pe"), categoryId = "egreso-sueldos";
  const categories = await import("../../app/api/panel/finanzas/categorias/[id]/route.ts"), ctx = { params: Promise.resolve({ id: categoryId }) };
  assert.equal((await categories.GET(request("GET", `/api/panel/finanzas/categorias/${categoryId}`, reception), ctx)).status, 404);
  assert.equal((await categories.PATCH(request("PATCH", `/api/panel/finanzas/categorias/${categoryId}`, reception, { name: "Oculto" }), ctx)).status, 404);
  assert.equal((await categories.DELETE(request("DELETE", `/api/panel/finanzas/categorias/${categoryId}`, reception), ctx)).status, 404);
  await db.query(`INSERT INTO financial_accounts(id,location_id,name,type) VALUES('salary-privacy-cash','huamanga','Cuenta privada','yape')`);
  await db.query(`INSERT INTO expenses(id,location_id,account_id,category_id,amount_cents,spent_on,concept,entered_by,status,idempotency_key) VALUES('salary-privacy-expense','huamanga','salary-privacy-cash',$1,987654,'2026-12-01','Concepto salarial privado','demo-admin','REGISTERED','salary-privacy-key')`, [categoryId]);
  const expenses = await import("../../app/api/panel/finanzas/egresos/[id]/route.ts");
  assert.equal((await expenses.PATCH(request("PATCH", "/api/panel/finanzas/egresos/salary-privacy-expense", reception, {}), { params: Promise.resolve({ id: "salary-privacy-expense" }) })).status, 404);
  const updated = await categories.PATCH(request("PATCH", `/api/panel/finanzas/categorias/${categoryId}`, admin, { name: "Sueldos auditados", sensitive: true }), ctx);
  assert.equal(updated.status, 200);
  const category=(await updated.json()).category; assert.equal(category.name,"Sueldos auditados"); assert.equal(category.sensitive,true);
});
