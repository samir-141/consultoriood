import { expect, test, type Locator, type Page } from "@playwright/test";

let originalReceptionPermissions: string[] | null = null;
let originalReceptionLocations: string[] | null = null;
test.afterAll(async ({ browser }) => {
  if (originalReceptionPermissions === null || originalReceptionLocations === null) return;
  const page = await browser.newPage();
  await signIn(page, "admin");
  const origin = new URL(page.url()).origin;
  await page.request.put("/api/panel/finanzas/permisos/RECEPCION", { headers: { origin }, data: { permissions: originalReceptionPermissions } });
  await page.request.put("/api/panel/finanzas/permisos/usuarios/demo-frontdesk/sedes", { headers: { origin }, data: { locationIds: originalReceptionLocations } });
  await page.close();
});

const money = (cents: number) => new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" }).format(cents / 100);
async function expectVisibleBox(locator: Locator, minWidth = 80, minHeight = 32) {
  const box = await locator.boundingBox();
  expect(box?.width).toBeGreaterThan(minWidth);
  expect(box?.height).toBeGreaterThan(minHeight);
}

async function signIn(page: Page, role: "admin" | "reception" | "dentist") {
  const email = role === "admin" ? "admin@clinicagd.pe" : role === "reception" ? "recepcion@clinicagd.pe" : "odontologia@clinicagd.pe";
  await page.goto("/ingresar");
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel(/Contrase/).fill("DemoDental!101");
  await page.getByRole("button", { name: /ingresar al panel/i }).click();
  await page.waitForURL(/\/panel$/);
}

test("F3 UI: ADMIN registra y anula un egreso, paga recurrente, cierra caja y ve el resumen", async ({ page }) => {
  await signIn(page, "admin");
  await page.goto("/panel/finanzas");
  const tabs = page.getByRole("tab");
  await expect(tabs.filter({ hasText: "Resumen" })).toBeVisible();

  const suffix = `${Date.now()}`;
  const origin = new URL(page.url()).origin;
  const api = page.context().request;
  const locationsResponse = await api.get("/api/panel/finanzas/sedes");
  const locations = (await locationsResponse.json()).locations as Array<{ id: string; active: boolean }>;
  const locationId = locations.find((x) => x.id === "huamanga" && x.active)?.id ?? locations.find((x) => x.active)?.id;
  expect(locationId).toBeTruthy();
  const categoryResponse = await api.get("/api/panel/finanzas/categorias");
  const categories = (await categoryResponse.json()).categories as Array<{ id: string; type: string; active: boolean }>;
  const categoryId = categories.find((x) => x.type === "EGRESO" && x.active)?.id;
  expect(categoryId).toBeTruthy();

  const cashId = `f3e2e-${suffix}`;
  const createdAccount = await api.post("/api/panel/finanzas/cuentas", {
    headers: { origin },
    data: { id: cashId, locationId, name: `Caja sintetica ${suffix}`, type: "efectivo" },
  });
  expect(createdAccount.status(), JSON.stringify(await createdAccount.json())).toBe(201);
  await page.reload();
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

  await page.getByRole("tab", { name: "Caja", exact: true }).click();
  await page.getByRole("button", { name: "Abrir caja" }).click();
  await page.getByLabel("Sede").last().selectOption(locationId!);
  await page.getByLabel("Cuenta de efectivo").selectOption(cashId);
  await page.getByLabel("Monto inicial (S/)").fill("50.00");
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();

  await page.getByRole("tab", { name: "Egresos" }).click();
  await page.getByRole("button", { name: "Registrar egreso" }).click();
  const modal = page.getByRole("alertdialog");
  await expectVisibleBox(modal, 300, 180);
  const backdropBox = await modal.evaluate(element => element.parentElement!.getBoundingClientRect().toJSON());
  expect(backdropBox.width).toBeGreaterThan(300);
  expect(backdropBox.height).toBeGreaterThan(300);
  await page.getByLabel("Sede").last().selectOption(locationId!);
  await page.getByLabel("Cuenta de origen").selectOption(cashId);
  await page.getByLabel(/Categor/).last().selectOption(categoryId!);
  await page.getByLabel("Monto (S/)" ).fill("10.00");
  await page.getByLabel("Fecha").last().fill(day);
  await page.getByLabel("Concepto").fill(`Egreso sintetico ${suffix}`);
  await page.getByRole("button", { name: "Guardar egreso" }).click();
  await expect(page.getByText(`Egreso sintetico ${suffix}`)).toBeVisible();
  const expense = page.locator("article").filter({ hasText: `Egreso sintetico ${suffix}` });
  await expectVisibleBox(expense);
  await expense.getByRole("button", { name: "Anular" }).click();
  await page.getByLabel("Motivo (obligatorio)").fill("Registro sintetico de prueba");
  await page.getByRole("button", { name: "Confirmar" }).click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();

  await page.getByRole("tab", { name: "Recurrentes" }).click();
  await page.getByRole("button", { name: "Nueva plantilla" }).click();
  await page.getByLabel("Concepto").fill(`Servicio recurrente ${suffix}`);
  await page.getByLabel("Sede").last().selectOption(locationId!);
  await page.getByLabel("Cuenta").selectOption(cashId);
  await page.getByLabel(/Categor/).last().selectOption(categoryId!);
  await page.getByLabel("Monto previsto (S/)").fill("15.00");
  await page.getByLabel("Periodicidad").selectOption("MONTHLY");
  await page.getByLabel(/D.a del mes/).fill(String(Number(day.slice(-2))));
  await page.getByLabel("Vigente desde").fill(day);
  await page.getByRole("button", { name: "Crear plantilla" }).click();
  await expect(page.getByText(`Servicio recurrente ${suffix}`)).toBeVisible();
  await page.getByRole("button", { name: "Generar vencidas" }).click();
  const template = page.locator("article").filter({ hasText: `Servicio recurrente ${suffix}` });
  await expect(template.getByRole("button", { name: "Pagar" })).toBeVisible();
  await template.getByRole("button", { name: "Pagar" }).click();
  await page.getByLabel("Monto real (S/)").fill("15.00");
  await page.getByRole("button", { name: "Pagar ocurrencia" }).click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();

  await page.getByRole("tab", { name: "Caja", exact: true }).click();
  const register = page.locator("article").filter({ hasText: `Caja sintetica ${suffix}` });
  await expect(register).toContainText(/35\.00/);
  await register.getByRole("button", { name: "Cerrar caja" }).click();
  await page.getByLabel("Monto contado (S/)").fill("34.00");
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();
  const closeSummary = page.getByRole("status").filter({ hasText: "Cierre registrado" });
  await expect(closeSummary).toContainText(money(-100));
  await register.getByRole("button", { name: "Reabrir con motivo" }).click();
  await page.getByLabel(/Motivo/).fill("Revisión autorizada de cierre");
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();
  const repeatedReopen = await api.post("/api/panel/finanzas/caja", { headers: { origin }, data: { action: "reopen", locationId, accountId: cashId, businessDay: day, reason: "Intento repetido" } });
  expect(repeatedReopen.status()).toBe(409);

  await page.getByRole("tab", { name: "Resumen" }).click();
  await expect(page.getByText(/15\.00/).first()).toBeVisible();
  await expectVisibleBox(page.getByLabel("Indicadores financieros").locator("article").first());
  await expectVisibleBox(page.locator('[role="img"]'), 300, 100);
  const summaryResponse = await api.get(`/api/panel/finanzas/resumen?from=${day}&to=${day}&locationId=${locationId}`);
  expect(summaryResponse.ok()).toBeTruthy();
  const summary = await summaryResponse.json();
  expect(summary.expenses.totalCents).toBeGreaterThanOrEqual(1500);
  const expenseMetric = page.locator('[aria-label="Indicadores financieros"] article').filter({ hasText: "Egresos" });
  await expect(expenseMetric).toContainText(money(summary.expenses.totalCents));
  expect(JSON.stringify(summary)).not.toContain(`Egreso sintetico ${suffix}`);
});

test("F3 UI: RECEPCION no recibe utilidad ni datos sensibles, ODONTOLOGO sin acceso recibe 403", async ({ browser }) => {
  const admin = await browser.newPage();
  await signIn(admin, "admin");
  const origin = new URL(admin.url()).origin;
  const api = admin.context().request;
  const savedPerms = await (await api.get("/api/panel/finanzas/permisos")).json();
  originalReceptionPermissions = savedPerms.permissions.filter((x: { role: string; enabled: boolean }) => x.role === "RECEPCION" && x.enabled).map((x: { permission: string }) => x.permission);
  const savedUsers = await (await api.get("/api/panel/finanzas/permisos/usuarios")).json();
  originalReceptionLocations = savedUsers.users.find((x: { id: string }) => x.id === "demo-frontdesk")?.locationIds ?? [];
  const categoriesResponse = await api.get("/api/panel/finanzas/categorias");
  const categories = (await categoriesResponse.json()).categories as Array<{ id: string; name: string; type: string; sensitive?: boolean }>;
  const salary = categories.find((x) => x.type === "EGRESO" && x.sensitive && x.id === "egreso-sueldos");
  expect(salary).toBeTruthy();
  const locationResponse = await api.get("/api/panel/finanzas/sedes");
  const locations = (await locationResponse.json()).locations as Array<{ id: string; active: boolean }>;
  const locationId = locations.find((x) => x.id === "huamanga" && x.active)?.id;
  const privateAccountId = `f3-salary-${Date.now()}`;
  expect((await api.post("/api/panel/finanzas/cuentas", { headers: { origin }, data: { id: privateAccountId, locationId, name: "Cuenta sintetica de prueba", type: "yape" } })).status()).toBe(201);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const privateCashId = `f3-cash-private-${Date.now()}`;
  expect((await api.post("/api/panel/finanzas/cuentas", { headers: { origin }, data: { id: privateCashId, locationId, name: "Caja privada sintetica", type: "efectivo" } })).status()).toBe(201);
  expect((await api.post("/api/panel/finanzas/caja", { headers: { origin }, data: { action: "open", locationId, accountId: privateCashId, businessDay: day, openingCents: 0 } })).status()).toBe(201);
  const privateCents = 987654;
  const privateExpenseResponse = await api.post("/api/panel/finanzas/egresos", { headers: { origin }, data: { locationId, accountId: privateAccountId, categoryId: salary!.id, amountCents: privateCents, spentOn: day, concept: "Concepto sensible sintetico", idempotencyKey: `f3-private-${Date.now()}`, proofName: "nomina-sintetica.pdf", proofMime: "application/pdf", proofBase64: Buffer.from("%PDF-1.7 synthetico").toString("base64") } });
  expect(privateExpenseResponse.status()).toBe(201);
  const privateExpenseId = (await privateExpenseResponse.json()).expense.id;
  const templateResponse = await api.post("/api/panel/finanzas/recurrentes", { headers: { origin, "Idempotency-Key": `salary-template-${Date.now()}` }, data: { locationId, accountId: privateAccountId, categoryId: salary!.id, amountCents: privateCents, concept: "Plantilla salarial sintetica", periodicity: "MONTHLY", day: Number(day.slice(-2)), validFrom: day } });
  expect(templateResponse.status()).toBe(201);
  const privateTemplateId = (await templateResponse.json()).template.id;
  expect((await api.post("/api/panel/finanzas/recurrentes", { headers: { origin, "x-recurring-action": "generate-due" }, data: { through: day } })).status()).toBe(200);
  const adminTemplates = (await (await api.get("/api/panel/finanzas/recurrentes")).json()).templates as Array<{ id: string; occurrences: Array<{ id: string }> }>;
  const privateOccurrenceId = adminTemplates.find(x => x.id === privateTemplateId)?.occurrences[0]?.id;
  expect(privateOccurrenceId).toBeTruthy();
  expect((await api.put("/api/panel/finanzas/permisos/usuarios/demo-frontdesk/sedes", { headers: { origin }, data: { locationIds: [locationId] } })).ok()).toBeTruthy();
  for (const [role, permissions] of [["RECEPCION", ["finance.read", "finance.dashboard", "cash.close", "expense.manage"]], ["ODONTOLOGO", ["commission.read"]]] as const) {
    const response = await admin.request.put(`/api/panel/finanzas/permisos/${role}`, { headers: { origin }, data: { permissions } });
    expect(response.ok()).toBeTruthy();
  }
  await admin.close();
  const reception = await browser.newPage();
  await signIn(reception, "reception");
  const receptionApi = reception.context().request;
  const summary = await receptionApi.get("/api/panel/finanzas/resumen");
  if (summary.ok()) {
    const json = await summary.json();
    expect(json.profitCents).toBeNull();
    expect(json.profitVisible).toBe(false);
    expect(JSON.stringify(json)).not.toMatch(/sueldo|salario|payroll|987654|9876\.54|Concepto sensible sintetico/i);
  } else expect(summary.status()).toBe(403);
  const redRoutes = ["/api/panel/finanzas/cuentas", "/api/panel/finanzas/egresos", "/api/panel/finanzas/caja", "/api/panel/finanzas/recurrentes", "/api/panel/finanzas/categorias", "/api/panel/finanzas/resumen?from=" + day + "&to=" + day];
  for (const route of redRoutes) {
    const response = await receptionApi.get(route);
    expect(response.status(), route).toBe(200);
    expect(JSON.stringify(await response.json()), route).not.toMatch(/egreso-sueldos|Concepto sensible sintetico|987654|9876\.54/i);
  }
  const restrictedCash = await receptionApi.get("/api/panel/finanzas/caja?date=" + day);
  expect(JSON.stringify(await restrictedCash.json())).not.toMatch(/movementCents\":\d/);
  const expenseHidden = await receptionApi.get(`/api/panel/finanzas/egresos/${privateExpenseId}`); expect(expenseHidden.status()).toBe(404);
  const proofHidden = await receptionApi.get(`/api/panel/finanzas/egresos/${privateExpenseId}/comprobante`); expect(proofHidden.status()).toBe(404);
  const categoryHidden = await receptionApi.get(`/api/panel/finanzas/categorias/${salary!.id}`); expect(categoryHidden.status()).toBe(404);
  const templateHidden = await receptionApi.patch(`/api/panel/finanzas/recurrentes/${privateTemplateId}`, { headers: { origin }, data: { active: false } }); expect(templateHidden.status()).toBe(404);
  const occurrenceHidden = await receptionApi.post(`/api/panel/finanzas/recurrentes/ocurrencias/${privateOccurrenceId}`, { headers: { origin }, data: { action: "omit", reason: "Solicitud sintetica" } }); expect(occurrenceHidden.status()).toBe(404);
  const generatedForReception = await receptionApi.post("/api/panel/finanzas/recurrentes", { headers: { origin, "x-recurring-action": "generate-due" }, data: { through: day } }); expect(generatedForReception.status()).toBe(200);
  expect(JSON.stringify(await generatedForReception.json())).not.toMatch(/sueldo|salario|privateTemplateId|987654/i);
  const closeHidden = await receptionApi.post("/api/panel/finanzas/caja", { headers: { origin }, data: { action: "close", locationId, accountId: privateCashId, businessDay: day, countedCents: 0 } }); expect(closeHidden.status()).toBe(403);
  await reception.goto("/panel/finanzas");
  await expect(reception.getByText(/Informaci/)).toBeVisible();
  const html = await reception.locator("body").innerText();
  expect(html).not.toMatch(/sueldo|salario|987654|9876\.54|Concepto sensible|utilidad\s*[:\n]\s*S\//i);
  if (summary.ok()) expect(html).toContain("Informaci");
  await reception.close();

  const dentist = await browser.newPage();
  await signIn(dentist, "dentist");
  const denied = await dentist.request.get("/api/panel/finanzas/egresos");
  expect(denied.status()).toBe(403);
  await dentist.close();
});
