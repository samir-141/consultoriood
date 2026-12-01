import { expect, test, type Page } from "@playwright/test";

async function signInWithDemo(page: Page, roleButton: "Administración" | "Recepción") {
  await page.goto("/ingresar");
  await expect(page.getByRole("heading", { name: "Acceso del equipo" })).toBeVisible();
  await page.locator("summary", { hasText: "Accesos de demostración" }).click();
  await page.getByRole("button", { name: roleButton, exact: true }).click();
  await page.getByRole("button", { name: /ingresar al panel/i }).click();
  await page.waitForURL(/\/panel$/);
}

test.describe("Finanzas F1b: sedes, cuentas, categorías, permisos y autorización", () => {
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
    await page.getByRole("button", { name: "+ Nueva sede" }).click();
    await page.getByLabel("Nombre de la sede").fill(sedeName);
    await page.getByRole("button", { name: "Crear sede" }).click();
    await expect(page.getByRole("alert").first()).toContainText(refreshError);
    await expect(page.getByRole("status")).not.toContainText(`Sede "${sedeName}" creada.`);
    await page.unrouteAll();
  });

  test("ADMIN crea una sede, le agrega una cuenta y la desactiva; verifica permisos y categorías", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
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
    await page.getByRole("button", { name: "+ Nueva sede" }).click();
    await page.getByLabel("Nombre de la sede").fill(sedeName);
    await page.getByLabel("Dirección").fill("Av. Prueba 450");
    await page.getByRole("button", { name: "Crear sede" }).click();
    await expect(page.getByRole("status")).toContainText(`Sede "${sedeName}" creada.`);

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
    await expect(page.locator("tr").filter({ hasText: "Sueldos" })).toContainText("Sistema");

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

  test("RECEPCION no ve la sección Finanzas, es redirigida en /panel/finanzas y recibe 403 en las rutas", async ({ page }) => {
    await signInWithDemo(page, "Recepción");

    // No ve el enlace en la navegación del panel
    await expect(page.getByRole("link", { name: "Finanzas", exact: true })).toHaveCount(0);

    // Acceso directo a la página protegido en servidor (no renderiza Finanzas)
    await page.goto("/panel/finanzas");
    await expect(page.getByRole("heading", { name: "Finanzas", exact: true })).toHaveCount(0);
    const redirectedToPanel = /\/panel$/.test(page.url());
    if (!redirectedToPanel) {
      await expect(page.getByRole("heading", { name: "Acceso restringido" })).toBeVisible();
    }

    // Rutas de escritura/configuración devuelven 403 en el servidor
    const api = page.context().request;
    expect((await api.post("/api/panel/finanzas/sedes", { data: { name: "No autorizada" } })).status()).toBe(403);
    expect(
      (await api.post("/api/panel/finanzas/cuentas", {
        data: { locationId: "huamanga", name: "No", type: "efectivo" },
      })).status(),
    ).toBe(403);
    expect(
      (await api.post("/api/panel/finanzas/categorias", {
        data: { type: "EGRESO", name: "No autorizada" },
      })).status(),
    ).toBe(403);
    expect(
      (await api.put("/api/panel/finanzas/permisos/RECEPCION", {
        data: { permissions: ["finance.read", "locations.manage"] },
      })).status(),
    ).toBe(403);
    expect(
      (await api.put("/api/panel/finanzas/permisos/usuarios/demo-frontdesk/sedes", {
        data: { locationIds: ["huamanga"] },
      })).status(),
    ).toBe(403);
  });
});
