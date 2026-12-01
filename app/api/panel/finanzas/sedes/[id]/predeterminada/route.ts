import { requirePermission } from "@/lib/auth";
import { changesOf, getUserLocations, listLocations, setDefaultLocation } from "@/lib/finance-store";
import { api, HttpError, readJson } from "@/lib/http";
type Context={params:Promise<{id:string}>};
export async function PUT(request:Request,{params}:Context){return api(async()=>{const user=await requirePermission(request,"locations.manage"),{id}=await params;changesOf(await readJson(request),[]);if(user.role!=="ADMIN"){const locations=await listLocations(),assigned=await getUserLocations(user.id);if(!locations.some(location=>location.id===id))throw new HttpError(404,"El registro no existe.");const currentDefault=locations.find(location=>location.isDefault);if(!assigned.includes(id)||(currentDefault&&!assigned.includes(currentDefault.id)))throw new HttpError(403,"Tu cuenta no tiene acceso a esa sede.");}return Response.json({location:await setDefaultLocation(id,user.id)});});}
