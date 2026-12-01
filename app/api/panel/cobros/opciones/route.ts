import { listCollectionOptions } from "@/lib/collections";
import { api } from "@/lib/http";

export function GET(request:Request){return api(()=>listCollectionOptions(request));}
