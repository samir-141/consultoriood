import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const origin = "http://127.0.0.1:3325";

async function setupDb(t, prefix = "dental-mejoras-") {
  const base = path.join(tmpdir(), "opencode");
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(path.join(base, prefix));
  process.env.DENTAL_DATA_DIR = dir;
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
    await rm(dir, { recursive: true, force: true });
  });
  return db;
}

async function loginCookie(email) {
  const { login } = await import("../../lib/auth.ts");
  const res = await login(new Request(origin + "/api/sesion"), email, "DemoDental!101");
  assert.equal(res.status, 200);
  return res.headers.get("set-cookie").split(";")[0];
}

function nextWorkingDay(offsetDays = 2) {
  const now = new Date(Date.now() + offsetDays * 86_400_000);
  if (now.getUTCDay() === 0) now.setUTCDate(now.getUTCDate() + 1);
  return now.toISOString().slice(0, 10);
}

test("Catálogo expone exactamente los 7 servicios solicitados", async (t) => {
  await setupDb(t, "dental-7-svcs-");
  const { getPublicServices } = await import("../../lib/catalog-store.ts");
  const ids = (await getPublicServices()).map((s) => s.id);
  assert.deepEqual(ids, [
    "consulta",
    "limpieza",
    "ortodoncia",
    "endodoncia",
    "restauraciones",
    "protesis",
    "blanqueamiento",
  ]);
});

test("Agenda: intervalos de 15m (Hora A -> Hora B), observaciones, solapamientos, odontólogo y Asistió/No asistió", async (t) => {
  await setupDb(t, "dental-agenda-15m-");
  const reception = await loginCookie("recepcion@clinicagd.pe");
  const dentist = await loginCookie("odontologia@clinicagd.pe");
  const { POST: postAgenda } = await import("../../app/api/panel/agenda/route.ts");

  const day = nextWorkingDay(3);
  const callAgenda = (cookie, body) =>
    postAgenda(
      new Request(origin + "/api/panel/agenda", {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );

  // Recepción crea cita de 09:15 a 10:00 (45 min) con observaciones
  const res1 = await callAgenda(reception, {
    action: "create",
    patientId: "paciente-demo-1",
    serviceId: "consulta",
    professionalId: "odonto-a",
    date: day,
    time: "09:15",
    endTime: "10:00",
    reason: "Paciente prefiere atención temprana",
  });
  assert.equal(res1.status, 200);
  const { appointment: a1 } = await res1.json();
  assert.equal(a1.time, "09:15");
  assert.equal(a1.endTime, "10:00");
  assert.equal(a1.reason, "Paciente prefiere atención temprana");

  // Rechaza hora no alineada a 15 minutos
  const badStep = await callAgenda(reception, {
    action: "create",
    patientId: "paciente-demo-1",
    serviceId: "consulta",
    professionalId: "odonto-a",
    date: day,
    time: "10:05",
    endTime: "10:35",
  });
  assert.equal(badStep.status, 409);

  // Rechaza solapamiento contra 09:15-10:00
  const overlap = await callAgenda(reception, {
    action: "create",
    patientId: "paciente-demo-1",
    serviceId: "limpieza",
    professionalId: "odonto-a",
    date: day,
    time: "09:45",
    endTime: "10:30",
  });
  assert.equal(overlap.status, 409);

  // Odontólogo programa cita en su propia agenda (para coordinación con asistente)
  const dentCreate = await callAgenda(dentist, {
    action: "create",
    patientId: "paciente-demo-1",
    serviceId: "endodoncia",
    professionalId: "odonto-a",
    date: day,
    time: "10:00",
    endTime: "11:15",
    reason: "Control de endodoncia para asistente",
  });
  assert.equal(dentCreate.status, 200);
  const { appointment: a2 } = await dentCreate.json();
  assert.equal(a2.time, "10:00");
  assert.equal(a2.endTime, "11:15");

  // Odontólogo no puede crear en agenda de otro profesional
  const dentDenied = await callAgenda(dentist, {
    action: "create",
    patientId: "paciente-demo-1",
    serviceId: "consulta",
    professionalId: "odonto-b",
    date: day,
    time: "11:30",
    endTime: "12:00",
  });
  assert.equal(dentDenied.status, 403);

  // Modelo directo Asistió (CONFIRMED -> COMPLETED)
  const attended = await callAgenda(reception, {
    action: "status",
    appointmentId: a1.id,
    status: "COMPLETED",
  });
  assert.equal(attended.status, 200);
  assert.equal((await attended.json()).appointment.status, "COMPLETED");
});

test("Recepción no cobra: Pagos y Cobros devuelven 403 para RECEPCION", async (t) => {
  await setupDb(t, "dental-no-cobra-");
  const reception = await loginCookie("recepcion@clinicagd.pe");
  const { GET: getPagos, POST: postPagos } = await import("../../app/api/panel/pagos/route.ts");
  const { GET: getCobros, POST: postCobros } = await import("../../app/api/panel/cobros/route.ts");
  const { GET: getOpciones } = await import("../../app/api/panel/cobros/opciones/route.ts");

  assert.equal((await getPagos(new Request(origin + "/api/panel/pagos", { headers: { cookie: reception } }))).status, 403);
  assert.equal((await postPagos(new Request(origin + "/api/panel/pagos", {
    method: "POST", headers: { cookie: reception, origin, "content-type": "application/json" },
    body: JSON.stringify({ action: "register" }),
  }))).status, 403);
  assert.equal((await getCobros(new Request(origin + "/api/panel/cobros", { headers: { cookie: reception } }))).status, 403);
  assert.equal((await getOpciones(new Request(origin + "/api/panel/cobros/opciones", { headers: { cookie: reception } }))).status, 403);
  assert.equal((await postCobros(new Request(origin + "/api/panel/cobros", {
    method: "POST",
    headers: { cookie: reception, origin, "content-type": "application/json", "x-payment-action": "register" },
    body: JSON.stringify({ action: "register" }),
  }))).status, 403);
});

test("Pacientes: registro de menor con apoderado y asignación directa de doctor", async (t) => {
  await setupDb(t, "dental-menor-");
  const reception = await loginCookie("recepcion@clinicagd.pe");
  const { POST: postPatient, GET: getPatients } = await import("../../app/api/panel/pacientes/route.ts");

  // Menor sin apoderado falla con 400
  const missingGuardian = await postPatient(new Request(origin + "/api/panel/pacientes", {
    method: "POST",
    headers: { cookie: reception, origin, "content-type": "application/json" },
    body: JSON.stringify({
      name: "Niño Prueba",
      phone: "999111222",
      birthDate: "2018-05-10",
      isMinor: true,
    }),
  }));
  assert.equal(missingGuardian.status, 400);

  // Menor por birthDate con isMinor=false también se rechaza
  const bypassMinor = await postPatient(new Request(origin + "/api/panel/pacientes", {
    method: "POST",
    headers: { cookie: reception, origin, "content-type": "application/json" },
    body: JSON.stringify({
      name: "Niño Prueba",
      phone: "999111222",
      birthDate: "2018-05-10",
      isMinor: false,
    }),
  }));
  assert.equal(bypassMinor.status, 400);

  // Menor con apoderado y doctor asignado se guarda completo
  const created = await postPatient(new Request(origin + "/api/panel/pacientes", {
    method: "POST",
    headers: { cookie: reception, origin, "content-type": "application/json" },
    body: JSON.stringify({
      name: "Niño Prueba",
      phone: "999111222",
      birthDate: "2018-05-10",
      isMinor: true,
      guardianName: "Madre Prueba",
      guardianDni: "44556677",
      guardianPhone: "988776655",
      professionalId: "odonto-a",
    }),
  }));
  assert.equal(created.status, 201);
  const body = await created.json();
  assert.equal(body.patient.isMinor, true);
  assert.equal(body.patient.guardianName, "Madre Prueba");
  assert.equal(body.patient.guardianDni, "44556677");
  assert.equal(body.patient.guardianPhone, "988776655");
  assert.deepEqual(body.patient.assignedProfessionalIds, ["odonto-a"]);

  const listed = await getPatients(new Request(origin + "/api/panel/pacientes?q=Niño", {
    headers: { cookie: reception },
  }));
  assert.equal(listed.status, 200);
  const found = (await listed.json()).patients[0];
  assert.equal(found.isMinor, true);
  assert.equal(found.guardianName, "Madre Prueba");
});
