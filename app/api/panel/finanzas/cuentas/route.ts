import { requirePermission } from "@/lib/auth";
import { createAccount, getUserLocations, listAccounts } from "@/lib/finance-store";
import { api, readJson } from "@/lib/http";
export function GET(request:Request){return api(async()=>{const user=await requirePermission(request,"finance.read");return Response.json({accounts:await listAccounts(user.role==="ADMIN"?null:await getUserLocations(user.id))});});}
export function POST(request:Request){return api(async()=>{const user=await requirePermission(request,"accounts.manage");return Response.json({account:await createAccount(await readJson(request),user.id)},{status:201});});}
