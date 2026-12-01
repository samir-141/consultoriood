"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { apiJson, errorMessage, formatLimaDate } from "./finanzas-api";
import { AUDIT_ACTION_LABELS, type AuditEntryItem } from "./finanzas-types";
import styles from "./finanzas.module.css";

export function StatusBadge({ active }: { active: boolean }) {
  return (
    <span className={active ? styles.badgeActive : styles.badgeInactive}>
      {active ? "Activa" : "Inactiva"}
    </span>
  );
}

/** Diálogo inline accesible para confirmar desactivaciones o cambios sensibles sin window.confirm. */
export function ConfirmBanner({
  title,
  description,
  confirmLabel,
  busy,
  confirmDisabled,
  extra,
  onConfirm,
  onCancel,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  busy?: boolean;
  confirmDisabled?: boolean;
  extra?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    confirmRef.current?.focus();
  }, []);

  return (
    <div className={styles.confirmDialog} role="alertdialog" aria-labelledby="confirm-dialog-title">
      <strong id="confirm-dialog-title">{title}</strong>
      <p style={{ margin: 0 }}>{description}</p>
      {extra}
      <div className={styles.actions}>
        <button
          ref={confirmRef}
          type="button"
          className={styles.dangerBtn}
          disabled={busy || confirmDisabled}
          onClick={onConfirm}
        >
          {busy ? "Procesando…" : confirmLabel}
        </button>
        <button
          type="button"
          className={styles.secondaryBtn}
          disabled={busy}
          onClick={onCancel}
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** Carga y muestra el historial de auditoría de una sede, cuenta o categoría bajo demanda. */
export function AuditPanel({
  endpoint,
  title = "Historial de cambios",
  refreshKey,
}: {
  endpoint: string;
  title?: string;
  refreshKey?: string;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [entries, setEntries] = useState<AuditEntryItem[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    apiJson<{ history: AuditEntryItem[] }>(endpoint)
      .then((data) => {
        if (!cancelled) {
          setEntries(data.history);
          setError("");
          setLoading(false);
        }
      })
      .catch((cause) => {
        if (!cancelled) {
          setError(errorMessage(cause));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, endpoint, refreshKey]);

  return (
    <details
      className={styles.auditBox}
      onToggle={(event) => {
        const isOpen = (event.currentTarget as HTMLDetailsElement).open;
        setOpen(isOpen);
        if (isOpen) {
          setLoading(true);
          setError("");
        }
      }}
    >
      <summary>{title}</summary>
      {loading ? (
        <p className={styles.helperText} role="status">Cargando historial…</p>
      ) : error ? (
        <p className={styles.error} role="alert">{error}</p>
      ) : entries.length === 0 ? (
        <p className={styles.helperText}>Sin cambios registrados todavía.</p>
      ) : (
        <ul className={styles.auditList}>
          {entries.map((entry) => (
            <li key={entry.id}>
              <strong>{AUDIT_ACTION_LABELS[entry.action] ?? entry.action}</strong> ·{" "}
              {formatLimaDate(entry.changedAt)} ·{" "}
              {entry.actorName ?? "Usuario del sistema"}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
