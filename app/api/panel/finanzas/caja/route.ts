import { api } from "@/lib/http";
import { cashRegisters, mutateCash } from "@/lib/cash-registers";
export function GET(request:Request){return api(()=>cashRegisters(request));}
export function POST(request:Request){return api(()=>mutateCash(request));}
