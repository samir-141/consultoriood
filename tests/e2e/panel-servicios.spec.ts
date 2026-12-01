import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.33" });
});

test("ADMIN edita el precio de un servicio y consulta el historial", async ({ page }) => {
  await page.goto("/ingresar");
  await page.getByLabel("Correo").fill("admin@clinicagd.pe");
  await page.getByLabel("Contraseña").fill("DemoDental!101");
  await page.getByRole("button", { name: /ingresar al panel/i }).click();
  await page.waitForURL("**/panel");

  await page.getByRole("link", { name: "Servicios" }).click();
  await expect(page.getByRole("heading", { name: "Servicios", exact: true })).toBeVisible();
  const serviceCard = page.locator("article").filter({ has: page.getByRole("heading", { name: "Limpieza dental" }) });
  const price = serviceCard.getByLabel("Precio (S/)");
  const previous = await price.inputValue();
  const next = (Number(previous) + 0.01).toFixed(2);
  await price.fill(next);
  await serviceCard.getByRole("button", { name: "Guardar cambios" }).click();

  await expect(page.getByRole("status")).toContainText("Se guardaron los cambios");
  await expect(serviceCard.getByRole("heading", { name: "Historial de precios" })).toBeVisible();
  await expect(serviceCard.locator("li").first()).toContainText("→");

  await price.fill(previous);
  await serviceCard.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("status")).toContainText("Se guardaron los cambios");
});

test("guardar un servicio no descarta lo que se edita en otro y solo envía los campos cambiados", async ({ page }) => {
  await page.goto("/ingresar");
  await page.getByLabel("Correo").fill("admin@clinicagd.pe");
  await page.getByLabel("Contraseña").fill("DemoDental!101");
  await page.getByRole("button", { name: /ingresar al panel/i }).click();
  await page.waitForURL("**/panel");
  await page.getByRole("link", { name: "Servicios" }).click();

  const card = (name: string) => page.locator("article").filter({ has: page.getByRole("heading", { name }) });
  const limpieza = card("Limpieza dental");
  const other = card("Control dental");
  await other.getByLabel("Descripción corta").fill("Texto aún sin guardar");

  const price = limpieza.getByLabel("Precio (S/)");
  const previous = await price.inputValue();
  let sent: Record<string, unknown> = {};
  await page.route("**/api/panel/servicios/limpieza", (route) => {
    sent = route.request().postDataJSON();
    return route.continue();
  });
  await price.fill((Number(previous) + 0.01).toFixed(2));
  await limpieza.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("status")).toContainText("Se guardaron los cambios");

  expect(Object.keys(sent)).toEqual(["priceCents"]);
  await expect(other.getByLabel("Descripción corta")).toHaveValue("Texto aún sin guardar");

  await price.fill(previous);
  await limpieza.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("status")).toContainText("Se guardaron los cambios");
  // Sin cambios no se llama a la API.
  await limpieza.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("status")).toContainText("No hay cambios");
});
