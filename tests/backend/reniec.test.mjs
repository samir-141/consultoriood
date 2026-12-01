import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { lookupReniec, reniecEndpoint } from "../../lib/reniec.ts";

const dni = "12345678";

function countingFetch(calls) {
  return async () => {
    calls.count += 1;
    throw new Error("El proveedor no debía ser contactado.");
  };
}

test("SEC-01: sin proveedor configurado no hay llamada externa", async () => {
  const calls = { count: 0 };
  const result = await lookupReniec(dni, {}, countingFetch(calls));
  assert.equal(result.ok, false);
  assert.equal(result.configured, false);
  assert.match(result.message, /configurada/);
  assert.equal(calls.count, 0);
});

test("SEC-01: se rechazan URLs con credenciales incrustadas", async () => {
  const customUrl = "https://user:clave-local@example.test/api?dni={dni}";
  assert.equal(reniecEndpoint(customUrl, dni), null);
  const calls = { count: 0 };
  const result = await lookupReniec(dni, { customUrl }, countingFetch(calls));
  assert.equal(result.ok, false);
  assert.equal(result.configured, true);
  assert.equal(calls.count, 0);
});

test("SEC-01: se rechazan esquemas que no sean http/https", async () => {
  const customUrl = "ftp://proveedor-local.test/dni";
  assert.equal(reniecEndpoint(customUrl, dni), null);
  const calls = { count: 0 };
  const result = await lookupReniec(dni, { customUrl }, countingFetch(calls));
  assert.equal(result.ok, false);
  assert.equal(result.configured, true);
  assert.equal(calls.count, 0);
});

test("SEC-01: un proveedor local simulado sustituye al remoto", async (t) => {
  let calls = 0;
  let authorization = null;
  const server = createServer((request, response) => {
    calls += 1;
    authorization = request.headers.authorization ?? null;
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({
      nombres: "Ana María",
      apellidoPaterno: "Pérez",
      apellidoMaterno: "López",
    }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const { port } = server.address();
  const result = await lookupReniec(dni, {
    token: "token-local-simulado",
    customUrl: `http://127.0.0.1:${port}/dni/{dni}`,
  }, fetch);

  assert.equal(result.ok, true);
  assert.equal(result.dni, dni);
  assert.equal(result.fullName, "Ana María Pérez López");
  assert.equal(result.source, "reniec");
  assert.equal(calls, 1, "sólo se consulta el proveedor configurado");
  assert.equal(authorization, "Bearer token-local-simulado");
});

test("SEC-01: una redirección del proveedor no se sigue", async (t) => {
  let calls = 0;
  const server = createServer((_request, response) => {
    calls += 1;
    response.writeHead(302, { Location: "/destino-local" });
    response.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const { port } = server.address();
  const result = await lookupReniec(dni, {
    customUrl: `http://127.0.0.1:${port}/dni/{dni}`,
  }, fetch);

  assert.equal(result.ok, false);
  assert.equal(calls, 1);
});

test("Base de clientes + SEC-01: solo el personal autenticado obtiene nombre y teléfono desde la BD por DNI", async (t) => {
  const base = path.join(tmpdir(), "opencode");
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, "dental-reniec-db-"));
  const previousUrl = process.env.RENIEC_API_URL;
  const previousToken = process.env.RENIEC_API_TOKEN;
  const previousFetch = globalThis.fetch;
  process.env.RENIEC_API_URL = "https://reniec.local.test/dni/{dni}";
  process.env.RENIEC_API_TOKEN = "token-local-simulado";
  let externalCalls = 0;
  globalThis.fetch = async () => {
    externalCalls += 1;
    throw new Error("Una solicitud anónima no debe consultar al proveedor.");
  };
  process.env.DENTAL_DATA_DIR = directory;
  process.env.NODE_ENV = "test";
  process.env.DENTAL_DEMO_MODE = "true";
  globalThis.dentalRequestWindows = new Map();

  const { getDb } = await import("../../lib/db.ts");
  const { savePatient } = await import("../../lib/patients.ts");
  const { login } = await import("../../lib/auth.ts");
  const { GET: getDniLookup } = await import("../../app/api/reniec/route.ts");
  const db = await getDb();
  t.after(async () => {
    await db.close();
    delete globalThis.dentalDatabase101;
    if (previousUrl === undefined) delete process.env.RENIEC_API_URL;
    else process.env.RENIEC_API_URL = previousUrl;
    if (previousToken === undefined) delete process.env.RENIEC_API_TOKEN;
    else process.env.RENIEC_API_TOKEN = previousToken;
    globalThis.fetch = previousFetch;
    await rm(directory, { recursive: true, force: true });
  });

  await savePatient(db, {
    name: "Paciente Guardado Local",
    phone: "966445566",
    email: null,
    dni: "75582020",
    birthDate: null,
    dniProvided: true,
  });

  // La petición anónima se rechaza antes de consultar el proveedor.
  const anonRes = await getDniLookup(new Request("http://127.0.0.1:3323/api/reniec?dni=75582020"));
  assert.equal(anonRes.status, 401);
  assert.equal(externalCalls, 0);

  // Personal autenticado sí recibe nombre y teléfono desde la BD interna de clientes.
  const loginRes = await login(new Request("http://127.0.0.1:3323/api/sesion"), "recepcion@clinicagd.pe", "DemoDental!101");
  const cookie = loginRes.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const staffRes = await getDniLookup(new Request("http://127.0.0.1:3323/api/reniec?dni=75582020", {
    headers: { cookie },
  }));
  assert.equal(staffRes.status, 200);
  const staffBody = await staffRes.json();
  assert.equal(staffBody.ok, true);
  assert.equal(staffBody.fullName, "Paciente Guardado Local");
  assert.equal(staffBody.phone, "966445566");
  assert.equal(staffBody.source, "database");
  assert.equal(staffBody.registered, true);
});
