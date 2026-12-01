import { expect, test, type Page } from "@playwright/test";

async function signInWithDemo(page: Page, roleButton: "Administración" | "Recepción" | "Odontología") {
  await page.goto("/ingresar");
  await expect(page.getByRole("heading", { name: "Acceso del equipo" })).toBeVisible();
  await page.locator("summary", { hasText: "Accesos de demostración" }).click();
  await page.getByRole("button", { name: roleButton, exact: true }).click();
  await page.getByRole("button", { name: /ingresar al panel/i }).click();
  await page.waitForURL(/\/panel$/);
}

test.describe("Finanzas F1b: sedes, cuentas, categorías, permisos y autorización", () => {
  test("el servidor protege Finanzas y solo entrega la matriz del rol autorizado", async ({ page }) => {
    await signInWithDemo(page, "Administración");
    const api = page.context().request;
    const origin = new URL(page.url()).origin;
    async function setRole(role: "RECEPCION" | "ODONTOLOGO", permissions: string[]) {
      const response = await api.put(`/api/panel/finanzas/permisos/${role}`, {
        headers: { origin },
        data: { permissions },
      });
      expect(response.status()).toBe(200);
    }

    await setRole("ODONTOLOGO", ["commission.read"]);
    await page.context().clearCookies();
    await signInWithDemo(page, "Odontología");
    const deniedPage = await api.get("/panel/finanzas", { maxRedirects: 0 });
    const deniedStatus = deniedPage.status();
    const deniedPath = new URL(deniedPage.url()).pathname;
    const deniedHtml = await deniedPage.text();
    const serverRedirectedWhileStreaming = /NEXT_REDIRECT|http-equiv=["']refresh/i.test(deniedHtml);
    expect(
      deniedStatus >= 300 && deniedStatus < 400 || deniedStatus === 403 || deniedPath === "/panel" || deniedPath === "/ingresar" || serverRedirectedWhileStreaming,
      `Unexpected server response: ${deniedStatus} ${deniedPath} ${deniedHtml.slice(0, 180)}`,
    ).toBeTruthy();
    expect(deniedHtml).not.toContain("huamanga");
    expect(deniedHtml).not.toContain("payroll.read");
    expect(deniedHtml).not.toContain("Permisos por rol");
    expect((await api.get("/api/panel/finanzas/permisos")).status()).toBe(403);
    expect((await api.get("/api/panel/finanzas/permisos/usuarios")).status()).toBe(403);

    await page.context().clearCookies();
    await signInWithDemo(page, "Administración");
    await setRole("RECEPCION", ["finance.read", "locations.manage"]);
    await page.context().clearCookies();
    await signInWithDemo(page, "Recepción");

    const permissionsResponse = await api.get("/api/panel/finanzas/permisos");
    expect(permissionsResponse.status()).toBe(200);
    const permissionsBody = await permissionsResponse.json();
    expect(permissionsBody.permissions.every((row: { role: string }) => row.role === "RECEPCION")).toBeTruthy();
    expect((await api.get("/api/panel/finanzas/permisos/usuarios")).status()).toBe(403);

    const allowedPage = await api.get("/panel/finanzas");
    expect(allowedPage.status()).toBe(200);
    const allowedHtml = await allowedPage.text();
    expect(allowedHtml).toContain("RECEPCION");
    expect(allowedHtml).not.toContain("ODONTOLOGO");

    await page.context().clearCookies();
    await signInWithDemo(page, "Administración");
    await setRole("RECEPCION", ["finance.read"]);
    await setRole("ODONTOLOGO", ["finance.read", "commission.read"]);
  });

  test("las pestañas se recorren con flechas, Inicio y Fin", async ({ page }) => {
    await signInWithDemo(page, "Administración");
    await page.goto("/panel/finanzas");
    const sitesTab = page.getByRole("tab", { name: "Sedes", exact: true });
    await sitesTab.focus();
    await sitesTab.press("ArrowRight");
    const accountsTab = page.getByRole("tab", { name: "Cuentas y cajas", exact: true });
    await expect(accountsTab).toBeFocused();
    await expect(accountsTab).toHaveAttribute("aria-selected", "true");
    await accountsTab.press("End");
    const usersTab = page.getByRole("tab", { name: "Usuarios y sedes", exact: true });
    await expect(usersTab).toBeFocused();
    await expect(usersTab).toHaveAttribute("aria-selected", "true");
    await usersTab.press("Home");
    const summaryTab = page.getByRole("tab", { name: "Resumen", exact: true });
    await expect(summaryTab).toBeFocused();
    await expect(summaryTab).toHaveAttribute("aria-selected", "true");
  });

  test("apiJson redirige una sesión vencida y explica una respuesta vacía", async ({ page }) => {
    await signInWithDemo(page, "Administración");
    await page.route("**/api/panel/finanzas/permisos/usuarios", (route) =>
      route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "Sin sesión" }) }),
    );
    await page.goto("/panel/finanzas");
    await expect(page).toHaveURL(/\/(?:panel|ingresar)$/);
    await expect(page.getByRole("heading", { name: "Finanzas", exact: true })).toHaveCount(0);

    await page.unrouteAll();
    await page.route("**/api/panel/finanzas/permisos/usuarios", (route) =>
      route.fulfill({ status: 200, body: "" }),
    );
    await page.goto("/panel/finanzas");
    await expect(page.locator("p[role='alert']")).toContainText("El servidor devolvió una respuesta vacía o no válida.");
    await page.unrouteAll();
  });

  test("guardar permisos de un rol conserva el borrador del otro", async ({ page }) => {
    await signInWithDemo(page, "Administración");
    await page.goto("/panel/finanzas");
    await page.getByRole("tab", { name: "Permisos por rol", exact: true }).click();

    const receptionManage = page.getByLabel("Recepción: Gestionar categorías");
    const dentistAccounts = page.getByLabel("Odontología: Gestionar cuentas y cajas");
    await receptionManage.check();
    await dentistAccounts.check();
    await page.getByRole("button", { name: "Guardar Recepción" }).click();
    await expect(page.getByRole("status")).toContainText("Permisos de Recepción guardados.");
    await expect(dentistAccounts).toBeChecked();
    await expect(page.getByRole("button", { name: "Guardar Odontología" })).toBeEnabled();

    await receptionManage.uncheck();
    await page.getByRole("button", { name: "Guardar Recepción" }).click();
    await expect(page.getByRole("status")).toContainText("Permisos de Recepción guardados.");
  });

  test("guardar sedes de un usuario conserva el borrador de otro", async ({ page }) => {
    await signInWithDemo(page, "Administración");
    await page.goto("/panel/finanzas");
    const api = page.context().request;
    const origin = new URL(page.url()).origin;
    for (const userId of ["demo-frontdesk", "demo-dentist"]) {
      const response = await api.put(`/api/panel/finanzas/permisos/usuarios/${userId}/sedes`, {
        headers: { origin },
        data: { locationIds: [] },
      });
      expect(response.status()).toBe(200);
    }
    await page.reload();
    const locationsResponse = await api.get("/api/panel/finanzas/sedes");
    const locationsBody = await locationsResponse.json();
    const locationName = locationsBody.locations.find((location: { active: boolean }) => location.active).name as string;
    await page.getByRole("tab", { name: "Usuarios y sedes", exact: true }).click();

    const receptionUser = page.locator("article").filter({ has: page.getByRole("heading", { name: "Asistente de Recepción" }) });
    const dentistUser = page.locator("article").filter({ has: page.getByRole("heading", { name: "Edu Gómez Delgado" }) });
    await receptionUser.getByLabel(locationName).check();
    await dentistUser.getByLabel(locationName).check();
    await receptionUser.getByRole("button", { name: "Guardar sedes" }).click();
    await expect(page.getByRole("status")).toContainText("Sedes asignadas a Asistente de Recepción actualizadas.");
    await expect(dentistUser.getByLabel(locationName)).toBeChecked();
    await expect(dentistUser.getByRole("button", { name: "Guardar sedes" })).toBeEnabled();

    await receptionUser.getByLabel(locationName).uncheck();
    await receptionUser.getByRole("button", { name: "Guardar sedes" }).click();
    await expect(page.getByRole("status")).toContainText("Sedes asignadas a Asistente de Recepción actualizadas.");
  });

  test("no muestra éxito de creación si falla la recarga del panel", async ({ page }) => {
    await signInWithDemo(page, "Administración");
    await page.goto("/panel/finanzas");
    const suffix = Date.now().toString().slice(-6);
    const sedeName = `Sede recarga E2E ${suffix}`;
    const refreshError = "No se pudo actualizar la lista de sedes.";
    await page.route("**/api/panel/finanzas/sedes", async (route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: refreshError }) });
      } else {
        await route.continue();
      }
    });
    await page.getByRole("tab", { name: "Sedes", exact: true }).click();
    await page.getByRole("button", { name: "+ Nueva sede" }).click();
    await page.getByLabel("Nombre de la sede").fill(sedeName);
    await page.getByRole("button", { name: "Crear sede" }).click();
    await expect(page.getByRole("alert").first()).toContainText(refreshError);
    await expect(page.getByRole("status")).toHaveCount(0);
    await page.unrouteAll();
  });

  test("ADMIN crea una sede, le agrega una cuenta y la desactiva; verifica permisos y categorías", async ({ page }) => {
    test.setTimeout(60000);
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error" && !msg.text().includes("status of 409 (Conflict)")) {
        consoleErrors.push(msg.text());
      }
    });

    const suffix = Date.now().toString().slice(-6);
    const sedeName = `Sede E2E ${suffix}`;
    const accountName = `Yape E2E ${suffix}`;

    await signInWithDemo(page, "Administración");

    const finanzasLink = page.getByRole("link", { name: "Finanzas", exact: true });
    await expect(finanzasLink).toBeVisible();
    await finanzasLink.click();
    await expect(page).toHaveURL(/\/panel\/finanzas$/);
    await expect(page.getByRole("heading", { name: "Finanzas", exact: true })).toBeVisible();

    // 1. Crear una sede
    await page.getByRole("tab", { name: "Sedes", exact: true }).click();
    await page.getByRole("button", { name: "+ Nueva sede" }).click();
    await page.getByLabel("Nombre de la sede").fill(sedeName);
    await page.getByLabel("Dirección").fill("Av. Prueba 450");
    await page.getByRole("button", { name: "Crear sede" }).click();
    await expect(page.getByRole("status")).toContainText(`Sede "${sedeName}" creada.`);

    const createdSiteRow = page.locator("tr").filter({ hasText: sedeName });
    await createdSiteRow.getByRole("button", { name: "Editar" }).click();
    await expect(page.getByLabel("Sede activa")).toHaveCount(0);
    await page.getByRole("button", { name: "Cerrar", exact: true }).click();

    // La vista de detalle de la sede creada se muestra con botón para agregar cuenta
    await expect(page.getByRole("heading", { name: `Detalle de sede: ${sedeName}` })).toBeVisible();
    await page.getByRole("button", { name: "Hacer sede predeterminada" }).click();
    const defaultDialog = page.getByRole("alertdialog");
    await expect(defaultDialog).toContainText(`¿Hacer "${sedeName}" la sede predeterminada?`);
    await defaultDialog.getByRole("button", { name: "Confirmar traspaso" }).click();
    await expect(page.getByRole("status")).toContainText(`La sede "${sedeName}" ahora es la sede predeterminada.`);
    await expect(page.getByText("Sede predeterminada actual", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "+ Agregar cuenta" }).click();

    // 2. Agregar una cuenta en esa sede (verificando que no acepte números completos)
    await expect(page.getByRole("heading", { name: "Nueva cuenta o caja" })).toBeVisible();
    await page.getByLabel("Tipo de cuenta o caja").selectOption("yape");
    await page.getByLabel("Nombre visible").fill(accountName);
    await page.getByLabel("Titular (opcional)").fill("Clínica Dental Demo");
    await page.getByLabel("Detalle visible (enmascarado)").fill("4557 8801 2345 6789");
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(page.locator("p[role='alert']")).toContainText(/máximo 6 dígitos/i);

    await page.getByLabel("Detalle visible (enmascarado)").fill("****4321");
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(page.getByRole("status")).toContainText(`Cuenta "${accountName}" agregada.`);

    const accountRow = page.locator("tr").filter({ hasText: accountName });
    await expect(accountRow).toContainText(sedeName);
    await expect(accountRow).toContainText("****4321");
    await accountRow.getByRole("button", { name: "Editar" }).click();
    await expect(page.getByLabel("Cuenta activa")).toHaveCount(0);
    await page.getByRole("button", { name: "Cerrar", exact: true }).click();

    // 3. Volver a Sedes, verificar conteo de cuenta y desactivar con confirmación
    await page.getByRole("tab", { name: "Sedes", exact: true }).click();
    const sedeRow = page.locator("tr").filter({ hasText: sedeName });
    await expect(sedeRow).toContainText("1 (1 activas)");
    await sedeRow.getByRole("button", { name: "Desactivar" }).click();

    const confirmDialog = page.getByRole("alertdialog");
    await expect(confirmDialog).toContainText(`¿Desactivar la sede "${sedeName}"?`);
    await expect(confirmDialog).toContainText("No se puede desactivar: tiene 1 cuenta(s) activa(s)");
    await expect(confirmDialog.getByRole("button", { name: "Confirmar desactivación" })).toBeDisabled();
    await confirmDialog.getByRole("button", { name: "Cancelar" }).click();

    // Primero se desactiva la cuenta para habilitar la baja de la sede.
    await page.getByRole("tab", { name: "Cuentas y cajas", exact: true }).click();
    await accountRow.getByRole("button", { name: "Desactivar" }).click();
    const accountDialog = page.getByRole("alertdialog");
    await accountDialog.getByRole("button", { name: "Confirmar desactivación" }).click();
    await expect(page.getByRole("status")).toContainText(`Cuenta "${accountName}" desactivada.`);

    await page.getByRole("tab", { name: "Sedes", exact: true }).click();
    await sedeRow.getByRole("button", { name: "Desactivar" }).click();
    const retryDialog = page.getByRole("alertdialog");
    const conflictMessage = "La sede tiene cuentas activas; vuelve a cargar el estado antes de continuar.";
    // El servidor puede rechazar una desactivación concurrente; el error debe seguir dentro del diálogo.
    await page.route("**/api/panel/finanzas/sedes/*", async (route) => {
      if (route.request().method() === "PATCH") {
        await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: conflictMessage }) });
      } else {
        await route.continue();
      }
    });
    await retryDialog.getByRole("button", { name: "Confirmar desactivación" }).click();
    await expect(retryDialog.getByRole("alert")).toContainText(conflictMessage);
    await page.unrouteAll();
    await retryDialog.getByRole("button", { name: "Confirmar desactivación" }).click();
    await expect(page.getByRole("status")).toContainText(`Sede "${sedeName}" desactivada.`);
    await expect(sedeRow).toContainText("Inactiva");

    // 4. Categorías y Permisos por rol (ADMIN fijo + aviso de datos sensibles)
    await page.getByRole("tab", { name: "Categorías", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Categorías de ingreso y egreso" })).toBeVisible();
    const salaryCategoryRow = page.locator("tr").filter({ hasText: "Sueldos" });
    await expect(salaryCategoryRow).toContainText("Sistema");
    await salaryCategoryRow.getByRole("button", { name: "Renombrar / Editar" }).click();
    await expect(page.getByLabel("Categoría activa")).toHaveCount(0);
    await page.getByRole("button", { name: "Cerrar", exact: true }).click();

    await page.getByRole("tab", { name: "Permisos por rol", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Permisos por rol" })).toBeVisible();
    await expect(page.getByLabel("Administración: Ver sueldos y planilla (fijo)")).toBeDisabled();

    // Activar temporalmente un permiso sensible muestra aviso claro (sin guardarlo)
    const recepPayroll = page.getByLabel("Recepción: Ver sueldos y planilla");
    await recepPayroll.check();
    await expect(page.getByText(/aviso de acceso sensible pendiente/i)).toBeVisible();
    await recepPayroll.uncheck();

    await page.getByRole("tab", { name: "Usuarios y sedes", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Asignación de usuarios a sedes" })).toBeVisible();
    await expect(page.locator("article").filter({ hasText: "Administración Clínica" })).toContainText("Todas las sedes");
    const receptionUser = page.locator("article").filter({ has: page.getByRole("heading", { name: "Asistente de Recepción" }) });
    await receptionUser.getByLabel(sedeName).check();
    await receptionUser.getByRole("button", { name: "Guardar sedes" }).click();
    await expect(page.getByRole("status")).toContainText("Sedes asignadas a Asistente de Recepción actualizadas.");
    await expect(receptionUser).toContainText("1 asignada(s)");

    expect(consoleErrors).toEqual([]);
  });

  test("RECEPCION sin finance.dashboard conserva operaciones y no recibe resumen; las rutas restringidas dan 403", async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.32" });
    await signInWithDemo(page, "Recepción");
    await expect(page.getByRole("link", { name: "Finanzas", exact: true })).toBeVisible();
    await page.goto("/panel/finanzas");
    await expect(page.getByRole("heading", { name: "Finanzas", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Resumen", exact: true })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Egresos", exact: true })).toBeVisible();
    const api = page.context().request;
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    expect((await api.get(`/api/panel/finanzas/resumen?from=${day}&to=${day}`)).status()).toBe(403);
    expect((await api.post("/api/panel/finanzas/sedes", { data: { name: "No autorizada" } })).status()).toBe(403);
    expect((await api.post("/api/panel/finanzas/cuentas", { data: { locationId: "huamanga", name: "No", type: "efectivo" } })).status()).toBe(403);
    expect((await api.post("/api/panel/finanzas/categorias", { data: { type: "EGRESO", name: "No autorizada" } })).status()).toBe(403);
    expect((await api.put("/api/panel/finanzas/permisos/RECEPCION", { data: { permissions: ["finance.read", "locations.manage"] } })).status()).toBe(403);
    expect((await api.put("/api/panel/finanzas/permisos/usuarios/demo-frontdesk/sedes", { data: { locationIds: ["huamanga"] } })).status()).toBe(403);
  });
});
