import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

async function withDb(t) {
  const base = path.join(tmpdir(), "opencode");
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, "dental-catalog-"));
  process.env.DENTAL_DATA_DIR = directory;
  process.env.NODE_ENV = "test";
  process.env.DENTAL_DEMO_MODE = "false";
  const { getDb } = await import("../../lib/db.ts");
  const db = await getDb();
  t.after(async () => {
    await db.close();
    delete globalThis.dentalDatabase101;
    await rm(directory, { recursive: true, force: true });
  });
  return db;
}

const isStatus = (status) => (error) => error?.name === "Error" && error.status === status;

test("T1: semilla idempotente y sin pisar precios editados", async (t) => {
  const db = await withDb(t);
  const { services } = await import("../../config/site.ts");
  const { seedCatalog } = await import("../../lib/catalog-schema.ts");
  const { updateService, getAdminServices } = await import("../../lib/catalog-store.ts");

  const count = async () => Number((await db.query("SELECT count(*)::int AS n FROM services")).rows[0].n);
  assert.equal(await count(), services.length);

  await updateService("consulta", { priceCents: 9500 }, "u1");
  await seedCatalog(db);
  await seedCatalog(db);
  assert.equal(await count(), services.length);
  const consulta = (await getAdminServices()).find((s) => s.id === "consulta");
  assert.equal(consulta.priceCents, 9500);
});

test("T1: historial solo si el precio realmente cambia", async (t) => {
  await withDb(t);
  const { updateService, getServicePriceHistory } = await import("../../lib/catalog-store.ts");

  await updateService("limpieza", { name: "Limpieza dental profunda", duration: 50 }, "u1");
  assert.equal((await getServicePriceHistory("limpieza")).length, 0);

  await updateService("limpieza", { priceCents: 12000 }, "u1"); // mismo precio
  assert.equal((await getServicePriceHistory("limpieza")).length, 0);

  const updated = await updateService("limpieza", { priceCents: 13000 }, "dentista-1");
  assert.equal(updated.priceCents, 13000);
  assert.equal(updated.updatedBy, "dentista-1");
  const history = await getServicePriceHistory("limpieza");
  assert.equal(history.length, 1);
  assert.equal(history[0].oldPriceCents, 12000);
  assert.equal(history[0].newPriceCents, 13000);
  assert.equal(history[0].changedBy, "dentista-1");
});

test("T1: updateService valida la entrada y no deja cambios parciales", async (t) => {
  await withDb(t);
  const { updateService, getAdminServices, getServicePriceHistory } = await import("../../lib/catalog-store.ts");

  for (const bad of [
    { priceCents: -1 }, { priceCents: 10.5 }, { priceCents: "100" }, { priceCents: 1_000_000_000 },
    { name: "   " }, { name: 5 }, { duration: 0 }, { duration: -5 }, { duration: 1.5 },
    { active: "si" }, { costCents: 5 }, {},
  ]) {
    await assert.rejects(() => updateService("restauraciones", bad, "u1"), isStatus(400), JSON.stringify(bad));
  }
  await assert.rejects(() => updateService("restauraciones", { name: "X", priceCents: -1 }, "u1"), isStatus(400));
  await assert.rejects(() => updateService("no-existe", { priceCents: 100 }, "u1"), isStatus(404));
  await assert.rejects(() => updateService("restauraciones", { priceCents: 100 }, ""), isStatus(400));

  const restauraciones = (await getAdminServices()).find((s) => s.id === "restauraciones");
  assert.equal(restauraciones.name, "Restauraciones");
  assert.equal(restauraciones.priceCents, 14000);
  assert.equal((await getServicePriceHistory("restauraciones")).length, 0);

  const free = await updateService("restauraciones", { priceCents: 0 }, "u1");
  assert.equal(free.priceCents, 0);
});

test("T1: lectura pública solo activos; admin incluye inactivos", async (t) => {
  await withDb(t);
  const { updateService, getPublicServices, getAdminServices, findPublicService } = await import("../../lib/catalog-store.ts");

  await updateService("restauraciones", { active: false }, "u1");
  assert.deepEqual((await getPublicServices()).map((s) => s.id), ["consulta", "limpieza", "ortodoncia", "endodoncia", "protesis", "blanqueamiento"]);
  assert.equal((await getAdminServices()).length, 7);
  assert.equal(await findPublicService("restauraciones"), null);
  assert.equal((await findPublicService("restauraciones", { includeInactive: true })).id, "restauraciones");
});

test("T1: PublicService expone solo campos permitidos", async (t) => {
  const db = await withDb(t);
  const { getPublicServices } = await import("../../lib/catalog-store.ts");

  // Simula una futura columna de costo: no debe filtrarse por la API pública.
  await db.exec("ALTER TABLE services ADD COLUMN IF NOT EXISTS cost_cents integer NOT NULL DEFAULT 4321");
  const allowed = ["description", "duration", "icon", "id", "intent", "name", "priceCents", "visit"];
  const list = await getPublicServices();
  assert.ok(list.length > 0);
  for (const service of list) {
    assert.deepEqual(Object.keys(service).sort(), allowed);
    assert.ok(!JSON.stringify(service).includes("4321"));
  }
});

test("T1: fallback a config/site.ts si la tabla está vacía o falla, sin lanzar", async (t) => {
  const db = await withDb(t);
  const { services } = await import("../../config/site.ts");
  const { getPublicServices, getAdminServices, findPublicService } = await import("../../lib/catalog-store.ts");
  const originalError = console.error;
  console.error = () => {};
  t.after(() => { console.error = originalError; });

  await db.exec("DELETE FROM service_price_history; DELETE FROM services;");
  assert.deepEqual((await getPublicServices()).map((s) => [s.id, s.priceCents]), services.map((s) => [s.id, s.priceCents]));
  assert.equal((await getAdminServices()).length, services.length);
  assert.equal((await findPublicService("limpieza")).duration, 45);

  await db.exec("DROP TABLE service_price_history; DROP TABLE services;");
  assert.equal((await getPublicServices()).length, services.length);
});

test("T1: la reserva usa el precio editado y la cita conserva el precio al reservar", async (t) => {
  const db = await withDb(t);
  const { updateService } = await import("../../lib/catalog-store.ts");
  const { hold } = await import("../../lib/scheduling.ts");
  const { addDays, limaDate } = await import("../../lib/clinic-time.ts");

  await updateService("consulta", { priceCents: 9900 }, "u1");
  let date = addDays(limaDate(), 7);
  while (new Date(`${date}T12:00:00Z`).getUTCDay() === 0) date = addDays(date, 1);
  const result = await hold({
    serviceId: "consulta", professionalId: "odonto-a", date, time: "10:00",
    name: "Paciente sintético", phone: "900000111", confirmNow: true,
  });
  const appointment = result.appointment ?? result;
  assert.equal(appointment.priceCents, 9900);

  await updateService("consulta", { priceCents: 15000 }, "u1");
  const stored = await db.query("SELECT price_cents FROM appointments WHERE service_id = 'consulta'");
  assert.equal(stored.rows[0].price_cents, 9900);
});

test("T4: un fallo de BD que no es esquema ausente se propaga y no resucita servicios inactivos", async (t) => {
  const db = await withDb(t);
  const { updateService, getPublicServices, getAdminServices, findPublicService } = await import("../../lib/catalog-store.ts");
  const originalError = console.error;
  console.error = () => {};
  t.after(() => { console.error = originalError; });

  await updateService("restauraciones", { active: false }, "u1");
  assert.deepEqual((await getPublicServices()).map((s) => s.id), ["consulta", "limpieza", "ortodoncia", "endodoncia", "protesis", "blanqueamiento"]);

  // Caída transitoria: el SELECT del catálogo falla con un error que NO es "tabla inexistente".
  const query = db.query.bind(db);
  db.query = async (sql, ...rest) => {
    if (typeof sql === "string" && sql.includes("FROM services")) {
      throw Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01" });
    }
    return query(sql, ...rest);
  };
  t.after(() => { delete db.query; });

  await assert.rejects(getPublicServices(), /terminating connection/);
  await assert.rejects(getAdminServices(), /terminating connection/);
  await assert.rejects(findPublicService("restauraciones", { includeInactive: true }), /terminating connection/);
  // Un error sin código tampoco activa el fallback.
  db.query = async () => { throw new Error("boom"); };
  await assert.rejects(findPublicService("consulta"), /boom/);
});

test("T4: hold relee precio y duración dentro de la transacción de escritura", async (t) => {
  const db = await withDb(t);
  const { updateService } = await import("../../lib/catalog-store.ts");
  const { hold } = await import("../../lib/scheduling.ts");
  const { addDays, limaDate } = await import("../../lib/clinic-time.ts");

  let date = addDays(limaDate(), 7);
  while (new Date(`${date}T12:00:00Z`).getUTCDay() === 0) date = addDays(date, 1);

  // Edición concurrente: ocurre después de la lectura previa de hold y justo antes de su transacción.
  const transaction = db.transaction.bind(db);
  let edited = false;
  db.transaction = async (callback) => {
    if (!edited) {
      edited = true;
      await updateService("limpieza", { priceCents: 17700, duration: 30 }, "u1");
    }
    return transaction(callback);
  };
  t.after(() => { delete db.transaction; });

  const result = await hold({
    serviceId: "limpieza", professionalId: "odonto-a", date, time: "10:00",
    name: "Paciente sintético", phone: "900000222", confirmNow: true,
  });
  const appointment = result.appointment ?? result;
  assert.equal(appointment.priceCents, 17700);
  const stored = await db.query("SELECT price_cents, starts_at, ends_at FROM appointments WHERE service_id = 'limpieza'");
  assert.equal(stored.rows[0].price_cents, 17700);
  assert.equal((new Date(stored.rows[0].ends_at) - new Date(stored.rows[0].starts_at)) / 60_000, 30);

  // Si el servicio se desactiva en esa misma ventana, la reserva se rechaza en lugar de guardarse.
  edited = false;
  db.transaction = async (callback) => {
    if (!edited) {
      edited = true;
      await updateService("limpieza", { active: false }, "u1");
    }
    return transaction(callback);
  };
  await assert.rejects(hold({
    serviceId: "limpieza", professionalId: "odonto-a", date, time: "12:00",
    name: "Otra Paciente", phone: "900000333", confirmNow: true,
  }), isStatus(400));
});

test("T5: el historial resuelve el nombre del usuario sin exponer otros datos", async (t) => {
  const db = await withDb(t);
  const { updateService, getServicePriceHistory } = await import("../../lib/catalog-store.ts");

  await db.query(
    "INSERT INTO users (id, name, email, role, password_hash) VALUES ($1,$2,$3,'ADMIN',$4)",
    ["u-hist", "Dra. Ana Torres", "ana@example.test", "hash-secreto"],
  );
  await updateService("limpieza", { priceCents: 13000 }, "u-hist");

  const [entry] = await getServicePriceHistory("limpieza");
  assert.equal(entry.changedBy, "u-hist");
  assert.equal(entry.changedByName, "Dra. Ana Torres");
  // Solo se agrega el nombre: ni email, ni hash, ni rol.
  assert.deepEqual(Object.keys(entry).sort(), [
    "changedAt", "changedBy", "changedByName", "id", "newPriceCents", "oldPriceCents", "serviceId",
  ]);
  const serialized = JSON.stringify(entry);
  assert.ok(!serialized.includes("ana@example.test") && !serialized.includes("hash-secreto"));

  // Usuario eliminado: se conserva el id y el nombre queda en null (la UI muestra un texto neutro).
  await db.query("DELETE FROM users WHERE id = $1", ["u-hist"]);
  const [orphan] = await getServicePriceHistory("limpieza");
  assert.equal(orphan.changedBy, "u-hist");
  assert.equal(orphan.changedByName, null);
});

test("T5: historiales por lote en una sola consulta, con tope por servicio", async (t) => {
  const db = await withDb(t);
  const { getServicePriceHistories, MAX_SERVICE_PRICE_HISTORY } = await import("../../lib/catalog-store.ts");

  // Más de 20 cambios en DOS servicios: un tope global (en vez de por servicio) dejaría a uno fuera.
  for (let i = 1; i <= 25; i += 1) {
    await db.query(
      `INSERT INTO service_price_history (id, service_id, old_price_cents, new_price_cents, changed_by, changed_at)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [`hist-limpieza-${i}`, "limpieza", 10000, 10000 + i, "u1", new Date(Date.now() - i * 60_000)],
    );
  }
  for (let i = 1; i <= 23; i += 1) {
    await db.query(
      `INSERT INTO service_price_history (id, service_id, old_price_cents, new_price_cents, changed_by, changed_at)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [`hist-restauraciones-${i}`, "restauraciones", 20000, 20000 + i, "u1", new Date(Date.now() - i * 2 * 60_000)],
    );
  }
  const count = async (serviceId) => Number((await db.query(
    "SELECT count(*)::int AS n FROM service_price_history WHERE service_id = $1", [serviceId],
  )).rows[0].n);
  assert.equal(await count("limpieza"), 25);
  assert.equal(await count("restauraciones"), 23);

  const histories = await getServicePriceHistories(["limpieza", "restauraciones", "consulta"]);
  // Cada servicio recibe su propio tope, no uno compartido.
  assert.equal(histories.limpieza.length, MAX_SERVICE_PRICE_HISTORY);
  assert.equal(histories.restauraciones.length, MAX_SERVICE_PRICE_HISTORY);
  assert.deepEqual(histories.limpieza.map((entry) => entry.newPriceCents), Array.from({ length: 20 }, (_, index) => 10001 + index));
  assert.deepEqual(histories.restauraciones.map((entry) => entry.newPriceCents), Array.from({ length: 20 }, (_, index) => 20001 + index));
  assert.deepEqual(histories.consulta, []);
  assert.equal(histories.limpieza[0].changedByName, null);
});
