import { requirePermission } from "@/lib/auth";
import { deactivateEntity, getAudit, getUserLocations, updateLocation } from "@/lib/finance-store";
import { api, HttpError, readJson } from "@/lib/http";
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,{params}:Context){return api(async()=>{const user=await requirePermission(request,"finance.read"),{id}=await params;return Response.json({history:await getAudit("location",id,user.role==="ADMIN"?null:await getUserLocations(user.id))});});}
export async function PATCH(request:Request,{params}:Context){return api(async()=>{const user=await requirePermission(request,"locations.manage"),{id}=await params;if(user.role!=="ADMIN"&&!(await getUserLocations(user.id)).includes(id))throw new HttpError(403,"Tu cuenta no tiene acceso a esa sede.");return Response.json({location:await updateLocation(id,await readJson(request),user.id)});});}
export async function DELETE(request:Request,{params}:Context){return api(async()=>{const user=await requirePermission(request,"locations.manage"),{id}=await params;if(user.role!=="ADMIN"&&!(await getUserLocations(user.id)).includes(id))throw new HttpError(403,"Tu cuenta no tiene acceso a esa sede.");return Response.json({location:await deactivateEntity("location",id,user.id)});});}
