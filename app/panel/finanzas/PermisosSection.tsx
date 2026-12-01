"use client";

import { useMemo, useState } from "react";
import { FINANCE_PERMISSIONS, type FinancePermission } from "@/lib/finance-schema";
import { ConfirmBanner } from "./FinanceShared";
import { apiJson, errorMessage } from "./finanzas-api";
import {
  PERMISSION_META,
  ROLE_LABELS,
  ROLE_ORDER,
  SENSITIVE_PERMISSIONS,
  type RoleName,
  type RolePermissionRow,
} from "./finanzas-types";
import styles from "./finanzas.module.css";

type EditableRole = "RECEPCION" | "ODONTOLOGO";

function buildRoleMap(rows: RolePermissionRow[]): Record<RoleName, Set<FinancePermission>> {
  const map: Record<RoleName, Set<FinancePermission>> = {
    ADMIN: new Set(FINANCE_PERMISSIONS),
    RECEPCION: new Set(),
    ODONTOLOGO: new Set(),
  };
  for (const row of rows) {
    if (row.role === "ADMIN") continue;
    if (row.enabled) {
      map[row.role].add(row.permission);
    }
  }
  return map;
}

function samePermissions(left: Set<FinancePermission>, right: Set<FinancePermission>) {
  return left.size === right.size && [...left].every((permission) => right.has(permission));
}

export function PermisosSection({
  rolePermissions,
  onReload,
  onNotify,
  onError,
}: {
  rolePermissions: RolePermissionRow[];
  onReload: () => Promise<void>;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}) {
  const savedMap = useMemo(() => buildRoleMap(rolePermissions), [rolePermissions]);

  const [drafts, setDrafts] = useState<Record<EditableRole, FinancePermission[]>>(() => ({
    RECEPCION: [...savedMap.RECEPCION],
    ODONTOLOGO: [...savedMap.ODONTOLOGO],
  }));
  const [confirmSensitiveRole, setConfirmSensitiveRole] = useState<{
    role: EditableRole;
    newlyGranted: FinancePermission[];
  } | null>(null);
  const [savingRole, setSavingRole] = useState<EditableRole | null>(null);

  // Sincroniza borradores cuando el servidor devuelve cambios frescos.
  const [lastSynced, setLastSynced] = useState(rolePermissions);
  if (lastSynced !== rolePermissions) {
    const previousMap = buildRoleMap(lastSynced);
    const changedRoles = ( ["RECEPCION", "ODONTOLOGO"] as const).filter(
      (role) => !samePermissions(previousMap[role], savedMap[role]),
    );
    setLastSynced(rolePermissions);
    if (changedRoles.length > 0) {
      setDrafts((current) => {
        const next = { ...current };
        for (const role of changedRoles) next[role] = [...savedMap[role]];
        return next;
      });
    }
  }

  function hasRoleChanges(role: EditableRole) {
    const draftSet = new Set(drafts[role]);
    const savedSet = savedMap[role];
    if (draftSet.size !== savedSet.size) return true;
    for (const perm of draftSet) {
      if (!savedSet.has(perm)) return true;
    }
    return false;
  }

  function newlyGrantedSensitive(role: EditableRole): FinancePermission[] {
    return drafts[role].filter(
      (permission) =>
        SENSITIVE_PERMISSIONS.includes(permission) && !savedMap[role].has(permission),
    );
  }

  function togglePermission(role: EditableRole, permission: FinancePermission) {
    setDrafts((current) => {
      const exists = current[role].includes(permission);
      const next = exists
        ? current[role].filter((item) => item !== permission)
        : [...current[role], permission];
      return { ...current, [role]: next };
    });
    setConfirmSensitiveRole(null);
  }

  async function commitSave(role: EditableRole) {
    setSavingRole(role);
    onError("");
    try {
      await apiJson(`/api/panel/finanzas/permisos/${encodeURIComponent(role)}`, {
        method: "PUT",
        body: JSON.stringify({ permissions: drafts[role] }),
      });
      setConfirmSensitiveRole(null);
      await onReload();
      onNotify(`Permisos de ${ROLE_LABELS[role]} guardados.`);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setSavingRole(null);
    }
  }

  function requestSave(role: EditableRole) {
    const sensitive = newlyGrantedSensitive(role);
    if (sensitive.length > 0) {
      setConfirmSensitiveRole({ role, newlyGranted: sensitive });
      return;
    }
    void commitSave(role);
  }

  const pendingSensitiveAny = (["RECEPCION", "ODONTOLOGO"] as const).flatMap((role) =>
    newlyGrantedSensitive(role).map((permission) => ({ role, permission })),
  );

  return (
    <section className={styles.card} aria-labelledby="permisos-heading">
      <div className={styles.sectionHead}>
        <div>
          <h2 id="permisos-heading">Permisos por rol</h2>
          <p className={styles.sectionDesc}>
            Solo Administración ve y edita esta matriz. Administración siempre conserva todos los permisos.
          </p>
        </div>
      </div>

      {pendingSensitiveAny.length > 0 && !confirmSensitiveRole && (
        <div className={styles.warningBox} role="alert">
          <strong>Aviso de acceso sensible pendiente</strong>
          <span>
            Estás habilitando acceso a{" "}
            {pendingSensitiveAny
              .map(
                ({ role, permission }) =>
                  `${PERMISSION_META[permission].label.toLowerCase()} para ${ROLE_LABELS[role]}`,
              )
              .join(" y ")}
            . Se te pedirá confirmación antes de guardar.
          </span>
        </div>
      )}

      {confirmSensitiveRole && (
        <ConfirmBanner
          title={`¿Otorgar acceso sensible a ${ROLE_LABELS[confirmSensitiveRole.role]}?`}
          description={`Vas a habilitar: ${confirmSensitiveRole.newlyGranted
            .map((p) => PERMISSION_META[p].label)
            .join(", ")}. Este rol podrá consultar información confidencial de sueldos y/o comisiones.`}
          confirmLabel="Confirmar y guardar permisos"
          busy={savingRole === confirmSensitiveRole.role}
          onConfirm={() => void commitSave(confirmSensitiveRole.role)}
          onCancel={() => setConfirmSensitiveRole(null)}
        />
      )}

      <div className={styles.tableWrap}>
        <table className={styles.matrixTable}>
          <caption>Matriz editable de permisos financieros por rol</caption>
          <thead>
            <tr>
              <th>Permiso</th>
              {ROLE_ORDER.map((role) => (
                <th key={role} scope="col">
                  {ROLE_LABELS[role]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {FINANCE_PERMISSIONS.map((permission) => {
              const meta = PERMISSION_META[permission];
              return (
                <tr key={permission}>
                  <th scope="row">
                    <div className={styles.badgeRow}>
                      <span>{meta.label}</span>
                      {meta.sensitive && <span className={styles.badgeSensitive}>Sueldos / Comisiones</span>}
                    </div>
                    <small className={styles.helperText}>{meta.description}</small>
                  </th>
                  <td data-label={ROLE_LABELS.ADMIN}>
                    <label className={styles.checkLabel}>
                      <input
                        type="checkbox"
                        checked
                        disabled
                        aria-label={`${ROLE_LABELS.ADMIN}: ${meta.label} (fijo)`}
                      />
                      <span>Siempre activo</span>
                    </label>
                  </td>
                  {(["RECEPCION", "ODONTOLOGO"] as const).map((role) => {
                    const checked = drafts[role].includes(permission);
                    return (
                      <td key={role} data-label={ROLE_LABELS[role]}>
                        <label className={styles.checkLabel}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={savingRole !== null}
                            aria-label={`${ROLE_LABELS[role]}: ${meta.label}`}
                            onChange={() => togglePermission(role, permission)}
                          />
                          <span>{checked ? "Permitido" : "Sin acceso"}</span>
                        </label>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className={styles.cardGrid}>
        {(["RECEPCION", "ODONTOLOGO"] as const).map((role) => {
          const changed = hasRoleChanges(role);
          return (
            <div key={role} className={styles.subCard}>
              <div className={styles.sectionHead}>
                <div>
                  <strong>{ROLE_LABELS[role]}</strong>
                  <p className={styles.helperText} style={{ margin: ".2rem 0 0" }}>
                    {changed ? "Tienes cambios sin guardar." : "Permisos sincronizados con el servidor."}
                  </p>
                </div>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={!changed || savingRole !== null}
                  onClick={() => requestSave(role)}
                >
                  {savingRole === role ? "Guardando…" : `Guardar ${ROLE_LABELS[role]}`}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
