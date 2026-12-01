import { expect, test } from "@playwright/test";

test("ADMIN edita el precio de un servicio y consulta el historial", async ({ page }) => {
  await page.goto("/ingresar");
  await page.getByLabel("Correo").fill("admin@demo.test");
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
