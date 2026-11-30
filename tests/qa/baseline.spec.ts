import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { GET as lookup } from "../../app/api/reniec/route";
import { createEmptyClinicalHistory } from "../../lib/clinical-history";

const origin = "http://127.0.0.1:3321";
const patient = { name: "Ficha Sintética", phone: "900000090", whatsappOptIn: false };
const slotButton = (page: Page) => page.getByRole("button", { name: /\d{2}:\d{2} Disponible/ }).first();

async function signIn(page: Page, role: string) {
  await page.goto("/ingresar");
  await page.locator("summary").click();
  await page.getByRole("button", { name: role, exact: true }).click();
  await page.getByRole("button", { name: /ingresar al panel/i }).click();
  await expect(page).toHaveURL(origin + "/panel", { timeout: 15_000 });
}

async function openForm(page: Page) {
  await page.goto("/reservar");
  // Always use a future weekday, including when the current month has no seats left.
  const day = new Date(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date()) + "T12:00:00Z");
  day.setUTCDate(day.getUTCDate() + 4);
  if (day.getUTCDay() === 0) day.setUTCDate(day.getUTCDate() + 1);
  const date = day.toISOString().slice(0, 10);
  await page.locator("#calendar-date-input").fill(date);
  await expect(page.getByRole("heading", { name: /Horarios para el/ })).toBeVisible();
  const button = slotButton(page);
  const time = (await button.innerText()).match(/\d{2}:\d{2}/)![0];
  await button.click();
  const promisedHold = await page.getByText(/bloqueado para ti/i).isVisible();
  await page.getByRole("button", { name: /completar mis datos/i }).click();
  await expect(page.getByRole("heading", { name: /paso 2/i })).toBeVisible();
  return { date, time, promisedHold };
}

async function fillPatient(page: Page) {
  await page.locator("#patient-name").fill(patient.name);
  await page.locator("#patient-phone").fill(patient.phone);
  await page.getByRole("checkbox").uncheck();
}

function latch() {
  let signal!: () => void;
  const promise = new Promise<void>(done => { signal = done; });
  return { signal, promise };
}

async function clinicalFixture(page: Page) {
  const patients = ["Alfa", "Beta"].map(name => ({ id: name.toLowerCase(), name: "Ficha " + name }));
  const started = latch();
  const release = latch();
  await page.route("**/api/panel/pacientes?*", route => route.fulfill({ json: { patients } }));
  await page.route("**/api/panel/clinica/*", async route => {
    if (route.request().method() === "POST") {
      started.signal();
      await release.promise;
      return route.fulfill({ json: { ok: true } });
    }
    const selected = patients.find(item => route.request().url().endsWith("/" + item.id))!;
    const history = createEmptyClinicalHistory();
    history.filiation.fullName = selected.name;
    return route.fulfill({ json: {
      patient: selected, history, historyMeta: null, notes: [], appointments: [], plans: [],
      attachments: [], audit: [], odontogram: [],
    } });
  });
  await page.goto("/panel/clinica?paciente=alfa");
  await expect(page.getByRole("heading", { name: "Ficha Alfa" })).toBeVisible();
  return { started, release };
}

for (const configured of [false, true]) {
  test(`SEC-01-${configured ? "config" : "off"} transporte aislado`, async () => {
    const previousFetch = globalThis.fetch;
    const destinations = new Set<string>();
    let calls = 0;
    if (configured) process.env.RENIEC_API_URL = origin + "/qa-provider";
    globalThis.fetch = async input => {
      calls++;
      destinations.add(new URL(input instanceof Request ? input.url : String(input)).origin);
      return new Response(null, { status: 503 });
    };
    try {
      const response = await lookup(new Request(origin + "/api/reniec?dni=" + "0".repeat(8)));
      expect(response.status).toBeLessThan(500);
      expect(calls).toBe(configured ? 1 : 0);
      expect(destinations.size).toBe(configured ? 1 : 0);
    } finally {
      globalThis.fetch = previousFetch;
      delete process.env.RENIEC_API_URL;
    }
  });
}

test("FE-01 mantiene la ficha seleccionada al concluir el guardado previo", async ({ page }) => {
  await signIn(page, "Administración");
  const { started, release } = await clinicalFixture(page);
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

for (const area of ["reserva", "directorio", "historia"]) {
  test(`FE-02-${area} conserva la edición posterior a la consulta`, async ({ page }) => {
    let dni, name;
    if (area === "reserva") {
      await openForm(page);
      dni = page.locator("#patient-dni");
      name = page.locator("#patient-name");
    } else {
      await signIn(page, "Administración");
      if (area === "historia") {
        await clinicalFixture(page);
        dni = page.getByPlaceholder("8 dígitos").first();
        name = page.getByLabel(/Nombres y apellidos/i).first();
        await name.fill("");
      } else {
        await page.goto("/panel/pacientes");
        await page.getByRole("button", { name: /Nuevo paciente/i }).click();
        dni = page.getByPlaceholder("8 dígitos").first();
        name = page.getByLabel("Nombre completo");
      }
    }
    const started = latch();
    const release = latch();
    await page.route("**/api/reniec?*", async route => {
      started.signal();
      await release.promise;
      await route.fulfill({ json: { ok: true, fullName: "Respuesta anterior" } });
    });
    await dni.fill("0".repeat(8));
    await started.promise;
    await dni.fill("123");
    await name.fill("Edición vigente");
    release.signal();
    await expect(page.getByRole("button", { name: /Buscando/i })).toHaveCount(0);
    await expect(dni).toHaveValue("123");
    await expect(name).toHaveValue("Edición vigente");
  });
}

test("FE-03 una copia denegada conserva una alternativa sin declarar éxito", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async () => { throw new DOMException("QA", "NotAllowedError"); },
    } });
  });
  await openForm(page);
  await fillPatient(page);
  await page.getByRole("button", { name: /confirmar reserva/i }).click();
  await expect(page.getByRole("heading", { name: /ha sido confirmada/i })).toBeVisible();
  await page.getByRole("button", { name: /copiar enlace/i }).click();
  await expect(page.getByRole("link", { name: /gestionar o reprogramar/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /enlace copiado/i })).toHaveCount(0);
});

test("QA-C01 conflicto real de dos reservas informa al paciente", async ({ page, request }) => {
  const { date, time, promisedHold } = await openForm(page);
  const other = await request.post("/api/reservas", { data: { ...patient, date, time, serviceId: "evaluacion" } });
  // A real hold may legitimately prevent the second patient from booking.
  if (promisedHold && other.status() === 409) return;
  expect(other.status()).toBe(201);
  await fillPatient(page);
  const result = page.waitForResponse(r => r.url() === origin + "/api/reservas" && r.request().method() === "POST");
  await page.getByRole("button", { name: /confirmar reserva/i }).click();
  expect((await result).status()).toBe(409);
  await expect(page.getByRole("heading", { name: /paso 1/i })).toBeVisible();
  await expect.soft(page.getByText(/horario.*ocupado|ocupó|no está disponible|elige otro horario/i).first()).toBeVisible();
  expect(promisedHold).toBe(false);
});

test("QA-N01 formulario, desconexión, reintento y cancelación", async ({ page, context }) => {
  await openForm(page);
  const confirm = page.getByRole("button", { name: /confirmar reserva/i });
  await confirm.click();
  await expect(page.locator("#patient-name")).toHaveAttribute("aria-invalid", "true");
  await fillPatient(page);
  await context.setOffline(true);
  await confirm.click();
  await expect(page.getByText(/Se perdió la conexión/i)).toBeVisible();
  await expect(page.locator("#patient-name")).toHaveValue(patient.name);
  await context.setOffline(false);
  await confirm.click();
  await expect(page.getByRole("heading", { name: /ha sido confirmada/i })).toBeVisible();
  await page.getByRole("link", { name: /gestionar o reprogramar/i }).click();
  await page.getByText("Cancelar cita", { exact: true }).click();
  await page.getByRole("button", { name: "Confirmar cancelación" }).click();
  await expect(page.getByRole("status").filter({ hasText: /quedó cancelada/ })).toBeVisible();
});

test("QA-N02 error de disponibilidad y recuperación", async ({ page }) => {
  await page.goto("/");
  await page.route("**/api/disponibilidad/proxima?*", route => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await page.getByRole("button", { name: /Consultar próximo turno/i }).click();
  await expect(page.getByText(/No pudimos consultar los horarios/i)).toBeVisible();
  await page.getByRole("button", { name: /Actualizar disponibilidad/i }).click();
  await expect(page.getByText(/Próximo turno:/i)).toBeVisible();
});

test("QA-N03 navegación pública y consola", async ({ page }) => {
  let exceptions = 0, serverErrors = 0, consoleErrors = 0;
  page.on("pageerror", () => exceptions++);
  page.on("console", event => { if (event.type() === "error") consoleErrors++; });
  page.on("response", response => { if (response.status() >= 500) serverErrors++; });
  for (const path of ["/", "/servicios/evaluacion", "/servicios/limpieza", "/servicios/control", "/privacidad", "/mi-cita", "/ingresar", "/reservar"]) {
    expect((await page.goto(path))?.status()).toBe(200);
    await expect(page.locator("h1").first()).toBeVisible();
  }
  expect({ exceptions, serverErrors, consoleErrors }).toEqual({ exceptions: 0, serverErrors: 0, consoleErrors: 0 });
  expect((await page.goto("/qa-ruta-inexistente"))?.status()).toBe(404);
});

for (const role of ["Recepción", "Odontología", "Administración"]) {
  test(`QA-R-${role} sesión, navegación y permisos`, async ({ page }) => {
    await page.goto("/panel/agenda");
    await expect(page).toHaveURL(origin + "/ingresar");
    await signIn(page, role);
    const nav = page.getByRole("navigation", { name: "Panel del equipo" });
    for (const path of ["agenda", "pacientes", "citas", "pagos", "mensajes", "clinica"]) {
      const allowed = path === "clinica" ? role !== "Recepción" : ["agenda", "pacientes"].includes(path) || role !== "Odontología";
      await expect(nav.locator(`a[href="/panel/${path}"]`)).toHaveCount(allowed ? 1 : 0);
      await page.goto("/panel/" + path);
      await expect(page.getByRole("heading", { name: "Acceso restringido" })).toHaveCount(allowed ? 0 : 1);
      const suffix = path === "clinica" ? "/paciente-demo-1" : "";
      const response = await page.request.get("/api/panel/" + path + suffix);
      expect(response.status()).toBe(allowed ? 200 : 403);
    }
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page).toHaveURL(origin + "/ingresar");
    expect((await page.request.get("/api/panel/pacientes")).status()).toBe(401);
  });
}

test("QA-I01 reservas simultáneas e idempotencia", async ({ request }) => {
  const { slot } = await (await request.get("/api/disponibilidad/proxima?serviceId=evaluacion")).json();
  const payload = { ...patient, date: slot.date, time: slot.time, professionalId: slot.professionalId, serviceId: "evaluacion" };
  const keys = [randomUUID(), randomUUID()];
  const create = (key: string) => request.post("/api/reservas", { data: payload, headers: { "Idempotency-Key": key } });
  const pair = await Promise.all(keys.map(create));
  expect(pair.map(r => r.status()).sort()).toEqual([201, 409]);
  const winner = pair.findIndex(r => r.status() === 201);
  const repeat = await create(keys[winner]);
  expect(repeat.status()).toBe(201);
  const original = await pair[winner].json();
  expect((await repeat.json()).token === original.token).toBe(true);
  expect((await request.post("/api/reservas/" + original.token, { data: { action: "cancel" } })).status()).toBe(200);
});
