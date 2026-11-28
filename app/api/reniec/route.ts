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

    const result = await lookupReniec(dni, {
      token: process.env.RENIEC_API_TOKEN?.trim() || process.env.APIS_NET_PE_TOKEN?.trim(),
      customUrl: process.env.RENIEC_API_URL,
    });
    return Response.json(result);
  });
}
