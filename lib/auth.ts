import { randomBytes } from "node:crypto";
import { demoAccounts, getDb } from "./db";
import { isDemoEnabled } from "./demo-mode";
import { HttpError, secureCookieRequired, verifyOrigin } from "./http";
import { digest, hashPasswordAsync, needsRehash, UNMATCHABLE_HASH, verifyPassword } from "./password";
import { enforceLocalRequestLimit } from "./request-limit";
import { FINANCE_PERMISSIONS, type FinancePermission } from "./finance-schema";

export type Role = "ADMIN" | "RECEPCION" | "ODONTOLOGO";
export type User = { id: string; name: string; role: Role; professionalId: string | null };
type Identity = User & { email: string };
type Account = Identity & { passwordHash: string };

export const SESSION_COOKIE = "dental_session";
export const SESSION_TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const duration = 8 * 60 * 60;
const cookieName = SESSION_COOKIE;
const tokenPattern = SESSION_TOKEN_PATTERN;
// Señuelo con el mismo coste scrypt que un hash real (ver lib/password.ts).
const missingAccountHash = UNMATCHABLE_HASH;

function allowedUser(identity: Identity | undefined): User | null {
  if (!identity) return null;
  if (!isDemoEnabled() && demoAccounts.some((demo) =>
    demo.id === identity.id || demo.email === identity.email.toLowerCase())) return null;
  const { id, name, role, professionalId } = identity;
  return { id, name, role, professionalId };
}

function tokenFrom(request: Request) {
  const cookie = request.headers.get("cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + "="));
  const token = cookie?.slice(cookieName.length + 1);
  return token && tokenPattern.test(token) ? token : null;
}

function cookie(request: Request, token: string, maxAge: number) {
  const secure = secureCookieRequired(request) ? "; Secure" : "";
  return cookieName + "=" + token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + maxAge + secure;
}

export function sanitizePanelRedirect(target: string | string[] | undefined | null) {
  const raw = Array.isArray(target) ? target[0] : target;
  if (!raw || typeof raw !== "string") return "/panel";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/panel";
  }
  try {
    const base = new URL("https://panel.local");
    const parsed = new URL(trimmed, base);
    if (parsed.origin !== base.origin) return "/panel";
    if (parsed.pathname !== "/panel" && !parsed.pathname.startsWith("/panel/")) {
      return "/panel";
    }
    return parsed.pathname + parsed.search;
  } catch {
    return "/panel";
  }
}

export async function currentUserFromToken(token: string | undefined | null) {
  if (!token || !tokenPattern.test(token)) return null;
  const db = await getDb();
  const result = await db.query<Identity>(`
    SELECT u.id, u.email, u.name, u.role, u.professional_id AS "professionalId"
      FROM sessions s JOIN users u ON s.user_id = u.id
      WHERE s.token_hash = $1 AND s.expires_at > now()
  `, [digest(token)]);
  return allowedUser(result.rows[0]);
}

export async function currentUser(request: Request) {
  return currentUserFromToken(tokenFrom(request));
}

export async function requireUser(request: Request, roles?: Role[]) {
  if (request.method !== "GET" && request.method !== "HEAD") verifyOrigin(request);
  const user = await currentUser(request);
  if (!user) throw new HttpError(401, "Inicia sesión para continuar.");
  if (user.role === "ODONTOLOGO" && !user.professionalId) {
    throw new HttpError(403, "Tu cuenta no tiene una agenda profesional asignada.");
  }
  if (roles && !roles.includes(user.role)) throw new HttpError(403, "Tu rol no tiene acceso a esta acción.");
  return user;
}

/** Autoriza en servidor y hereda de requireUser la comprobación de Origin en mutaciones. */
export async function requirePermission(request: Request, permission: FinancePermission) {
  const user = await requireUser(request);
  if (user.role === "ADMIN") return user;
  if (!FINANCE_PERMISSIONS.includes(permission)) throw new HttpError(403, "Tu rol no tiene acceso a esta acción.");
  const db = await getDb();
  const result = await db.query<{ enabled: boolean }>(
    "SELECT enabled FROM role_permissions WHERE role = $1 AND permission = $2", [user.role, permission],
  );
  if (result.rows[0]?.enabled !== true) throw new HttpError(403, "Tu rol no tiene acceso a esta acción.");
  return user;
}

export async function login(request: Request, email: string, password: string) {
  enforceLocalRequestLimit("login", request);
  const db = await getDb();
  const users = await db.query<Account>(`
    SELECT id, email, name, role, professional_id AS "professionalId", password_hash AS "passwordHash"
      FROM users WHERE email = $1
  `, [email.toLowerCase()]);
  const account = users.rows[0];
  const user = allowedUser(account);
  const matches = await verifyPassword(password, user ? account.passwordHash : missingAccountHash);
  if (!user || !matches) {
    throw new HttpError(401, "El correo o la contraseña no coinciden.");
  }
  // Migración transparente: un inicio de sesión correcto con un hash legado o
  // con parámetros antiguos se re-hashea al coste actual antes de guardarlo.
  const upgraded = account && needsRehash(account.passwordHash) ? await hashPasswordAsync(password) : null;
  const token = randomBytes(32).toString("hex");
  const previous = tokenFrom(request);
  await db.transaction(async (tx) => {
    if (upgraded) await tx.query("UPDATE users SET password_hash = $1 WHERE id = $2", [upgraded, user.id]);
    await tx.query("DELETE FROM sessions WHERE expires_at <= now() OR token_hash = $1", [previous && digest(previous)]);
    await tx.query("INSERT INTO sessions VALUES ($1,$2,$3)", [
      digest(token), user.id, new Date(Date.now() + duration * 1000),
    ]);
  });
  return Response.json({ user }, { headers: { "Set-Cookie": cookie(request, token, duration) } });
}

export async function logout(request: Request) {
  verifyOrigin(request);
  const token = tokenFrom(request);
  if (token) await (await getDb()).query("DELETE FROM sessions WHERE token_hash = $1", [digest(token)]);
  return Response.json({ user: null }, { headers: { "Set-Cookie": cookie(request, "", 0) } });
}
