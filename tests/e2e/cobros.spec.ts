import { expect, test, type Page } from "@playwright/test";

const DEMO_PASSWORD = "DemoDental!101";

async function signIn(page: Page, email: string) {
  await page.goto("/ingresar");
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Contraseña").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Ingresar al panel" }).click();
  await expect(page).toHaveURL(/\/panel(?:\/|$)/);
}

async function registerAppointmentCharge(page: Page, amount: string, method: string, expectedAccountId: string, reference = "", retryFailedRefresh = false) {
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
  const keys: string[] = [];
  let failFirstRefresh = retryFailedRefresh;
  if (retryFailedRefresh) {
    await page.route("**/api/panel/pagos?patientId=**", async (route) => {
      if (failFirstRefresh) {
        failFirstRefresh = false;
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Fallo temporal de actualización." }) });
      } else await route.continue();
    });
    await page.route("**/api/panel/cobros", async (route) => {
      if (route.request().method() === "POST") keys.push(route.request().postDataJSON().idempotencyKey);
      await route.continue();
    });
  }
  const confirm = form.getByRole("button", { name: "Confirmar registro" });
  if (retryFailedRefresh) await confirm.evaluate((button) => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
  else await confirm.click();
  if (retryFailedRefresh) {
    await expect(page.locator("p[role='alert']")).toContainText("Fallo temporal de actualización.");
    expect(keys).toHaveLength(1);
    await confirm.click();
  }
  await expect(page.getByText("Cobro registrado como pendiente de revisión. Todavía no afecta el saldo ni la caja.")).toBeVisible();
  if (retryFailedRefresh) {
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(1);
    await page.unrouteAll({ behavior: "wait" });
  }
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
  await signIn(admin, "admin@clinicagd.pe");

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
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const openedCash = await admin.request.post(url("/api/panel/finanzas/caja"), {
    data: { action: "open", locationId: "huamanga", accountId: cashId, businessDay: day, openingCents: 0 }, headers: originHeaders,
  });
  expect(openedCash.status(), await openedCash.text()).toBe(201);

  await admin.goto("/panel/pagos");
  await admin.getByLabel("Buscar por nombre, teléfono o DNI").fill("Paciente Ejemplo");
  await admin.getByRole("button", { name: /Paciente Ejemplo/ }).click();
  await registerAppointmentCharge(admin, "10.00", "efectivo", cashId, "", true);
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
  const receptionContext = await browser.newContext();
  const reception = await receptionContext.newPage();
  await signIn(reception, "recepcion@clinicagd.pe");
  const initialResponse = await reception.goto("/panel/pagos");
  expect(initialResponse).not.toBeNull();
  const initialHtml = await initialResponse!.text();
  const adminPayments = await admin.request.get(url("/api/panel/cobros"));
  const adminPaymentBody = await adminPayments.json();
  expect(adminPaymentBody.payments.some((payment: { patientName: string }) => payment.patientName === "Paciente Ejemplo")).toBeTruthy();
  expect(initialHtml).not.toContain("Paciente Ejemplo");
  await expect(reception.getByRole("button", { name: "Registrar cobro" })).toBeVisible();
  const scopedOptions = await reception.request.get(url("/api/panel/cobros/opciones"));
  const optionsText = await scopedOptions.text();
  expect(scopedOptions.ok()).toBeTruthy();
  expect(optionsText).not.toContain(privateAccountId);
  expect(optionsText).not.toContain("Cuenta fuera de alcance");
  const deniedReview = await reception.request.post(url("/api/panel/cobros"), { data: { action: "approve", id: "unknown", reason: "Prueba" }, headers: { ...originHeaders, "X-Payment-Action": "approve" } });
  expect(deniedReview.status()).toBe(403);
  await admin.request.put(url("/api/panel/finanzas/permisos/usuarios/demo-frontdesk/sedes"), { data: { locationIds: ["huamanga"] }, headers: originHeaders }).then((response) => expect(response.ok()).toBeTruthy());
  const receptionistPayment = await reception.request.post(url("/api/panel/cobros"), { data: { action: "register", idempotencyKey: `maker-${suffix}`, patientId: "paciente-demo-1", conceptType: "OTHER", conceptLabel: "Cobro de prueba sintético", locationId: "huamanga", accountId: cashId, methodId: "efectivo", amountCents: 100 }, headers: { ...originHeaders, "X-Payment-Action": "register" } });
  expect(receptionistPayment.status()).toBe(201);
  const receptionistPaymentId = (await receptionistPayment.json()).payment.id;
  await admin.request.put(url("/api/panel/finanzas/permisos/RECEPCION"), { data: { permissions: ["finance.read", "payments.collect", "payments.review"] }, headers: originHeaders }).then((response) => expect(response.ok()).toBeTruthy());
  const selfApproval = await reception.request.post(url("/api/panel/cobros"), { data: { action: "approve", id: receptionistPaymentId, reason: "Autorrevisión de prueba" }, headers: { ...originHeaders, "X-Payment-Action": "approve" } });
  expect(selfApproval.status()).toBe(403);
  const adminApproval = await admin.request.post(url("/api/panel/cobros"), { data: { action: "approve", id: receptionistPaymentId, reason: "Revisión independiente" }, headers: { ...originHeaders, "X-Payment-Action": "approve" } });
  expect(adminApproval.status()).toBe(200);
  await admin.request.put(url("/api/panel/finanzas/permisos/RECEPCION"), { data: { permissions: ["finance.read", "payments.collect"] }, headers: originHeaders }).then((response) => expect(response.ok()).toBeTruthy());
  await admin.request.put(url("/api/panel/finanzas/permisos/usuarios/demo-frontdesk/sedes"), { data: { locationIds: [privateLocationId] }, headers: originHeaders }).then((response) => expect(response.ok()).toBeTruthy());
  const scopedCollections = await reception.request.get(url("/api/panel/cobros"));
  expect((await scopedCollections.text())).not.toContain("Paciente Ejemplo");
  const onlyForeignAccounts = await reception.request.get(url("/api/panel/cobros/opciones"));
  const foreignOptionsText = await onlyForeignAccounts.text();
  expect(foreignOptionsText).toContain(privateAccountId);
  expect(foreignOptionsText).not.toContain(cashId);
  await admin.request.put(url("/api/panel/finanzas/permisos/usuarios/demo-frontdesk/sedes"), { data: { locationIds: ["huamanga"] }, headers: originHeaders }).then((response) => expect(response.ok()).toBeTruthy());

  const dentistContext = await browser.newContext();
  const dentist = await dentistContext.newPage();
  await signIn(dentist, "odontologia@clinicagd.pe");
  for (const path of ["/api/panel/pagos", "/api/panel/cobros", "/api/panel/cobros/opciones", "/api/panel/pagos/unknown/comprobante"]) {
    expect((await dentist.request.get(url(path))).status()).toBe(403);
  }

  await dentistContext.close();
  await receptionContext.close();
  await adminContext.close();
});
