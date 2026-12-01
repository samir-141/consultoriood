import { clinic, professionals } from "@/lib/catalog";
import { getPublicServices } from "@/lib/catalog-store";

// Solo campos de PublicService: nunca columnas internas de la tabla `services`.
export const dynamic = "force-dynamic";

export async function GET() {
  const services = await getPublicServices();
  return Response.json({ clinic, services, professionals });
}
