import { getDb } from "@/lib/db";
import { api, HttpError, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { integerBetween } from "@/lib/clinical-validation";
export function GET(request:Request){return api(async()=>{await requireUser(request,["ADMIN"]);const db=await getDb(),r=await db.query<{value:string}>(`SELECT value::text AS value FROM finance_settings WHERE key='expense_approval_threshold_cents'`);return Response.json({thresholdCents:Number(r.rows[0]?.value??0)});});}
export function PUT(request:Request){return api(async()=>{const user=await requireUser(request,["ADMIN"]),b=await readJson(request);if(Object.keys(b).some(k=>k!=="thresholdCents"))throw new HttpError(400,"Revisa los cambios enviados.");const value=integerBetween(b.thresholdCents,"el umbral",0,999999999),db=await getDb();await db.query(`UPDATE finance_settings SET value=$1::jsonb,updated_by=$2,updated_at=now() WHERE key='expense_approval_threshold_cents'`,[JSON.stringify(value),user.id]);return Response.json({thresholdCents:value});});}
