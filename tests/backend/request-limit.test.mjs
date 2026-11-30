import assert from "node:assert/strict";
import test from "node:test";

const { enforceLocalRequestLimit } = await import("../../lib/request-limit.ts");
const { HttpError } = await import("../../lib/http.ts");

const origin = "http://127.0.0.1:3323/api/sesion";
const loginLimit = 24;

function resetWindows() {
  globalThis.dentalRequestWindows = new Map();
}

function proxyRequest(ip, header = "x-forwarded-for") {
  return new Request(origin, { headers: { [header]: ip } });
}

function assertRateLimited(call) {
  assert.throws(call, (error) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.status, 429);
    assert.equal(error.retryAfter, 60);
    return true;
  });
}

function trackProxyEnv(t) {
  const keys = ["TRUSTED_PROXY_HEADERS", "VERCEL"];
  const original = new Map(keys.map((key) => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetWindows();
  });
}

test("BE-02 A: sin proxy confiable, rotar x-forwarded-for no evita el límite local", (t) => {
  trackProxyEnv(t);
  delete process.env.TRUSTED_PROXY_HEADERS;
  delete process.env.VERCEL;
  resetWindows();

  for (let i = 0; i < loginLimit; i += 1) {
    enforceLocalRequestLimit("login", proxyRequest(`198.51.100.${i + 1}`));
  }
  assertRateLimited(() => enforceLocalRequestLimit("login", proxyRequest("198.51.100.99")));
  assertRateLimited(() => enforceLocalRequestLimit("login", new Request(origin)));
});

test("BE-02 A: TRUSTED_PROXY_HEADERS=true separa las claves por cabecera de proxy", (t) => {
  trackProxyEnv(t);
  process.env.TRUSTED_PROXY_HEADERS = "true";
  delete process.env.VERCEL;
  resetWindows();

  for (let i = 0; i < loginLimit + 6; i += 1) {
    enforceLocalRequestLimit("login", proxyRequest(`203.0.113.${i + 1}`));
  }

  resetWindows();
  for (let i = 0; i < loginLimit; i += 1) {
    enforceLocalRequestLimit("login", proxyRequest("203.0.113.7", "x-real-ip"));
  }
  assertRateLimited(() => enforceLocalRequestLimit("login", proxyRequest("203.0.113.7", "x-real-ip")));
  enforceLocalRequestLimit("login", proxyRequest("203.0.113.8", "x-real-ip"));
});

test("BE-02 A: VERCEL=1 también habilita la confianza en cabeceras de proxy", (t) => {
  trackProxyEnv(t);
  process.env.TRUSTED_PROXY_HEADERS = "false";
  process.env.VERCEL = "1";
  resetWindows();

  for (let i = 0; i < loginLimit + 6; i += 1) {
    enforceLocalRequestLimit("login", proxyRequest(`192.0.2.${i + 1}`, "x-real-ip"));
  }
});
