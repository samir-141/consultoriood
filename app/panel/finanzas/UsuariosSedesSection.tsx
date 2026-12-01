"use client";

import { useState } from "react";
import { apiJson, errorMessage } from "./finanzas-api";
import { ROLE_LABELS, type LocationItem, type StaffUserItem } from "./finanzas-types";
import styles from "./finanzas.module.css";

function sameIds(left: string[], right: string[]) {
  return left.length === right.length && left.every((id) => right.includes(id));
}

export function UsuariosSedesSection({
  locations,
  staffUsers,
  userLocationsByUser,
  onUserLocationsSaved,
  onNotify,
  onError,
}: {
  locations: LocationItem[];
  staffUsers: StaffUserItem[];
  userLocationsByUser: Record<string, string[]>;
  onUserLocationsSaved: (userId: string, locationIds: string[]) => void;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string[]>>(userLocationsByUser);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);

  const [lastSynced, setLastSynced] = useState(userLocationsByUser);
  if (lastSynced !== userLocationsByUser) {
    const userIds = new Set([...Object.keys(lastSynced), ...Object.keys(userLocationsByUser)]);
    const changedUsers = [...userIds].filter(
      (userId) => !sameIds(lastSynced[userId] ?? [], userLocationsByUser[userId] ?? []),
    );
    setLastSynced(userLocationsByUser);
    if (changedUsers.length > 0) {
      setDrafts((current) => {
        const next = { ...current };
        for (const userId of changedUsers) next[userId] = userLocationsByUser[userId] ?? [];
        return next;
      });
    }
  }

  function toggleLocation(userId: string, locationId: string) {
    setDrafts((current) => {
      const existing = current[userId] ?? [];
      const next = existing.includes(locationId)
        ? existing.filter((id) => id !== locationId)
        : [...existing, locationId];
      return { ...current, [userId]: next };
    });
  }

  function hasChanges(userId: string) {
    const a = new Set(drafts[userId] ?? []);
    const b = new Set(userLocationsByUser[userId] ?? []);
    if (a.size !== b.size) return true;
    for (const id of a) {
      if (!b.has(id)) return true;
    }
    return false;
  }

  async function saveUserLocations(user: StaffUserItem) {
    setSavingUserId(user.id);
    onError("");
    try {
      const locationIds = drafts[user.id] ?? [];
      const res = await apiJson<{ locationIds: string[] }>(
        `/api/panel/finanzas/permisos/usuarios/${encodeURIComponent(user.id)}/sedes`,
        {
          method: "PUT",
          body: JSON.stringify({ locationIds }),
        },
      );
      onUserLocationsSaved(user.id, res.locationIds);
      onNotify(`Sedes asignadas a ${user.name} actualizadas.`);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setSavingUserId(null);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="usuarios-sedes-heading">
      <div className={styles.sectionHead}>
        <div>
          <h2 id="usuarios-sedes-heading">Asignación de usuarios a sedes</h2>
          <p className={styles.sectionDesc}>
            Define qué sedes puede consultar cada miembro del equipo. Administración siempre ve todas las sedes.
          </p>
        </div>
      </div>

      {staffUsers.length === 0 ? (
        <div className={styles.emptyState}>
          <p>No hay usuarios registrados para asignar.</p>
        </div>
      ) : (
        <div className={styles.cardGrid}>
          {staffUsers.map((user) => {
            const isUserAdmin = user.role === "ADMIN";
            const assigned = drafts[user.id] ?? [];
            const changed = !isUserAdmin && hasChanges(user.id);
            return (
              <article key={user.id} className={styles.itemCard}>
                <div className={styles.sectionHead}>
                  <div>
                    <h3 style={{ margin: 0 }}>{user.name}</h3>
                    <span className={styles.helperText}>{ROLE_LABELS[user.role]}</span>
                  </div>
                  {isUserAdmin ? (
                    <span className={styles.badgeDefault}>Todas las sedes</span>
                  ) : (
                    <span className={assigned.length > 0 ? styles.badgeActive : styles.badgeInactive}>
                      {assigned.length === 0 ? "Sin sedes" : `${assigned.length} asignada(s)`}
                    </span>
                  )}
                </div>

                {isUserAdmin ? (
                  <p className={styles.helperText} style={{ margin: 0 }}>
                    Por regla del sistema, Administración tiene acceso automático a todas las sedes activas e inactivas.
                  </p>
                ) : locations.length === 0 ? (
                  <p className={styles.helperText} style={{ margin: 0 }}>
                    No hay sedes disponibles para asignar.
                  </p>
                ) : (
                  <>
                    <div role="group" aria-label={`Sedes de ${user.name}`}>
                      {locations.map((loc) => (
                        <label key={loc.id} className={styles.checkLabel}>
                          <input
                            type="checkbox"
                            checked={assigned.includes(loc.id)}
                            disabled={savingUserId !== null}
                            onChange={() => toggleLocation(user.id, loc.id)}
                          />
                          <span>
                            {loc.name}
                            {!loc.active ? " (Inactiva)" : ""}
                          </span>
                        </label>
                      ))}
                    </div>

                    {assigned.length === 0 && (
                      <p className={styles.helperText} style={{ margin: 0 }}>
                        Lista vacía: este usuario no verá ninguna sede en Finanzas.
                      </p>
                    )}

                    <div className={styles.actions}>
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        disabled={!changed || savingUserId !== null}
                        onClick={() => void saveUserLocations(user)}
                      >
                        {savingUserId === user.id ? "Guardando…" : "Guardar sedes"}
                      </button>
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
