import { api } from "@/lib/http";
import { getExpenseProof } from "@/lib/expenses";
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,{params}:Context){return api(async()=>{const {id}=await params;return getExpenseProof(request,id);});}
