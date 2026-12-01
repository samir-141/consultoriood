import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

async function privateDataDir() {
  const base = path.join(tmpdir(), "opencode");
  await mkdir(base, { recursive: true });
  return mkdtemp(path.join(base, "dental-clinical-dni-"));
}

const origin = "http://127.0.0.1:3323";

test("BE-01: historia clínica no asigna un DNI ya usado por otro paciente", async (t) => {
  const directory = await privateDataDir();
  process.env.DENTAL_DATA_DIR = directory;
  process.env.NODE_ENV = "test";
  process.env.DENTAL_DEMO_MODE = "true";

  const { getDb } = await import("../../lib/db.ts");
  const { login } = await import("../../lib/auth.ts");
  const { HttpError } = await import("../../lib/http.ts");
  const { writeClinicalRecord } = await import("../../lib/clinical.ts");
  const db = await getDb();
  t.after(async () => {
    await db.close();
    await rm(directory, { recursive: true, force: true });
  });

  const session = await login(new Request(origin + "/api/sesion"), "admin@clinicagd.pe", "DemoDental!101");
  const cookie = session.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);

  await db.query("UPDATE patients SET dni = $1 WHERE id = $2", ["22222222", "paciente-demo-2"]);

  const saveHistory = (dni) => writeClinicalRecord(new Request(
    origin + "/api/panel/clinica/paciente-demo-1/history",
    {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ action: "history", history: { filiation: { dni } } }),
    },
  ), "paciente-demo-1");

  await assert.rejects(
    () => saveHistory("22222222"),
    (error) => error instanceof HttpError && error.status === 409,
  );

  const afterConflict = await db.query("SELECT dni FROM patients WHERE id = $1", ["paciente-demo-1"]);
  assert.equal(afterConflict.rows[0].dni, null, "el DNI en conflicto no se guarda");
  const revisions = await db.query(
    "SELECT 1 FROM clinical_history_revisions WHERE patient_id = $1",
    ["paciente-demo-1"],
  );
  assert.equal(revisions.rows.length, 0, "la transacción se revierte completamente");

  const response = await saveHistory("33333333");
  assert.equal(response.status, 201);
  const afterSuccess = await db.query("SELECT dni FROM patients WHERE id = $1", ["paciente-demo-1"]);
  assert.equal(afterSuccess.rows[0].dni, "33333333");
});
