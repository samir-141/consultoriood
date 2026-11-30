import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// El cargador de pruebas añade ".ts" a los imports relativos y no resuelve las
// subrutas CommonJS de Next. proxy.ts usa "next/server", así que en esta prueba
// se sustituye por un doble mínimo (tests/backend/support/next-server-stub.mjs);
// el comportamiento real se valida contra el servidor de producción.
const nextServerStub = new URL("./support/next-server-stub.mjs", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") return nextResolve(nextServerStub, context);
    return nextResolve(specifier, context);
  },
});

const { HttpError, secureCookieRequired, verifyOrigin } = await import("../../lib/http.ts");
const { NextRequest } = await import(nextServerStub);
const { proxy, config: proxyConfig } = await import("../../proxy.ts");
const nextConfig = (await import("../../next.config.ts")).default;

const token = "a".repeat(64);

function setEnv(values) {
  const original = new Map();
  for (const [key, value] of Object.entries(values)) {
    original.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return () => {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

function mutation(headers = {}) {
  return new Request("http://127.0.0.1:3421/api/sesion", { method: "POST", headers });
}

function assertForbidden(call) {
  assert.throws(call, (error) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.status, 403);
    return true;
  });
}

test("SEC-10: un POST sin Origin ni Sec-Fetch-Site se rechaza con 403", () => {
  assertForbidden(() => verifyOrigin(mutation()));
  assertForbidden(() => verifyOrigin(mutation({ "sec-fetch-site": "none" })));
  assertForbidden(() => verifyOrigin(mutation({ "sec-fetch-site": "same-site" })));
});

test("SEC-10: acepta el mismo origen por Origin o por Sec-Fetch-Site same-origin", () => {
  assert.doesNotThrow(() => verifyOrigin(mutation({ origin: "http://127.0.0.1:3421" })));
  assert.doesNotThrow(() => verifyOrigin(mutation({ "sec-fetch-site": "same-origin" })));
  assert.doesNotThrow(() => verifyOrigin(mutation({ origin: "http://127.0.0.1:3421", "sec-fetch-site": "same-origin" })));
});

test("SEC-10: rechaza Origin ajeno, Origin nulo y peticiones cross-site", () => {
  assertForbidden(() => verifyOrigin(mutation({ origin: "https://otro.example.test" })));
  assertForbidden(() => verifyOrigin(mutation({ origin: "null" })));
  assertForbidden(() => verifyOrigin(mutation({ origin: "http://127.0.0.1:3421", "sec-fetch-site": "cross-site" })));
});

test("SEC-10: las lecturas GET/HEAD siguen sin exigir Origin", () => {
  assert.doesNotThrow(() => verifyOrigin(new Request("http://127.0.0.1:3421/api/catalogo")));
  assert.doesNotThrow(() => verifyOrigin(new Request("http://127.0.0.1:3421/api/catalogo", { method: "HEAD" })));
});

test("SEC-04: en producción la cookie exige Secure aunque la petición llegue por http", (t) => {
  t.after(setEnv({ NODE_ENV: undefined }));
  process.env.NODE_ENV = "production";
  assert.equal(secureCookieRequired(new Request("http://127.0.0.1:3421/api/sesion")), true);
  assert.equal(secureCookieRequired(new Request("http://localhost:3421/api/sesion")), true);
  assert.equal(secureCookieRequired(new Request("https://clinica.example.test/api/sesion")), true);
});

test("SEC-04: en desarrollo local por http no se exige Secure", (t) => {
  t.after(setEnv({ NODE_ENV: "development", TRUSTED_PROXY_HEADERS: undefined, VERCEL: undefined }));
  process.env.NODE_ENV = "development";
  delete process.env.TRUSTED_PROXY_HEADERS;
  delete process.env.VERCEL;
  assert.equal(secureCookieRequired(new Request("http://127.0.0.1:3421/api/sesion")), false);
  assert.equal(secureCookieRequired(new Request("http://localhost:3421/api/sesion")), false);
  assert.equal(secureCookieRequired(new Request("https://127.0.0.1:3421/api/sesion")), true);
  assert.equal(secureCookieRequired(new Request("http://10.0.0.5:3421/api/sesion")), true);
});

test("SEC-04: x-forwarded-proto solo se honra con proxy confiable", (t) => {
  t.after(setEnv({ NODE_ENV: "development", TRUSTED_PROXY_HEADERS: undefined, VERCEL: undefined }));
  process.env.NODE_ENV = "development";

  delete process.env.TRUSTED_PROXY_HEADERS;
  delete process.env.VERCEL;
  assert.equal(secureCookieRequired(new Request("http://127.0.0.1:3421/api/sesion", {
    headers: { "x-forwarded-proto": "https" },
  })), false);

  process.env.TRUSTED_PROXY_HEADERS = "true";
  assert.equal(secureCookieRequired(new Request("http://127.0.0.1:3421/api/sesion", {
    headers: { "x-forwarded-proto": "https" },
  })), true);

  delete process.env.TRUSTED_PROXY_HEADERS;
  process.env.VERCEL = "1";
  assert.equal(secureCookieRequired(new Request("http://127.0.0.1:3421/api/sesion", {
    headers: { "x-forwarded-proto": "https, http" },
  })), true);
});

test("SEC-07: el proxy redirige /panel sin sesión a /ingresar conservando el destino", () => {
  assert.deepEqual(proxyConfig.matcher, "/panel/:path*");
  const response = proxy(new NextRequest("http://127.0.0.1:3421/panel/agenda?date=2026-12-01"));
  assert.equal(response.status, 307);
  const location = new URL(response.headers.get("location"));
  assert.equal(location.pathname, "/ingresar");
  assert.equal(location.searchParams.get("next"), "/panel/agenda?date=2026-12-01");
});

test("SEC-07: el proxy deja pasar una cookie con forma de token y rechaza una corrupta", () => {
  const allowed = proxy(new NextRequest("http://127.0.0.1:3421/panel", {
    headers: { cookie: "dental_session=" + token },
  }));
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("x-middleware-next"), "1");

  for (const value of ["", "abc", "A".repeat(64), token + "0"]) {
    const response = proxy(new NextRequest("http://127.0.0.1:3421/panel", {
      headers: { cookie: "dental_session=" + value },
    }));
    assert.equal(response.status, 307, "cookie " + JSON.stringify(value) + " debía redirigir");
  }
});

test("SEC-06: next.config publica CSP sin unsafe-eval, HSTS y Permissions-Policy", async () => {
  const groups = await nextConfig.headers();
  const headers = new Map(groups[0].headers.map(({ key, value }) => [key, value]));
  const csp = headers.get("Content-Security-Policy");
  assert.ok(csp, "falta Content-Security-Policy");
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-src 'self' https:\/\/maps\.google\.com/);
  assert.match(headers.get("Strict-Transport-Security"), /max-age=\d+/);
  assert.match(headers.get("Permissions-Policy"), /camera=\(\)/);
  assert.match(headers.get("Permissions-Policy"), /geolocation=\(\)/);
  assert.equal(headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(headers.get("X-Frame-Options"), "DENY");
});
