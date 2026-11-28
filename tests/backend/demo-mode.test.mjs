import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

async function privateDataDir() {
  const base = path.join(tmpdir(), "opencode");
  await mkdir(base, { recursive: true });
  return mkdtemp(path.join(base, "dental-sec02-"));
}

const loginRequest = () => new Request("http://127.0.0.1:3323/api/sesion");

test("SEC-02: producción sin DENTAL_DEMO_MODE no siembra ni autentica identidades demo", async (t) => {
  const directory = await privateDataDir();
  process.env.DENTAL_DATA_DIR = directory;
  process.env.NODE_ENV = "production";
  delete process.env.DENTAL_DEMO_MODE;

  const { demoAccounts, getDb } = await import("../../lib/db.ts");
  const { isDemoEnabled } = await import("../../lib/demo-mode.ts");
  const { currentUserFromToken, login } = await import("../../lib/auth.ts");
  const { HttpError } = await import("../../lib/http.ts");
  const { digest, hashPassword } = await import("../../lib/password.ts");
  const db = await getDb();
  t.after(async () => {
    await db.close();
    await rm(directory, { recursive: true, force: true });
  });

  assert.equal(isDemoEnabled(), false);
  const users = await db.query("SELECT id FROM users");
  const patients = await db.query("SELECT id FROM patients");
  assert.equal(users.rows.length, 0, "no se siembra ningún usuario");
  assert.equal(patients.rows.length, 0, "no se siembran pacientes de demostración");

  await db.query(`
    INSERT INTO users (id, name, email, role, professional_id, password_hash)
    VALUES ($1,$2,$3,$4,$5,$6)
  `, [
    "real-recepcion", "Recepción Real", "recepcion@clinicatest.local",
    "RECEPCION", null, hashPassword("ClaveRealLocal2026!"),
  ]);

  const response = await login(loginRequest(), "recepcion@clinicatest.local", "ClaveRealLocal2026!");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.user.id, "real-recepcion");
  const token = response.headers.get("set-cookie")?.match(/dental_session=([a-f0-9]{64})/)?.[1];
  assert.ok(token, "la sesión real devuelve una cookie con token válido");
  assert.equal((await currentUserFromToken(token))?.id, "real-recepcion");

  const demo = demoAccounts.find((account) => account.id === "demo-admin");
  await assert.rejects(
    () => login(loginRequest(), demo.email, "DemoDental!101"),
    (error) => error instanceof HttpError && error.status === 401,
  );

  await db.query(`
    INSERT INTO users (id, name, email, role, professional_id, password_hash)
    VALUES ($1,$2,$3,$4,$5,$6)
  `, [demo.id, demo.name, demo.email, demo.role, null, hashPassword("DemoDental!101")]);
  const demoToken = "f".repeat(64);
  await db.query("INSERT INTO sessions (token_hash,user_id,expires_at) VALUES ($1,$2,$3)", [
    digest(demoToken), demo.id, new Date(Date.now() + 60 * 60 * 1000),
  ]);
  assert.equal(await currentUserFromToken(demoToken), null, "una sesión demo heredada no autentica");

  const finalUsers = await db.query("SELECT id FROM users ORDER BY id");
  assert.deepEqual(finalUsers.rows.map((row) => row.id).sort(), ["demo-admin", "real-recepcion"]);
  assert.equal((await currentUserFromToken(token))?.id, "real-recepcion", "la identidad real permanece intacta");
});
