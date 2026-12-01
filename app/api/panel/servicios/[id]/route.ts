import { requireUser } from "@/lib/auth";
import { updateService } from "@/lib/catalog-store";
import { api, readJson } from "@/lib/http";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  return api(async () => {
    const user = await requireUser(request, ["ADMIN", "ODONTOLOGO"]);
    const changes = await readJson(request);
    return Response.json({ service: await updateService(id, changes, user.id) });
  });
}
