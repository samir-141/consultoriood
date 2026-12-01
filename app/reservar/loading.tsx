import styles from "@/app/status-pages.module.css";

/**
 * Estado de carga de la reserva. La página es dinámica (consulta disponibilidad en
 * el servidor), por lo que este fallback aparece al navegar hacia `/reservar`.
 * `role="status"` va en un contenedor, no en `<main>`, para no perder el landmark;
 * los bloques decorativos quedan ocultos para lectores de pantalla y reservan
 * altura para evitar CLS.
 */
export default function ReservarLoading() {
  return (
    <main className={styles.loadingBooking}>
      <div className={styles.statusRegion} role="status" aria-live="polite">
        <h1 className={styles.loadingTitle}>Cargando la reserva…</h1>
        <p className={styles.loadingLabel}>Estamos consultando los horarios disponibles.</p>
      </div>
      <div className={styles.skeletonStack} aria-hidden="true">
        <span className={`${styles.skeletonBlock} ${styles.skeletonHeading}`} />
        <span className={`${styles.skeletonBlock} ${styles.skeletonText}`} />
        <div className={styles.skeletonCards}>
          <span className={styles.skeletonCard} />
          <span className={styles.skeletonCard} />
        </div>
        <span className={styles.skeletonPanel} />
      </div>
    </main>
  );
}
