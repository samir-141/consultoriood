import { requireUser } from "@/lib/auth";
import { changesOf, setRolePermissions } from "@/lib/finance-store";
import { api, readJson } from "@/lib/http";
type Context={params:Promise<{role:string}>};
export async function PUT(request:Request,{params}:Context){return api(async()=>{const user=await requireUser(request,["ADMIN"]),{role}=await params,body=changesOf(await readJson(request),["permissions"]);return Response.json({permissions:await setRolePermissions(role,body.permissions,user.id)});});}
