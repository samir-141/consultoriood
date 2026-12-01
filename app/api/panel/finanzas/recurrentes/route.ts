import { api } from "@/lib/http";
import { createTemplateIdempotent, materialize, recurring } from "@/lib/recurring-expenses";
export function GET(request:Request){return api(()=>recurring(request));}
export function POST(request:Request){return api(()=>request.headers.get("x-recurring-action")==="generate-due"?materialize(request):createTemplateIdempotent(request));}
