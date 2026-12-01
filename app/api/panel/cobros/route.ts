import { listCollections, writeCollection } from "@/lib/collections";
import { api } from "@/lib/http";

export function GET(request:Request){return api(()=>listCollections(request));}
export function POST(request:Request){return api(()=>writeCollection(request));}
