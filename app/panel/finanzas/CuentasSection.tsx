"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AuditPanel, ConfirmBanner, StatusBadge } from "./FinanceShared";
import { apiJson, errorMessage, exceedsDetailDigitLimit } from "./finanzas-api";
import {
  ACCOUNT_TYPE_LABELS,
  ACCOUNT_TYPE_OPTIONS,
  type AccountItem,
  type AccountType,
  type LocationItem,
} from "./finanzas-types";
import styles from "./finanzas.module.css";

type AccountFormState = {
  locationId: string;
  name: string;
  type: AccountType;
  titular: string;
  detail: string;
  currency: string;
  sortOrder: string;
  active: boolean;
};

function emptyAccountForm(defaultLocationId: string): AccountFormState {
  return {
    locationId: defaultLocationId,
    name: "",
    type: "efectivo",
    titular: "",
    detail: "",
    currency: "PEN",
    sortOrder: "0",
    active: true,
  };
}

function formFromAccount(account: AccountItem): AccountFormState {
  return {
    locationId: account.locationId,
    name: account.name,
    type: account.type,
    titular: account.titular ?? "",
    detail: account.detail ?? "",
    currency: account.currency,
    sortOrder: String(account.sortOrder),
    active: account.active,
  };
}

export function CuentasSection({
  locations,
  accounts,
  canManageAccounts,
  initialCreateLocationId,
  onReload,
  onNotify,
  onError,
}: {
  locations: LocationItem[];
  accounts: AccountItem[];
  canManageAccounts: boolean;
  initialCreateLocationId: string | null;
  onReload: () => Promise<void>;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [locationFilter, setLocationFilter] = useState<string>(
    () => initialCreateLocationId ?? "ALL",
  );
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [creating, setCreating] = useState(() => Boolean(initialCreateLocationId));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState<AccountItem | null>(null);
  const [form, setForm] = useState<AccountFormState>(() =>
    emptyAccountForm(
      initialCreateLocationId ?? locations.find((loc) => loc.active)?.id ?? "",
    ),
  );
  const [formError, setFormError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const formHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (creating || editingId) {
      formHeadingRef.current?.focus();
    }
  }, [creating, editingId]);

  const locationMap = new Map(locations.map((loc) => [loc.id, loc]));
  const activeLocations = locations.filter((loc) => loc.active);
  const originalEditingLocationId = editingId
    ? accounts.find((item) => item.id === editingId)?.locationId ?? null
    : null;

  const visibleAccounts = accounts.filter((account) => {
    if (locationFilter !== "ALL" && account.locationId !== locationFilter) return false;
    if (statusFilter === "ACTIVE" && !account.active) return false;
    if (statusFilter === "INACTIVE" && account.active) return false;
    return true;
  });

  function openCreate() {
    const filteredLocation =
      locationFilter !== "ALL" ? locationMap.get(locationFilter) : undefined;
    const initialLoc =
      filteredLocation?.active ? filteredLocation.id : activeLocations[0]?.id ?? "";
    setEditingId(null);
    setCreating(true);
    setForm(emptyAccountForm(initialLoc));
    setFormError("");
    setConfirmDeactivate(null);
  }

  function openEdit(account: AccountItem) {
    setCreating(false);
    setEditingId(account.id);
    setForm(formFromAccount(account));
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

    const name = form.name.trim();
    const detail = form.detail.trim();
    const currency = form.currency.trim().toUpperCase();
    const sortOrder = Number(form.sortOrder);

    if (!form.locationId) {
      setFormError("Selecciona la sede activa a la que pertenece la cuenta.");
      return;
    }
    if (!name) {
      setFormError("Ingresa el nombre de la cuenta o caja.");
      return;
    }
    if (detail && exceedsDetailDigitLimit(detail)) {
      setFormError(
        "Usa solo un detalle enmascarado con máximo 6 dígitos en total (ej. ****1234). Nunca ingreses números completos.",
      );
      return;
    }
    if (!/^[A-Z]{3}$/.test(currency)) {
      setFormError("La moneda debe tener 3 letras en mayúscula (ej. PEN o USD).");
      return;
    }
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) {
      setFormError("El orden debe ser un número entero entre 0 y 100000.");
      return;
    }

    if (creating) {
      setBusyId("create");
      try {
        const res = await apiJson<{ account: AccountItem }>("/api/panel/finanzas/cuentas", {
          method: "POST",
          body: JSON.stringify({
            locationId: form.locationId,
            name,
            type: form.type,
            titular: form.titular.trim() || undefined,
            detail: detail || undefined,
            currency,
            active: form.active,
            sortOrder,
          }),
        });
        setCreating(false);
        await onReload();
        onNotify(`Cuenta "${res.account.name}" agregada.`);
      } catch (cause) {
        setFormError(errorMessage(cause));
      } finally {
        setBusyId(null);
      }
      return;
    }

    const original = accounts.find((item) => item.id === editingId);
    if (!original) return;

    const changed: Record<string, string | number | boolean> = {};
    if (form.locationId !== original.locationId) changed.locationId = form.locationId;
    if (name !== original.name) changed.name = name;
    if (form.type !== original.type) changed.type = form.type;
    if (form.titular.trim() !== (original.titular ?? "")) changed.titular = form.titular.trim();
    if (detail !== (original.detail ?? "")) changed.detail = detail;
    if (currency !== original.currency) changed.currency = currency;
    if (sortOrder !== original.sortOrder) changed.sortOrder = sortOrder;
    if (form.active !== original.active) changed.active = form.active;

    if (!Object.keys(changed).length) {
      onNotify("No hay cambios para guardar.");
      closeForm();
      return;
    }

    setBusyId(original.id);
    try {
      const res = await apiJson<{ account: AccountItem }>(
        `/api/panel/finanzas/cuentas/${encodeURIComponent(original.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify(changed),
        },
      );
      closeForm();
      await onReload();
      onNotify(`Cuenta "${res.account.name}" actualizada.`);
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  async function deactivate(account: AccountItem) {
    setBusyId(account.id);
    onError("");
    try {
      await apiJson(`/api/panel/finanzas/cuentas/${encodeURIComponent(account.id)}`, {
        method: "DELETE",
      });
      setConfirmDeactivate(null);
      await onReload();
      onNotify(`Cuenta "${account.name}" desactivada.`);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  async function reactivate(account: AccountItem) {
    setBusyId(account.id);
    onError("");
    try {
      await apiJson(`/api/panel/finanzas/cuentas/${encodeURIComponent(account.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ active: true }),
      });
      await onReload();
      onNotify(`Cuenta "${account.name}" reactivada.`);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="cuentas-heading">
      <div className={styles.sectionHead}>
        <div>
          <h2 id="cuentas-heading">Cuentas y cajas por sede</h2>
          <p className={styles.sectionDesc}>
            Define dónde ingresa o sale el dinero en cada sede. Solo se guarda un detalle visible enmascarado.
          </p>
        </div>
        {canManageAccounts && !creating && !editingId && locations.length > 0 && (
          <button type="button" className={styles.primaryBtn} onClick={openCreate}>
            + Nueva cuenta o caja
          </button>
        )}
      </div>

      <div className={styles.filterBar} aria-label="Filtros de cuentas">
        <label className={styles.field}>
          Filtrar por sede
          <select value={locationFilter} onChange={(event) => setLocationFilter(event.target.value)}>
            <option value="ALL">Todas las sedes</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}{loc.active ? "" : " (Inactiva)"}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          Estado
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as "ALL" | "ACTIVE" | "INACTIVE")}
          >
            <option value="ALL">Todas</option>
            <option value="ACTIVE">Solo activas</option>
            <option value="INACTIVE">Solo inactivas</option>
          </select>
        </label>
      </div>

      {confirmDeactivate && (
        <ConfirmBanner
          title={`¿Desactivar la cuenta "${confirmDeactivate.name}"?`}
          description="Dejará de aparecer para nuevos cobros o movimientos, manteniendo su historial."
          confirmLabel="Confirmar desactivación"
          busy={busyId === confirmDeactivate.id}
          onConfirm={() => void deactivate(confirmDeactivate)}
          onCancel={() => setConfirmDeactivate(null)}
        />
      )}

      {(creating || editingId) && (
        <form className={styles.subCard} onSubmit={(event) => void handleSubmit(event)}>
          <div className={styles.sectionHead}>
            <h3 ref={formHeadingRef} tabIndex={-1} style={{ margin: 0 }}>
              {creating ? "Nueva cuenta o caja" : "Editar cuenta o caja"}
            </h3>
            <button type="button" className={`${styles.secondaryBtn} ${styles.compactBtn}`} onClick={closeForm}>
              Cerrar
            </button>
          </div>

          <div className={styles.formGrid}>
            <label className={styles.field}>
              Sede
              <select
                required
                value={form.locationId}
                onChange={(event) => setForm((current) => ({ ...current, locationId: event.target.value }))}
              >
                <option value="">Selecciona una sede activa…</option>
                {locations.map((loc) => (
                  <option
                    key={loc.id}
                    value={loc.id}
                    disabled={!loc.active && loc.id !== originalEditingLocationId}
                  >
                    {loc.name}{loc.active ? "" : " (Inactiva)"}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              Tipo de cuenta o caja
              <select
                value={form.type}
                onChange={(event) => setForm((current) => ({ ...current, type: event.target.value as AccountType }))}
              >
                {ACCOUNT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className={styles.formGrid}>
            <label className={styles.field}>
              Nombre visible
              <input
                required
                maxLength={120}
                value={form.name}
                placeholder="Ej. Caja Recepción o Yape Clínica"
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              />
            </label>
            <label className={styles.field}>
              Titular (opcional)
              <input
                maxLength={120}
                value={form.titular}
                placeholder="Nombre del titular o responsable"
                onChange={(event) => setForm((current) => ({ ...current, titular: event.target.value }))}
              />
            </label>
          </div>

          <div className={styles.formGrid}>
            <label className={styles.field}>
              Detalle visible (enmascarado)
              <input
                maxLength={80}
                aria-describedby="account-detail-help"
                value={form.detail}
                placeholder="Ej. ****1234 o Turno mañana"
                onChange={(event) => setForm((current) => ({ ...current, detail: event.target.value }))}
              />
              <small id="account-detail-help">
                Nunca ingreses números completos de cuenta, CCI, tarjetas ni claves. Máximo 6 dígitos en total (ej. ****1234).
              </small>
            </label>
            <div className={styles.formGrid}>
              <label className={styles.field}>
                Moneda
                <input
                  required
                  maxLength={3}
                  value={form.currency}
                  placeholder="PEN"
                  onChange={(event) => setForm((current) => ({ ...current, currency: event.target.value.toUpperCase() }))}
                />
              </label>
              <label className={styles.field}>
                Orden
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
          </div>

          {creating && (
            <label className={styles.checkLabel}>
              <input
                type="checkbox"
                checked={form.active}
                onChange={(event) => setForm((current) => ({ ...current, active: event.target.checked }))}
              />
              Cuenta activa
            </label>
          )}

          {formError && <p className={styles.error} role="alert">{formError}</p>}

          <div className={styles.actions}>
            <button type="submit" className={styles.primaryBtn} disabled={busyId !== null}>
              {busyId ? "Guardando…" : creating ? "Crear cuenta" : "Guardar cambios"}
            </button>
            <button type="button" className={styles.secondaryBtn} disabled={busyId !== null} onClick={closeForm}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {locations.length === 0 ? (
        <div className={styles.emptyState}>
          <p>Primero debes tener al menos una sede disponible para registrar cuentas o cajas.</p>
        </div>
      ) : visibleAccounts.length === 0 ? (
        <div className={styles.emptyState}>
          <p>No hay cuentas o cajas que coincidan con el filtro actual.</p>
          {canManageAccounts && !creating && (
            <button type="button" className={styles.primaryBtn} onClick={openCreate}>
              + Agregar cuenta o caja
            </button>
          )}
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.dataTable}>
            <thead>
              <tr>
                <th>Cuenta / Caja</th>
                <th>Sede</th>
                <th>Tipo</th>
                <th>Titular y detalle</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {visibleAccounts.map((account) => {
                const loc = locationMap.get(account.locationId);
                return (
                  <tr key={account.id}>
                    <th scope="row">
                      <div>{account.name}</div>
                      <AuditPanel
                        endpoint={`/api/panel/finanzas/cuentas/${encodeURIComponent(account.id)}`}
                        title="Historial"
                        refreshKey={account.updatedAt}
                      />
                    </th>
                    <td data-label="Sede">{loc?.name ?? account.locationId}</td>
                    <td data-label="Tipo">
                      {ACCOUNT_TYPE_LABELS[account.type]} · {account.currency}
                    </td>
                    <td data-label="Titular y detalle">
                      <div>{account.titular || <span className={styles.helperText}>Sin titular</span>}</div>
                      {account.detail && <div className={styles.helperText}>{account.detail}</div>}
                    </td>
                    <td data-label="Estado">
                      <StatusBadge active={account.active} />
                    </td>
                    <td data-label="Acciones">
                      {canManageAccounts ? (
                        <div className={styles.actions}>
                          <button
                            type="button"
                            className={`${styles.secondaryBtn} ${styles.compactBtn}`}
                            onClick={() => openEdit(account)}
                          >
                            Editar
                          </button>
                          {account.active ? (
                            <button
                              type="button"
                              className={`${styles.dangerBtn} ${styles.compactBtn}`}
                              disabled={busyId === account.id}
                              onClick={() => setConfirmDeactivate(account)}
                            >
                              Desactivar
                            </button>
                          ) : (
                            <button
                              type="button"
                              className={`${styles.secondaryBtn} ${styles.compactBtn}`}
                              disabled={busyId === account.id}
                              onClick={() => void reactivate(account)}
                            >
                              Reactivar
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className={styles.helperText}>Solo lectura</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
