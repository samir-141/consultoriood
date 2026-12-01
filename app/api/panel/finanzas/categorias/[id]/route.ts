import { requirePermission, type User } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { deactivateEntity, getAudit, requireCategoryVisible, updateCategory } from "@/lib/finance-store";
import { api, HttpError, readJson } from "@/lib/http";
type Context={params:Promise<{id:string}>};

async function canReadPayroll(user:User){
  if(user.role==="ADMIN")return true;
  const db=await getDb(),permission=await db.query<{enabled:boolean}>(`SELECT enabled FROM role_permissions WHERE role=$1 AND permission='payroll.read'`,[user.role]);
  return permission.rows[0]?.enabled===true;
}
async function guardCategory(id:string,user:User){await requireCategoryVisible(id,await canReadPayroll(user));}

export async function GET(request:Request,{params}:Context){return api(async()=>{const user=await requirePermission(request,"finance.read"),{id}=await params;await guardCategory(id,user);return Response.json({history:await getAudit("category",id)});});}
export async function PATCH(request:Request,{params}:Context){return api(async()=>{const user=await requirePermission(request,"finance.manage"),{id}=await params;await guardCategory(id,user);const body=await readJson(request),mayChangeSensitivity=await canReadPayroll(user);if(Object.prototype.hasOwnProperty.call(body,"sensitive")&&!mayChangeSensitivity)throw new HttpError(403,"Se requiere payroll.read para cambiar la sensibilidad.");return Response.json({category:await updateCategory(id,body,user.id,mayChangeSensitivity)});});}
export async function DELETE(request:Request,{params}:Context){return api(async()=>{const user=await requirePermission(request,"finance.manage"),{id}=await params;await guardCategory(id,user);return Response.json({category:await deactivateEntity("category",id,user.id)});});}
