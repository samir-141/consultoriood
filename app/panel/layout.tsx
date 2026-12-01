import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { currentUserFromToken, SESSION_COOKIE } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { FINANCE_PERMISSIONS, type FinancePermission } from "@/lib/finance-schema";
import { StaffShell } from "./panel-shell";

async function loadUserFinancePermissions(role: string): Promise<FinancePermission[]> {
  if (role === "ADMIN") return [...FINANCE_PERMISSIONS];
  const db = await getDb();
  const { rows } = await db.query<{ permission: FinancePermission }>(
    "SELECT permission FROM role_permissions WHERE role = $1 AND enabled = true",
    [role],
  );
  return rows.map((row) => row.permission);
}

export default async function StaffLayout({ children }: { children: ReactNode }) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = await currentUserFromToken(token);

  if (!user) {
    redirect("/ingresar");
  }

  const financePermissions = await loadUserFinancePermissions(user.role);

  return (
    <StaffShell initialStaff={user} initialPermissions={financePermissions}>
      {children}
    </StaffShell>
  );
}
