import { requireUser } from "@/lib/auth";
import { changesOf, getUserLocations, setUserLocations } from "@/lib/finance-store";
import { api, HttpError, readJson } from "@/lib/http";
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,{params}:Context){return api(async()=>{const user=await requireUser(request),{id}=await params;if(user.role!=="ADMIN"&&user.id!==id)throw new HttpError(403,"Tu rol no tiene acceso a esta acción.");return Response.json({locationIds:await getUserLocations(id)});});}
export async function PUT(request:Request,{params}:Context){return api(async()=>{const user=await requireUser(request,["ADMIN"]),{id}=await params,body=changesOf(await readJson(request),["locationIds"]);return Response.json({locationIds:await setUserLocations(id,body.locationIds,user.id)});});}
