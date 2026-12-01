import { api } from "@/lib/http";
import { approveExpense, getExpense, voidExpense } from "@/lib/expenses";
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,{params}:Context){return api(async()=>{const {id}=await params;return getExpense(request,id);});}
export async function PATCH(request:Request,{params}:Context){return api(async()=>{const {id}=await params;return approveExpense(request,id);});}
export async function DELETE(request:Request,{params}:Context){return api(async()=>{const {id}=await params;return voidExpense(request,id);});}
