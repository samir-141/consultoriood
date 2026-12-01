import { requirePermission } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { createCategory, listCategories } from "@/lib/finance-store";
import { api, readJson } from "@/lib/http";
export function GET(request:Request){return api(async()=>{const user=await requirePermission(request,"finance.read");let sensitive=user.role==="ADMIN";if(!sensitive){const db=await getDb();const p=await db.query<{enabled:boolean}>(`SELECT enabled FROM role_permissions WHERE role=$1 AND permission='payroll.read'`,[user.role]);sensitive=p.rows[0]?.enabled===true;}return Response.json({categories:await listCategories(sensitive)});});}
export function POST(request:Request){return api(async()=>{const user=await requirePermission(request,"finance.manage");return Response.json({category:await createCategory(await readJson(request),user.id)},{status:201});});}
