import { api } from "@/lib/http";
import { listExpenses, writeExpense } from "@/lib/expenses";
export function GET(request:Request){return api(()=>listExpenses(request));}
export function POST(request:Request){return api(()=>writeExpense(request));}
