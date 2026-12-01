// Doble mínimo de next/server para probar proxy.ts en el runner de Node, donde
// el cargador de pruebas del proyecto no resuelve las subrutas CommonJS de Next.
// El comportamiento real del proxy se comprueba además contra el servidor de
// producción en la verificación manual de SEC-07.
export class NextRequest {
  constructor(url, init = {}) {
    this.url = url;
    this.nextUrl = new URL(url);
    const headers = new Headers(init.headers ?? {});
    const cookies = new Map();
    for (const part of (headers.get("cookie") ?? "").split(";")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const separator = trimmed.indexOf("=");
      const name = separator === -1 ? trimmed : trimmed.slice(0, separator);
      const value = separator === -1 ? "" : trimmed.slice(separator + 1);
      cookies.set(name, value);
    }
    this.cookies = {
      get(name) {
        return cookies.has(name) ? { name, value: cookies.get(name) } : undefined;
      },
    };
  }
}

export class NextResponse {
  static next() {
    return new Response(null, { status: 200, headers: { "x-middleware-next": "1" } });
  }

  static redirect(url) {
    return new Response(null, { status: 307, headers: { location: String(url) } });
  }
}
