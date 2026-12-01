import { requireUser } from "@/lib/auth";
import { getAdminServices, getServicePriceHistory } from "@/lib/catalog-store";
import { api } from "@/lib/http";

export function GET(request: Request) {
  return api(async () => {
    await requireUser(request, ["ADMIN", "ODONTOLOGO"]);
    const services = await getAdminServices();
    const histories = Object.fromEntries(await Promise.all(services.map(async (service) => [
      service.id, await getServicePriceHistory(service.id),
    ])));
    return Response.json({ services, histories });
  });
}
