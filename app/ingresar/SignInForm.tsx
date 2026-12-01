"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { ClinicBrand } from "@/app/components/clinic-brand";
import styles from "./login.module.css";

type DemoAccess = Readonly<{
  accounts: ReadonlyArray<{ label: string; email: string }>;
  password: string;
}>;

export function SignInForm({ nextPath, demo }: { nextPath: string; demo: DemoAccess | null }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitLockRef = useRef(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || submitLockRef.current) return;
    // Candado síncrono contra doble clic en el mismo frame (FE-05).
    submitLockRef.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/sesion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? "No se pudo iniciar sesión.");
      router.replace(nextPath);
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "No se pudo iniciar sesión.");
      setBusy(false);
    } finally {
      submitLockRef.current = false;
    }
  }

  return (
    <main className={styles.login}>
      <div className={styles.frame}>
        <section className={styles.paper} aria-labelledby="sign-in-title">
          <ClinicBrand />
          <h1 id="sign-in-title">Acceso del equipo</h1>
          <p>Ingresa para trabajar con la agenda y las herramientas del consultorio.</p>
          <form className={styles.form} onSubmit={signIn}>
            <label className={styles.field}>
              Correo
              <input
                type="email"
                name="email"
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <label className={styles.field}>
              Contraseña
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
            {error && <p className={styles.error} role="alert">{error}</p>}
            <button className={styles.button} type="submit" disabled={busy}>
              {busy ? "Ingresando…" : "Ingresar al panel"}
            </button>
          </form>
          {demo && (
            <details className={styles.options}>
              <summary>Accesos rápidos del equipo</summary>
              <p>Selecciona un perfil del consultorio para autocompletar su correo de acceso.</p>
              <div className={styles.roles}>
                {demo.accounts.map((account) => (
                  <button
                    key={account.email}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setEmail(account.email);
                      setPassword(demo.password);
                      setError("");
                    }}
                  >
                    {account.label}
                  </button>
                ))}
              </div>
            </details>
          )}
        </section>
      </div>
    </main>
  );
}
