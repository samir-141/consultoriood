"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AuditPanel, ConfirmBanner, StatusBadge } from "./FinanceShared";
import { apiJson, errorMessage, formatLimaDate } from "./finanzas-api";
import {
  ACCOUNT_TYPE_LABELS,
  ROLE_LABELS,
  type AccountItem,
  type LocationItem,
  type StaffUserItem,
} from "./finanzas-types";
import styles from "./finanzas.module.css";

type LocationFormState = {
  name: string;
  address: string;
  phone: string;
  sortOrder: string;
  active: boolean;
};

const emptyForm: LocationFormState = {
  name: "",
  address: "",
  phone: "",
  sortOrder: "0",
  active: true,
};

function formFromLocation(location: LocationItem): LocationFormState {
  return {
    name: location.name,
    address: location.address ?? "",
    phone: location.phone ?? "",
    sortOrder: String(location.sortOrder),
    active: location.active,
  };
}

export function SedesSection({
  locations,
  accounts,
  staffUsers,
  userLocationsByUser,
  isAdmin,
  canManageLocations,
  canManageAccounts,
  onReload,
  onNotify,
  onError,
  onAddAccountForLocation,
  onOpenUserAssignments,
}: {
  locations: LocationItem[];
  accounts: AccountItem[];
  staffUsers: StaffUserItem[];
  userLocationsByUser: Record<string, string[]>;
  isAdmin: boolean;
  canManageLocations: boolean;
  canManageAccounts: boolean;
  onReload: () => Promise<void>;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
  onAddAccountForLocation: (locationId: string) => void;
  onOpenUserAssignments: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState<LocationItem | null>(null);
  const [deactivateError, setDeactivateError] = useState("");
  const [replacementDefaultId, setReplacementDefaultId] = useState("");
  const [confirmMakeDefault, setConfirmMakeDefault] = useState<LocationItem | null>(null);
  const [form, setForm] = useState<LocationFormState>(emptyForm);
  const [formError, setFormError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const formHeadingRef = useRef<HTMLHeadingElement>(null);
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (creating || editingId) {
      formHeadingRef.current?.focus();
    }
  }, [creating, editingId]);

  useEffect(() => {
    if (selectedId) {
      detailHeadingRef.current?.focus();
    }
  }, [selectedId]);

  const selectedLocation = selectedId
    ? locations.find((location) => location.id === selectedId) ?? null
    : null;

  function openCreate() {
    setEditingId(null);
    setCreating(true);
    setForm(emptyForm);
    setFormError("");
    setConfirmDeactivate(null);
  }

  function openEdit(location: LocationItem) {
    setCreating(false);
    setEditingId(location.id);
    setForm(formFromLocation(location));
    setFormError("");
    setConfirmDeactivate(null);
  }

  function closeForm() {
    setCreating(false);
    setEditingId(null);
    setFormError("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    onError("");

    const trimmedName = form.name.trim();
    const sortOrder = Number(form.sortOrder);
    if (!trimmedName) {
      setFormError("Ingresa el nombre de la sede.");
      return;
    }
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) {
      setFormError("El orden debe ser un número entero entre 0 y 100000.");
      return;
    }

    if (creating) {
      setBusyId("create");
      try {
        const res = await apiJson<{ location: LocationItem }>("/api/panel/finanzas/sedes", {
          method: "POST",
          body: JSON.stringify({
            name: trimmedName,
            address: form.address.trim() || undefined,
            phone: form.phone.trim() || undefined,
            active: form.active,
            sortOrder,
          }),
        });
        setCreating(false);
        setSelectedId(res.location.id);
        await onReload();
        onNotify(`Sede "${res.location.name}" creada.`);
      } catch (cause) {
        setFormError(errorMessage(cause));
      } finally {
        setBusyId(null);
      }
      return;
    }

    const original = locations.find((item) => item.id === editingId);
    if (!original) return;

    const changed: Record<string, string | number | boolean> = {};
    if (trimmedName !== original.name) changed.name = trimmedName;
    if (form.address.trim() !== (original.address ?? "")) changed.address = form.address.trim();
    if (form.phone.trim() !== (original.phone ?? "")) changed.phone = form.phone.trim();
    if (sortOrder !== original.sortOrder) changed.sortOrder = sortOrder;
    if (form.active !== original.active) changed.active = form.active;

    if (!Object.keys(changed).length) {
      onNotify("No hay cambios para guardar.");
      closeForm();
      return;
    }

    setBusyId(original.id);
    try {
      const res = await apiJson<{ location: LocationItem }>(
        `/api/panel/finanzas/sedes/${encodeURIComponent(original.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify(changed),
        },
      );
      closeForm();
      await onReload();
      onNotify(`Se actualizó la sede "${res.location.name}".`);
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  async function deactivate(location: LocationItem) {
    setBusyId(location.id);
    onError("");
    setDeactivateError("");
    try {
      if (location.isDefault) {
        await apiJson(`/api/panel/finanzas/sedes/${encodeURIComponent(location.id)}`, {
          method: "PATCH",
          body: JSON.stringify({ active: false, replacementDefaultId }),
        });
      } else {
        await apiJson(`/api/panel/finanzas/sedes/${encodeURIComponent(location.id)}`, {
          method: "DELETE",
        });
      }
      setConfirmDeactivate(null);
      setReplacementDefaultId("");
      await onReload();
      onNotify(`Sede "${location.name}" desactivada.`);
    } catch (cause) {
      setDeactivateError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  async function makeDefault(location: LocationItem) {
    setBusyId(location.id);
    onError("");
    try {
      await apiJson(`/api/panel/finanzas/sedes/${encodeURIComponent(location.id)}/predeterminada`, {
        method: "PUT",
        body: JSON.stringify({}),
      });
      setConfirmMakeDefault(null);
      await onReload();
      onNotify(`La sede "${location.name}" ahora es la sede predeterminada.`);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  async function reactivate(location: LocationItem) {
    setBusyId(location.id);
    onError("");
    try {
      await apiJson(`/api/panel/finanzas/sedes/${encodeURIComponent(location.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ active: true }),
      });
      await onReload();
      onNotify(`Sede "${location.name}" reactivada.`);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  function accountsForLocation(locationId: string) {
    return accounts.filter((account) => account.locationId === locationId);
  }

  function usersForLocation(locationId: string) {
    return staffUsers.filter(
      (user) => user.role === "ADMIN" || (userLocationsByUser[user.id] ?? []).includes(locationId),
    );
  }

  return (
    <section className={styles.card} aria-labelledby="sedes-heading">
      <div className={styles.sectionHead}>
        <div>
          <h2 id="sedes-heading">Sedes de la clínica</h2>
          <p className={styles.sectionDesc}>
            Configura las sedes activas, consulta sus cuentas y revisa qué usuarios tienen acceso.
          </p>
        </div>
        {canManageLocations && !creating && !editingId && (
          <button type="button" className={styles.primaryBtn} onClick={openCreate}>
            + Nueva sede
          </button>
        )}
      </div>

      {confirmDeactivate && (
        (() => {
          const activeAccountCount = accountsForLocation(confirmDeactivate.id).filter((account) => account.active).length;
          const otherActiveLocations = locations.filter((location) => location.active && location.id !== confirmDeactivate.id);
          return (
            <ConfirmBanner
              title={`¿Desactivar la sede "${confirmDeactivate.name}"?`}
              description={activeAccountCount > 0
                ? `No se puede desactivar: tiene ${activeAccountCount} cuenta(s) activa(s). Desactívalas o reasígnalas primero.`
                : confirmDeactivate.isDefault
                  ? "La sede predeterminada no se puede desactivar mientras conserve ese estado. Elige otra sede activa para traspasarlo; la operación cambia la predeterminada y desactiva esta sede en un solo paso."
                  : "La sede pasará a estado inactivo pero no se eliminará ni perderá su historial ni sus cuentas registradas."}
              confirmLabel="Confirmar desactivación"
              busy={busyId === confirmDeactivate.id}
              confirmDisabled={activeAccountCount > 0 || (confirmDeactivate.isDefault && !replacementDefaultId)}
              extra={(
                <>
                  {confirmDeactivate.isDefault && (
                    <label className={styles.field}>
                      Nueva sede predeterminada
                      <select
                        value={replacementDefaultId}
                        onChange={(event) => setReplacementDefaultId(event.target.value)}
                        disabled={busyId !== null}
                      >
                        <option value="">Selecciona una sede activa</option>
                        {otherActiveLocations.map((location) => (
                          <option key={location.id} value={location.id}>{location.name}</option>
                        ))}
                      </select>
                      {otherActiveLocations.length === 0 && (
                        <span className={styles.helperText}>No hay otra sede activa. Activa o crea una sede antes de traspasar la predeterminada.</span>
                      )}
                    </label>
                  )}
                  {activeAccountCount > 0 && (
                    <p className={styles.helperText}>Cuentas activas en esta sede: {activeAccountCount}.</p>
                  )}
                  {deactivateError && <p className={styles.error} role="alert">{deactivateError}</p>}
                </>
              )}
              onConfirm={() => void deactivate(confirmDeactivate)}
              onCancel={() => { setConfirmDeactivate(null); setReplacementDefaultId(""); setDeactivateError(""); }}
            />
          );
        })()
      )}

      {confirmMakeDefault && (
        <ConfirmBanner
          title={`¿Hacer "${confirmMakeDefault.name}" la sede predeterminada?`}
          description="La sede predeterminada actual dejará de serlo. Solo puede haber una sede predeterminada."
          confirmLabel="Confirmar traspaso"
          busy={busyId === confirmMakeDefault.id}
          onConfirm={() => void makeDefault(confirmMakeDefault)}
          onCancel={() => setConfirmMakeDefault(null)}
        />
      )}

      {(creating || editingId) && (
        <form className={styles.subCard} onSubmit={(event) => void handleSubmit(event)}>
          <div className={styles.sectionHead}>
            <h3 ref={formHeadingRef} tabIndex={-1} style={{ margin: 0 }}>
              {creating ? "Nueva sede" : "Editar sede"}
            </h3>
            <button type="button" className={`${styles.secondaryBtn} ${styles.compactBtn}`} onClick={closeForm}>
              Cerrar
            </button>
          </div>

          <div className={styles.formGrid}>
            <label className={styles.field}>
              Nombre de la sede
              <input
                required
                maxLength={120}
                value={form.name}
                placeholder="Ej. Sede Norte"
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              />
            </label>
            <label className={styles.field}>
              Teléfono
              <input
                maxLength={40}
                value={form.phone}
                placeholder="Ej. +51 900 000 000"
                onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))}
              />
            </label>
          </div>

          <div className={styles.formGrid}>
            <label className={styles.field}>
              Dirección
              <input
                maxLength={250}
                value={form.address}
                placeholder="Av. / Jr. y referencia"
                onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))}
              />
            </label>
            <label className={styles.field}>
              Orden de visualización
              <input
                type="number"
                min={0}
                max={100000}
                step={1}
                value={form.sortOrder}
                onChange={(event) => setForm((current) => ({ ...current, sortOrder: event.target.value }))}
              />
            </label>
          </div>

          {creating && (
            <label className={styles.checkLabel}>
              <input
                type="checkbox"
                checked={form.active}
                onChange={(event) => setForm((current) => ({ ...current, active: event.target.checked }))}
              />
              Sede activa
            </label>
          )}

          {editingId && (
            <p className={styles.helperText} style={{ margin: 0 }}>
              Sede por defecto:{" "}
              {locations.find((item) => item.id === editingId)?.isDefault
                ? "Esta es la sede predeterminada actual. Para cambiarla, usa la acción del detalle de sede. No se puede desactivar hasta traspasarla a otra sede activa."
                : "Para hacer esta sede predeterminada, usa la acción disponible en su detalle."}
            </p>
          )}

          {formError && <p className={styles.error} role="alert">{formError}</p>}

          <div className={styles.actions}>
            <button type="submit" className={styles.primaryBtn} disabled={busyId !== null}>
              {busyId ? "Guardando…" : creating ? "Crear sede" : "Guardar cambios"}
            </button>
            <button type="button" className={styles.secondaryBtn} disabled={busyId !== null} onClick={closeForm}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {locations.length === 0 ? (
        <div className={styles.emptyState}>
          <p>No tienes sedes asignadas o registradas todavía.</p>
          {canManageLocations && (
            <button type="button" className={styles.primaryBtn} onClick={openCreate}>
              + Crear primera sede
            </button>
          )}
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.dataTable}>
            <thead>
              <tr>
                <th>Sede</th>
                <th>Dirección</th>
                <th>Estado</th>
                <th>Cuentas</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {locations.map((location) => {
                const locationAccounts = accountsForLocation(location.id);
                const activeCount = locationAccounts.filter((account) => account.active).length;
                return (
                  <tr key={location.id}>
                    <th scope="row">
                      <div className={styles.badgeRow}>
                        <span>{location.name}</span>
                        {location.isDefault && <span className={styles.badgeDefault}>Por defecto</span>}
                      </div>
                    </th>
                    <td data-label="Dirección">
                      {location.address || <span className={styles.helperText}>Sin dirección</span>}
                    </td>
                    <td data-label="Estado">
                      <StatusBadge active={location.active} />
                    </td>
                    <td data-label="Cuentas">
                      {locationAccounts.length === 0
                        ? "0 cuentas"
                        : `${locationAccounts.length} (${activeCount} activas)`}
                    </td>
                    <td data-label="Acciones">
                      <div className={styles.actions}>
                        <button
                          type="button"
                          className={`${styles.secondaryBtn} ${styles.compactBtn}`}
                          onClick={() => setSelectedId(location.id)}
                        >
                          Ver detalle
                        </button>
                        {canManageLocations && (
                          <>
                            <button
                              type="button"
                              className={`${styles.secondaryBtn} ${styles.compactBtn}`}
                              onClick={() => openEdit(location)}
                            >
                              Editar
                            </button>
                            {location.active ? (
                              <button
                                type="button"
                                className={`${styles.dangerBtn} ${styles.compactBtn}`}
                                disabled={busyId === location.id}
                                onClick={() => {
                                  setDeactivateError("");
                                  setReplacementDefaultId(location.isDefault
                                    ? locations.find((candidate) => candidate.active && candidate.id !== location.id)?.id ?? ""
                                    : "");
                                  setConfirmDeactivate(location);
                                }}
                              >
                                Desactivar
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={`${styles.secondaryBtn} ${styles.compactBtn}`}
                                disabled={busyId === location.id}
                                onClick={() => void reactivate(location)}
                              >
                                Reactivar
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {selectedLocation && (
        <article className={styles.subCard} aria-labelledby="sede-detail-title">
          <div className={styles.sectionHead}>
            <div>
              <h3 id="sede-detail-title" ref={detailHeadingRef} tabIndex={-1} style={{ margin: 0 }}>
                Detalle de sede: {selectedLocation.name}
              </h3>
              <div className={styles.badgeRow} style={{ marginTop: ".35rem" }}>
                <StatusBadge active={selectedLocation.active} />
                {selectedLocation.isDefault && <span className={styles.badgeDefault}>Sede predeterminada actual</span>}
              </div>
            </div>
            <button
              type="button"
              className={`${styles.secondaryBtn} ${styles.compactBtn}`}
              onClick={() => setSelectedId(null)}
            >
              Cerrar detalle
            </button>
          </div>

          <dl className={styles.detailMeta}>
            <div>
              <dt>Dirección</dt>
              <dd>{selectedLocation.address || "Sin dirección registrada"}</dd>
            </div>
            <div>
              <dt>Teléfono</dt>
              <dd>{selectedLocation.phone || "Sin teléfono"}</dd>
            </div>
            <div>
              <dt>Sede por defecto</dt>
              <dd>
                {selectedLocation.isDefault ? "Sí · Esta es la sede predeterminada actual." : "No"}
              </dd>
            </div>
            <div>
              <dt>Última actualización</dt>
              <dd>{formatLimaDate(selectedLocation.updatedAt)}</dd>
            </div>
          </dl>

          {canManageLocations && (
            <div className={styles.actions}>
              {!selectedLocation.isDefault && (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={!selectedLocation.active || busyId !== null}
                  onClick={() => setConfirmMakeDefault(selectedLocation)}
                >
                  Hacer sede predeterminada
                </button>
              )}
              {!selectedLocation.active && !selectedLocation.isDefault && (
                <p className={styles.helperText} role="status">
                  Esta sede está inactiva. Reactívala antes de poder hacerla predeterminada.
                </p>
              )}
            </div>
          )}

          <div className={styles.cardGrid}>
            <section className={styles.itemCard} aria-label="Cuentas de la sede">
              <div className={styles.sectionHead}>
                <h4 style={{ margin: 0 }}>Cuentas y cajas ({accountsForLocation(selectedLocation.id).length})</h4>
                {canManageAccounts && (
                  <button
                    type="button"
                    className={`${styles.primaryBtn} ${styles.compactBtn}`}
                    onClick={() => onAddAccountForLocation(selectedLocation.id)}
                  >
                    + Agregar cuenta
                  </button>
                )}
              </div>
              {accountsForLocation(selectedLocation.id).length === 0 ? (
                <p className={styles.helperText} style={{ margin: 0 }}>
                  Esta sede aún no tiene cuentas ni cajas registradas.
                </p>
              ) : (
                <ul className={styles.auditList}>
                  {accountsForLocation(selectedLocation.id).map((account) => (
                    <li key={account.id}>
                      <strong>{account.name}</strong> · {ACCOUNT_TYPE_LABELS[account.type]}
                      {account.detail ? ` (${account.detail})` : ""} ·{" "}
                      {account.active ? "Activa" : "Inactiva"}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className={styles.itemCard} aria-label="Usuarios asignados a la sede">
              <div className={styles.sectionHead}>
                <h4 style={{ margin: 0 }}>Usuarios con acceso</h4>
                {isAdmin && (
                  <button
                    type="button"
                    className={`${styles.secondaryBtn} ${styles.compactBtn}`}
                    onClick={onOpenUserAssignments}
                  >
                    Editar asignaciones
                  </button>
                )}
              </div>
              {!isAdmin ? (
                <p className={styles.helperText} style={{ margin: 0 }}>
                  Solo Administración puede consultar la asignación de otros miembros del equipo.
                </p>
              ) : usersForLocation(selectedLocation.id).length === 0 ? (
                <p className={styles.helperText} style={{ margin: 0 }}>
                  Ningún usuario tiene asignada esta sede.
                </p>
              ) : (
                <ul className={styles.auditList}>
                  {usersForLocation(selectedLocation.id).map((user) => (
                    <li key={user.id}>
                      <strong>{user.name}</strong> · {ROLE_LABELS[user.role]}
                      {user.role === "ADMIN" ? " (acceso a todas las sedes)" : ""}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <AuditPanel
            endpoint={`/api/panel/finanzas/sedes/${encodeURIComponent(selectedLocation.id)}`}
            title="Historial de cambios de esta sede"
            refreshKey={selectedLocation.updatedAt}
          />
        </article>
      )}
    </section>
  );
}
