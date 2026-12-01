import { requirePermission } from "@/lib/auth";
import { getRolePermissions, getUserLocations, listLocations } from "@/lib/finance-store";
import { api } from "@/lib/http";
export function GET(request:Request){return api(async()=>{const user=await requirePermission(request,"finance.read");return Response.json({permissions:await getRolePermissions(),userLocations:user.role==="ADMIN"?(await listLocations()).map(x=>x.id):await getUserLocations(user.id)});});}
