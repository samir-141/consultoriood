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

async function withDb(t, prefix) {
  const directory = await privateDataDir(prefix);
  process.env.DENTAL_DATA_DIR = directory;
  process.env.NODE_ENV = "test";
  process.env.DENTAL_DEMO_MODE = "true";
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
  const res = await login(new Request(origin + "/api/sesion"), email, password);
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  return cookie;
}

async function findFutureSlot(professionalId = "odonto-a") {
  const { addDays, limaDate } = await import("../../lib/clinic-time.ts");
  const { dailyReservasAvailability } = await import("../../lib/scheduling.ts");
  for (let offset = 1; offset <= 14; offset += 1) {
    const candidateDate = addDays(limaDate(), offset);
    const day = await dailyReservasAvailability(
      new URLSearchParams({ date: candidateDate, serviceId: "evaluacion", professionalId }),
    );
    if (day.slots.length >= 2) return day.slots;
  }
  throw new Error("No se encontraron turnos libres en los próximos 14 días");
}

test("UX-03 (2a): POST /api/reservas/buscar recupera por teléfono completo o últimos 4 dígitos, devuelve 404 uniforme sin PII y emite token válido", async (t) => {
  await withDb(t, "dental-ux03-buscar-");
  const { POST: buscar } = await import("../../app/api/reservas/buscar/route.ts");
  const { hold, patientAppointment } = await import("../../lib/scheduling.ts");

  const [slot] = await findFutureSlot();
  const created = await hold({
    serviceId: "evaluacion",
    date: slot.date,
    time: slot.time,
    professionalId: slot.professionalId,
    name: "Paciente Buscar DNI",
    phone: "987654321",
    dni: "74125896",
    reason: "Dolor molar privado",
    whatsappOptIn: false,
    confirmNow: true,
  });

  const postBuscar = (body) =>
    buscar(
      new Request(origin + "/api/reservas/buscar", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origin },
        body: JSON.stringify(body),
      }),
    );

  // Teléfono completo
  const fullRes = await postBuscar({ dni: "74125896", verification: "987654321" });
  assert.equal(fullRes.status, 200);
  const fullJson = await fullRes.json();
  assert.equal(fullJson.appointment.id, created.appointment.id);
  assert.match(fullJson.token, /^[a-f0-9]{64}$/);
  assert.equal("dni" in fullJson.appointment, false);
  assert.equal("patientPhone" in fullJson.appointment, false);
  assert.equal("reason" in fullJson.appointment, false);
  assert.equal("patientId" in fullJson.appointment, false);

  // Últimos 4 dígitos
  const last4Res = await postBuscar({ dni: "74125896", verification: "4321" });
  assert.equal(last4Res.status, 200);
  const last4Json = await last4Res.json();
  assert.equal(last4Json.appointment.id, created.appointment.id);
  assert.match(last4Json.token, /^[a-f0-9]{64}$/);

  // Token emitido funciona en patientAppointment(token)
  const loaded = await patientAppointment(last4Json.token);
  assert.equal(loaded.id, created.appointment.id);
  assert.equal(loaded.patientName, "Paciente Buscar DNI");

  // Fallo de verificación y DNI inexistente devuelven exactamente el mismo 404 uniforme sin PII
  const wrongPhoneRes = await postBuscar({ dni: "74125896", verification: "0000" });
  const missingDniRes = await postBuscar({ dni: "99999999", verification: "4321" });
  assert.equal(wrongPhoneRes.status, 404);
  assert.equal(missingDniRes.status, 404);
  const wrongBody = await wrongPhoneRes.json();
  const missingBody = await missingDniRes.json();
  assert.deepEqual(wrongBody, missingBody);
  assert.equal(JSON.stringify(wrongBody).includes("Paciente Buscar DNI"), false);
  assert.equal(JSON.stringify(wrongBody).includes("987654321"), false);
});

test("UX-03 (2b): transiciones CONFIRMED -> COMPLETED y CONFIRMED -> NO_SHOW (409 si futura, 200 si ya inició)", async (t) => {
  const db = await withDb(t, "dental-ux03-status-");
  const { POST: postAgenda } = await import("../../app/api/panel/agenda/route.ts");
  const { hold } = await import("../../lib/scheduling.ts");
  const cookie = await loginCookie("odontologia@clinicagd.pe", "DemoDental!101");

  const slots = await findFutureSlot("odonto-a");
  const apptA = await hold({
    serviceId: "evaluacion",
    date: slots[0].date,
    time: slots[0].time,
    professionalId: "odonto-a",
    name: "Paciente Asistio Directo",
    phone: "911222331",
    confirmNow: true,
  });
  const apptB = await hold({
    serviceId: "evaluacion",
    date: slots[1].date,
    time: slots[1].time,
    professionalId: "odonto-a",
    name: "Paciente No Show",
    phone: "911222332",
    confirmNow: true,
  });

  const callStatus = (appointmentId, status) =>
    postAgenda(
      new Request(origin + "/api/panel/agenda", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origin, cookie },
        body: JSON.stringify({ action: "status", appointmentId, status }),
      }),
    );

  // CONFIRMED -> COMPLETED directo ("Asistió")
  const completeRes = await callStatus(apptA.appointment.id, "COMPLETED");
  assert.equal(completeRes.status, 200);
  const completeJson = await completeRes.json();
  assert.equal(completeJson.appointment.status, "COMPLETED");

  // CONFIRMED -> NO_SHOW bloqueado 409 si la cita aún es futura
  const futureNoShowRes = await callStatus(apptB.appointment.id, "NO_SHOW");
  assert.equal(futureNoShowRes.status, 409);

  // Simular que la cita ya inició -> CONFIRMED -> NO_SHOW permitido (200)
  await db.query(
    `UPDATE appointments
        SET starts_at = now() - interval '20 minutes',
            ends_at = now() + interval '10 minutes',
            occupied_until = now() + interval '20 minutes'
      WHERE id = $1`,
    [apptB.appointment.id],
  );
  const startedNoShowRes = await callStatus(apptB.appointment.id, "NO_SHOW");
  assert.equal(startedNoShowRes.status, 200);
  const startedNoShowJson = await startedNoShowRes.json();
  assert.equal(startedNoShowJson.appointment.status, "NO_SHOW");
});

test("UX-03 (2c): versionado optimista, patient_revisions, hold sin DNI y cleanup_duplicates seguro", async (t) => {
  const db = await withDb(t, "dental-ux03-patients-");
  const { POST: postPatients } = await import("../../app/api/panel/pacientes/route.ts");
  const { hold } = await import("../../lib/scheduling.ts");
  const cookie = await loginCookie("admin@clinicagd.pe", "DemoDental!101");

  const callPatients = (body) =>
    postPatients(
      new Request(origin + "/api/panel/pacientes", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: origin, cookie },
        body: JSON.stringify(body),
      }),
    );

  // 1. Alta + patient_revisions + expectedVersion obsoleta -> 409
  const createRes = await callPatients({
    name: "Paciente Versionado",
    phone: "922333444",
    dni: "81234567",
  });
  assert.equal(createRes.status, 201);
  const { patient: created } = await createRes.json();
  assert.equal(created.version, 1);

  const updateRes = await callPatients({
    id: created.id,
    expectedVersion: 1,
    name: "Paciente Versionado Editado",
    phone: "922333445",
    dni: "81234567",
  });
  assert.equal(updateRes.status, 200);
  const { patient: updated } = await updateRes.json();
  assert.equal(updated.version, 2);

  const staleRes = await callPatients({
    id: created.id,
    expectedVersion: 1,
    name: "Edición Obsoleta",
    phone: "922333446",
    dni: "81234567",
  });
  assert.equal(staleRes.status, 409);

  const revisions = await db.query(
    "SELECT version, name, phone FROM patient_revisions WHERE patient_id = $1 ORDER BY version ASC",
    [created.id],
  );
  assert.equal(revisions.rows.length, 2);
  assert.equal(revisions.rows[0].version, 1);
  assert.equal(revisions.rows[1].version, 2);
  assert.equal(revisions.rows[1].name, "Paciente Versionado Editado");

  // 2. hold() sin DNI reutiliza paciente existente por lower(trim(name)) + phone
  const slots = await findFutureSlot("odonto-a");
  await hold({
    serviceId: "evaluacion",
    date: slots[0].date,
    time: slots[0].time,
    professionalId: "odonto-a",
    name: "  Ana   López ",
    phone: "933444555",
    confirmNow: true,
  });
  await hold({
    serviceId: "evaluacion",
    date: slots[1].date,
    time: slots[1].time,
    professionalId: "odonto-a",
    name: "ana lópez",
    phone: "933444555",
    confirmNow: true,
  });
  const matchedNoDni = await db.query(
    "SELECT id FROM patients WHERE phone = $1 AND lower(trim(name)) = 'ana lópez'",
    ["933444555"],
  );
  assert.equal(matchedNoDni.rows.length, 1);

  // 3. cleanup_duplicates elimina duplicados/huérfanos sin borrar pacientes con citas activas o registros clínicos/pagos
  await db.query(`
    INSERT INTO patients (id, name, phone, dni) VALUES
      ('dup-huerfano-1', 'Duplicado Huérfano', '944000111', NULL),
      ('dup-huerfano-2', '  duplicado   huérfano ', '944000111', NULL),
      ('dup-activo-a', 'Duplicado Con Cita', '944000222', NULL),
      ('dup-activo-b', 'Duplicado Con Cita', '944000222', NULL),
      ('dup-clinico-a', 'Duplicado Clínico', '944000333', NULL),
      ('dup-clinico-b', 'Duplicado Clínico', '944000333', NULL),
      ('dup-pago-a', 'Duplicado Pago', '944000444', NULL),
      ('dup-pago-b', 'Duplicado Pago', '944000444', NULL),
      ('xss-huerfano', '<img src=x onerror=1>', '944000555', NULL),
      ('xss-con-cancelada', 'Paciente <img src=x>', '944000666', NULL)
  `);
  // dup-activo-a tiene cita activa CONFIRMED; dup-activo-b es duplicado huérfano
  await db.query(`
    INSERT INTO appointments (id, patient_id, service_id, service_name, professional_id, professional_name,
      starts_at, ends_at, occupied_until, price_cents, status)
    VALUES ('cita-dup-activa', 'dup-activo-a', 'evaluacion', 'Evaluación dental', 'odonto-a', 'Edu Gómez Delgado',
      now() + interval '3 days', now() + interval '3 days 30 minutes', now() + interval '3 days 40 minutes', 8000, 'CONFIRMED')
  `);
  // xss-con-cancelada tiene una cita cancelada + asignación (simula caso QA-F01 sin que crashee FK 23503)
  await db.query(`
    INSERT INTO appointments (id, patient_id, service_id, service_name, professional_id, professional_name,
      starts_at, ends_at, occupied_until, price_cents, status)
    VALUES ('cita-xss-cancelada', 'xss-con-cancelada', 'evaluacion', 'Evaluación dental', 'odonto-a', 'Edu Gómez Delgado',
      now() + interval '4 days', now() + interval '4 days 30 minutes', now() + interval '4 days 40 minutes', 8000, 'CANCELLED')
  `);
  await db.query("INSERT INTO patient_assignments VALUES ('xss-con-cancelada', 'odonto-a')");
  // dup-clinico-a y dup-clinico-b ambos tienen registro clínico (no deben borrarse)
  await db.query("INSERT INTO clinical_histories (patient_id) VALUES ('dup-clinico-a'), ('dup-clinico-b')");
  // dup-pago-a tiene pago manual (no debe borrarse); dup-pago-b es huérfano (se puede limpiar)
  await db.query(`
    INSERT INTO manual_payments (id, patient_id, entered_by, amount_cents, method, reference, reference_key)
    VALUES ('pago-dup-a', 'dup-pago-a', 'demo-admin', 1000, 'YAPE', 'UX03-DUP-PAGO', 'ux03duppago')
  `);

  const cleanupRes = await callPatients({ action: "cleanup_duplicates" });
  assert.equal(cleanupRes.status, 200);
  const cleanupJson = await cleanupRes.json();
  // Se esperan 4 eliminados: 1 de dup-huerfano, dup-activo-b, dup-pago-b, y xss-huerfano
  assert.equal(cleanupJson.deletedCount, 4);

  const remaining = await db.query(
    `SELECT id FROM patients WHERE id IN (
      'dup-huerfano-1', 'dup-huerfano-2', 'dup-activo-a', 'dup-activo-b',
      'dup-clinico-a', 'dup-clinico-b', 'dup-pago-a', 'dup-pago-b',
      'xss-huerfano', 'xss-con-cancelada'
    ) ORDER BY id`,
  );
  const remainingIds = remaining.rows.map((r) => r.id);
  assert.equal(remainingIds.includes("dup-activo-a"), true);
  assert.equal(remainingIds.includes("dup-activo-b"), false);
  assert.equal(remainingIds.includes("dup-clinico-a"), true);
  assert.equal(remainingIds.includes("dup-clinico-b"), true);
  assert.equal(remainingIds.includes("dup-pago-a"), true);
  assert.equal(remainingIds.includes("dup-pago-b"), false);
  assert.equal(remainingIds.includes("xss-huerfano"), false);
  assert.equal(remainingIds.includes("xss-con-cancelada"), true);
  assert.equal(
    remainingIds.filter((id) => id === "dup-huerfano-1" || id === "dup-huerfano-2").length,
    1,
  );
});
