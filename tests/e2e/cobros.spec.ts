import { expect, test, type Page } from "@playwright/test";

const DEMO_PASSWORD = "DemoDental!101";

async function signIn(page: Page, email: string) {
  await page.goto("/ingresar");
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Contraseña").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Ingresar al panel" }).click();
  await expect(page).toHaveURL(/\/panel(?:\/|$)/);
}

async function registerAppointmentCharge(page: Page, amount: string, method: string, expectedAccountId: string, reference = "") {
  const form = page.locator("#registro-cobro");
  await form.getByRole("radio", { name: "Cita" }).check();
  await form.getByLabel("Cargo del paciente y saldo pendiente").selectOption({ index: 1 });
  await form.getByLabel("Monto en soles").fill(amount);
  await form.locator("select").nth(1).selectOption(method);
  await form.locator("select").nth(2).selectOption("huamanga");
  const account = form.locator("select").nth(3);
  await expect(account).toHaveValue(expectedAccountId);
  if (reference) await form.getByLabel(/Referencia/).fill(reference);
  await form.getByRole("button", { name: "Revisar cobro" }).click();
  await expect(form.getByRole("group", { name: "Resumen del cobro" })).toBeVisible();
  await form.getByRole("button", { name: "Confirmar registro" }).click();
  await expect(page.getByText("Cobro registrado como pendiente de revisión. Todavía no afecta el saldo ni la caja.")).toBeVisible();
}

async function approveFirstPending(page: Page) {
  await page.getByRole("button", { name: "Aprobar cobro" }).first().click();
  await expect(page.getByRole("alertdialog")).toContainText("¿Aprobar este cobro?");
  await page.getByRole("button", { name: "Confirmar acción" }).click();
  await expect(page.getByText("Cobro confirmado y registrado en la cuenta de destino.")).toBeVisible();
}

test("F2 cobros: registra efectivo y digital, actualiza saldo, rechaza y limita a recepción por permiso y sede", async ({ browser, baseURL }) => {
  expect(baseURL).toMatch(/^http:\/\/127\.0\.0\.1:/);
  const url = (path: string) => new URL(path, baseURL).toString();
  const originHeaders = { Origin: baseURL! };
  const suffix = Date.now().toString(36);
  const cashId = `cash-${suffix}`;
  const yapeId = `yape-${suffix}`;
  const privateLocationId = `private-${suffix}`;
  const privateAccountId = `private-account-${suffix}`;
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await signIn(admin, "admin@demo.test");

  const accountCash = await admin.request.post(url("/api/panel/finanzas/cuentas"), {
    data: { id: cashId, locationId: "huamanga", name: "Caja sintética de pruebas", type: "efectivo" }, headers: originHeaders,
  });
  expect(accountCash.status()).toBe(201);
  const accountYape = await admin.request.post(url("/api/panel/finanzas/cuentas"), {
    data: { id: yapeId, locationId: "huamanga", name: "Yape sintético de pruebas", type: "yape" }, headers: originHeaders,
  });
  expect(accountYape.status()).toBe(201);
  const privateLocation = await admin.request.post(url("/api/panel/finanzas/sedes"), {
    data: { id: privateLocationId, name: "Sede privada de pruebas", sortOrder: 99 }, headers: originHeaders,
  });
  expect(privateLocation.status()).toBe(201);
  const privateAccount = await admin.request.post(url("/api/panel/finanzas/cuentas"), {
    data: { id: privateAccountId, locationId: privateLocationId, name: "Cuenta fuera de alcance", type: "banco" }, headers: originHeaders,
  });
  expect(privateAccount.status()).toBe(201);
  const methods = await admin.request.get(url("/api/panel/cobros/opciones"));
  expect(methods.ok()).toBeTruthy();
  for (const [id, defaultAccountId] of [["efectivo", cashId], ["yape", yapeId]]) {
    const configured = await admin.request.patch(url(`/api/panel/cobros/metodos/${id}`), { data: { defaultAccountId }, headers: originHeaders });
    expect(configured.ok()).toBeTruthy();
  }

  await admin.goto("/panel/pagos");
  await admin.getByLabel("Buscar por nombre, teléfono o DNI").fill("Paciente Ejemplo");
  await admin.getByRole("button", { name: /Paciente Ejemplo/ }).click();
  await registerAppointmentCharge(admin, "10.00", "efectivo", cashId);
  await approveFirstPending(admin);
  await expect(admin.getByText("Pagado y confirmado").locator("..")).toContainText(/10\.00/);

  const reference = `E2E-YAPE-${suffix}`;
  await registerAppointmentCharge(admin, "12.50", "yape", yapeId, reference);
  await expect(admin.getByText(reference)).toBeVisible();
  await approveFirstPending(admin);
  await expect(admin.getByText("Pagado y confirmado").locator("..")).toContainText(/22\.50/);

  await registerAppointmentCharge(admin, "5.00", "efectivo", cashId);
  await admin.getByRole("button", { name: "Rechazar", exact: true }).first().click();
  await admin.getByLabel("Motivo (obligatorio)").fill("Comprobante sintético incorrecto");
  await admin.getByRole("button", { name: "Confirmar acción" }).click();
  await expect(admin.getByText("Cobro rechazado.")).toBeVisible();
  await expect(admin.locator("body")).toContainText(/22\.50/);
  await admin.screenshot({ path: "docs/research/img/pagos-cobros-desktop.png", fullPage: true });
  await admin.setViewportSize({ width: 390, height: 844 });
  await admin.screenshot({ path: "docs/research/img/pagos-cobros-mobile.png", fullPage: true });
  await admin.setViewportSize({ width: 1280, height: 900 });

  await admin.request.put(url("/api/panel/finanzas/permisos/RECEPCION"), {
    data: { permissions: ["finance.read"] }, headers: originHeaders,
  }).then((response) => expect(response.ok()).toBeTruthy());
  await admin.request.put(url("/api/panel/finanzas/permisos/usuarios/demo-frontdesk/sedes"), {
    data: { locationIds: [] }, headers: originHeaders,
  }).then((response) => expect(response.ok()).toBeTruthy());

  const receptionContext = await browser.newContext();
  const reception = await receptionContext.newPage();
  await signIn(reception, "recepcion@demo.test");
  const initialResponse = await reception.goto("/panel/pagos");
  expect(initialResponse).not.toBeNull();
  const initialHtml = await initialResponse!.text();
  expect(initialHtml).not.toContain("Aprobar cobro");
  expect(initialHtml).not.toContain("Cuenta fuera de alcance");
  await expect(reception.getByRole("button", { name: "Registrar cobro" })).toHaveCount(0);
  await expect(reception.getByRole("button", { name: "Aprobar cobro" })).toHaveCount(0);
  const scopedOptions = await reception.request.get(url("/api/panel/cobros/opciones"));
  const optionsText = await scopedOptions.text();
  expect(scopedOptions.ok()).toBeTruthy();
  expect(optionsText).not.toContain(privateAccountId);
  expect(optionsText).not.toContain("Cuenta fuera de alcance");

  await receptionContext.close();
  await adminContext.close();
});
