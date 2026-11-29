import type { Metadata } from "next";
import Link from "next/link";
import { ClinicBrand } from "@/app/components/clinic-brand";
import styles from "@/app/reservar/booking.module.css";
import { Gomita } from "@/app/reservar/gomita";
import { AppointmentLookup } from "./AppointmentLookup";

export const metadata: Metadata = { title: "Mi cita" };

export default function MyAppointmentPage() {
  return (
    <main className={styles.page}>
      <div className={styles.manageShell}>
        <header className={styles.flowHeader}>
          <ClinicBrand />
          <Link href="/" className={styles.backHomeLink}>
            Volver a la portada
          </Link>
        </header>
        <header className={`${styles.intro} ${styles.appointmentIntro}`}>
          <h1>Mi cita</h1>
          <Gomita pose="saludo" compact />
        </header>
        <section className={`${styles.card} ${styles.single}`} aria-labelledby="find-appointment">
          <div className={styles.stage}>
            <h2 id="find-appointment">Consulta, cambia o cancela tu cita</h2>
            <p className={styles.muted}>
              No necesitas recordar un enlace largo: busca tu cita con tu DNI. También puedes
              abrir el enlace personal que recibiste al reservar.
            </p>
            <AppointmentLookup />
          </div>
        </section>
      </div>
    </main>
  );
}
