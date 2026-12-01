import { api } from "@/lib/http";
import { getDb } from "@/lib/db";
import { createTemplate, materialize, recurring } from "@/lib/recurring-expenses";

type TemplateRow = {
  id: string; location_id: string; account_id: string; category_id: string; amount_cents: number;
  beneficiary: string | null; concept: string; periodicity: string; day: number; month: number | null;
  valid_from: string | Date; valid_until: string | Date | null; requires_approval: boolean; active: boolean;
};

export function GET(request:Request){return api(async()=>{
  const response=await recurring(request),payload=await response.json() as {templates?:TemplateRow[];hasMore?:boolean;total?:number;error?:string};
  if(!response.ok)return Response.json(payload,{status:response.status});
  const templates=payload.templates??[];
  if(!templates.length)return Response.json({templates,hasMore:payload.hasMore??false,total:payload.total??0});
  const ids=templates.map(template=>template.id),db=await getDb();
  const occurrences=await db.query<{id:string;templateId:string;periodKey:string;dueOn:string;amountCents:number;actualAmountCents:number|null;status:string;reason:string|null}>(
    `SELECT id,template_id AS "templateId",period_key AS "periodKey",due_on::text AS "dueOn",expected_amount_cents AS "amountCents",actual_amount_cents AS "actualAmountCents",status,reason FROM expense_occurrences WHERE template_id=ANY($1::text[]) ORDER BY due_on DESC LIMIT 1000`,[ids]);
  const grouped=new Map<string,typeof occurrences.rows>();
  for(const occurrence of occurrences.rows){const list=grouped.get(occurrence.templateId)??[];list.push(occurrence);grouped.set(occurrence.templateId,list);}
  return Response.json({templates:templates.map(template=>({id:template.id,locationId:template.location_id,accountId:template.account_id,categoryId:template.category_id,amountCents:template.amount_cents,beneficiary:template.beneficiary,concept:template.concept,periodicity:template.periodicity,day:template.day,month:template.month,validFrom:String(template.valid_from).slice(0,10),validUntil:template.valid_until?String(template.valid_until).slice(0,10):null,requiresApproval:template.requires_approval,active:template.active,occurrences:grouped.get(template.id)??[]})),hasMore:payload.hasMore??false,total:payload.total??templates.length});
});}
export function POST(request:Request){return api(()=>request.headers.get("x-recurring-action")==="generate-due"?materialize(request):createTemplate(request));}
