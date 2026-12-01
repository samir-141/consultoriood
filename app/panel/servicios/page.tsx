import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { currentUserFromToken, SESSION_COOKIE } from "@/lib/auth";
import ServiciosPanel from "./ServiciosPanel";

export default async function ServiciosPage() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = await currentUserFromToken(token);
  if (!user) redirect("/ingresar");
  if (user.role !== "ADMIN" && user.role !== "ODONTOLOGO") redirect("/panel");
  return <ServiciosPanel />;
}
