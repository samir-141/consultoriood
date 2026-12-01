import { randomBytes, scrypt, scryptSync, timingSafeEqual, createHash, type ScryptOptions } from "node:crypto";
import { promisify } from "node:util";

const derivePassword = promisify(scrypt) as (
  password: string,
  salt: string,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer>;

// Parámetros OWASP para scrypt: N=2^17, r=8, p=1.
export const CURRENT_SCRYPT = { N: 1 << 17, r: 8, p: 1 } as const;
const LEGACY_SCRYPT = { N: 1 << 14, r: 8, p: 1 } as const;

const keyBytes = 64;
const saltBytes = 16;
const minN = 1 << 14;
const maxN = 1 << 18;
const maxR = 16;
const maxP = 4;
const saltPattern = /^[a-f0-9]{32}$/;
const hashPattern = /^(?:[a-f0-9]{2}){16,64}$/;

function memoryLimit(N: number, r: number) {
  // 128 * N * r es el mínimo de OpenSSL; se deja holgura para el resto del scrypt.
  return 128 * N * r + 64 * 1024 * 1024;
}

function encode(N: number, r: number, p: number, salt: string, hash: string) {
  return ["scrypt", N, r, p, salt, hash].join("$");
}

type StoredHash = {
  versioned: boolean;
  N: number;
  r: number;
  p: number;
  salt: string;
  expected: Buffer;
};

function parseStoredHash(value: string): StoredHash | null {
  if (typeof value !== "string" || !value) return null;
  const parts = value.split("$");
  if (parts.length === 6) {
    if (parts[0] !== "scrypt") return null;
    const [, rawN, rawR, rawP, salt, hash] = parts;
    if (!/^\d{1,7}$/.test(rawN) || !/^\d{1,3}$/.test(rawR) || !/^\d{1,3}$/.test(rawP)) return null;
    const N = Number(rawN);
    const r = Number(rawR);
    const p = Number(rawP);
    if ((N & (N - 1)) !== 0 || N < minN || N > maxN) return null;
    if (r < 1 || r > maxR || p < 1 || p > maxP) return null;
    if (!saltPattern.test(salt) || !hashPattern.test(hash)) return null;
    return { versioned: true, N, r, p, salt, expected: Buffer.from(hash, "hex") };
  }
  // Formato legado "salt:hash" sin versión (N=2^14, r=8, p=1 implícitos).
  const separator = value.indexOf(":");
  if (separator === -1 || value.indexOf(":", separator + 1) !== -1) return null;
  const salt = value.slice(0, separator);
  const hash = value.slice(separator + 1);
  if (!saltPattern.test(salt) || !hashPattern.test(hash)) return null;
  return { versioned: false, ...LEGACY_SCRYPT, salt, expected: Buffer.from(hash, "hex") };
}

// Hash señuelo con el coste actual. Se usa cuando el correo no existe para que
// la verificación tarde lo mismo que una cuenta real y no filtre por tiempo qué
// direcciones están registradas. Nunca coincide con una contraseña.
export const UNMATCHABLE_HASH = encode(
  CURRENT_SCRYPT.N,
  CURRENT_SCRYPT.r,
  CURRENT_SCRYPT.p,
  "0".repeat(saltBytes * 2),
  "0".repeat(keyBytes * 2),
);

function derive(password: string, salt: string, length: number, parameters: { N: number; r: number; p: number }) {
  return derivePassword(password, salt, length, { ...parameters, maxmem: memoryLimit(parameters.N, parameters.r) });
}

export function hashPassword(password: string) {
  const salt = randomBytes(saltBytes).toString("hex");
  const hash = scryptSync(password, salt, keyBytes, {
    ...CURRENT_SCRYPT,
    maxmem: memoryLimit(CURRENT_SCRYPT.N, CURRENT_SCRYPT.r),
  }).toString("hex");
  return encode(CURRENT_SCRYPT.N, CURRENT_SCRYPT.r, CURRENT_SCRYPT.p, salt, hash);
}

export async function hashPasswordAsync(password: string) {
  const salt = randomBytes(saltBytes).toString("hex");
  const hash = (await derive(password, salt, keyBytes, CURRENT_SCRYPT)).toString("hex");
  return encode(CURRENT_SCRYPT.N, CURRENT_SCRYPT.r, CURRENT_SCRYPT.p, salt, hash);
}

// Indica si un hash guardado debe migrarse al formato y coste actuales.
export function needsRehash(value: string) {
  const parsed = parseStoredHash(value);
  if (!parsed || !parsed.versioned) return true;
  return parsed.N < CURRENT_SCRYPT.N || parsed.r < CURRENT_SCRYPT.r || parsed.p < CURRENT_SCRYPT.p;
}

export async function verifyPassword(password: string, value: string) {
  const parsed = parseStoredHash(value);
  if (!parsed) return false;
  const actual = await derive(password, parsed.salt, parsed.expected.length, parsed);
  return actual.length === parsed.expected.length && timingSafeEqual(actual, parsed.expected);
}

export function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
