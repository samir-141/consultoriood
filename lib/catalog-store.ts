// Solo servidor: importa la BD (PGlite, fs). NO importar desde componentes "use client";
// por eso vive aparte de lib/catalog.ts, que sí lo importan componentes cliente (ClinicBrand).
import { randomUUID } from "node:crypto";
import { services as configServices } from "@/config/site";
import { getDb, type Sql } from "@/lib/db";
import { HttpError } from "@/lib/http";
import { integerBetween, requiredText } from "@/lib/clinical-validation";

export const MAX_SERVICE_PRICE_CENTS = 999_999_999;
export const MAX_SERVICE_DURATION_MINUTES = 480;

type ServiceIcon = (typeof configServices)[number]["icon"];

/**
 * Forma pública de un servicio. Lista EXPLÍCITA de campos: al añadir columnas a la
 * tabla (costos, márgenes, etc.) NO aparecen aquí salvo que se agreguen a mano.
 * Los nombres coinciden con los de config/site.ts para migrar las páginas sin fricción.
 */
export type PublicService = {
  id: string;
  name: string;
  description: string;
  duration: number;
  priceCents: number;
  icon: ServiceIcon | null;
  intent: string;
  visit: string;
};

export type AdminService = PublicService & {
  active: boolean;
  sortOrder: number;
  updatedAt: Date | null;
  updatedBy: string | null;
};

export type ServiceChanges = {
  name?: string;
  description?: string;
  duration?: number;
  priceCents?: number;
  active?: boolean;
  sortOrder?: number;
};

export type ServicePriceChange = {
  id: string;
  serviceId: string;
  oldPriceCents: number;
  newPriceCents: number;
  changedBy: string | null;
  changedAt: Date;
};

type ServiceRow = {
  id: string; name: string; description: string; duration: number; priceCents: number;
  active: boolean; sortOrder: number; updatedAt: Date; updatedBy: string | null;
};

const columns = `id, name, short_description AS description, duration_minutes AS duration,
  price_cents AS "priceCents", active, sort_order AS "sortOrder", updated_at AS "updatedAt", updated_by AS "updatedBy"`;

// icon/intent/visit son contenido de presentación (no editable): se toman de config por id.
function presentation(id: string) {
  const extra = configServices.find((service) => service.id === id);
  return { icon: extra?.icon ?? null, intent: extra?.intent ?? "", visit: extra?.visit ?? "" };
}

// Construcción campo por campo: jamás se hace spread de la fila de la BD.
function toPublic(row: Pick<ServiceRow, "id" | "name" | "description" | "duration" | "priceCents">): PublicService {
  return {
    id: row.id, name: row.name, description: row.description,
    duration: row.duration, priceCents: row.priceCents, ...presentation(row.id),
  };
}

function toAdmin(row: ServiceRow): AdminService {
  return { ...toPublic(row), active: row.active, sortOrder: row.sortOrder, updatedAt: row.updatedAt, updatedBy: row.updatedBy };
}

function configAdminServices(): AdminService[] {
  return configServices.map((service, index) => ({
    id: service.id, name: service.name, description: service.description,
    duration: service.duration, priceCents: service.priceCents,
    icon: service.icon, intent: service.intent, visit: service.visit,
    active: true, sortOrder: (index + 1) * 10, updatedAt: null, updatedBy: null,
  }));
}

// Códigos SQLSTATE de "el esquema aún no existe": tabla (42P01), columna (42703) o esquema (3F000).
const missingSchemaCodes = new Set(["42P01", "42703", "3F000"]);

function isMissingSchema(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && missingSchemaCodes.has(code);
}

/**
 * El fallback a config/site.ts solo aplica si el catálogo todavía no existe (esquema/tabla ausentes)
 * o está vacío. Cualquier otro error de BD se propaga: caer a config marcaría como activos servicios
 * dados de baja y mostraría precios viejos ante una caída transitoria.
 */
async function readAll(executor?: Sql): Promise<AdminService[]> {
  try {
    const db = executor ?? await getDb();
    const { rows } = await db.query<ServiceRow>(`SELECT ${columns} FROM services ORDER BY sort_order, id`);
    return rows.length ? rows.map(toAdmin) : configAdminServices();
  } catch (error) {
    if (!isMissingSchema(error)) throw error;
    console.error("catalog: la tabla de servicios no existe todavía, se usa config/site.ts", error);
    return configAdminServices();
  }
}

/** Servicios activos para la API/páginas públicas. Cae a config/site.ts solo si el catálogo no existe o está vacío; otros errores de BD se propagan. */
export async function getPublicServices(): Promise<PublicService[]> {
  return (await readAll()).filter((service) => service.active).map(toPublic);
}

/**
 * Un servicio por id. Por defecto solo activos; `includeInactive` para reprogramar citas históricas.
 * Dentro de una transacción pasa `sql` (el tx): llamar a getDb() desde dentro de un tx se bloquea.
 */
export async function findPublicService(
  id: unknown,
  options: { includeInactive?: boolean; sql?: Sql } = {},
): Promise<PublicService | null> {
  const found = (await readAll(options.sql)).find((service) => service.id === id);
  if (!found || (!found.active && !options.includeInactive)) return null;
  return toPublic(found);
}

/** Todos los servicios, incluidos inactivos. Solo para el panel (el llamador debe autorizar). */
export async function getAdminServices(): Promise<AdminService[]> {
  return readAll();
}

/** Historial de cambios de precio de un servicio, más reciente primero. */
export async function getServicePriceHistory(serviceId: string): Promise<ServicePriceChange[]> {
  const db = await getDb();
  const { rows } = await db.query<ServicePriceChange>(`
    SELECT id, service_id AS "serviceId", old_price_cents AS "oldPriceCents",
      new_price_cents AS "newPriceCents", changed_by AS "changedBy", changed_at AS "changedAt"
    FROM service_price_history WHERE service_id = $1 ORDER BY changed_at DESC, id DESC
  `, [serviceId]);
  return rows;
}

const allowedChanges: readonly string[] = ["name", "description", "duration", "priceCents", "active", "sortOrder"];

/**
 * Actualiza un servicio en UNA transacción; escribe historial solo si el precio cambió.
 * Lanza HttpError 400 (validación) o 404 (servicio inexistente). No usa el fallback de config.
 */
export async function updateService(id: string, changes: ServiceChanges, userId: string): Promise<AdminService> {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(id)) throw new HttpError(400, "Revisa el servicio.");
  if (typeof userId !== "string" || !userId) throw new HttpError(400, "Falta el usuario que realiza el cambio.");
  if (!changes || typeof changes !== "object") throw new HttpError(400, "Revisa los cambios del servicio.");
  if (Object.keys(changes).some((key) => !allowedChanges.includes(key))) throw new HttpError(400, "Revisa los cambios del servicio.");

  const set: Record<string, unknown> = {};
  if (changes.name !== undefined) set.name = requiredText(changes.name, "el nombre del servicio", 120);
  if (changes.description !== undefined) {
    if (typeof changes.description !== "string" || changes.description.length > 500 || changes.description.includes("\0")) {
      throw new HttpError(400, "Revisa la descripción del servicio.");
    }
    set.short_description = changes.description.trim();
  }
  if (changes.duration !== undefined) {
    set.duration_minutes = integerBetween(changes.duration, "la duración en minutos", 1, MAX_SERVICE_DURATION_MINUTES);
  }
  if (changes.priceCents !== undefined) {
    set.price_cents = integerBetween(changes.priceCents, "el precio en céntimos", 0, MAX_SERVICE_PRICE_CENTS);
  }
  if (changes.active !== undefined) {
    if (typeof changes.active !== "boolean") throw new HttpError(400, "Revisa el estado del servicio.");
    set.active = changes.active;
  }
  if (changes.sortOrder !== undefined) {
    set.sort_order = integerBetween(changes.sortOrder, "el orden del servicio", 0, 100_000);
  }
  const entries = Object.entries(set);
  if (!entries.length) throw new HttpError(400, "No hay cambios para guardar.");

  const db = await getDb();
  return db.transaction(async (tx) => {
    const current = await tx.query<{ priceCents: number }>(
      `SELECT price_cents AS "priceCents" FROM services WHERE id = $1 FOR UPDATE`, [id],
    );
    if (!current.rows.length) throw new HttpError(404, "El servicio no existe.");
    // Los nombres de columna salen del literal de arriba, nunca de la entrada del usuario.
    const assignments = entries.map(([column], index) => `${column} = $${index + 3}`).join(", ");
    const { rows } = await tx.query<ServiceRow>(
      `UPDATE services SET ${assignments}, updated_at = now(), updated_by = $2 WHERE id = $1 RETURNING ${columns}`,
      [id, userId, ...entries.map(([, value]) => value)],
    );
    const oldPrice = current.rows[0].priceCents;
    if (rows[0].priceCents !== oldPrice) {
      await tx.query(
        `INSERT INTO service_price_history (id, service_id, old_price_cents, new_price_cents, changed_by) VALUES ($1,$2,$3,$4,$5)`,
        [randomUUID(), id, oldPrice, rows[0].priceCents, userId],
      );
    }
    return toAdmin(rows[0]);
  });
}
