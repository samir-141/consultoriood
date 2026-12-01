import { requirePermission } from "@/lib/auth";
import { deactivateEntity, getAudit, updateCategory } from "@/lib/finance-store";
import { api, readJson } from "@/lib/http";
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,{params}:Context){return api(async()=>{await requirePermission(request,"finance.read");const {id}=await params;return Response.json({history:await getAudit("category",id)});});}
export async function PATCH(request:Request,{params}:Context){return api(async()=>{const user=await requirePermission(request,"finance.manage"),{id}=await params,body=await readJson(request);let mayChangeSensitivity=user.role==="ADMIN";if(Object.prototype.hasOwnProperty.call(body,"sensitive")&&!mayChangeSensitivity){await requirePermission(request,"payroll.read");mayChangeSensitivity=true;}return Response.json({category:await updateCategory(id,body,user.id,mayChangeSensitivity)});});}
export async function DELETE(request:Request,{params}:Context){return api(async()=>{const user=await requirePermission(request,"finance.manage"),{id}=await params;return Response.json({category:await deactivateEntity("category",id,user.id)});});}
