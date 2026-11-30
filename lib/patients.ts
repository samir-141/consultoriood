import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { HttpError } from "./http";

export const patientProjection = `p.id, p.name, p.phone, p.email, p.dni,
  to_char(p.birth_date, 'YYYY-MM-DD') AS "birthDate", p.version, p.updated_at AS "updatedAt"`;

export type PatientSaveInput = {
  id?: string | null;
  name: string;
  phone: string;
  email: string | null;
  dni: string | null;
  birthDate: string | null;
  /** True only when the client sent the "dni" key, so omitted values keep the stored DNI. */
  dniProvided?: boolean;
  expectedVersion?: number | null;
  changedBy?: string | null;
};

export type PatientSaveResult = {
  patient: Record<string, unknown>;
  created: boolean;
};

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function normalizePhone(value: string): string {
  return value.trim().replace(/[\s()-]/g, "");
}

async function addPatientRevision(
  sql: Pick<PGlite, "query">,
  row: { id: string; version: number; name: string; phone: string; email: string | null; dni: string | null },
  changedBy: string | null,
): Promise<void> {
  await sql.query(`
    INSERT INTO patient_revisions (id, patient_id, version, name, phone, email, dni, changed_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
  `, [randomUUID(), row.id, row.version, row.name, row.phone, row.email, row.dni, changedBy]);
}

/** Reject a DNI already assigned to a different patient. Call inside the writing transaction. */
export async function assertDniAvailable(
  sql: Pick<PGlite, "query">,
  dni: string | null | undefined,
  id?: string | null,
): Promise<void> {
  const clean = typeof dni === "string" ? dni.trim() : "";
  if (!clean) return;
  const { rows } = await sql.query<{ id: string }>(`
    SELECT id FROM patients WHERE dni = $1 AND ($2::text IS NULL OR id <> $2) LIMIT 1
  `, [clean, id ?? null]);
  if (rows.length) throw new HttpError(409, "Ya existe un paciente registrado con ese DNI.");
}

/** Create or update a patient with optimistic versioning and revision audit trail. */
export async function savePatient(db: PGlite, input: PatientSaveInput): Promise<PatientSaveResult> {
  const name = normalizeName(input.name);
  const phone = normalizePhone(input.phone);
  const email = input.email ? input.email.trim().toLowerCase() : null;
  const dni = typeof input.dni === "string" ? input.dni.trim() || null : null;

  return db.transaction(async (tx) => {
    await assertDniAvailable(tx, dni, input.id);

    const id = input.id ?? randomUUID();
    if (input.id) {
      const { rows: lockRows } = await tx.query<{ version: number }>(
        "SELECT version FROM patients WHERE id = $1 FOR UPDATE",
        [id],
      );
      if (!lockRows.length) throw new HttpError(404, "No encontramos el paciente.");
      if (
        input.expectedVersion !== undefined
        && input.expectedVersion !== null
        && lockRows[0].version !== input.expectedVersion
      ) {
        throw new HttpError(409, "Este paciente fue editado por otra persona. Recarga sus datos antes de guardar.");
      }
    }

    const values = [id, name, phone, email, dni, input.birthDate];
    const query = input.id
      ? `UPDATE patients p SET name=$2, phone=$3, email=$4,
           dni=${input.dniProvided ? "$5" : "COALESCE($5, p.dni)"}, birth_date=$6,
           version=p.version+1, updated_at=now() WHERE p.id=$1`
      : "INSERT INTO patients AS p (id,name,phone,email,dni,birth_date) VALUES ($1,$2,$3,$4,$5,$6)";
    const { rows } = await tx.query<Record<string, unknown>>(query + " RETURNING " + patientProjection, values);
    if (!rows.length) throw new HttpError(404, "No encontramos el paciente.");

    const saved = rows[0] as {
      id: string;
      version: number;
      name: string;
      phone: string;
      email: string | null;
      dni: string | null;
    };
    await addPatientRevision(tx, saved, input.changedBy ?? null);

    if (input.id && input.dniProvided) {
      await tx.query(`
        UPDATE appointments SET dni = $2
         WHERE patient_id = $1 AND status IN ('PENDING','CONFIRMED','CHECKED_IN','IN_PROGRESS')
      `, [input.id, dni]);
    }

    return { patient: rows[0], created: !input.id };
  });
}
