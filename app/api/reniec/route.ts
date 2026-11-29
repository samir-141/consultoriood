import { currentUser, SESSION_COOKIE } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { api } from "@/lib/http";
import { lookupReniec } from "@/lib/reniec";
import { enforceLocalRequestLimit } from "@/lib/request-limit";

export function GET(request: Request) {
  return api(async () => {
    const dni = new URL(request.url).searchParams.get("dni")?.trim() ?? "";
    if (!/^\d{8}$/.test(dni)) {
      return Response.json(
        { ok: false, error: "Ingresa un DNI válido de 8 dígitos." },
        { status: 400 },
      );
    }

    enforceLocalRequestLimit("reniec", request);

    // Solo el personal autenticado consulta nombres y teléfonos en la base de clientes;
    // visitantes anónimos nunca reciben teléfonos ni membresía desde PostgreSQL.
    const rawCookie = request.headers.get("cookie");
    if (rawCookie?.includes(SESSION_COOKIE + "=")) {
      const user = await currentUser(request);
      if (user) {
        const db = await getDb();
        const { rows } = await db.query<{ name: string; phone: string }>(`
          SELECT p.name, p.phone
            FROM patients p
           WHERE p.dni = $1
             AND ($2::text IS NULL OR EXISTS (
               SELECT 1 FROM patient_assignments pa
                WHERE pa.patient_id = p.id AND pa.professional_id = $2
             ))
           ORDER BY p.created_at DESC, p.id DESC
           LIMIT 1
        `, [dni, user.role === "ODONTOLOGO" ? user.professionalId : null]);

        if (rows[0]) {
          return Response.json({
            ok: true,
            dni,
            configured: true,
            fullName: rows[0].name,
            phone: rows[0].phone,
            registered: true,
            source: "database",
          });
        }
      }
    }

    const result = await lookupReniec(dni, {
      token: process.env.RENIEC_API_TOKEN?.trim() || process.env.APIS_NET_PE_TOKEN?.trim(),
      customUrl: process.env.RENIEC_API_URL,
    });
    return Response.json(result);
  });
}
