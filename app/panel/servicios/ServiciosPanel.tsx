"use client";

import { useEffect, useState, type FormEvent } from "react";
import { parseSoles } from "@/lib/clinical-money";
import { apiRequest, errorMessage, formatDate, formatMoney } from "../pagos/pagos-data";
import styles from "./servicios.module.css";

type FormValues = { name: string; description: string; duration: string; price: string; active: boolean };
type AdminService = { id: string; name: string; description: string; duration: number; priceCents: number; active: boolean };
type PriceChange = { id: string; oldPriceCents: number; newPriceCents: number; changedBy: string | null; changedAt: string };
type Payload = { services: AdminService[]; histories: Record<string, PriceChange[]> };
const formFor = (service: AdminService): FormValues => ({
  name: service.name, description: service.description, duration: String(service.duration),
  price: (service.priceCents / 100).toFixed(2), active: service.active,
});

export default function ServiciosPanel() {
  const [services, setServices] = useState<AdminService[]>([]);
  const [histories, setHistories] = useState<Record<string, PriceChange[]>>({});
  const [forms, setForms] = useState<Record<string, FormValues>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    try {
      const data = await apiRequest<Payload>("/api/panel/servicios");
      setServices(data.services);
      setHistories(data.histories);
      setForms(Object.fromEntries(data.services.map((service) => [service.id, formFor(service)])));
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  function setField(id: string, key: keyof FormValues, value: string | boolean) {
    setForms((current) => ({ ...current, [id]: { ...current[id], [key]: value } as FormValues }));
  }

  async function submit(event: FormEvent<HTMLFormElement>, service: AdminService) {
    event.preventDefault();
    const form = forms[service.id];
    const priceCents = parseSoles(form.price);
    const duration = Number(form.duration);
    if (priceCents === null || priceCents > 999_999_999) { setError("Ingresa un precio válido en soles, con hasta dos decimales."); return; }
    if (!Number.isInteger(duration) || duration < 1 || duration > 480) { setError("La duración debe ser un número entero entre 1 y 480 minutos."); return; }
    const percent = service.priceCents === 0 ? (priceCents === 0 ? 0 : Infinity) : Math.abs(priceCents - service.priceCents) / service.priceCents * 100;
    const priceNeedsConfirm = percent > 30;
    const deactivationNeedsConfirm = service.active && !form.active;
    const changes = [
      priceNeedsConfirm && `El precio cambiará de ${formatMoney(service.priceCents)} a ${formatMoney(priceCents)} (más de 30%).`,
      deactivationNeedsConfirm && "El servicio dejará de estar disponible para nuevas reservas.",
    ].filter(Boolean).join("\n\n");
    if (changes && !window.confirm(changes + "\n\n¿Deseas continuar?")) return;
    setSaving(service.id); setError(""); setMessage("");
    try {
      await apiRequest(`/api/panel/servicios/${encodeURIComponent(service.id)}`, {
        method: "PATCH", body: JSON.stringify({ name: form.name, description: form.description, duration, priceCents, active: form.active }),
      });
      setMessage(`Se guardaron los cambios de ${form.name}.`);
      await load();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setSaving(""); }
  }

  return (
    <section className={styles.frame}>
      <header className={styles.intro}><h1>Servicios</h1><p>Edita la información, duración y precio de los servicios de la clínica.</p></header>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {message && <p className={styles.notice} role="status">{message}</p>}
      {loading ? <p role="status">Cargando servicios…</p> : services.length === 0 ? <p>No hay servicios para mostrar.</p> : (
        <div className={styles.list}>
          {services.map((service) => {
            const form = forms[service.id];
            if (!form) return null;
            const history = histories[service.id] ?? [];
            return <article className={styles.card} key={service.id}>
              <div className={styles.cardHead}><h2>{service.name}</h2><span className={service.active ? styles.active : styles.inactive}>{service.active ? "Activo" : "Inactivo"}</span></div>
              <form className={styles.form} onSubmit={(event) => void submit(event, service)}>
                <label className={styles.field}>Nombre<input className={styles.input} required maxLength={120} value={form.name} onChange={(event) => setField(service.id, "name", event.target.value)} /></label>
                <label className={styles.field}>Descripción corta<textarea className={styles.input} maxLength={500} rows={3} value={form.description} onChange={(event) => setField(service.id, "description", event.target.value)} /></label>
                <div className={styles.row}>
                  <label className={styles.field}>Duración (minutos)<input className={styles.input} type="number" min="1" max="480" step="1" required value={form.duration} onChange={(event) => setField(service.id, "duration", event.target.value)} /></label>
                  <label className={styles.field}>Precio (S/)<input className={styles.input} inputMode="decimal" aria-describedby={`${service.id}-price-help`} required value={form.price} onChange={(event) => setField(service.id, "price", event.target.value)} /><small id={`${service.id}-price-help`}>Usa hasta dos decimales; actual: {formatMoney(service.priceCents)}.</small></label>
                </div>
                <label className={styles.check}><input type="checkbox" checked={form.active} onChange={(event) => setField(service.id, "active", event.target.checked)} /> Servicio activo</label>
                <button className={styles.button} type="submit" disabled={saving === service.id}>{saving === service.id ? "Guardando…" : "Guardar cambios"}</button>
              </form>
              <section className={styles.history} aria-label={`Historial de precios de ${service.name}`}>
                <h3>Historial de precios</h3>
                {history.length ? <ul>{history.map((change) => <li key={change.id}>{formatMoney(change.oldPriceCents)} → {formatMoney(change.newPriceCents)} · {formatDate(change.changedAt)} · {change.changedBy ? `Usuario ${change.changedBy}` : "Usuario no disponible"}</li>)}</ul> : <p>Sin cambios de precio registrados.</p>}
              </section>
            </article>;
          })}
        </div>
      )}
    </section>
  );
}
