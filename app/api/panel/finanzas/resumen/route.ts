import { api } from "@/lib/http";
import { financeSummary } from "@/lib/finance-summary";
export function GET(request:Request){return api(()=>financeSummary(request));}
