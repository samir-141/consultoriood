import { configurePaymentMethod } from "@/lib/collections";
import { api } from "@/lib/http";

export async function PATCH(request:Request,{params}:{params:Promise<{id:string}>}){const {id}=await params;return api(()=>configurePaymentMethod(request,id));}
