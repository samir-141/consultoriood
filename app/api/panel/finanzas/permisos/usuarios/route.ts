import { requirePermission } from "@/lib/auth";
import { listUsersForLocationAssignment } from "@/lib/finance-store";
import { api } from "@/lib/http";
export function GET(request:Request){return api(async()=>{await requirePermission(request,"locations.manage");return Response.json({users:await listUsersForLocationAssignment()});});}
