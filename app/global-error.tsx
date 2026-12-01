"use client";

import { useEffect } from "react";
import { clinic } from "@/config/site";
import styles from "./status-pages.module.css";

/**
 * Error del layout raíz. Convención de Next 16:
 * - Client Component obligatorio.
 * - Reemplaza al layout raíz, por eso define `<html>` y `<body>` propios y NO
 *   hereda globals.css (los estilos vienen de status-pages.module.css).
 * - No admite `metadata`; el título va con el componente `<title>` de React.
 * - Misma API que `error.tsx`: `error: unknown` + `retry()`.
 */
type GlobalErrorProps = {
  error: unknown;
  retry: () => void;
};

function referenceCode(error: unknown): string | null {
  if (error instanceof Error) {
    const digest: unknown = (error as Error & { digest?: unknown }).digest;
    if (typeof digest === "string" && digest.length > 0) {
      return digest.slice(0, 32);
    }
  }
  return null;
}

export default function GlobalError({ error, retry }: GlobalErrorProps) {
  useEffect(() => {
    // Solo diagnóstico interno: el detalle nunca se renderiza para el paciente.
    console.error(error);
  }, [error]);

  const reference = referenceCode(error);

  return (
    <html lang="es-PE">
      <head>
        <title>{`La web no está disponible · ${clinic.fullName}`}</title>
      </head>
      <body className={styles.globalBody}>
        <main className={`${styles.page} ${styles.detail}`}>
          <p className={styles.brand}>
            <strong translate="no">{clinic.name}</strong>
            <span>{clinic.descriptor}</span>
          </p>
          <article className={styles.card}>
            <h1>La web no está disponible</h1>
            <p>
              Ocurrió un problema inesperado mientras cargábamos la página. Si estabas reservando
              o gestionando una cita, comprueba su estado antes de volver a intentarlo.
            </p>
            <div className={styles.actions}>
              <button type="button" className={styles.primaryButton} onClick={() => retry()}>
                Reintentar
              </button>
              {/* Enlace normal y no `Link`: con el layout raíz caído, una navegación completa
                  reinicia todo el estado del cliente. Probado en ejecución: `Link` solo
                  cambia la URL y no recupera la página, ni siquiera con el layout ya arreglado. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/" className={styles.secondaryButton}>
                Ir al inicio
              </a>
            </div>
            <p className={styles.hint}>
              Si el problema continúa, contáctanos por los canales de la clínica y te ayudamos a
              reservar o a revisar tu cita.
            </p>
            {reference ? (
              <p className={styles.digest}>
                Código de referencia: <code>{reference}</code>
              </p>
            ) : null}
          </article>
        </main>
      </body>
    </html>
  );
}
