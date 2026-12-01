import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

async function privateDataDir() {
  const base = path.join(tmpdir(), "opencode");
  await mkdir(base, { recursive: true });
  return mkdtemp(path.join(base, "dental-booking-limits-"));
}

test("SEC-05 / BE-01: topes diarios y activos serializados, reutilización de paciente e idempotencia", async (t) => {
  const directory = await privateDataDir();
  process.env.DENTAL_DATA_DIR = directory;
  process.env.NODE_ENV = "test";
  process.env.DENTAL_DEMO_MODE = "true";
  delete process.env.TRUSTED_PROXY_HEADERS;
  delete process.env.VERCEL;
  globalThis.dentalRequestWindows = new Map();

  const { getDb } = await import("../../lib/db.ts");
  const { addDays, limaDate, atLima } = await import("../../lib/clinic-time.ts");
  const { dailyReservasAvailability, hold } = await import("../../lib/scheduling.ts");
  const { HttpError } = await import("../../lib/http.ts");
  const { POST: postBooking } = await import("../../app/api/reservas/route.ts");
  const db = await getDb();
  t.after(async () => {
    await db.close();
    delete globalThis.dentalDatabase101;
    await rm(directory, { recursive: true, force: true });
  });

  const slots = [];
  for (let offset = 1; offset <= 90 && slots.length < 15; offset += 1) {
    const date = addDays(limaDate(), offset);
    const day = await dailyReservasAvailability(new URLSearchParams({
      date,
      serviceId: "evaluacion",
      professionalId: "odonto-a",
    }));
    if (day.slots[0]) slots.push(day.slots[0]);
  }
  assert.equal(slots.length, 15, "Se necesitan quince turnos futuros para los casos de límite");

  const inputFor = (slot, person) => ({
    serviceId: "evaluacion",
    date: slot.date,
    time: slot.time,
    professionalId: slot.professionalId,
    name: person.name,
    phone: person.phone,
    dni: person.dni,
    email: person.email,
    confirmNow: true,
  });
  const request = (slot, person, idempotencyKey = null) => hold(inputFor(slot, person), idempotencyKey);
  const appointmentPatientId = async (appointmentId) => {
    const { rows } = await db.query("SELECT patient_id AS id FROM appointments WHERE id = $1", [appointmentId]);
    return rows[0]?.id;
  };
  const countForDni = async (dni) => {
    const { rows } = await db.query("SELECT count(*)::int AS count FROM patients WHERE dni = $1", [dni]);
    return rows[0].count;
  };
  const conflict409 = (error) => error instanceof HttpError && error.status === 409;

  // Una reserva recurrente usa la coincidencia DNI + teléfono y no modifica los datos guardados.
  const recurrent = { dni: "10000001", phone: "966000001", name: "Paciente Recurrente", email: "guardado@example.test" };
  const first = await request(slots[0], recurrent);
  const patientId = await appointmentPatientId(first.appointment.id);
  await db.query("UPDATE appointments SET created_at = $1 WHERE id = $2", [atLima(addDays(limaDate(), -1)), first.appointment.id]);
  const repeated = await request(slots[1], {
    ...recurrent,
    name: "Nombre Enviado Distinto",
    email: "cambio@example.test",
  });
  assert.equal(await appointmentPatientId(repeated.appointment.id), patientId);
  const unchanged = await db.query("SELECT name, phone, email FROM patients WHERE id = $1", [patientId]);
  assert.deepEqual(unchanged.rows[0], {
    name: recurrent.name,
    phone: recurrent.phone,
    email: recurrent.email,
  });

  // Mismo DNI con otro teléfono conserva el comportamiento vigente y crea una segunda ficha.
  await db.query("UPDATE appointments SET status = 'CANCELLED', created_at = $1 WHERE id = $2", [atLima(addDays(limaDate(), -1)), repeated.appointment.id]);
  const secondRecord = await request(slots[2], {
    dni: recurrent.dni,
    phone: "966000010",
    name: "Paciente Mismo DNI Otro Teléfono",
  });
  assert.notEqual(await appointmentPatientId(secondRecord.appointment.id), patientId);
  assert.equal(await countForDni(recurrent.dni), 2);

  // El tope por DNI se evalúa sobre citas activas aunque el DNI esté en dos fichas.
  await db.query("UPDATE appointments SET created_at = $1 WHERE id = $2", [atLima(addDays(limaDate(), -1)), secondRecord.appointment.id]);
  await assert.rejects(() => request(slots[3], recurrent), (error) =>
    conflict409(error) && /máximo de citas activas/i.test(error.message));
  assert.equal(await countForDni(recurrent.dni), 2, "El rechazo no crea una ficha adicional");

  // El tope diario usa el día local de creación y se aplica aunque el turno pedido sea otro día.
  const dailyDni = "10000002";
  await request(slots[4], { dni: dailyDni, phone: "966000002", name: "Paciente Límite Diario" });
  const dailyLimitResponse = await postBooking(new Request("http://127.0.0.1:3410/api/reservas", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:3410" },
    body: JSON.stringify(inputFor(slots[5], {
      dni: dailyDni,
      phone: "966000002",
      name: "Paciente Límite Diario",
    })),
  }));
  assert.equal(dailyLimitResponse.status, 409);
  const dailyLimitBody = await dailyLimitResponse.json();
  assert.match(dailyLimitBody.error, /una reserva por día/i);
  await assert.rejects(() => request(slots[5], {
    dni: dailyDni,
    phone: "966000002",
    name: "Paciente Límite Diario",
  }), (error) => conflict409(error) && /una reserva por día/i.test(error.message));

  // El mismo teléfono puede pertenecer a personas distintas, pero no superar dos citas activas.
  const familyA = await request(slots[6], { dni: "10000003", phone: "987654321", name: "Familiar A" });
  const familyB = await request(slots[7], { dni: "10000004", phone: "987 654 321", name: "Familiar B" });
  assert.notEqual(await appointmentPatientId(familyA.appointment.id), await appointmentPatientId(familyB.appointment.id));
  await assert.rejects(() => request(slots[8], {
    dni: "10000005",
    phone: "+51-987-654-321",
    name: "Tercera Persona",
  }), (error) => conflict409(error) && /máximo de citas activas/i.test(error.message));
  assert.equal(await countForDni("10000005"), 0, "El rechazo no crea un paciente para la variante formateada");

  // Dos números distintos no se agrupan aunque cada uno tenga variantes de formato.
  await request(slots[9], { dni: "10000010", phone: "987654322", name: "Teléfono Distinto A" });
  await request(slots[10], { dni: "10000011", phone: "+51 987-654-322", name: "Teléfono Distinto B" });

  // Dos operaciones simultáneas no pueden superar el tope telefónico cuando queda un cupo.
  const concurrentPhone = "966000006";
  await request(slots[11], { dni: "10000006", phone: concurrentPhone, name: "Paciente Previo" });
  const concurrentResults = await Promise.allSettled([
    request(slots[12], { dni: "10000007", phone: concurrentPhone, name: "Concurrente A" }),
    request(slots[13], { dni: "10000008", phone: concurrentPhone, name: "Concurrente B" }),
  ]);
  assert.equal(concurrentResults.filter((result) => result.status === "fulfilled").length, 1);
  const rejectedConcurrent = concurrentResults.find((result) => result.status === "rejected");
  assert.ok(rejectedConcurrent);
  assert.equal(conflict409(rejectedConcurrent.reason), true);
  const concurrentCount = await db.query("SELECT count(*)::int AS count FROM patients WHERE phone = $1", [concurrentPhone]);
  assert.equal(concurrentCount.rows[0].count, 2);

  // confirmNow sigue confirmando en un paso y los reintentos idempotentes devuelven la misma cita.
  const key = "fa21755b-aade-4a28-9e26-5d896fdb852f";
  const idempotentPerson = { dni: "10000009", phone: "966000009", name: "Paciente Idempotente" };
  const confirmed = await request(slots[14], idempotentPerson, key);
  assert.equal(confirmed.appointment.status, "CONFIRMED");
  const retry = await request(slots[14], idempotentPerson, key);
  assert.equal(retry.appointment.id, confirmed.appointment.id);
  const assignments = await db.query("SELECT count(*)::int AS count FROM patient_assignments WHERE patient_id = $1 AND professional_id = 'odonto-a'", [await appointmentPatientId(confirmed.appointment.id)]);
  assert.equal(assignments.rows[0].count, 1);
});
