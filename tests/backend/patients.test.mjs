import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

async function privateDataDir() {
  const base = path.join(tmpdir(), "opencode");
  await mkdir(base, { recursive: true });
  return mkdtemp(path.join(base, "dental-be01-"));
}

test("BE-01: alta y edición rechazan DNI duplicado sin borrar registros", async (t) => {
  const directory = await privateDataDir();
  process.env.DENTAL_DATA_DIR = directory;
  process.env.NODE_ENV = "test";
  process.env.DENTAL_DEMO_MODE = "true";

  const { getDb } = await import("../../lib/db.ts");
  const { savePatient } = await import("../../lib/patients.ts");
  const { HttpError } = await import("../../lib/http.ts");
  const db = await getDb();
  t.after(async () => {
    await db.close();
    await rm(directory, { recursive: true, force: true });
  });

  const isConflict = (error) => error instanceof HttpError && error.status === 409;

  const first = await savePatient(db, {
    name: "Paciente sintético A", phone: "900000001", email: null,
    dni: "11111111", birthDate: null, dniProvided: true,
  });
  const second = await savePatient(db, {
    name: "Paciente sintético B", phone: "900000002", email: null,
    dni: "22222222", birthDate: null, dniProvided: true,
  });
  assert.equal(first.created, true);
  assert.equal(second.created, true);

  await assert.rejects(() => savePatient(db, {
    id: second.patient.id,
    name: "Paciente sintético B", phone: "900000002", email: null,
    dni: "11111111", birthDate: null, dniProvided: true,
  }), isConflict);

  const afterConflict = await db.query("SELECT dni FROM patients WHERE id = $1", [second.patient.id]);
  assert.equal(afterConflict.rows[0].dni, "22222222");

  await assert.rejects(() => savePatient(db, {
    name: "Paciente sintético C", phone: "900000003", email: null,
    dni: "11111111", birthDate: null, dniProvided: true,
  }), isConflict);

  await db.query(`
    INSERT INTO appointments
      (id, patient_id, service_id, service_name, professional_id, professional_name,
       starts_at, ends_at, occupied_until, price_cents, status, dni)
    VALUES ($1,$2,'evaluacion','Evaluación dental','odonto-local','Profesional local',$3,$4,$5,8000,'CONFIRMED','22222222')
  `, [
    "cita-local-be01", second.patient.id,
    new Date("2030-01-01T09:00:00Z"), new Date("2030-01-01T09:30:00Z"), new Date("2030-01-01T09:45:00Z"),
  ]);

  const updated = await savePatient(db, {
    id: second.patient.id,
    name: "Paciente sintético B", phone: "900000002", email: null,
    dni: "33333333", birthDate: null, dniProvided: true,
  });
  assert.equal(updated.created, false);
  assert.equal(updated.patient.dni, "33333333");

  const appointment = await db.query("SELECT dni FROM appointments WHERE id = $1", ["cita-local-be01"]);
  assert.equal(appointment.rows[0].dni, "33333333");

  await savePatient(db, {
    id: first.patient.id,
    name: "Paciente sintético A", phone: "900000009", email: null,
    dni: null, birthDate: null, dniProvided: false,
  });
  const preserved = await db.query("SELECT dni, phone FROM patients WHERE id = $1", [first.patient.id]);
  assert.equal(preserved.rows[0].dni, "11111111");
  assert.equal(preserved.rows[0].phone, "900000009");
});
