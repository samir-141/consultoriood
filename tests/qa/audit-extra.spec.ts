import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { expect, test, type Page } from "@playwright/test";
import { createEmptyClinicalHistory } from "../../lib/clinical-history";
import { baseSchema } from "../../lib/schema";
import { clinicalSchema } from "../../lib/clinical-schema";
import { paymentSchema } from "../../lib/payment-schema";
import { hashPassword } from "../../lib/password";

const origin = "http://127.0.0.1:3321";

function futureWeekday(daysAhead: number): string {
  const todayLima = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());
  const d = new Date(`${todayLima}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + daysAhead);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

async function signInRole(page: Page, roleLabel: "Recepción" | "Odontología" | "Administración") {
  await page.goto("/ingresar");
  await page.locator("summary").click();
  await page.getByRole("button", { name: roleLabel, exact: true }).click();
  await page.getByRole("button", { name: /ingresar al panel/i }).click();
  await expect(page).toHaveURL(origin + "/panel", { timeout: 15_000 });
}

function latch() {
  let signal!: () => void;
  const promise = new Promise<void>((done) => {
    signal = done;
  });
  return { signal, promise };
}

test("QA-FE01-R reproducción aislada de sobrescritura de ficha clínica al cambiar paciente durante guardado", async ({ page }) => {
  await signInRole(page, "Administración");
  const patients = [
    { id: "alfa", name: "Ficha Alfa" },
    { id: "beta", name: "Ficha Beta" },
  ];
  const started = latch();
  const release = latch();

  await page.route("**/api/panel/pacientes?*", (route) => route.fulfill({ json: { patients } }));
  await page.route("**/api/panel/clinica/*", async (route) => {
    if (route.request().method() === "POST") {
      started.signal();
      await release.promise;
      return route.fulfill({ json: { ok: true } });
    }
    const selected = patients.find((item) => route.request().url().endsWith("/" + item.id))!;
    const history = createEmptyClinicalHistory();
    history.filiation.fullName = selected.name;
    return route.fulfill({
      json: {
        patient: selected,
        history,
        historyMeta: null,
        notes: [],
        appointments: [],
        plans: [],
        attachments: [],
        audit: [],
      },
    });
  });

  await page.goto("/panel/clinica?paciente=alfa");
  await expect(page.getByRole("heading", { name: "Ficha Alfa" })).toBeVisible();
  await page.getByRole("button", { name: /guardar historia clínica/i }).first().click();
  await started.promise;

  const switchPatient = page.getByRole("button", { name: "Ficha Beta" });
  if (await switchPatient.isDisabled()) {
    release.signal();
    await switchPatient.click();
  } else {
    await switchPatient.click();
    await expect(page.getByRole("heading", { name: "Ficha Beta" })).toBeVisible();
    release.signal();
  }

  await expect(page.getByRole("button", { name: /guardar historia clínica/i }).first()).toBeEnabled();
  await expect(page).toHaveURL(/paciente=beta/);
  await expect(page.getByRole("heading", { name: "Ficha Beta" })).toBeVisible();
});

test("QA-S01 sesiones, redirecciones seguras, cookie inválida y controles CSRF/HTTP", async ({ page, request }) => {
  // 1. Redirección no autenticada a /ingresar sin fuga del panel
  await page.goto("/panel/citas?status=CONFIRMED");
  await expect(page).toHaveURL(origin + "/ingresar");
  await expect(page.getByRole("heading", { name: "Acceso del equipo" })).toBeVisible();

  // 2. Sanitización de open-redirect malicioso y login válido
  await page.goto("/ingresar?next=https://evil.example/phish");
  await page.locator("summary").click();
  await page.getByRole("button", { name: "Recepción", exact: true }).click();
  await page.getByRole("button", { name: /ingresar al panel/i }).click();
  await expect(page).toHaveURL(origin + "/panel", { timeout: 15_000 });

  // 3. Redirección bidireccional desde /ingresar cuando ya hay sesión activa
  await page.goto("/ingresar");
  await expect(page).toHaveURL(origin + "/panel");
  await page.goto("/ingresar?next=%2Fpanel%2Fcitas%3Fstatus%3DCONFIRMED");
  await expect(page).toHaveURL(origin + "/panel/citas?status=CONFIRMED");

  // 4. Logout limpia sesión y vuelve a exigir login
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(origin + "/ingresar");
  expect((await page.request.get("/api/panel/agenda")).status()).toBe(401);

  // 5. Cookie sintácticamente válida pero inexistente en BD no produce bucle de redirección
  await page.context().addCookies([
    { name: "dental_session", value: "0".repeat(64), url: origin },
  ]);
  await page.goto("/panel");
  await expect(page).toHaveURL(origin + "/ingresar");
  await expect(page.getByRole("heading", { name: "Acceso del equipo" })).toBeVisible();

  // 6. Controles HTTP/CSRF en APIs de escritura
  const csrfOrigin = await request.post("/api/reservas", {
    headers: { Origin: "https://evil.example.test", "Content-Type": "application/json" },
    data: { date: futureWeekday(8), time: "10:00", name: "QA CSRF", phone: "900000011" },
  });
  expect(csrfOrigin.status()).toBe(403);
  expect(csrfOrigin.headers()["cache-control"]).toContain("no-store");

  const crossSiteHeader = await request.post("/api/sesion", {
    headers: { "Sec-Fetch-Site": "cross-site", "Content-Type": "application/json" },
    data: { email: "recepcion@clinicagd.pe", password: "invalid" },
  });
  expect(crossSiteHeader.status()).toBe(403);

  const badType = await request.post("/api/reservas", {
    headers: { "Content-Type": "text/plain" },
    data: "texto",
  });
  expect(badType.status()).toBe(415);

  const oversized = await request.post("/api/reservas", {
    data: { padding: "a".repeat(260 * 1024) },
  });
  expect(oversized.status()).toBe(413);
});

test("QA-H01 cabeceras de seguridad, caché, noindex y navegación pública sin enlaces internos", async ({ page, request }) => {
  const pageRes = await page.goto("/");
  expect(pageRes?.status()).toBe(200);
  const headers = pageRes?.headers() ?? {};
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-powered-by"]).toBeUndefined();

  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/i);
  await expect(
    page.locator("header a[href*='ingresar'], header a[href*='panel'], footer a[href*='ingresar'], footer a[href*='panel']"),
  ).toHaveCount(0);

  const robotsRes = await request.get("/robots.txt");
  expect(robotsRes.status()).toBe(200);
  expect(await robotsRes.text()).toMatch(/Disallow:\s*\//);

  const apiRes = await request.get("/api/disponibilidad/proxima?serviceId=evaluacion");
  expect(apiRes.status()).toBe(200);
  expect(apiRes.headers()["cache-control"]).toContain("no-store");
});

test("QA-F01 formulario de reserva, XSS neutralizado, reprogramación, cancelación y tokens inválidos", async ({ page, request }) => {
  let consoleErrors = 0;
  let pageErrors = 0;
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors++;
  });
  page.on("pageerror", () => {
    pageErrors++;
  });

  const day = futureWeekday(8);
  await page.goto("/reservar");
  await page.locator("#calendar-date-input").fill(day);
  await expect(page.getByRole("heading", { name: /Horarios para el/ })).toBeVisible();
  await page.getByRole("button", { name: /\d{2}:\d{2} Disponible/ }).first().click();
  await page.getByRole("button", { name: /completar mis datos/i }).click();

  // Validación cliente: teléfono corto, nombre corto y formulario simplificado sin correo ni mención pública a RENIEC/30m
  await expect(page.locator("#patient-email")).toHaveCount(0);
  await expect(page.locator("form")).not.toContainText(/RENIEC/i);
  await expect(page.locator("form")).not.toContainText(/Recordatorio de la clínica \(30 min antes\)/i);
  await page.locator("#patient-name").fill("A");
  await page.locator("#patient-phone").fill("12345");
  await page.getByRole("button", { name: /confirmar reserva/i }).click();
  await expect(page.locator("#patient-phone")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#patient-name")).toHaveAttribute("aria-invalid", "true");

  // XSS neutralizado en renderizado React
  const payloadXss = '<img src=x onerror="window.__qaXss=true">';
  await page.locator("#patient-name").fill(`Paciente ${payloadXss}`);
  await page.locator("#patient-phone").fill("900000091");
  await page.locator("#patient-reason").fill(payloadXss);
  await page.getByRole("checkbox").uncheck();

  await page.getByRole("button", { name: /confirmar reserva/i }).click();
  await expect(page.getByRole("heading", { name: /ha sido confirmada/i })).toBeVisible();

  const xssRan = await page.evaluate(() => Boolean((window as unknown as { __qaXss?: boolean }).__qaXss));
  expect(xssRan).toBe(false);

  const manageHref = await page.getByRole("link", { name: /gestionar o reprogramar/i }).getAttribute("href");
  expect(manageHref).toMatch(/^\/mi-cita\/[a-f0-9]{64}$/);
  const token = manageHref!.split("/mi-cita/")[1];

  try {
    // Verificar minimización PII en API pública
    const publicInfo = await request.get(`/api/reservas/${token}`);
    expect(publicInfo.status()).toBe(200);
    const json = await publicInfo.json();
    expect(json.appointment).not.toHaveProperty("dni");
    expect(json.appointment).not.toHaveProperty("reason");
    expect(json.appointment).not.toHaveProperty("patientPhone");
    expect(json.appointment).not.toHaveProperty("patientId");

    // Reprogramación y cancelación desde UI /mi-cita/[token]
    await page.goto(manageHref!);
    await expect(page.getByRole("heading", { name: "Mi cita" })).toBeVisible();
    await page.getByRole("button", { name: /elegir otro horario/i }).click();
    const reschedDay = futureWeekday(9);
    await page.locator('input[type="date"]').fill(reschedDay);
    const timeSelect = page.locator('select[name="time"]');
    await expect(timeSelect).toBeEnabled();
    const optionValue = await timeSelect.locator("option:not([disabled])").first().getAttribute("value");
    expect(optionValue).toBeTruthy();
    await timeSelect.selectOption(optionValue!);
    await page.getByRole("button", { name: /guardar nuevo horario/i }).click();
    await expect(page.getByRole("status").filter({ hasText: /quedó reprogramada/i })).toBeVisible();

    await page.getByText("Cancelar cita", { exact: true }).click();
    await page.getByRole("button", { name: "Confirmar cancelación" }).click();
    await expect(page.getByRole("status").filter({ hasText: /quedó cancelada/i })).toBeVisible();

    // Intentos inválidos post-cancelación
    expect((await request.post(`/api/reservas/${token}`, { data: { action: "confirm" } })).status()).toBe(409);
    expect((await request.post(`/api/reservas/${token}`, { data: { action: "invalid" } })).status()).toBe(400);
  } finally {
    await request.post(`/api/reservas/${token}`, { data: { action: "cancel" } });
  }

  // Tokens malformados devuelven 404 sin filtrar SQL
  for (const bad of ["corto", "g".repeat(64), "0".repeat(64)]) {
    const r = await request.get(`/api/reservas/${bad}`);
    expect(r.status()).toBe(404);
  }
  expect({ consoleErrors, pageErrors }).toEqual({ consoleErrors: 0, pageErrors: 0 });
});

test("QA-O01 desconexión offline y recuperación en gestión de cita y consola limpia en panel", async ({ page, context, request }) => {
  const { slot } = await (await request.get("/api/disponibilidad/proxima?serviceId=evaluacion")).json();
  expect(slot).toBeTruthy();
  const created = await request.post("/api/reservas", {
    data: {
      date: slot.date,
      time: slot.time,
      professionalId: slot.professionalId,
      serviceId: "evaluacion",
      name: "Paciente Offline QA",
      phone: "900000092",
      confirmNow: true,
    },
  });
  expect(created.status()).toBe(201);
  const { token } = await created.json();

  try {
    await page.goto(`/mi-cita/${token}`);
    await expect(page.getByText("Cancelar cita", { exact: true })).toBeVisible();
    await context.setOffline(true);
    await page.getByText("Cancelar cita", { exact: true }).click();
    await page.getByRole("button", { name: "Confirmar cancelación" }).click();
    await expect(page.locator("p[role='alert']").filter({ hasText: /conexión|conectar/i })).toBeVisible();
    await context.setOffline(false);
    await page.getByRole("button", { name: "Confirmar cancelación" }).click();
    await expect(page.getByRole("status").filter({ hasText: /quedó cancelada/i })).toBeVisible();
  } finally {
    await request.post(`/api/reservas/${token}`, { data: { action: "cancel" } });
  }
});

test("QA-P01 aislamiento de roles, agenda, adjuntos y pagos con consola limpia", async ({ page }) => {
  let pageErrors = 0;
  let consoleErrors = 0;
  let serverErrors = 0;
  page.on("pageerror", () => {
    pageErrors++;
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors++;
  });
  page.on("response", (res) => {
    if (res.status() >= 500) serverErrors++;
  });

  // 1. Odontólogo: aislamiento estricto de paciente ajeno, citas globales y pagos
  await signInRole(page, "Odontología");
  for (const path of ["/panel", "/panel/agenda", "/panel/pacientes", "/panel/clinica?paciente=paciente-demo-1"]) {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
  }

  expect((await page.request.get("/api/panel/clinica/paciente-demo-2")).status()).toBe(403);
  expect((await page.request.get("/api/panel/clinica/paciente-inexistente-qa")).status()).toBe(404);
  expect((await page.request.get("/api/panel/citas")).status()).toBe(403);
  expect((await page.request.get("/api/panel/pagos")).status()).toBe(403);
  expect((await page.request.get("/api/panel/mensajes")).status()).toBe(403);

  // Odontólogo no puede cancelar cita ni marcar NO_SHOW futuro
  expect(
    (await page.request.post("/api/panel/agenda", {
      data: { action: "cancel", appointmentId: "cita-demo-1" },
    })).status(),
  ).toBe(403);
  expect(
    (await page.request.post("/api/panel/agenda", {
      data: { action: "status", appointmentId: "cita-demo-1", status: "NO_SHOW" },
    })).status(),
  ).toBe(409);

  // Adjunto: archivo con magic bytes falsos -> 415, vacío -> 400, PDF válido -> 201
  const fakePng = await page.request.post("/api/panel/clinica/paciente-demo-1/adjuntos", {
    multipart: { file: { name: "falso.png", mimeType: "image/png", buffer: Buffer.from("not-a-png") } },
  });
  expect(fakePng.status()).toBe(415);

  const emptyPdf = await page.request.post("/api/panel/clinica/paciente-demo-1/adjuntos", {
    multipart: { file: { name: "vacio.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(0) } },
  });
  expect(emptyPdf.status()).toBe(400);

  const validPdfBytes = Buffer.from("%PDF-1.4\n% qa-test\n%%EOF\n");
  const validUpload = await page.request.post("/api/panel/clinica/paciente-demo-1/adjuntos", {
    multipart: { file: { name: "qa-radiografia.pdf", mimeType: "application/pdf", buffer: validPdfBytes } },
  });
  expect(validUpload.status()).toBe(201);
  const { id: attachmentId } = await validUpload.json();

  const dlDoc = await page.request.get(`/api/panel/clinica/paciente-demo-1/adjuntos/${attachmentId}`);
  expect(dlDoc.status()).toBe(200);
  expect(dlDoc.headers()["content-disposition"]).toContain("attachment");
  expect(dlDoc.headers()["x-content-type-options"]).toBe("nosniff");

  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(origin + "/ingresar");

  // 2. Recepción: accede a citas/pagos/mensajes pero NO a clínica ni reembolsos
  await signInRole(page, "Recepción");
  for (const path of ["/panel/citas", "/panel/pagos", "/panel/mensajes"]) {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
  }
  expect((await page.request.get(`/api/panel/clinica/paciente-demo-1/adjuntos/${attachmentId}`)).status()).toBe(403);

  const payRef = "QA-REF-" + randomUUID().slice(0, 8);
  const regPay = await page.request.post("/api/panel/pagos", {
    data: {
      action: "register",
      patientId: "paciente-demo-1",
      appointmentId: "cita-demo-1",
      amountCents: 1500,
      method: "YAPE",
      reference: payRef,
    },
  });
  expect(regPay.status()).toBe(201);
  const { payment } = await regPay.json();

  // Conflicto de idempotencia en referencia de pago con monto distinto
  const dupPay = await page.request.post("/api/panel/pagos", {
    data: {
      action: "register",
      patientId: "paciente-demo-1",
      appointmentId: "cita-demo-1",
      amountCents: 2000,
      method: "YAPE",
      reference: payRef,
    },
  });
  expect(dupPay.status()).toBe(409);

  expect((await page.request.post("/api/panel/pagos", { data: { action: "approve", id: payment.id } })).status()).toBe(200);
  expect(
    (await page.request.post("/api/panel/pagos", {
      data: { action: "refund", id: payment.id, reason: "Intento no autorizado" },
    })).status(),
  ).toBe(403);

  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(origin + "/ingresar");

  // 3. Administración: reembolso permitido y registro de auditoría clínica
  await signInRole(page, "Administración");
  expect(
    (await page.request.post("/api/panel/pagos", {
      data: { action: "refund", id: payment.id, reason: "Devolución QA aprobada" },
    })).status(),
  ).toBe(200);

  const recRes = await page.request.get("/api/panel/clinica/paciente-demo-1");
  expect(recRes.status()).toBe(200);
  const recJson = await recRes.json();
  expect(recJson.audit.some((ev: { action: string }) => ev.action === "UPLOAD_ATTACHMENT")).toBe(true);

  expect({ pageErrors, consoleErrors, serverErrors }).toEqual({
    pageErrors: 0,
    consoleErrors: 0,
    serverErrors: 0,
  });
});

test("QA-R01 protección contra doble envío síncrono en /reservar y /panel/pacientes", async ({ page, request }) => {
  const day = futureWeekday(10);
  await page.goto("/reservar");
  await page.locator("#calendar-date-input").fill(day);
  await expect(page.getByRole("heading", { name: /Horarios para el/ })).toBeVisible();
  await page.getByRole("button", { name: /\d{2}:\d{2} Disponible/ }).first().click();
  await page.getByRole("button", { name: /completar mis datos/i }).click();

  await page.locator("#patient-name").fill("Paciente Doble Clic");
  await page.locator("#patient-phone").fill("900000093");
  await page.getByRole("checkbox").uncheck();

  let reservaPostCount = 0;
  const ids = new Set<string>();
  const statuses: number[] = [];
  page.on("request", (req) => {
    if (req.url() === origin + "/api/reservas" && req.method() === "POST") reservaPostCount++;
  });
  page.on("response", async (res) => {
    if (res.url() === origin + "/api/reservas" && res.request().method() === "POST") {
      const body = await res.json().catch(() => null);
      if (body?.appointment?.id) ids.add(body.appointment.id);
      statuses.push(res.status());
    }
  });

  const btn = page.getByRole("button", { name: /confirmar reserva/i });
  await btn.evaluate((el) => {
    (el as HTMLButtonElement).click();
    (el as HTMLButtonElement).click();
  });
  await expect(page.getByRole("heading", { name: /ha sido confirmada/i })).toBeVisible();
  await expect.poll(() => statuses.length).toBe(1);
  expect(reservaPostCount).toBe(1);
  expect(statuses).toEqual([201]);
  expect(ids.size).toBe(1);

  const href = await page.getByRole("link", { name: /gestionar o reprogramar/i }).getAttribute("href");
  if (href) {
    const token = href.split("/mi-cita/")[1];
    await request.post(`/api/reservas/${token}`, { data: { action: "cancel" } });
  }

  // Verificar candado síncrono también en alta de paciente (/panel/pacientes)
  await signInRole(page, "Recepción");
  await page.goto("/panel/pacientes");
  await page.getByRole("button", { name: /nuevo paciente/i }).click();
  await page.getByLabel("Nombre completo", { exact: true }).fill("Paciente Doble Clic Panel");
  await page.getByLabel("Teléfono", { exact: true }).fill("900000094");

  let patientPostCount = 0;
  page.on("request", (req) => {
    if (req.url() === origin + "/api/panel/pacientes" && req.method() === "POST") patientPostCount++;
  });

  const savePatientBtn = page.getByRole("button", { name: /guardar paciente/i });
  await savePatientBtn.evaluate((el) => {
    (el as HTMLButtonElement).click();
    (el as HTMLButtonElement).click();
  });
  await expect(page.getByRole("status").filter({ hasText: /Paciente registrado/i })).toBeVisible();
  expect(patientPostCount).toBe(1);
});

test("QA-AXE-01 auditoría axe-core en / y /panel/agenda sin violaciones ARIA ni landmarks", async ({ page }) => {
  const axePath = path.join(process.cwd(), "node_modules", "axe-core", "axe.min.js");
  for (const vp of [
    { width: 320, height: 568 },
    { width: 1366, height: 768 },
  ]) {
    await page.setViewportSize(vp);
    await page.goto("/");
    await page.addScriptTag({ path: axePath });
    const homeViolations = await page.evaluate(async () => {
      const w = window as unknown as { axe: { run: (doc: Document, opts: object) => Promise<{ violations: Array<{ id: string }> }> } };
      const res = await w.axe.run(document, { resultTypes: ["violations"], exclude: [["nextjs-portal"]] });
      return res.violations.map((v) => v.id);
    });
    expect(homeViolations).toEqual([]);
  }

  await signInRole(page, "Administración");
  for (const vp of [
    { width: 320, height: 568 },
    { width: 1366, height: 768 },
  ]) {
    await page.setViewportSize(vp);
    await page.goto("/panel/agenda");
    await expect(page.getByRole("heading", { name: "Agenda" })).toBeVisible();
    await page.addScriptTag({ path: axePath });
    const agendaViolations = await page.evaluate(async () => {
      const w = window as unknown as { axe: { run: (doc: Document, opts: object) => Promise<{ violations: Array<{ id: string }> }> } };
      const res = await w.axe.run(document, { resultTypes: ["violations"], exclude: [["nextjs-portal"]] });
      return res.violations.map((v) => v.id);
    });
    expect(agendaViolations).toEqual([]);
  }
});

test("QA-SEC02 cuentas demo no deben habilitarse en producción sin opt-in explícito", async ({ page }) => {
  const tempRoot = await mkdtemp(path.join(tmpdir(), "dental-qa-sec02-"));
  const dataDir = path.join(tempRoot, "postgres");
  const port = 3325;
  const prodOrigin = `http://127.0.0.1:${port}`;
  const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");

  const childEnv: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    DENTAL_DATA_DIR: dataDir,
  };
  for (const key of ["PATH", "TEMP", "TMP", "SystemRoot", "LOCALAPPDATA", "USERPROFILE", "HOME", "COMSPEC", "PATHEXT"] as const) {
    if (process.env[key]) childEnv[key] = process.env[key];
  }

  const child = spawn(process.execPath, [nextBin, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: process.cwd(),
    env: childEnv,
    windowsHide: true,
    stdio: "ignore",
  });

  try {
    let ready = false;
    for (let i = 0; i < 60; i += 1) {
      if (child.exitCode !== null) break;
      const probe = await fetch(prodOrigin + "/api/catalogo").catch(() => null);
      if (probe?.ok) {
        ready = true;
        break;
      }
      await delay(200);
    }
    expect(ready).toBe(true);

    await page.goto(prodOrigin + "/ingresar");
    await expect(page.getByRole("heading", { name: "Acceso del equipo" })).toBeVisible();
    await expect(page.locator("summary", { hasText: "Accesos rápidos del equipo" })).toHaveCount(0);

    const loginRes = await fetch(prodOrigin + "/api/sesion", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: prodOrigin },
      body: JSON.stringify({ email: "recepcion@clinicagd.pe", password: "DemoDental!101" }),
    });
    expect(loginRes.status).toBe(401);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, "exit").catch(() => undefined);
    }
    await rm(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
});

test("QA-BE01-PAC edición de paciente en /api/panel/pacientes debe rechazar DNI duplicado con 409", async ({ page }) => {
  await signInRole(page, "Recepción");
  const dupDni = "49" + String(Date.now()).slice(-6);

  const resA = await page.request.post("/api/panel/pacientes", {
    data: { name: "Paciente BE01 A", phone: "900000101", dni: dupDni },
  });
  expect(resA.status()).toBe(201);

  const resB = await page.request.post("/api/panel/pacientes", {
    data: { name: "Paciente BE01 B", phone: "900000102" },
  });
  expect(resB.status()).toBe(201);
  const { patient: patientB } = await resB.json();

  const editDup = await page.request.post("/api/panel/pacientes", {
    data: { id: patientB.id, name: "Paciente BE01 B", phone: "900000102", dni: dupDni },
  });
  expect(editDup.status()).toBe(409);
});

test("QA-BE01-HIS guardado de historia clínica debe rechazar DNI perteneciente a otro paciente con 409", async ({ page }) => {
  await signInRole(page, "Administración");
  const dupDni = "48" + String(Date.now()).slice(-6);

  const resA = await page.request.post("/api/panel/pacientes", {
    data: { name: "Paciente HIS A", phone: "900000103", dni: dupDni },
  });
  expect(resA.status()).toBe(201);

  const resB = await page.request.post("/api/panel/pacientes", {
    data: { name: "Paciente HIS B", phone: "900000104" },
  });
  expect(resB.status()).toBe(201);
  const { patient: patientB } = await resB.json();

  const history = createEmptyClinicalHistory({ id: patientB.id, name: patientB.name, phone: patientB.phone });
  history.filiation.dni = dupDni;

  const saveHis = await page.request.post(`/api/panel/clinica/${patientB.id}`, {
    data: { action: "history", history },
  });
  expect(saveHis.status()).toBe(409);
});

test("QA-BE02-CITAS filtro status=PENDING vs status=EXPIRED sobre hold PENDING vencido en BD", async () => {
  const tempRoot = await mkdtemp(path.join(tmpdir(), "dental-qa-be02c-"));
  const dataDir = path.join(tempRoot, "postgres");
  const port = 3326;
  const citasOrigin = `http://127.0.0.1:${port}`;
  const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");

  const db = new PGlite(dataDir, { extensions: { btree_gist } });
  try {
    await db.transaction(async (tx) => {
      await tx.exec(baseSchema);
      await tx.exec(clinicalSchema);
      await tx.exec(paymentSchema);
      await tx.query(
        "INSERT INTO users (id, name, email, role, professional_id, password_hash) VALUES ($1,$2,$3,$4,$5,$6)",
        ["qa-admin", "QA Admin", "qa-admin@local.test", "ADMIN", null, hashPassword("QaLocalPass!2026")],
      );
      await tx.query(
        "INSERT INTO patients (id, name, phone) VALUES ('qa-pac-1', 'Paciente Vigente', '900000201'), ('qa-pac-2', 'Paciente Vencido', '900000202')",
      );
      const start1 = new Date(Date.now() + 3 * 60 * 60 * 1000);
      const end1 = new Date(start1.getTime() + 30 * 60 * 1000);
      const start2 = new Date(Date.now() + 4 * 60 * 60 * 1000);
      const end2 = new Date(start2.getTime() + 30 * 60 * 1000);
      await tx.query(
        `INSERT INTO appointments (id,patient_id,service_id,service_name,professional_id,professional_name,starts_at,ends_at,occupied_until,price_cents,status,hold_expires_at)
         VALUES ($1,'qa-pac-1','evaluacion','Evaluación dental','odonto-a','Edu Gómez Delgado',$2,$3,$3,8000,'PENDING', now() + interval '1 hour'),
                ($4,'qa-pac-2','evaluacion','Evaluación dental','odonto-a','Edu Gómez Delgado',$5,$6,$6,8000,'PENDING', now() - interval '1 minute')`,
        ["cita-vigente", start1, end1, "cita-vencida", start2, end2],
      );
    });
  } finally {
    await db.close();
  }

  const childEnv: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    DENTAL_DATA_DIR: dataDir,
  };
  for (const key of ["PATH", "TEMP", "TMP", "SystemRoot", "LOCALAPPDATA", "USERPROFILE", "HOME", "COMSPEC", "PATHEXT"] as const) {
    if (process.env[key]) childEnv[key] = process.env[key];
  }
  childEnv.DENTAL_DEMO_MODE = "false";

  const child = spawn(process.execPath, [nextBin, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: process.cwd(),
    env: childEnv,
    windowsHide: true,
    stdio: "ignore",
  });

  try {
    let ready = false;
    for (let i = 0; i < 60; i += 1) {
      if (child.exitCode !== null) break;
      const probe = await fetch(citasOrigin + "/api/catalogo").catch(() => null);
      if (probe?.ok) {
        ready = true;
        break;
      }
      await delay(200);
    }
    expect(ready).toBe(true);

    const loginRes = await fetch(citasOrigin + "/api/sesion", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: citasOrigin },
      body: JSON.stringify({ email: "qa-admin@local.test", password: "QaLocalPass!2026" }),
    });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(cookie).toContain("dental_session=");

    const pendingRes = await fetch(citasOrigin + "/api/panel/citas?status=PENDING", { headers: { Cookie: cookie } });
    expect(pendingRes.status).toBe(200);
    const pendingJson = await pendingRes.json();
    expect(pendingJson.appointments.map((a: { id: string }) => a.id)).toEqual(["cita-vigente"]);

    const expiredRes = await fetch(citasOrigin + "/api/panel/citas?status=EXPIRED", { headers: { Cookie: cookie } });
    expect(expiredRes.status).toBe(200);
    const expiredJson = await expiredRes.json();
    expect(expiredJson.appointments.map((a: { id: string }) => a.id)).toEqual(["cita-vencida"]);
    expect(expiredJson.appointments[0].status).toBe("EXPIRED");
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, "exit").catch(() => undefined);
    }
    await rm(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
});

test("QA-BE02-RL límite de intentos en /api/sesion no debe evadirse falsificando x-forwarded-for", async ({ request }) => {
  let saw429 = false;
  for (let i = 0; i < 26; i += 1) {
    const res = await request.post("/api/sesion", {
      headers: { "x-forwarded-for": `198.51.100.${10 + i}` },
      data: { email: "nadie@demo.test", password: "ClaveIncorrecta!1" },
    });
    if (res.status() === 429) {
      saw429 = true;
      break;
    }
  }
  expect(saw429).toBe(true);
});
