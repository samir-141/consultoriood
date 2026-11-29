import { requireUser } from "@/lib/auth";
import { limaDate, validDate } from "@/lib/clinic-time";
import { getDb } from "@/lib/db";
import { api, HttpError, optionalField, readJson } from "@/lib/http";
import { savePatient } from "@/lib/patients";
import { patientFields } from "@/lib/scheduling";

const projection = `p.id, p.name, p.phone, p.email, p.dni, to_char(p.birth_date, 'YYYY-MM-DD') AS "birthDate",
  p.version, p.updated_at AS "updatedAt"`;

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
    const id = optionalField(body.id, "paciente", 80);
    if (id && !/^[A-Za-z0-9_-]+$/.test(id)) {
      throw new HttpError(400, "Identificador de paciente no válido.");
    }
    const expectedVersion =
      typeof body.expectedVersion === "number" && Number.isInteger(body.expectedVersion)
        ? body.expectedVersion
        : undefined;
    const { patient: saved, created } = await savePatient(await getDb(), {
      id,
      name: patient.name,
      phone: patient.phone,
      email: patient.email,
      dni,
      birthDate: birth,
      dniProvided: hasDniKey,
      expectedVersion,
      changedBy: user.id,
    });
    return Response.json({ patient: saved }, { status: created ? 201 : 200 });
  });
}
