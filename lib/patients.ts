import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { HttpError } from "./http";

export const patientProjection = `p.id, p.name, p.phone, p.email, p.dni,
  to_char(p.birth_date, 'YYYY-MM-DD') AS "birthDate"`;

export type PatientSaveInput = {
  id?: string | null;
  name: string;
  phone: string;
  email: string | null;
  dni: string | null;
  birthDate: string | null;
  /** True only when the client sent the "dni" key, so omitted values keep the stored DNI. */
  dniProvided?: boolean;
};

export type PatientSaveResult = {
  patient: Record<string, unknown>;
  created: boolean;
};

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

/** Create or update a patient, rejecting a DNI already assigned to a different patient. */
export async function savePatient(db: PGlite, input: PatientSaveInput): Promise<PatientSaveResult> {
  return db.transaction(async (tx) => {
    await assertDniAvailable(tx, input.dni, input.id);

    const id = input.id ?? randomUUID();
    const values = [id, input.name, input.phone, input.email, input.dni, input.birthDate];
    const query = input.id
      ? `UPDATE patients p SET name=$2, phone=$3, email=$4,
           dni=${input.dniProvided ? "$5" : "COALESCE($5, p.dni)"}, birth_date=$6 WHERE p.id=$1`
      : "INSERT INTO patients AS p (id,name,phone,email,dni,birth_date) VALUES ($1,$2,$3,$4,$5,$6)";
    const { rows } = await tx.query<Record<string, unknown>>(query + " RETURNING " + patientProjection, values);
    if (!rows.length) throw new HttpError(404, "No encontramos el paciente.");

    if (input.id && input.dniProvided) {
      await tx.query(`
        UPDATE appointments SET dni = $2
         WHERE patient_id = $1 AND status IN ('PENDING','CONFIRMED','CHECKED_IN','IN_PROGRESS')
      `, [input.id, input.dni]);
    }

    return { patient: rows[0], created: !input.id };
  });
}
