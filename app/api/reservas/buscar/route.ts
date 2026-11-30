import { api, readJson } from "@/lib/http";
import { enforceLocalRequestLimit } from "@/lib/request-limit";
import { recoverAppointment } from "@/lib/scheduling";
import { validateReservasBuscar } from "@/lib/reservas-validation";

export function POST(request: Request) {
  return api(async () => {
    const body = validateReservasBuscar(await readJson(request));
    enforceLocalRequestLimit("token", request);
    return Response.json(await recoverAppointment(body));
  });
}
