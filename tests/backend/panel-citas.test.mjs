import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const origin = "http://127.0.0.1:3323";

async function privateDataDir(prefix) {
  const base = path.join(tmpdir(), "opencode");
  await mkdir(base, { recursive: true });
  return mkdtemp(path.join(base, prefix));
}

async function withPrivateDb(t, demo) {
  const directory = await privateDataDir(demo ? "dental-be02-demo-" : "dental-be02-prod-");
  process.env.DENTAL_DATA_DIR = directory;
  process.env.NODE_ENV = demo ? "test" : "production";
  if (demo) process.env.DENTAL_DEMO_MODE = "true";
  else process.env.DENTAL_DEMO_MODE = "false";
  delete process.env.TRUSTED_PROXY_HEADERS;
  delete process.env.VERCEL;
  globalThis.dentalRequestWindows = new Map();

  const { getDb } = await import("../../lib/db.ts");
  const db = await getDb();
  t.after(async () => {
    await db.close();
    delete globalThis.dentalDatabase101;
    await rm(directory, { recursive: true, force: true });
  });
  return db;
}

async function loginCookie(email, password) {
  const { login } = await import("../../lib/auth.ts");
  const response = await login(new Request(origin + "/api/sesion"), email, password);
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie, "la sesión local devuelve una cookie");
  return cookie;
}

async function callPanel(cookie, query) {
  const { GET } = await import("../../app/api/panel/citas/route.ts");
  return GET(new Request(origin + "/api/panel/citas" + query, { headers: { cookie } }));
}

async function expectPanelJson(cookie, query) {
  const response = await callPanel(cookie, query);
  if (response.status !== 200) {
    throw new Error(`GET ${query} -> ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

test("BE-02 B: status filtra el estado efectivo de un hold PENDING vencido", async (t) => {
  const db = await withPrivateDb(t, true);
  const cookie = await loginCookie("admin@clinicagd.pe", "DemoDental!101");

  await db.query(`
    UPDATE appointments
       SET status = 'PENDING', hold_expires_at = now() - interval '1 hour'
     WHERE id = 'cita-demo-1'
  `);
  await db.query(`
    UPDATE appointments
       SET status = 'PENDING', hold_expires_at = now() + interval '1 hour'
     WHERE id = 'cita-demo-2'
  `);

  const pending = await expectPanelJson(cookie, "?status=PENDING");
  assert.deepEqual(pending.appointments.map((a) => a.id), ["cita-demo-2"]);
  assert.equal(pending.appointments[0].status, "PENDING");

  const expired = await expectPanelJson(cookie, "?status=EXPIRED");
  assert.deepEqual(expired.appointments.map((a) => a.id), ["cita-demo-1"]);
  assert.equal(expired.appointments[0].status, "EXPIRED");

  const all = await expectPanelJson(cookie, "?status=ALL");
  assert.deepEqual(Object.fromEntries(all.appointments.map((a) => [a.id, a.status])), {
    "cita-demo-2": "PENDING",
    "cita-demo-1": "EXPIRED",
  });

  const demoProfessional = await expectPanelJson(cookie, "?professionalId=odonto-b");
  assert.deepEqual(demoProfessional.appointments.map((a) => a.id), ["cita-demo-2"]);
  assert.deepEqual(demoProfessional.appointments[0].assignedDoctors, [
    { id: "odonto-b", name: "Odontólogo B" },
  ]);
});

test("BE-02 B: fuera del modo demo no se acepta la referencia heredada odonto-b", async (t) => {
  const db = await withPrivateDb(t, false);
  const { hashPassword } = await import("../../lib/password.ts");

  await db.query(`
    INSERT INTO users (id, name, email, role, professional_id, password_hash)
    VALUES ($1, $2, $3, $4, $5, $6)
  `, [
    "real-admin", "Administración Real", "admin@clinicatest.local",
    "ADMIN", null, hashPassword("ClaveRealLocal2026!"),
  ]);
  const cookie = await loginCookie("admin@clinicatest.local", "ClaveRealLocal2026!");

  const start = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const occupied = new Date(end.getTime() + 10 * 60 * 1000);
  await db.query(`
    INSERT INTO patients (id, name, phone) VALUES ('prod-paciente', 'Paciente Real', '900000099')
  `);
  await db.query(`
    INSERT INTO patient_assignments (patient_id, professional_id) VALUES ('prod-paciente', 'odonto-b')
  `);
  await db.query(`
    INSERT INTO appointments (
      id, patient_id, service_id, service_name, professional_id, professional_name,
      starts_at, ends_at, occupied_until, price_cents, status
    ) VALUES ($1,$2,'evaluacion','Evaluación dental',$3,$4,$5,$6,$7,8000,'CONFIRMED')
  `, ["prod-b", "prod-paciente", "odonto-b", "Profesional B", start, end, occupied]);

  const rejected = await callPanel(cookie, "?professionalId=odonto-b");
  assert.equal(rejected.status, 400, "odonto-b no es un profesional válido fuera de demo");

  const allowed = await expectPanelJson(cookie, "?status=ALL");
  assert.deepEqual(allowed.appointments.map((a) => a.id), ["prod-b"]);
  assert.deepEqual(allowed.appointments[0].assignedDoctors, [
    { id: "odonto-b", name: "odonto-b" },
  ], "sin demo se conserva el identificador heredado sin etiqueta de demostración");
});
