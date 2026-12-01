import { requirePermission } from "@/lib/auth";
import { deactivateEntity, getAudit, getUserLocations, updateAccount } from "@/lib/finance-store";
import { api, readJson } from "@/lib/http";
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,{params}:Context){return api(async()=>{const user=await requirePermission(request,"finance.read"),{id}=await params;return Response.json({history:await getAudit("account",id,user.role==="ADMIN"?null:await getUserLocations(user.id))});});}
export async function PATCH(request:Request,{params}:Context){return api(async()=>{const user=await requirePermission(request,"accounts.manage"),{id}=await params;return Response.json({account:await updateAccount(id,await readJson(request),user.id)});});}
export async function DELETE(request:Request,{params}:Context){return api(async()=>{const user=await requirePermission(request,"accounts.manage"),{id}=await params;return Response.json({account:await deactivateEntity("account",id,user.id)});});}
