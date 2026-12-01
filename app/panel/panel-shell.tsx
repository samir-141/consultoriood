"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useState, type ReactNode } from "react";
import { ClinicBrand } from "@/app/components/clinic-brand";
import { professionals } from "@/config/site";
import type { FinancePermission } from "@/lib/finance-schema";
import { errorMessage, roleLabels, StaffContext, type Role, type Staff } from "./agenda/staff";
import styles from "./agenda/staff.module.css";

const everyone: Role[] = ["ADMIN", "RECEPCION", "ODONTOLOGO"];
const financeManagePermissions: readonly FinancePermission[] = [
  "locations.manage",
  "accounts.manage",
  "finance.manage",
];

const FinancePermissionsContext = createContext<readonly FinancePermission[]>([]);

export function useFinancePermissions() {
  return useContext(FinancePermissionsContext);
}

type Destination = {
  href: string;
  label: string;
  roleLabels?: Partial<Record<Role, string>>;
  roles: Role[];
  requiresFinanceConfig?: boolean;
};

const destinations: Destination[] = [
  { href: "/panel", label: "Resumen", roles: everyone },
  {
    href: "/panel/agenda",
    label: "Agenda",
    roleLabels: { RECEPCION: "Agendar paciente", ODONTOLOGO: "Mi agenda" },
    roles: everyone,
  },
  {
    href: "/panel/citas",
    label: "Citas y doctores",
    roleLabels: { RECEPCION: "Agenda programada" },
    roles: ["ADMIN", "RECEPCION"],
  },
  { href: "/panel/pacientes", label: "Pacientes", roles: everyone },
  { href: "/panel/clinica", label: "Clínica", roles: ["ADMIN", "ODONTOLOGO"] },
  { href: "/panel/servicios", label: "Servicios", roles: ["ADMIN", "ODONTOLOGO"] },
  { href: "/panel/pagos", label: "Pagos", roles: ["ADMIN"] },
  { href: "/panel/finanzas", label: "Finanzas", roles: ["ADMIN"], requiresFinanceConfig: true },
  { href: "/panel/mensajes", label: "Mensajes", roles: ["ADMIN", "RECEPCION"] },
];

function destinationLabel(destination: Destination, role: Role) {
  return destination.roleLabels?.[role] ?? destination.label;
}

function canViewDestination(
  destination: Destination,
  role: Role,
  permissions: readonly FinancePermission[],
) {
  if (!destination.roles.includes(role)) return false;
  if (!destination.requiresFinanceConfig) return true;
  if (role === "ADMIN") return true;
  return permissions.includes("finance.dashboard") || permissions.includes("finance.read") ||
    financeManagePermissions.some((permission) => permissions.includes(permission));
}

export function StaffShell({
  initialStaff,
  initialPermissions = [],
  children,
}: {
  initialStaff: Staff;
  initialPermissions?: readonly FinancePermission[];
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [staff] = useState<Staff>(initialStaff);
  const [sessionError, setSessionError] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    setSessionError("");
    try {
      const response = await fetch("/api/sesion", { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error ?? "No se pudo cerrar la sesión.");
      }
      router.replace("/ingresar");
      router.refresh();
    } catch (error) {
      setSessionError(errorMessage(error));
      setSigningOut(false);
    }
  }

  const current = destinations.findLast((destination) => (
    pathname === destination.href || pathname.startsWith(destination.href + "/")
  ));
  const allowed = !current || canViewDestination(current, staff.role, initialPermissions);

  return (
    <StaffContext.Provider value={staff}>
    <FinancePermissionsContext.Provider value={initialPermissions}>
      <div className={styles.workspace}>
        <a className={styles.skip} href="#contenido">Saltar al contenido</a>
        <header className={styles.bar}>
          <div className={styles.wrap}>
            <div className={styles.barRow}>
              <ClinicBrand href="/panel" />
              <div className={styles.account}>
                <div className={styles.accountMeta}>
                  <strong>{staff.name}</strong>
                  <span>
                    {roleLabels[staff.role]}
                    {staff.professionalId
                      ? (() => {
                        const prof = professionals.find((p) => p.id === staff.professionalId);
                        return prof?.title ? ` · ${prof.title}` : "";
                      })()
                      : ""}
                  </span>
                </div>
                <button className={styles.secondary} type="button" disabled={signingOut} onClick={signOut}>
                  {signingOut ? "Cerrando…" : "Cerrar sesión"}
                </button>
              </div>
            </div>
            <nav aria-label="Panel del equipo" className={styles.nav}>
              {destinations
                .filter((destination) => canViewDestination(destination, staff.role, initialPermissions))
                .map((destination) => (
                  <Link key={destination.href} href={destination.href} aria-current={current?.href === destination.href ? "page" : undefined}>
                    {destinationLabel(destination, staff.role)}
                  </Link>
                ))}
            </nav>
          </div>
        </header>
        <main className={`${styles.wrap} ${styles.main}`} id="contenido" tabIndex={-1}>
          {sessionError && <p role="alert" className={styles.error}>{sessionError}</p>}
          {allowed ? children : (
            <section className={`${styles.card} ${styles.stack}`}>
              <h1>Acceso restringido</h1>
              <p>Esta sección requiere otro rol del equipo.</p>
              <Link className={styles.secondary} href="/panel">Volver al resumen</Link>
            </section>
          )}
        </main>
      </div>
    </FinancePermissionsContext.Provider>
    </StaffContext.Provider>
  );
}
