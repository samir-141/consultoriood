import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const origin = "http://127.0.0.1:3341";
async function login(email) { const { login } = await import("../../lib/auth.ts"); return (await login(new Request(`${origin}/api/session`), email, "DemoDental!101")).headers.get("set-cookie").split(";")[0]; }
function post(url, cookie, body) { return new Request(`${origin}${url}`, { method: "POST", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(body) }); }

test("cash close without payroll.read is uniformly denied with or without a sensitive movement", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "cash-close-privacy-"));
  process.env.DENTAL_DATA_DIR = dir; process.env.NODE_ENV = "test"; process.env.DENTAL_DEMO_MODE = "true";
  const { getDb } = await import("../../lib/db.ts"), db = await getDb();
  t.after(async () => { await db.close(); delete globalThis.dentalDatabase101; await rm(dir, { recursive: true, force: true }); });
  const { setRolePermissions, setUserLocations } = await import("../../lib/finance-store.ts");
  await setRolePermissions("RECEPCION", ["cash.close"], "demo-admin"); await setUserLocations("demo-frontdesk", ["huamanga"], "demo-admin");
  await db.query(`INSERT INTO financial_accounts(id,location_id,name,type) VALUES('cash-with-salary','huamanga','Caja con asiento','efectivo'),('cash-without-salary','huamanga','Caja sin asiento','efectivo')`);
  const admin = await login("admin@clinicagd.pe"), reception = await login("recepcion@clinicagd.pe"), day = (await import("../../lib/clinic-time.ts")).limaDate();
  const cash = await import("../../app/api/panel/finanzas/caja/route.ts");
  for (const accountId of ["cash-with-salary", "cash-without-salary"]) assert.equal((await cash.POST(post("/api/panel/finanzas/caja", admin, { action: "open", locationId: "huamanga", accountId, businessDay: day, openingCents: 0 }))).status, 201);
  const expenses = await import("../../app/api/panel/finanzas/egresos/route.ts");
  const salaryExpense = await expenses.POST(post("/api/panel/finanzas/egresos", admin, { locationId: "huamanga", accountId: "cash-with-salary", categoryId: "egreso-sueldos", amountCents: 76543, spentOn: day, concept: "Sueldo sintetico privado", idempotencyKey: "cash-oracle-salary" }));
  assert.equal(salaryExpense.status, 201);
  const closeResponses = await Promise.all(["cash-with-salary", "cash-without-salary"].map(accountId => cash.POST(post("/api/panel/finanzas/caja", reception, { action: "close", locationId: "huamanga", accountId, businessDay: day, countedCents: 0 }))));
  const bodies = await Promise.all(closeResponses.map(response => response.json()));
  assert.equal(closeResponses[0].status, 403); assert.equal(closeResponses[1].status, 403); assert.deepEqual(bodies[0], bodies[1]);
  assert.deepEqual((await db.query(`SELECT status FROM cash_registers WHERE account_id IN ('cash-with-salary','cash-without-salary') ORDER BY account_id`)).rows.map(row => row.status), ["OPEN", "OPEN"]);
});
