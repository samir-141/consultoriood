"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import {
  bookingMessage,
  postBooking,
  price,
  readableDate,
  type Appointment,
} from "@/app/reservar/reserva";
import styles from "@/app/reservar/booking.module.css";

type LookupResponse = {
  appointment: Appointment;
  token: string;
  manageUrl?: string;
};

export function AppointmentLookup() {
  const router = useRouter();
  const dniId = useId();
  const verificationId = useId();
  const helpId = useId();
  const [dni, setDni] = useState("");
  const [verification, setVerification] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [found, setFound] = useState<LookupResponse | null>(null);

  const canSubmit = dni.length === 8 && verification.length >= 4 && !busy;

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError("");
    setFound(null);
    try {
      const data = await postBooking<LookupResponse>("/api/reservas/buscar", {
        dni,
        verification,
      });
      setFound(data);
      const destination = data.token
        ? `/mi-cita/${encodeURIComponent(data.token)}`
        : data.manageUrl;
      if (destination) router.push(destination);
    } catch (problem) {
      setError(bookingMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.lookup}>
      <form className={styles.lookupForm} onSubmit={search} aria-describedby={helpId}>
        <div>
          <h3>Busca tu cita con tu DNI</h3>
          <p id={helpId} className={styles.muted}>
            Ingresa tu DNI y el teléfono con el que reservaste (o los últimos 4 dígitos de tu
            celular). Así protegemos tus datos y solo tú puedes abrir tu cita.
          </p>
        </div>

        <div className={styles.lookupGrid}>
          <label className={styles.field} htmlFor={dniId}>
            DNI
            <input
              id={dniId}
              name="dni"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              pattern="[0-9]{8}"
              maxLength={8}
              required
              value={dni}
              placeholder="8 dígitos"
              onChange={(event) => setDni(event.target.value.replace(/\D/g, "").slice(0, 8))}
            />
          </label>

          <label className={styles.field} htmlFor={verificationId}>
            Teléfono o últimos 4 dígitos
            <input
              id={verificationId}
              name="verification"
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              pattern="[0-9]{4,15}"
              maxLength={15}
              required
              value={verification}
              placeholder="Ej. 9876 o 987654321"
              onChange={(event) =>
                setVerification(event.target.value.replace(/\D/g, "").slice(0, 15))
              }
            />
          </label>
        </div>

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        <div className={styles.actions}>
          <button className={styles.primary} type="submit" disabled={!canSubmit}>
            {busy ? "Buscando…" : "Buscar mi cita"}
          </button>
        </div>
      </form>

      {found ? (
        <div className={styles.lookupResult} role="status">
          <div>
            <strong>Encontramos tu cita</strong>
            <p className={styles.muted}>
              {found.appointment.serviceName} · {readableDate(found.appointment.date)} a las{" "}
              {found.appointment.time} · {found.appointment.professionalName} ·{" "}
              {price(found.appointment.priceCents)}
            </p>
          </div>
          <Link
            className={styles.secondary}
            href={
              found.token
                ? `/mi-cita/${encodeURIComponent(found.token)}`
                : found.manageUrl ?? "/mi-cita"
            }
          >
            Abrir mi cita
          </Link>
        </div>
      ) : null}

      <details className={styles.disclosure}>
        <summary>¿Ya tienes tu enlace directo?</summary>
        <p className={styles.muted}>
          Abre el enlace personal que recibiste al reservar. También puedes consultar tu cita
          desde aquí con tu DNI. Si aún no tienes una cita, reserva un horario nuevo.
        </p>
        <div className={styles.actions}>
          <Link className={styles.secondary} href="/reservar">
            Reservar una cita
          </Link>
        </div>
      </details>
    </div>
  );
}
