import { requirePermission } from "@/lib/auth";
import { setDefaultLocation } from "@/lib/finance-store";
import { api } from "@/lib/http";
type Context={params:Promise<{id:string}>};
export async function PUT(request:Request,{params}:Context){return api(async()=>{const user=await requirePermission(request,"locations.manage"),{id}=await params;return Response.json({location:await setDefaultLocation(id,user.id)});});}
