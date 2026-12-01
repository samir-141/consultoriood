import { requireUser } from "@/lib/auth";
import { listUsersForLocationAssignment } from "@/lib/finance-store";
import { api } from "@/lib/http";
export function GET(request:Request){return api(async()=>{await requireUser(request,["ADMIN"]);return Response.json({users:await listUsersForLocationAssignment()});});}
