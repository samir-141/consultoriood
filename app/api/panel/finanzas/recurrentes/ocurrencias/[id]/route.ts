import { api } from "@/lib/http";
import { actOccurrence } from "@/lib/recurring-expenses";
type Context={params:Promise<{id:string}>};
export async function POST(request:Request,{params}:Context){return api(async()=>{const {id}=await params;return actOccurrence(request,id);});}
