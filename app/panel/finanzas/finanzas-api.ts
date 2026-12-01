export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Ocurrió un error inesperado.";
}

export function formatLimaDate(value?: string | null): string {
  if (!value) return "Sin fecha";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("es-PE", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Lima",
  }).format(date);
}

export function exceedsDetailDigitLimit(value: string): boolean {
  return (value.match(/\d/g)?.length ?? 0) > 6;
}

/** Envía solicitudes al panel financiero con cookies del mismo origen y extrae errores legibles. */
export async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(url, {
    cache: "no-store",
    credentials: "same-origin",
    ...init,
    headers,
  });

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401) {
      if (typeof window !== "undefined") window.dispatchEvent(new Event("finance:unauthorized"));
      throw new Error("Tu sesión venció. Inicia sesión nuevamente.");
    }
    const serverError =
      payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
        ? payload.error
        : `No se pudo completar la solicitud (${response.status}).`;
    throw new Error(serverError);
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("El servidor devolvió una respuesta vacía o no válida.");
  }

  return payload as T;
}
