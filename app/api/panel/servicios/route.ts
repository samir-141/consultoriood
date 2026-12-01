import { requireUser } from "@/lib/auth";
import { getAdminServices, getServicePriceHistories } from "@/lib/catalog-store";
import { api } from "@/lib/http";

export function GET(request: Request) {
  return api(async () => {
    await requireUser(request, ["ADMIN", "ODONTOLOGO"]);
    const services = await getAdminServices();
    // Una sola consulta para todos los historiales (antes era una por servicio).
    const histories = await getServicePriceHistories(services.map((service) => service.id));
    return Response.json({ services, histories });
  });
}
