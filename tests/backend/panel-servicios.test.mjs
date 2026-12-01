import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const origin = "http://127.0.0.1:3323";

async function withDb(t) {
  const base = path.join(tmpdir(), "opencode");
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, "dental-panel-services-"));
  process.env.DENTAL_DATA_DIR = directory;
  process.env.NODE_ENV = "test";
  process.env.DENTAL_DEMO_MODE = "true";
  delete process.env.TRUSTED_PROXY_HEADERS;
  delete process.env.VERCEL;
  const { getDb } = await import("../../lib/db.ts");
  const db = await getDb();
  t.after(async () => {
    await db.close();
    delete globalThis.dentalDatabase101;
    await rm(directory, { recursive: true, force: true });
  });
  return db;
}

async function cookieFor(email) {
  const { login } = await import("../../lib/auth.ts");
  const response = await login(new Request(origin + "/api/sesion"), email, "DemoDental!101");
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

async function patch(cookie, id, body) {
  const { PATCH } = await import("../../app/api/panel/servicios/[id]/route.ts");
  return PATCH(new Request(`${origin}/api/panel/servicios/${id}`, {
    method: "PATCH", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(body),
  }), { params: Promise.resolve({ id }) });
}

test("T3: solo ADMIN y ODONTOLOGO editan; el historial se devuelve y la entrada inválida da 400", async (t) => {
  const db = await withDb(t);
  const receptionist = await cookieFor("recepcion@clinicagd.pe");
  const denied = await patch(receptionist, "limpieza", { priceCents: 14000 });
  assert.equal(denied.status, 403);
  const { GET } = await import("../../app/api/panel/servicios/route.ts");
  assert.equal((await GET(new Request(origin + "/api/panel/servicios", { headers: { cookie: receptionist } }))).status, 403);

  for (const email of ["admin@clinicagd.pe", "odontologia@clinicagd.pe"]) {
    const cookie = await cookieFor(email);
    const before = await patch(cookie, "limpieza", { priceCents: email.startsWith("admin") ? 14000 : 13000 });
    assert.equal(before.status, 200);
  }
  const admin = await cookieFor("admin@clinicagd.pe");
  assert.equal((await patch(admin, "limpieza", { duration: 0 })).status, 400);
  // La ruta del panel debe resolver todos los historiales con UNA sola consulta, no una por servicio.
  const query = db.query.bind(db);
  let historyQueries = 0;
  db.query = async (sql, ...rest) => {
    if (typeof sql === "string" && sql.includes("service_price_history")) historyQueries += 1;
    return query(sql, ...rest);
  };
  let response;
  try {
    response = await GET(new Request(origin + "/api/panel/servicios", { headers: { cookie: admin } }));
  } finally {
    delete db.query;
  }
  assert.equal(historyQueries, 1);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.histories.limpieza.length, 2);
  assert.deepEqual(new Set(data.histories.limpieza.map((entry) => entry.changedBy)), new Set(["demo-admin", "demo-dentist"]));
  // La UI recibe el nombre para mostrarlo, sin email ni hash del usuario.
  assert.deepEqual(
    new Set(data.histories.limpieza.map((entry) => entry.changedByName)),
    new Set(["Administración Clínica", "Edu Gómez Delgado"]),
  );
  const serialized = JSON.stringify(data.histories);
  assert.ok(!serialized.includes("@clinicagd.pe") && !serialized.includes("password_hash"));
});
