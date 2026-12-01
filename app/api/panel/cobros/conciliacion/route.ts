import { assignLegacyPayment, reconcileLegacyPayments } from "@/lib/collections";
import { api } from "@/lib/http";

export function GET(request:Request){return api(()=>reconcileLegacyPayments(request));}
export function POST(request:Request){return api(()=>assignLegacyPayment(request));}
