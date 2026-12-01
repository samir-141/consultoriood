import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { currentUserFromToken, sanitizePanelRedirect, SESSION_COOKIE } from "@/lib/auth";
import { isDemoQuickAccessEnabled } from "@/lib/demo-mode";
import { SignInForm } from "./SignInForm";

const demoAccounts = [
  { label: "Recepción", email: "recepcion@clinicagd.pe" },
  { label: "Odontología", email: "odontologia@clinicagd.pe" },
  { label: "Administración", email: "admin@clinicagd.pe" },
];

type SignInPageProps = Readonly<{
  searchParams: Promise<{ next?: string | string[] }>;
}>;

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const params = await searchParams;
  const nextPath = sanitizePanelRedirect(params.next);
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = await currentUserFromToken(token);

  if (user) {
    redirect(nextPath);
  }

  const demo = isDemoQuickAccessEnabled() ? { accounts: demoAccounts, password: "DemoDental!101" } : null;
  return <SignInForm nextPath={nextPath} demo={demo} />;
}
