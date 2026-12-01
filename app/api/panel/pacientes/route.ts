import { requireUser } from "@/lib/auth";
import { professionals } from "@/lib/catalog";
import { limaDate, validDate } from "@/lib/clinic-time";
import { getDb } from "@/lib/db";
import { api, HttpError, optionalField, readJson } from "@/lib/http";
import { assertDniAvailable } from "@/lib/patients";
import { patientFields } from "@/lib/scheduling";
import { randomUUID } from "node:crypto";

const projection = `p.id, p.name, p.phone, p.email, p.dni, to_char(p.birth_date, 'YYYY-MM-DD') AS "birthDate",
  p.is_minor AS "isMinor", p.guardian_name AS "guardianName", p.guardian_dni AS "guardianDni",
  p.guardian_phone AS "guardianPhone", p.version, p.updated_at AS "updatedAt"`;

export function GET(request: Request) {
  return api(async () => {
    const user = await requireUser(request);
    const params = new URL(request.url).searchParams;
    const rawQ = params.get("q") ?? "";
    if (rawQ.includes("\0")) {
      throw new HttpError(400, "El texto de búsqueda contiene caracteres no válidos.");
    }
    const query = rawQ.trim().slice(0, 120);
    const filter = params.get("filter") ?? "all";
    if (!["all", "active", "relevant"].includes(filter)) {
      throw new HttpError(400, "Filtro de pacientes inválido.");
    }
    const onlyRelevant = filter === "active" || filter === "relevant";

    const { rows } = await (await getDb()).query(`
      SELECT ${projection},
        COALESCE(
          (SELECT array_agg(pa.professional_id ORDER BY pa.professional_id)
           FROM patient_assignments pa WHERE pa.patient_id = p.id),
          ARRAY[]::text[]
        ) AS "assignedProfessionalIds",
        (SELECT a.reason FROM appointments a
         WHERE a.patient_id = p.id AND a.reason IS NOT NULL AND a.reason <> ''
         ORDER BY a.starts_at DESC, a.id DESC LIMIT 1) AS "latestReason",
        (SELECT COUNT(*)::int FROM appointments a
         WHERE a.patient_id = p.id) AS "appointmentCount",
        (
          EXISTS (
            SELECT 1 FROM appointments a
            WHERE a.patient_id = p.id AND a.status NOT IN ('CANCELLED', 'EXPIRED', 'RESCHEDULED')
          )
          OR EXISTS (SELECT 1 FROM clinical_histories h WHERE h.patient_id = p.id)
          OR EXISTS (SELECT 1 FROM clinical_notes n WHERE n.patient_id = p.id)
          OR EXISTS (SELECT 1 FROM manual_payments m WHERE m.patient_id = p.id)
        ) AS "hasActiveOrAttendedAppointment"
      FROM patients p
      WHERE ($1 = '' OR p.id=$1 OR strpos(lower(p.name), lower($1)) > 0 OR strpos(p.phone,$1) > 0
        OR strpos(COALESCE(p.dni,''), $1) > 0
        OR strpos(lower(COALESCE(p.email,'')),lower($1)) > 0)
        AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM patient_assignments pa
          WHERE pa.patient_id=p.id AND pa.professional_id=$2))
        AND (NOT $3::boolean
          OR EXISTS (
            SELECT 1 FROM appointments a
            WHERE a.patient_id = p.id AND a.status NOT IN ('CANCELLED', 'EXPIRED', 'RESCHEDULED')
          )
          OR EXISTS (SELECT 1 FROM clinical_histories h WHERE h.patient_id = p.id)
          OR EXISTS (SELECT 1 FROM clinical_notes n WHERE n.patient_id = p.id)
          OR EXISTS (SELECT 1 FROM manual_payments m WHERE m.patient_id = p.id))
      ORDER BY CASE
        WHEN EXISTS (
          SELECT 1 FROM appointments a
          WHERE a.patient_id = p.id AND a.status NOT IN ('CANCELLED', 'EXPIRED', 'RESCHEDULED')
        )
        OR EXISTS (SELECT 1 FROM clinical_histories h WHERE h.patient_id = p.id)
        OR EXISTS (SELECT 1 FROM manual_payments m WHERE m.patient_id = p.id) THEN 0
        ELSE 1
      END, p.updated_at DESC, p.name, p.id
      LIMIT 200
    `, [query, user.role === "ODONTOLOGO" ? user.professionalId : null, onlyRelevant]);
    return Response.json({ patients: rows });
  });
}

async function cleanupPatients() {
  const db = await getDb();
  return db.transaction(async (sql) => {
    const { rows } = await sql.query<{
      id: string;
      name: string;
      phone: string;
      dni: string | null;
      eligible: boolean;
    }>(`
      SELECT p.id, p.name, p.phone, p.dni,
        (
          NOT EXISTS (
            SELECT 1 FROM appointments a WHERE a.patient_id = p.id
              AND a.status NOT IN ('CANCELLED', 'EXPIRED', 'RESCHEDULED', 'NO_SHOW', 'COMPLETED')
          )
          AND NOT EXISTS (SELECT 1 FROM clinical_histories h WHERE h.patient_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM clinical_history_revisions h WHERE h.patient_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM clinical_notes n WHERE n.patient_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM clinical_odontogram o WHERE o.patient_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM treatment_plans t WHERE t.patient_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM clinical_consents c WHERE c.patient_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM clinical_attachments c WHERE c.patient_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM manual_payments m WHERE m.patient_id = p.id)
        ) AS eligible
      FROM patients p
      ORDER BY p.created_at, p.id FOR UPDATE
    `);

    const byIdentity = new Map<string, typeof rows>();
    for (const row of rows) {
      const key = `${row.name.trim().replace(/\s+/g, " ").toLowerCase()}|${row.phone}|${row.dni ?? ""}`;
      byIdentity.set(key, [...(byIdentity.get(key) ?? []), row]);
    }

    const idsToDelete = new Set<string>();
    for (const group of byIdentity.values()) {
      if (group.length < 2) continue;
      const sorted = [...group].sort((a, b) => {
        if (a.eligible !== b.eligible) return a.eligible ? 1 : -1;
        return a.id.localeCompare(b.id);
      });
      const survivor = sorted[0];
      for (const candidate of sorted.slice(1)) {
        if (!candidate.eligible) continue;
        await sql.query("UPDATE appointments SET patient_id = $1 WHERE patient_id = $2", [survivor.id, candidate.id]);
        await sql.query(
          "INSERT INTO patient_assignments(patient_id, professional_id) SELECT $1, professional_id FROM patient_assignments WHERE patient_id = $2 ON CONFLICT DO NOTHING",
          [survivor.id, candidate.id],
        );
        await sql.query("DELETE FROM patient_assignments WHERE patient_id = $1", [candidate.id]);
        idsToDelete.add(candidate.id);
      }
    }

    const deleted = await sql.query(`
      DELETE FROM patients p
      WHERE p.id = ANY($1::text[])
         OR (
           p.id <> ALL($1::text[])
           AND p.name ~* '<(script|img)([[:space:]>])'
           AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id = p.id)
           AND NOT EXISTS (SELECT 1 FROM patient_assignments pa WHERE pa.patient_id = p.id)
           AND NOT EXISTS (SELECT 1 FROM clinical_histories h WHERE h.patient_id = p.id)
           AND NOT EXISTS (SELECT 1 FROM clinical_notes n WHERE n.patient_id = p.id)
           AND NOT EXISTS (SELECT 1 FROM clinical_odontogram o WHERE o.patient_id = p.id)
           AND NOT EXISTS (SELECT 1 FROM treatment_plans t WHERE t.patient_id = p.id)
           AND NOT EXISTS (SELECT 1 FROM clinical_history_revisions r WHERE r.patient_id = p.id)
           AND NOT EXISTS (SELECT 1 FROM clinical_consents c WHERE c.patient_id = p.id)
           AND NOT EXISTS (SELECT 1 FROM clinical_attachments c WHERE c.patient_id = p.id)
           AND NOT EXISTS (SELECT 1 FROM manual_payments m WHERE m.patient_id = p.id)
         )
    `, [[...idsToDelete]]);

    return { deletedCount: deleted.rowCount ?? idsToDelete.size };
  });
}

export function POST(request: Request) {
  return api(async () => {
    const user = await requireUser(request, ["ADMIN", "RECEPCION"]);
    const body = await readJson(request);
    if (body.action === "cleanup_duplicates") {
      return Response.json(await cleanupPatients());
    }
    if (typeof body.name === "string" && /[<>]/.test(body.name)) {
      throw new HttpError(400, "El nombre no puede contener etiquetas HTML.");
    }
    const patient = patientFields(body);
    const hasDniKey = Object.hasOwn(body, "dni");
    const dni = optionalField(body.dni, "DNI", 20);
    if (dni && !/^[A-Za-z0-9-]{6,20}$/.test(dni)) {
      throw new HttpError(400, "Ingresa un DNI o documento válido.");
    }
    const birth = optionalField(body.birthDate, "fecha de nacimiento", 10);
    if (birth && (!validDate(birth) || birth > limaDate())) {
      throw new HttpError(400, "Ingresa una fecha de nacimiento válida.");
    }
    if (Object.hasOwn(body, "isMinor") && typeof body.isMinor !== "boolean") {
      throw new HttpError(400, "Revisa si el paciente es menor de edad.");
    }
    const birthIsMinor = birth ? isUnder18(birth) : false;
    if (body.isMinor === false && birthIsMinor) {
      throw new HttpError(400, "Un paciente menor de 18 años debe registrarse con datos de apoderado.");
    }
    const isMinor = body.isMinor === true || birthIsMinor;
    let guardianName: string | null = null;
    let guardianDni: string | null = null;
    let guardianPhone: string | null = null;
    if (isMinor) {
      guardianName = optionalField(body.guardianName, "nombre del apoderado", 120);
      guardianDni = optionalField(body.guardianDni, "DNI del apoderado", 20);
      guardianPhone = optionalField(body.guardianPhone, "teléfono del apoderado", 30)?.replace(/[\s()-]/g, "") ?? null;
      if (guardianDni && !/^[A-Za-z0-9-]{6,20}$/.test(guardianDni)) {
        throw new HttpError(400, "Ingresa un DNI de apoderado válido.");
      }
      if (guardianPhone && !/^\+?\d{7,15}$/.test(guardianPhone)) {
        throw new HttpError(400, "Ingresa un teléfono de apoderado válido.");
      }
      if (!guardianName || (!guardianPhone && !guardianDni)) {
        throw new HttpError(400, "Para un paciente menor, registra el nombre y el teléfono o DNI de su apoderado.");
      }
    }
    const professionalValue = body.professionalId ?? body.assignedProfessionalId;
    if (body.professionalId !== undefined && body.assignedProfessionalId !== undefined && body.professionalId !== body.assignedProfessionalId) {
      throw new HttpError(400, "Envía una sola asignación de odontólogo.");
    }
    const professionalId = optionalField(professionalValue, "odontólogo", 80);
    if (professionalId && !professionals.some((professional) => professional.id === professionalId)) {
      throw new HttpError(400, "Selecciona un odontólogo válido.");
    }
    const id = optionalField(body.id, "paciente", 80);
    if (id && !/^[A-Za-z0-9_-]+$/.test(id)) {
      throw new HttpError(400, "Identificador de paciente no válido.");
    }
    const expectedVersion =
      typeof body.expectedVersion === "number" && Number.isInteger(body.expectedVersion)
        ? body.expectedVersion
        : undefined;
    const db = await getDb();
    const { patient: saved, created } = await db.transaction(async (tx) => {
      await assertDniAvailable(tx, dni, id);
      if (id) {
        const { rows: locked } = await tx.query<{ version: number }>("SELECT version FROM patients WHERE id=$1 FOR UPDATE", [id]);
        if (!locked.length) throw new HttpError(404, "No encontramos el paciente.");
        if (expectedVersion !== undefined && locked[0].version !== expectedVersion) {
          throw new HttpError(409, "Este paciente fue editado por otra persona. Recarga sus datos antes de guardar.");
        }
      }
      const patientId = id ?? randomUUID();
      const values = [patientId, patient.name, patient.phone, patient.email, dni, birth, isMinor, guardianName, guardianDni, guardianPhone];
      const query = id
        ? `UPDATE patients p SET name=$2,phone=$3,email=$4,dni=${hasDniKey ? "$5" : "COALESCE($5,p.dni)"},
             birth_date=$6,is_minor=$7,guardian_name=$8,guardian_dni=$9,guardian_phone=$10,
             version=p.version+1,updated_at=now() WHERE p.id=$1`
        : "INSERT INTO patients AS p(id,name,phone,email,dni,birth_date,is_minor,guardian_name,guardian_dni,guardian_phone) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)";
      const { rows } = await tx.query<Record<string, unknown>>(query + ` RETURNING ${projection}`, values);
      if (!rows.length) throw new HttpError(404, "No encontramos el paciente.");
      const row = rows[0] as { id: string; version: number; name: string; phone: string; email: string | null; dni: string | null };
      await tx.query(`INSERT INTO patient_revisions(id,patient_id,version,name,phone,email,dni,changed_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
        [randomUUID(), row.id, row.version, row.name, row.phone, row.email, row.dni, user.id]);
      if (id && hasDniKey) {
        await tx.query("UPDATE appointments SET dni=$2 WHERE patient_id=$1 AND status IN ('PENDING','CONFIRMED','CHECKED_IN','IN_PROGRESS')", [id, dni]);
      }
      if (professionalId) {
        await tx.query("INSERT INTO patient_assignments(patient_id,professional_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [patientId, professionalId]);
      }
      const { rows: assignments } = await tx.query<{ professionalId: string }>(
        `SELECT professional_id AS "professionalId" FROM patient_assignments WHERE patient_id=$1 ORDER BY professional_id`, [patientId]);
      return { patient: { ...rows[0], assignedProfessionalIds: assignments.map((assignment) => assignment.professionalId) }, created: !id };
    });
    return Response.json({ patient: saved }, { status: created ? 201 : 200 });
  });
}

function isUnder18(birthDate: string) {
  const [year, month, day] = birthDate.split("-").map(Number);
  const [todayYear, todayMonth, todayDay] = limaDate().split("-").map(Number);
  const age = todayYear - year - (todayMonth < month || (todayMonth === month && todayDay < day) ? 1 : 0);
  return age < 18;
}
