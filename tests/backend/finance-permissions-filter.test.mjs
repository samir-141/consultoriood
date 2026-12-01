import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const origin = "http://127.0.0.1:3323";

test("F1 permissions: non-admin users receive only their own role matrix", async (t) => {
  const base = path.join(tmpdir(), "opencode");
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, "dental-finance-permissions-"));
  process.env.DENTAL_DATA_DIR = directory;
  process.env.NODE_ENV = "test";
  process.env.DENTAL_DEMO_MODE = "true";
  const { getDb } = await import("../../lib/db.ts");
  const db = await getDb();
  t.after(async () => {
    await db.close();
    delete globalThis.dentalDatabase101;
    await rm(directory, { recursive: true, force: true });
  });

  const { login } = await import("../../lib/auth.ts");
  async function cookie(email) {
    const response = await login(new Request(`${origin}/api/sesion`), email, "DemoDental!101");
    return response.headers.get("set-cookie").split(";")[0];
  }
  const admin = await cookie("admin@clinicagd.pe");
  const receptionist = await cookie("recepcion@clinicagd.pe");
  const { setRolePermissions } = await import("../../lib/finance-store.ts");
  await setRolePermissions("RECEPCION", ["finance.read", "locations.manage"], "demo-admin");
  await setRolePermissions("ODONTOLOGO", ["finance.read", "commission.read", "payroll.read"], "demo-admin");

  function request(auth) {
    return new Request(`${origin}/api/panel/finanzas/permisos`, { headers: { cookie: auth } });
  }
  const { GET } = await import("../../app/api/panel/finanzas/permisos/route.ts");
  const receptionResponse = await GET(request(receptionist));
  assert.equal(receptionResponse.status, 200);
  const receptionBody = await receptionResponse.json();
  assert.ok(receptionBody.permissions.length > 0);
  assert.ok(receptionBody.permissions.every((row) => row.role === "RECEPCION"));
  assert.equal(receptionBody.permissions.find((row) => row.permission === "payroll.read").enabled, false);

  const adminBody = await (await GET(request(admin))).json();
  assert.deepEqual(
    new Set(adminBody.permissions.map((row) => row.role)),
    new Set(["ADMIN", "RECEPCION", "ODONTOLOGO"]),
  );
});
