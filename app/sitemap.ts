import type { MetadataRoute } from "next";
import { getPublicServices } from "@/lib/catalog-store";
import { publicSiteOrigin } from "./public-url";

// Decisión T0 (opción A): se genera por solicitud con los servicios activos de la BD;
// así un alta/baja no requiere revalidatePath('/sitemap.xml').
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = publicSiteOrigin();
  if (!origin) return [];

  const services = await getPublicServices();
  return [
    { url: origin },
    ...services.map(({ id }) => ({ url: new URL(`/servicios/${id}`, origin).href })),
  ];
}
