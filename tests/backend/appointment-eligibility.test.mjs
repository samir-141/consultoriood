import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("F2 collections and F3 receivables share the same appointment eligibility predicate",async()=>{
  const {appointmentEligibilityPredicate,isAppointmentCollectible}=await import("../../lib/appointment-eligibility.ts");
  const statuses=["PENDING","EXPIRED","RESCHEDULED","CANCELLED","NO_SHOW","CONFIRMED","COMPLETED"];
  const directory=await mkdtemp(path.join(tmpdir(),"dental-appointment-eligibility-"));process.env.DENTAL_DATA_DIR=directory;process.env.NODE_ENV="test";process.env.DENTAL_DEMO_MODE="true";
  const {getDb}=await import("../../lib/db.ts"),db=await getDb();
  try{
    const result=await db.query(`SELECT status FROM unnest($1::text[]) AS x(status) WHERE ${appointmentEligibilityPredicate("status")} ORDER BY status`,[statuses]);
    const eligible=new Set(result.rows.map(row=>row.status));
    for(const status of ["PENDING","EXPIRED","RESCHEDULED","CANCELLED","NO_SHOW"]){assert.equal(isAppointmentCollectible(status),false);assert.equal(eligible.has(status),false);}
    for(const status of ["CONFIRMED","COMPLETED"]){assert.equal(isAppointmentCollectible(status),true);assert.equal(eligible.has(status),true);}
  }finally{await db.close();delete globalThis.dentalDatabase101;delete process.env.DENTAL_DATA_DIR;await rm(directory,{recursive:true,force:true});}
});
