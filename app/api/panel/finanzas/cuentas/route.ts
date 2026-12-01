import { requirePermission } from "@/lib/auth";
import { createAccount, getUserLocations, listAccounts } from "@/lib/finance-store";
import { api, HttpError, readJson } from "@/lib/http";
export function GET(request:Request){return api(async()=>{const user=await requirePermission(request,"finance.read");return Response.json({accounts:await listAccounts(user.role==="ADMIN"?null:await getUserLocations(user.id))});});}
export function POST(request:Request){return api(async()=>{const user=await requirePermission(request,"accounts.manage"),body=await readJson(request);if(user.role!=="ADMIN"&&!(await getUserLocations(user.id)).includes(String(body.locationId)))throw new HttpError(403,"Tu cuenta no tiene acceso a esa sede.");return Response.json({account:await createAccount(body,user.id)},{status:201});});}
