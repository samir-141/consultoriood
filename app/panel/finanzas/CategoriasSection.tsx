"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AuditPanel, ConfirmBanner, StatusBadge } from "./FinanceShared";
import { apiJson, errorMessage } from "./finanzas-api";
import { CATEGORY_TYPE_LABELS, type CategoryItem, type CategoryType } from "./finanzas-types";
import styles from "./finanzas.module.css";

type CategoryFormState = {
  type: CategoryType;
  name: string;
  sortOrder: string;
  active: boolean;
};

const emptyCategoryForm: CategoryFormState = {
  type: "EGRESO",
  name: "",
  sortOrder: "0",
  active: true,
};

export function CategoriasSection({
  categories,
  canManageCategories,
  onReload,
  onNotify,
  onError,
}: {
  categories: CategoryItem[];
  canManageCategories: boolean;
  onReload: () => Promise<void>;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [typeFilter, setTypeFilter] = useState<"ALL" | CategoryType>("ALL");
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState<CategoryItem | null>(null);
  const [form, setForm] = useState<CategoryFormState>(emptyCategoryForm);
  const [formError, setFormError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const formHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (creating || editingId) {
      formHeadingRef.current?.focus();
    }
  }, [creating, editingId]);

  const visibleCategories = categories.filter((category) =>
    typeFilter === "ALL" ? true : category.type === typeFilter,
  );

  function openCreate() {
    setEditingId(null);
    setCreating(true);
    setForm({
      ...emptyCategoryForm,
      type: typeFilter === "INGRESO" ? "INGRESO" : "EGRESO",
    });
    setFormError("");
    setConfirmDeactivate(null);
  }

  function openEdit(category: CategoryItem) {
    setCreating(false);
    setEditingId(category.id);
    setForm({
      type: category.type,
      name: category.name,
      sortOrder: String(category.sortOrder),
      active: category.active,
    });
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
    const sortOrder = Number(form.sortOrder);

    if (!name) {
      setFormError("Ingresa el nombre de la categoría.");
      return;
    }
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) {
      setFormError("El orden debe ser un número entero entre 0 y 100000.");
      return;
    }

    if (creating) {
      setBusyId("create");
      try {
        const res = await apiJson<{ category: CategoryItem }>("/api/panel/finanzas/categorias", {
          method: "POST",
          body: JSON.stringify({
            type: form.type,
            name,
            active: form.active,
            sortOrder,
          }),
        });
        setCreating(false);
        await onReload();
        onNotify(`Categoría "${res.category.name}" creada.`);
      } catch (cause) {
        setFormError(errorMessage(cause));
      } finally {
        setBusyId(null);
      }
      return;
    }

    const original = categories.find((item) => item.id === editingId);
    if (!original) return;

    const changed: Record<string, string | number | boolean> = {};
    if (name !== original.name) changed.name = name;
    if (sortOrder !== original.sortOrder) changed.sortOrder = sortOrder;
    if (form.active !== original.active) changed.active = form.active;

    if (!Object.keys(changed).length) {
      onNotify("No hay cambios para guardar.");
      closeForm();
      return;
    }

    setBusyId(original.id);
    try {
      const res = await apiJson<{ category: CategoryItem }>(
        `/api/panel/finanzas/categorias/${encodeURIComponent(original.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify(changed),
        },
      );
      closeForm();
      await onReload();
      onNotify(`Categoría "${res.category.name}" actualizada.`);
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  async function deactivate(category: CategoryItem) {
    setBusyId(category.id);
    onError("");
    try {
      await apiJson(`/api/panel/finanzas/categorias/${encodeURIComponent(category.id)}`, {
        method: "DELETE",
      });
      setConfirmDeactivate(null);
      await onReload();
      onNotify(`Categoría "${category.name}" desactivada.`);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  async function reactivate(category: CategoryItem) {
    setBusyId(category.id);
    onError("");
    try {
      await apiJson(`/api/panel/finanzas/categorias/${encodeURIComponent(category.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ active: true }),
      });
      await onReload();
      onNotify(`Categoría "${category.name}" reactivada.`);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="categorias-heading">
      <div className={styles.sectionHead}>
        <div>
          <h2 id="categorias-heading">Categorías de ingreso y egreso</h2>
          <p className={styles.sectionDesc}>
            Organiza tus conceptos financieros. Las categorías del sistema se pueden renombrar o desactivar, nunca borrar.
          </p>
        </div>
        {canManageCategories && !creating && !editingId && (
          <button type="button" className={styles.primaryBtn} onClick={openCreate}>
            + Nueva categoría
          </button>
        )}
      </div>

      <div className={styles.filterBar} aria-label="Filtros de categorías">
        <label className={styles.field}>
          Tipo de movimiento
          <select
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value as "ALL" | CategoryType)}
          >
            <option value="ALL">Ingresos y egresos</option>
            <option value="INGRESO">Solo ingresos</option>
            <option value="EGRESO">Solo egresos</option>
          </select>
        </label>
        <p className={styles.helperText} style={{ margin: 0 }}>
          Mostrando {visibleCategories.length} categorías ({categories.filter((c) => c.isSystem).length} del sistema).
        </p>
      </div>

      {confirmDeactivate && (
        <ConfirmBanner
          title={`¿Desactivar la categoría "${confirmDeactivate.name}"?`}
          description={
            confirmDeactivate.isSystem
              ? "Es una categoría del sistema: no se eliminará, solo quedará inactiva para nuevas operaciones."
              : "Dejará de mostrarse como opción activa en nuevos registros."
          }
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
              {creating ? "Nueva categoría" : "Editar categoría"}
            </h3>
            <button type="button" className={`${styles.secondaryBtn} ${styles.compactBtn}`} onClick={closeForm}>
              Cerrar
            </button>
          </div>

          <div className={styles.formGrid}>
            <label className={styles.field}>
              Tipo
              <select
                value={form.type}
                disabled={!creating}
                onChange={(event) => setForm((current) => ({ ...current, type: event.target.value as CategoryType }))}
              >
                <option value="INGRESO">Ingreso</option>
                <option value="EGRESO">Egreso</option>
              </select>
              {!creating && <small>El tipo no cambia después de creada la categoría.</small>}
            </label>
            <label className={styles.field}>
              Nombre
              <input
                required
                maxLength={120}
                value={form.name}
                placeholder="Ej. Mantenimiento de equipos"
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              />
            </label>
          </div>

          <div className={styles.formGrid}>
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
            {creating && (
              <label className={styles.checkLabel}>
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(event) => setForm((current) => ({ ...current, active: event.target.checked }))}
                />
                Categoría activa
              </label>
            )}
          </div>

          {formError && <p className={styles.error} role="alert">{formError}</p>}

          <div className={styles.actions}>
            <button type="submit" className={styles.primaryBtn} disabled={busyId !== null}>
              {busyId ? "Guardando…" : creating ? "Crear categoría" : "Guardar cambios"}
            </button>
            <button type="button" className={styles.secondaryBtn} disabled={busyId !== null} onClick={closeForm}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {visibleCategories.length === 0 ? (
        <div className={styles.emptyState}>
          <p>No hay categorías para el filtro seleccionado.</p>
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.dataTable}>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Tipo</th>
                <th>Origen</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {visibleCategories.map((category) => (
                <tr key={category.id}>
                  <th scope="row">
                    <div>{category.name}</div>
                    <AuditPanel
                      endpoint={`/api/panel/finanzas/categorias/${encodeURIComponent(category.id)}`}
                      title="Historial"
                      refreshKey={category.updatedAt}
                    />
                  </th>
                  <td data-label="Tipo">{CATEGORY_TYPE_LABELS[category.type]}</td>
                  <td data-label="Origen">
                    {category.isSystem ? (
                      <span className={styles.badgeSystem}>Sistema (no se borra)</span>
                    ) : (
                      <span className={styles.helperText}>Personalizada</span>
                    )}
                  </td>
                  <td data-label="Estado">
                    <StatusBadge active={category.active} />
                  </td>
                  <td data-label="Acciones">
                    {canManageCategories ? (
                      <div className={styles.actions}>
                        <button
                          type="button"
                          className={`${styles.secondaryBtn} ${styles.compactBtn}`}
                          onClick={() => openEdit(category)}
                        >
                          Renombrar / Editar
                        </button>
                        {category.active ? (
                          <button
                            type="button"
                            className={`${styles.dangerBtn} ${styles.compactBtn}`}
                            disabled={busyId === category.id}
                            onClick={() => setConfirmDeactivate(category)}
                          >
                            Desactivar
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`${styles.secondaryBtn} ${styles.compactBtn}`}
                            disabled={busyId === category.id}
                            onClick={() => void reactivate(category)}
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
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
