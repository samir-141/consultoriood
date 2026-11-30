import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Igual que SESSION_TOKEN_PATTERN en lib/auth.ts. No se importa esa utilidad para
// no arrastrar la base de datos al proxy: aquí solo se comprueba presencia y forma
// de la cookie, y las rutas/API del panel siguen validando la sesión en el servidor.
const SESSION_COOKIE = "dental_session";
const SESSION_TOKEN_PATTERN = /^[a-f0-9]{64}$/;

export function proxy(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (token && SESSION_TOKEN_PATTERN.test(token)) {
    return NextResponse.next();
  }
  const login = new URL("/ingresar", request.url);
  login.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: "/panel/:path*",
};
