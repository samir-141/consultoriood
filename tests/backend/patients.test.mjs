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
    delete globalThis.dentalDatabase101;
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

test("Base de clientes: reserva sin correo guarda DNI/síntomas y reutiliza cliente si coincide DNI y teléfono", async (t) => {
  const directory = await privateDataDir();
  process.env.DENTAL_DATA_DIR = directory;
  process.env.NODE_ENV = "test";
  process.env.DENTAL_DEMO_MODE = "true";

  const { getDb } = await import("../../lib/db.ts");
  const { addDays, limaDate } = await import("../../lib/clinic-time.ts");
  const { dailyReservasAvailability, hold } = await import("../../lib/scheduling.ts");
  const { login } = await import("../../lib/auth.ts");
  const { GET: getPatients } = await import("../../app/api/panel/pacientes/route.ts");
  const db = await getDb();
  t.after(async () => {
    await db.close();
    delete globalThis.dentalDatabase101;
    await rm(directory, { recursive: true, force: true });
  });

  let freeSlots = [];
  for (let offset = 1; offset <= 14; offset += 1) {
    const candidateDate = addDays(limaDate(), offset);
    const dayData = await dailyReservasAvailability(
      new URLSearchParams({ date: candidateDate, serviceId: "evaluacion", professionalId: "odonto-a" }),
    );
    if (dayData.slots.length >= 3) {
      freeSlots = dayData.slots;
      break;
    }
  }
  assert.ok(freeSlots.length >= 3, "Debe haber al menos 3 turnos libres en los próximos 14 días");

  // TASK-002: conserva la fecha de la primera cita para simular otro día entre reservas.
  const firstBooking = await hold({
    serviceId: "evaluacion",
    date: freeSlots[0].date,
    time: freeSlots[0].time,
    professionalId: freeSlots[0].professionalId,
    name: "Paciente Cliente Uno",
    phone: "966123123",
    dni: "45524564",
    reason: "Sensibilidad al frío en molar inferior",
    whatsappOptIn: true,
    confirmNow: true,
  });
  // TASK-002: simula el paso del tiempo para no activar el tope diario en esta prueba heredada.
  await db.query("UPDATE appointments SET created_at = created_at - interval '1 day' WHERE id = $1", [firstBooking.appointment.id]);

  // TASK-002: guarda la segunda cita para poder simular un día distinto antes de la tercera.
  const secondBooking = await hold({
    serviceId: "evaluacion",
    date: freeSlots[1].date,
    time: freeSlots[1].time,
    professionalId: freeSlots[1].professionalId,
    name: "Paciente Cliente Uno",
    phone: "966123123",
    dni: "45524564",
    reason: "Control posterior",
    whatsappOptIn: true,
    confirmNow: true,
  });
  // TASK-002: simula el paso del tiempo para no activar el tope diario en esta prueba heredada.
  await db.query("UPDATE appointments SET created_at = created_at - interval '1 day' WHERE id = $1", [secondBooking.appointment.id]);

  const samePatientRows = await db.query("SELECT id, name, phone, email, dni FROM patients WHERE dni = $1", ["45524564"]);
  assert.equal(samePatientRows.rows.length, 1);
  assert.equal(samePatientRows.rows[0].email, null);

  // TASK-002: la primera cita ya terminó para que la tercera no active el tope de citas activas.
  await db.query("UPDATE appointments SET status = 'COMPLETED' WHERE id = $1", [firstBooking.appointment.id]);
  await hold({
    serviceId: "evaluacion",
    date: freeSlots[2].date,
    time: freeSlots[2].time,
    professionalId: freeSlots[2].professionalId,
    name: "Nombre Diferente",
    phone: "966999888",
    dni: "45524564",
    reason: "Otro teléfono",
    whatsappOptIn: false,
    confirmNow: true,
  });

  const unchanged = await db.query("SELECT name, phone FROM patients WHERE id = $1", [samePatientRows.rows[0].id]);
  assert.equal(unchanged.rows[0].name, "Paciente Cliente Uno");
  assert.equal(unchanged.rows[0].phone, "966123123");

  const loginRes = await login(new Request("http://127.0.0.1:3323/api/sesion"), "admin@clinicagd.pe", "DemoDental!101");
  const cookie = loginRes.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const directoryRes = await getPatients(new Request("http://127.0.0.1:3323/api/panel/pacientes?q=45524564", {
    headers: { cookie },
  }));
  assert.equal(directoryRes.status, 200);
  const payload = await directoryRes.json();
  const primary = payload.patients.find((p) => p.id === samePatientRows.rows[0].id);
  assert.ok(primary);
  assert.equal(primary.latestReason, "Control posterior");
  assert.equal(primary.appointmentCount, 2);
});
