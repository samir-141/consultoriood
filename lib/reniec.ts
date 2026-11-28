export type ReniecPayload = {
  nombres?: string;
  apellidoPaterno?: string;
  apellidoMaterno?: string;
  nombreCompleto?: string;
  nombre?: string;
};

export type ReniecResult = {
  ok: boolean;
  dni: string;
  configured: boolean;
  message?: string;
  fullName?: string;
  firstName?: string;
  paternalSurname?: string;
  maternalSurname?: string;
  source?: "reniec";
};

export type ReniecSettings = {
  token?: string | null;
  customUrl?: string | null;
};

const defaultProvider = "https://api.apis.net.pe/v2/reniec/dni";
const timeoutMs = 4000;

function formatName(payload: ReniecPayload): string {
  const parts = [payload.nombres, payload.apellidoPaterno, payload.apellidoMaterno]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean);
  if (parts.length > 0) return parts.join(" ");
  const fallback = payload.nombreCompleto ?? payload.nombre ?? "";
  return typeof fallback === "string" ? fallback.trim() : "";
}

/** Resolve the single configured provider without following redirects or leaking URL credentials. */
export function reniecEndpoint(customUrl: string | null | undefined, dni: string): URL | null {
  const provider = customUrl?.trim() || defaultProvider;
  const endpoint = URL.parse(provider.replaceAll("{dni}", dni));
  if (!endpoint) return null;
  if (endpoint.protocol !== "https:" && endpoint.protocol !== "http:") return null;
  if (endpoint.username || endpoint.password || !endpoint.hostname) return null;
  if (!provider.includes("{dni}")) endpoint.searchParams.set("numero", dni);
  return endpoint;
}

async function queryProvider(
  url: string,
  headers: Record<string, string>,
  fetchImpl: typeof fetch,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      headers: { Accept: "application/json", ...headers },
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = (await response.json()) as ReniecPayload;
    const fullName = formatName(data);
    if (!fullName) return null;
    return {
      fullName,
      firstName: typeof data.nombres === "string" ? data.nombres.trim() : "",
      paternalSurname: typeof data.apellidoPaterno === "string" ? data.apellidoPaterno.trim() : "",
      maternalSurname: typeof data.apellidoMaterno === "string" ? data.apellidoMaterno.trim() : "",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Look up a DNI using at most one provider; never contacts a remote service when none is configured. */
export async function lookupReniec(
  dni: string,
  settings: ReniecSettings,
  fetchImpl: typeof fetch = fetch,
): Promise<ReniecResult> {
  const token = settings.token?.trim() || null;
  const customUrl = settings.customUrl?.trim() || null;
  if (!token && !customUrl) {
    return {
      ok: false,
      dni,
      configured: false,
      message: "La consulta automática no está configurada. Puedes escribir el nombre manualmente.",
    };
  }
  const endpoint = reniecEndpoint(customUrl, dni);
  if (!endpoint) {
    return {
      ok: false,
      dni,
      configured: true,
      message: "No pudimos consultar ese DNI. Puedes escribir el nombre manualmente.",
    };
  }
  const result = await queryProvider(
    endpoint.href,
    token ? { Authorization: `Bearer ${token}` } : {},
    fetchImpl,
  );
  if (result) return { ok: true, dni, configured: true, ...result, source: "reniec" };
  return {
    ok: false,
    dni,
    configured: true,
    message: "No pudimos consultar ese DNI. Puedes escribir el nombre manualmente.",
  };
}
