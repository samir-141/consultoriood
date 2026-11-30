import styles from "@/app/status-pages.module.css";

/**
 * Estado de carga del panel. Next 16 lo inserta como `<Suspense>` alrededor de la
 * página (dentro del layout del panel), así que no repite cabecera ni navegación.
 * `role="status"` anuncia el texto al lector de pantalla; los bloques decorativos
 * quedan ocultos para tecnologías de asistencia y reservan altura para evitar CLS.
 */
export default function PanelLoading() {
  return (
    <div className={styles.loadingPanel}>
      <div className={styles.statusRegion} role="status" aria-live="polite">
        <h1 className={styles.loadingTitle}>Cargando el panel…</h1>
        <p className={styles.loadingLabel}>Estamos reuniendo la agenda y los pacientes de hoy.</p>
      </div>
      <div className={styles.skeletonStack} aria-hidden="true">
        <span className={`${styles.skeletonBlock} ${styles.skeletonHeading}`} />
        <span className={`${styles.skeletonBlock} ${styles.skeletonText}`} />
        <div className={styles.skeletonCards}>
          <span className={styles.skeletonCard} />
          <span className={styles.skeletonCard} />
          <span className={styles.skeletonCard} />
        </div>
        <span className={styles.skeletonPanel} />
      </div>
    </div>
  );
}
