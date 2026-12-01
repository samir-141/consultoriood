import { api } from "@/lib/http";
import { updateTemplate } from "@/lib/recurring-expenses";
type Context={params:Promise<{id:string}>};
export async function PATCH(request:Request,{params}:Context){return api(async()=>{const {id}=await params;return updateTemplate(request,id);});}
