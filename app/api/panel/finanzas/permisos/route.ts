import { requirePermission } from "@/lib/auth";
import { getRolePermissions, getUserLocations, listLocations } from "@/lib/finance-store";
import { api } from "@/lib/http";
export function GET(request: Request) {
  return api(async () => {
    const user = await requirePermission(request, "finance.read");
    const rolePermissions = await getRolePermissions();
    return Response.json({
      permissions: user.role === "ADMIN"
        ? rolePermissions
        : rolePermissions.filter((row) => row.role === user.role),
      userLocations: user.role === "ADMIN"
        ? (await listLocations()).map((location) => location.id)
        : await getUserLocations(user.id),
    });
  });
}
