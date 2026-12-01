"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { FinancePermission } from "@/lib/finance-schema";
import { CategoriasSection } from "./CategoriasSection";
import { CuentasSection } from "./CuentasSection";
import { PermisosSection } from "./PermisosSection";
import { SedesSection } from "./SedesSection";
import { UsuariosSedesSection } from "./UsuariosSedesSection";
import { apiJson, errorMessage } from "./finanzas-api";
import type {
  AccountItem,
  CategoryItem,
  FinanzasTab,
  LocationItem,
  RoleName,
  RolePermissionRow,
  StaffUserItem,
} from "./finanzas-types";
import styles from "./finanzas.module.css";

export default function FinanzasPanel({
  userRole,
  initialMyPermissions,
  initialLocations,
  initialAccounts,
  initialCategories,
  initialRolePermissions,
}: {
  userRole: RoleName;
  initialMyPermissions: FinancePermission[];
  initialLocations: LocationItem[];
  initialAccounts: AccountItem[];
  initialCategories: CategoryItem[];
  initialRolePermissions: RolePermissionRow[];
}) {
  const router = useRouter();
  const isAdmin = userRole === "ADMIN";

  const [myPermissions, setMyPermissions] = useState<FinancePermission[]>(initialMyPermissions);
  const [locations, setLocations] = useState<LocationItem[]>(initialLocations);
  const [accounts, setAccounts] = useState<AccountItem[]>(initialAccounts);
  const [categories, setCategories] = useState<CategoryItem[]>(initialCategories);
  const [rolePermissions, setRolePermissions] = useState<RolePermissionRow[]>(initialRolePermissions);
  const [staffUsers, setStaffUsers] = useState<StaffUserItem[]>([]);
  const [userLocationsByUser, setUserLocationsByUser] = useState<Record<string, string[]>>({});

  const canManageLocations = isAdmin || myPermissions.includes("locations.manage");
  const canManageAccounts = isAdmin || myPermissions.includes("accounts.manage");
  const canManageCategories = isAdmin || myPermissions.includes("finance.manage");

  const availableTabs: { id: FinanzasTab; label: string }[] = [
    ...(canManageLocations || canManageAccounts ? [{ id: "sedes" as const, label: "Sedes" }] : []),
    ...(canManageAccounts ? [{ id: "cuentas" as const, label: "Cuentas y cajas" }] : []),
    ...(canManageCategories ? [{ id: "categorias" as const, label: "Categorías" }] : []),
    ...(isAdmin
      ? [
          { id: "permisos" as const, label: "Permisos por rol" },
          { id: "usuarios" as const, label: "Usuarios y sedes" },
        ]
      : []),
  ];

  const [activeTab, setActiveTab] = useState<FinanzasTab>(() => availableTabs[0]?.id ?? "sedes");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [preselectedLocationId, setPreselectedLocationId] = useState<string | null>(null);
  const [openAccountCreateNonce, setOpenAccountCreateNonce] = useState(0);

  useEffect(() => {
    if (!isAdmin) return;
    apiJson<{ users: StaffUserItem[] }>("/api/panel/finanzas/permisos/usuarios")
      .then(({ users }) => {
        setStaffUsers(users);
        setUserLocationsByUser(Object.fromEntries(users.map((user) => [user.id, user.locationIds])));
      })
      .catch((cause) => setError(errorMessage(cause)));
  }, [isAdmin]);

  async function reloadAll() {
    try {
      const [locRes, accRes, catRes, permRes] = await Promise.all([
        apiJson<{ locations: LocationItem[] }>("/api/panel/finanzas/sedes"),
        apiJson<{ accounts: AccountItem[] }>("/api/panel/finanzas/cuentas"),
        apiJson<{ categories: CategoryItem[] }>("/api/panel/finanzas/categorias"),
        apiJson<{ permissions: RolePermissionRow[]; userLocations: string[] }>("/api/panel/finanzas/permisos"),
      ]);
      setLocations(locRes.locations);
      setAccounts(accRes.accounts);
      setCategories(catRes.categories);
      setRolePermissions(permRes.permissions);
      if (isAdmin) {
        const usersRes = await apiJson<{ users: StaffUserItem[] }>("/api/panel/finanzas/permisos/usuarios");
        setStaffUsers(usersRes.users);
        setUserLocationsByUser(Object.fromEntries(usersRes.users.map((user) => [user.id, user.locationIds])));
      }
      if (!isAdmin) {
        setMyPermissions(
          permRes.permissions
            .filter((row) => row.role === userRole && row.enabled)
            .map((row) => row.permission),
        );
      }
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
      throw cause;
    }
  }

  function notify(msg: string) {
    setError("");
    setNotice(msg);
  }

  function reportError(msg: string) {
    if (msg) setNotice("");
    setError(msg);
  }

  function handleAddAccountForLocation(locationId: string) {
    setPreselectedLocationId(locationId);
    setOpenAccountCreateNonce((n) => n + 1);
    setActiveTab("cuentas");
  }

  function handleUserLocationsSaved(userId: string, locationIds: string[]) {
    setUserLocationsByUser((current) => ({ ...current, [userId]: locationIds }));
    setStaffUsers((current) => current.map((user) => user.id === userId ? { ...user, locationIds } : user));
    router.refresh();
  }

  return (
    <div className={styles.page}>
      <header className={styles.intro}>
        <div>
          <h1>Finanzas</h1>
          <p>Configura sedes, cuentas y cajas receptoras, categorías y permisos financieros del equipo.</p>
        </div>
      </header>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}

      <div className={styles.tabs} role="tablist" aria-label="Secciones de configuración financiera">
        {availableTabs.map((tab) => (
          <button
            key={tab.id}
            id={`tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls={`panel-${tab.id}`}
            className={styles.tabBtn}
            onClick={() => {
              if (tab.id === "cuentas") {
                setPreselectedLocationId(null);
              }
              setActiveTab(tab.id);
              setError("");
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div
        id={`panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`tab-${activeTab}`}
      >
        {activeTab === "sedes" && (
          <SedesSection
            locations={locations}
            accounts={accounts}
            staffUsers={staffUsers}
            userLocationsByUser={userLocationsByUser}
            isAdmin={isAdmin}
            canManageLocations={canManageLocations}
            canManageAccounts={canManageAccounts}
            onReload={reloadAll}
            onNotify={notify}
            onError={reportError}
            onAddAccountForLocation={handleAddAccountForLocation}
            onOpenUserAssignments={() => setActiveTab("usuarios")}
          />
        )}

        {activeTab === "cuentas" && (
          <CuentasSection
            key={`cuentas-${openAccountCreateNonce}`}
            locations={locations}
            accounts={accounts}
            canManageAccounts={canManageAccounts}
            initialCreateLocationId={preselectedLocationId}
            onReload={reloadAll}
            onNotify={notify}
            onError={reportError}
          />
        )}

        {activeTab === "categorias" && (
          <CategoriasSection
            categories={categories}
            canManageCategories={canManageCategories}
            onReload={reloadAll}
            onNotify={notify}
            onError={reportError}
          />
        )}

        {activeTab === "permisos" && isAdmin && (
          <PermisosSection
            rolePermissions={rolePermissions}
            onReload={reloadAll}
            onNotify={notify}
            onError={reportError}
          />
        )}

        {activeTab === "usuarios" && isAdmin && (
          <UsuariosSedesSection
            locations={locations}
            staffUsers={staffUsers}
            userLocationsByUser={userLocationsByUser}
            onUserLocationsSaved={handleUserLocationsSaved}
            onNotify={notify}
            onError={reportError}
          />
        )}
      </div>
    </div>
  );
}
