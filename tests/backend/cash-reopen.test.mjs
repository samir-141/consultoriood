import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const origin = "http://127.0.0.1:3341";

async function setup(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "dental-cash-reopen-"));
  process.env.DENTAL_DATA_DIR = dir;
  process.env.NODE_ENV = "test";
  process.env.DENTAL_DEMO_MODE = "true";
  const { getDb } = await import("../../lib/db.ts");
  const db = await getDb();
  t.after(async () => {
    await db.close();
    delete globalThis.dentalDatabase101;
    await rm(dir, { recursive: true, force: true });
  });
  return db;
}

async function cookie(email) {
  const { login } = await import("../../lib/auth.ts");
  return (await login(new Request(`${origin}/api/session`), email, "DemoDental!101")).headers.get("set-cookie").split(";")[0];
}

function req(method, auth, body) {
  return new Request(`${origin}/api/panel/finanzas/caja`, {
    method,
    headers: { cookie: auth, origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("cash reopen preserves opening facts, requires permission and reason, and rejects an open register", async t => {
  const db = await setup(t);
  const admin = await cookie("admin@clinicagd.pe");
  const receptionist = await cookie("recepcion@clinicagd.pe");
  const dentist = await cookie("odontologia@clinicagd.pe");
  const { setRolePermissions, setUserLocations } = await import("../../lib/finance-store.ts");
  await setRolePermissions("RECEPCION", ["cash.close"], "demo-admin");
  await setUserLocations("demo-frontdesk", ["huamanga"], "demo-admin");
  const day = (await import("../../lib/clinic-time.ts")).limaDate();
  await db.query(`INSERT INTO financial_accounts(id,location_id,name,type) VALUES('cash-reopen-test','huamanga','Caja reapertura test','efectivo')`);
  const cash = await import("../../app/api/panel/finanzas/caja/route.ts");
  const open = await cash.POST(req("POST", admin, { action: "open", locationId: "huamanga", accountId: "cash-reopen-test", businessDay: day, openingCents: 5000 }));
  assert.equal(open.status, 201);
  const close = await cash.POST(req("POST", admin, { action: "close", locationId: "huamanga", accountId: "cash-reopen-test", businessDay: day, countedCents: 5000 }));
  assert.equal(close.status, 200);
  const before = (await db.query(`SELECT opened_at,opened_by FROM cash_registers WHERE account_id='cash-reopen-test'`)).rows[0];

  const denied = await cash.POST(req("POST", dentist, { action: "reopen", locationId: "huamanga", accountId: "cash-reopen-test", businessDay: day, reason: "Prueba" }));
  assert.equal(denied.status, 403);
  const missingReason = await cash.POST(req("POST", admin, { action: "reopen", locationId: "huamanga", accountId: "cash-reopen-test", businessDay: day, reason: " " }));
  assert.equal(missingReason.status, 400);

  const reopened = await cash.POST(req("POST", receptionist, { action: "reopen", locationId: "huamanga", accountId: "cash-reopen-test", businessDay: day, reason: "Revisión de cierre" }));
  assert.equal(reopened.status, 200, JSON.stringify(await reopened.clone().json()));
  const after = (await db.query(`SELECT opened_at,opened_by,status FROM cash_registers WHERE account_id='cash-reopen-test'`)).rows[0];
  assert.equal(after.opened_at.getTime(), before.opened_at.getTime());
  assert.equal(after.opened_by, "demo-admin");
  assert.equal(after.status, "OPEN");
  const event = (await db.query(`SELECT reason,actor_id AS "actorId" FROM cash_register_events WHERE register_id=(SELECT id FROM cash_registers WHERE account_id='cash-reopen-test') AND action='REOPENED'`)).rows[0];
  assert.equal(event.reason, "Revisión de cierre");
  assert.equal(event.actorId, "demo-frontdesk");
  const alreadyOpen = await cash.POST(req("POST", receptionist, { action: "reopen", locationId: "huamanga", accountId: "cash-reopen-test", businessDay: day, reason: "Intento repetido" }));
  assert.equal(alreadyOpen.status, 409);
});
