import { requirePermission } from "@/lib/auth";
import { createLocation, getUserLocations, listLocations } from "@/lib/finance-store";
import { api, readJson } from "@/lib/http";
export function GET(request: Request) { return api(async () => { const user=await requirePermission(request,"finance.read"); return Response.json({ locations: await listLocations(user.role==="ADMIN"?null:await getUserLocations(user.id)) }); }); }
export function POST(request: Request) { return api(async () => { const user=await requirePermission(request,"locations.manage"); return Response.json({ location: await createLocation(await readJson(request),user.id) },{status:201}); }); }
