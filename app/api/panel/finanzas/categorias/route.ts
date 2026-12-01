import { requirePermission } from "@/lib/auth";
import { createCategory, listCategories } from "@/lib/finance-store";
import { api, readJson } from "@/lib/http";
export function GET(request:Request){return api(async()=>{await requirePermission(request,"finance.read");return Response.json({categories:await listCategories()});});}
export function POST(request:Request){return api(async()=>{const user=await requirePermission(request,"finance.manage");return Response.json({category:await createCategory(await readJson(request),user.id)},{status:201});});}
