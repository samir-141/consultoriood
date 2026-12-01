import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { currentUserFromToken, SESSION_COOKIE } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { FINANCE_PERMISSIONS, type FinancePermission } from "@/lib/finance-schema";
import {
  getRolePermissions,
  getUserLocations,
  listAccounts,
  listCategories,
  listLocations,
  type Account,
  type Category,
  type Location,
} from "@/lib/finance-store";
import FinanzasPanel from "./FinanzasPanel";
import type {
  AccountItem,
  AccountType,
  CategoryItem,
  LocationItem,
  RoleName,
  StaffUserItem,
} from "./finanzas-types";

export const dynamic = "force-dynamic";

const MANAGE_PERMISSIONS: readonly FinancePermission[] = [
  "locations.manage",
  "accounts.manage",
  "finance.manage",
];

function serializeLocation(loc: Location): LocationItem {
  return {
    ...loc,
    createdAt: loc.createdAt.toISOString(),
    updatedAt: loc.updatedAt.toISOString(),
  };
}

function serializeAccount(acc: Account): AccountItem {
  return {
    ...acc,
    type: acc.type as AccountType,
    createdAt: acc.createdAt.toISOString(),
    updatedAt: acc.updatedAt.toISOString(),
  };
}

function serializeCategory(cat: Category): CategoryItem {
  return {
    ...cat,
    createdAt: cat.createdAt.toISOString(),
    updatedAt: cat.updatedAt.toISOString(),
  };
}

export default async function FinanzasPage() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = await currentUserFromToken(token);
  if (!user) redirect("/ingresar");

  const db = await getDb();
  const myPermissions: FinancePermission[] =
    user.role === "ADMIN"
      ? [...FINANCE_PERMISSIONS]
      : (
          await db.query<{ permission: FinancePermission }>(
            "SELECT permission FROM role_permissions WHERE role = $1 AND enabled = true",
            [user.role],
          )
        ).rows.map((row) => row.permission);

  const canAccess =
    user.role === "ADMIN" || MANAGE_PERMISSIONS.some((perm) => myPermissions.includes(perm));
  if (!canAccess) {
    redirect("/panel");
  }

  const visibleIds = user.role === "ADMIN" ? null : await getUserLocations(user.id);
  const [locations, accounts, categories, rolePermissions] = await Promise.all([
    listLocations(visibleIds),
    listAccounts(visibleIds),
    listCategories(),
    getRolePermissions(),
  ]);

  let staffUsers: StaffUserItem[] = [];
  const userLocationsMap: Record<string, string[]> = {};

  if (user.role === "ADMIN") {
    const [usersRes, ulRes] = await Promise.all([
      db.query<StaffUserItem>(
        'SELECT id, name, role, professional_id AS "professionalId" FROM users ORDER BY role, name',
      ),
      db.query<{ userId: string; locationId: string }>(
        'SELECT user_id AS "userId", location_id AS "locationId" FROM user_locations ORDER BY location_id',
      ),
    ]);
    staffUsers = usersRes.rows;
    for (const u of staffUsers) {
      userLocationsMap[u.id] = [];
    }
    for (const row of ulRes.rows) {
      (userLocationsMap[row.userId] ??= []).push(row.locationId);
    }
  }

  return (
    <FinanzasPanel
      userRole={user.role}
      initialMyPermissions={myPermissions}
      initialLocations={locations.map(serializeLocation)}
      initialAccounts={accounts.map(serializeAccount)}
      initialCategories={categories.map(serializeCategory)}
      initialRolePermissions={rolePermissions.map((row) => ({
        role: row.role as RoleName,
        permission: row.permission,
        enabled: row.enabled,
      }))}
      initialStaffUsers={staffUsers}
      initialUserLocations={userLocationsMap}
    />
  );
}
