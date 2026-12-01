import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const origin = "http://127.0.0.1:3341";
async function setup(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "dental-proof-size-"));
  process.env.DENTAL_DATA_DIR = dir; process.env.NODE_ENV = "test"; process.env.DENTAL_DEMO_MODE = "true";
  const { getDb } = await import("../../lib/db.ts"), db = await getDb();
  await db.query(`INSERT INTO financial_accounts(id,location_id,name,type) VALUES('proof-size-account','huamanga','Cuenta comprobantes','yape')`);
  t.after(async () => { await db.close(); delete globalThis.dentalDatabase101; await rm(dir, { recursive: true, force: true }); });
  return db;
}
async function cookie() {
  const { login } = await import("../../lib/auth.ts");
  return (await login(new Request(`${origin}/api/session`), "admin@demo.test", "DemoDental!101")).headers.get("set-cookie").split(";")[0];
}
function req(auth, data) {
  return new Request(`${origin}/api/panel/finanzas/egresos`, { method: "POST", headers: { cookie: auth, origin, "content-type": "application/json" }, body: JSON.stringify(data) });
}

test("expense proof accepts 300 KB, 1.5 MB and 10 MiB, and rejects 10 MiB plus one byte", async t => {
  await setup(t);
  const auth = await cookie(), { POST } = await import("../../app/api/panel/finanzas/egresos/route.ts");
  const sizes = [300 * 1024, 1_500_000, 10 * 1024 * 1024, 10 * 1024 * 1024 + 1];
  for (const [index, size] of sizes.entries()) {
    const body = {
      locationId: "huamanga", accountId: "proof-size-account", categoryId: "egreso-insumos",
      amountCents: 1, spentOn: "2026-12-01", concept: `Comprobante ${index}`, idempotencyKey: `proof-size-${index}`,
      proofName: index === 2 ? "respaldo € 10mb.pdf" : `archivo-${index}.pdf`, proofMime: "application/pdf",
      proofBase64: Buffer.alloc(size).toString("base64"),
    };
    const response = await POST(req(auth, body));
    assert.equal(response.status, index < 3 ? 201 : 400, `size=${size}, body=${JSON.stringify(await response.clone().json())}`);
    if (index === 2) {
      const id = (await response.json()).expense.id;
      const proof = await import("../../app/api/panel/finanzas/egresos/[id]/comprobante/route.ts");
      const download = await proof.GET(new Request(`${origin}/api/panel/finanzas/egresos/${id}/comprobante`, { headers: { cookie: auth } }), { params: Promise.resolve({ id }) });
      assert.equal(download.status, 200);
      assert.match(download.headers.get("content-disposition"), /filename\*=UTF-8''respaldo%20%E2%82%AC%2010mb\.pdf/);
    }
  }
});
