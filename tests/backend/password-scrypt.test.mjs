import assert from "node:assert/strict";
import { scryptSync } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const { hashPassword, hashPasswordAsync, needsRehash, UNMATCHABLE_HASH, verifyPassword, CURRENT_SCRYPT } =
  await import("../../lib/password.ts");

const newFormat = /^scrypt\$131072\$8\$1\$[a-f0-9]{32}\$[a-f0-9]{128}$/;
const legacyHash = (password, salt = "0123456789abcdef0123456789abcdef") =>
  salt + ":" + scryptSync(password, salt, 64).toString("hex");

test("SEC-08: el hash nuevo es autodescriptivo con N=2^17, r=8, p=1", async () => {
  assert.deepEqual({ ...CURRENT_SCRYPT }, { N: 131072, r: 8, p: 1 });
  const sync = hashPassword("DemoDental!101");
  const asyncHash = await hashPasswordAsync("DemoDental!101");
  assert.match(sync, newFormat);
  assert.match(asyncHash, newFormat);
  assert.notEqual(sync, asyncHash, "cada hash usa una sal aleatoria");
  assert.equal(needsRehash(sync), false);
  assert.equal(needsRehash(asyncHash), false);
});

test("SEC-08: verifica la contraseña correcta y rechaza la incorrecta", async () => {
  const hash = await hashPasswordAsync("ClaveCorrecta2026!");
  assert.equal(await verifyPassword("ClaveCorrecta2026!", hash), true);
  assert.equal(await verifyPassword("ClaveIncorrecta2026!", hash), false);
  assert.equal(await verifyPassword("ClaveCorrecta2026! ", hash), false);
});

test("SEC-08: un hash legado salt:hash sigue validando y pide rehash", async () => {
  const legacy = legacyHash("ClaveLegado2026!");
  assert.equal(await verifyPassword("ClaveLegado2026!", legacy), true);
  assert.equal(await verifyPassword("OtraClave2026!", legacy), false);
  assert.equal(needsRehash(legacy), true);
});

test("SEC-08: formatos inválidos o parámetros fuera de rango se rechazan sin lanzar", async () => {
  const salt = "0123456789abcdef0123456789abcdef";
  const hash = "ab".repeat(64);
  const invalids = [
    "",
    "DemoDental!101",
    "solo-una-parte",
    salt + ":" + hash.slice(0, 126),
    salt.slice(0, 30) + ":" + hash,
    salt + ":" + hash + ":" + hash,
    "scrypt$131072$8$1$" + salt,
    "scrypt$131072$8$1$" + salt + "$" + hash + "$extra",
    "scrypt$131073$8$1$" + salt + "$" + hash,
    "scrypt$8192$8$1$" + salt + "$" + hash,
    "scrypt$524288$8$1$" + salt + "$" + hash,
    "scrypt$131072$0$1$" + salt + "$" + hash,
    "scrypt$131072$8$0$" + salt + "$" + hash,
    "scrypt$131072$8$1$zzzz$" + hash,
    "scrypt$131072$8$1$" + salt + "$abc",
    "bcrypt$131072$8$1$" + salt + "$" + hash,
  ];
  for (const value of invalids) {
    assert.equal(await verifyPassword("DemoDental!101", value), false, "debía rechazar " + JSON.stringify(value));
    assert.equal(needsRehash(value), true);
  }
  // Un hash legado con la contraseña equivocada no se confunde con formato inválido.
  assert.equal(await verifyPassword("DemoDental!101", salt + ":" + "0".repeat(128)), false);
});

test("SEC-08: la verificación del hash actual se mantiene por debajo de 5 s", async () => {
  const hash = await hashPasswordAsync("DemoDental!101");
  const samples = [];
  for (let index = 0; index < 3; index += 1) {
    const started = performance.now();
    assert.equal(await verifyPassword("DemoDental!101", hash), true);
    samples.push(performance.now() - started);
  }
  const best = Math.min(...samples);
  console.log("SEC-08 verificación (ms):", samples.map((value) => value.toFixed(1)).join(", "), "| mínimo", best.toFixed(1));
  // Barrera gruesa contra una regresión catastrófica de coste (por ejemplo un N mucho
  // mayor por error), no un benchmark: sin carga la verificación ronda los 300 ms.
  assert.ok(best < 5000, "la verificación tardó " + best.toFixed(1) + " ms");
});

test("SEC-08: el señuelo de correo inexistente cuesta lo mismo que una cuenta real", async () => {
  assert.match(UNMATCHABLE_HASH, newFormat, "el señuelo debe usar los parámetros actuales, no los legados");
  assert.equal(await verifyPassword("DemoDental!101", UNMATCHABLE_HASH), false);
  assert.equal(await verifyPassword("", UNMATCHABLE_HASH), false);

  // El coste debe ser equivalente al de una cuenta real: si el señuelo quedara
  // en N=2^14, un correo inexistente respondería cientos de ms antes.
  const real = await hashPasswordAsync("DemoDental!101");
  const measure = async (value) => {
    const started = performance.now();
    await verifyPassword("DemoDental!101", value);
    return performance.now() - started;
  };
  await measure(real);
  const realTime = Math.min(await measure(real), await measure(real), await measure(real));
  const dummyTime = Math.min(await measure(UNMATCHABLE_HASH), await measure(UNMATCHABLE_HASH), await measure(UNMATCHABLE_HASH));
  console.log("SEC-08 señuelo (ms):", dummyTime.toFixed(1), "real:", realTime.toFixed(1));
  assert.ok(dummyTime > realTime * 0.5, "el señuelo no puede ser mucho más rápido que un hash real");
});

test("SEC-08: un login correcto con hash legado lo re-hashea en la base", async (t) => {
  const base = path.join(tmpdir(), "opencode");
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, "dental-password-rehash-"));
  process.env.DENTAL_DATA_DIR = directory;
  process.env.NODE_ENV = "test";
  process.env.DENTAL_DEMO_MODE = "true";

  const { getDb } = await import("../../lib/db.ts");
  const { login } = await import("../../lib/auth.ts");
  const { HttpError } = await import("../../lib/http.ts");
  const db = await getDb();
  t.after(async () => {
    await db.close();
    await rm(directory, { recursive: true, force: true });
  });

  const legacy = legacyHash("ClaveLegado2026!");
  await db.query(
    "INSERT INTO users (id, name, email, role, professional_id, password_hash) VALUES ($1,$2,$3,$4,$5,$6)",
    ["legacy-user", "Cuenta Legada", "legado@demo.test", "RECEPCION", null, legacy],
  );

  const request = () => new Request("http://127.0.0.1:3323/api/sesion", { method: "POST" });

  await assert.rejects(
    () => login(request(), "legado@demo.test", "ClaveIncorrecta2026!"),
    (error) => error instanceof HttpError && error.status === 401,
  );
  const unchanged = await db.query("SELECT password_hash FROM users WHERE id = 'legacy-user'");
  assert.equal(unchanged.rows[0].password_hash, legacy, "una contraseña errónea no debe re-hashear");

  const response = await login(request(), "legado@demo.test", "ClaveLegado2026!");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /HttpOnly/);
  const upgraded = await db.query("SELECT password_hash FROM users WHERE id = 'legacy-user'");
  assert.match(upgraded.rows[0].password_hash, newFormat, "el hash legado debe migrar al formato nuevo");
  assert.equal(await verifyPassword("ClaveLegado2026!", upgraded.rows[0].password_hash), true);
  assert.equal(needsRehash(upgraded.rows[0].password_hash), false);

  // Un hash ya actual no se reescribe en cada inicio de sesión.
  await login(request(), "legado@demo.test", "ClaveLegado2026!");
  const stable = await db.query("SELECT password_hash FROM users WHERE id = 'legacy-user'");
  assert.equal(stable.rows[0].password_hash, upgraded.rows[0].password_hash);
});
