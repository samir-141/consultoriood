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
  // Sin parámetros: la ruta y el query del panel pueden llevar identificadores de
  // pacientes y no deben quedar en historial, registros ni cabeceras Referer.
  return NextResponse.redirect(new URL("/ingresar", request.url));
}

export const config = {
  matcher: "/panel/:path*",
};
