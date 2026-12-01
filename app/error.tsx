"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ClinicBrand } from "@/app/components/clinic-brand";
import styles from "./status-pages.module.css";

/**
 * Error de segmento (App Router). Convención de Next 16:
 * - Debe ser Client Component.
 * - Recibe `error: unknown` y `retry()` (estable desde 16.3; `reset()` existe pero
 *   no vuelve a pedir los datos al servidor, así que no se usa aquí).
 * - `error.message` NO se muestra: puede contener datos internos. Solo se pinta el
 *   `digest` como código de referencia discreto.
 */
type ErrorPageProps = {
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

export default function ErrorPage({ error, retry }: ErrorPageProps) {
  useEffect(() => {
    // Solo diagnóstico interno: el detalle nunca se renderiza para el paciente.
    console.error(error);
  }, [error]);

  const reference = referenceCode(error);

  return (
    <main className={`shell ${styles.detail}`}>
      <ClinicBrand />
      <article className="panel">
        <h1>No pudimos mostrar esta página</h1>
        <p>
          Ocurrió un problema inesperado mientras cargábamos la información. Si estabas
          reservando o gestionando una cita, comprueba su estado antes de volver a intentarlo.
        </p>
        <div className={styles.actions}>
          <button type="button" className="button" onClick={() => retry()}>
            Reintentar
          </button>
          <Link href="/" className="button-secondary">
            Ir al inicio
          </Link>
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
  );
}
