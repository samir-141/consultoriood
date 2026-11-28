import assert from "node:assert/strict";
import { createServer } from "node:http";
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
