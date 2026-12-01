import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

async function withDb(t) {
  const base = path.join(tmpdir(), "opencode");
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, "dental-public-catalog-"));
  process.env.DENTAL_DATA_DIR = directory;
  process.env.NODE_ENV = "test";
  process.env.DENTAL_DEMO_MODE = "false";
  process.env.DENTAL_PUBLIC_URL = "https://clinica.example";
  const { getDb } = await import("../../lib/db.ts");
  const db = await getDb();
  t.after(async () => {
    await db.close();
    delete globalThis.dentalDatabase101;
    delete process.env.DENTAL_PUBLIC_URL;
    await rm(directory, { recursive: true, force: true });
  });
  return db;
}

const publicShape = ["description", "duration", "icon", "id", "intent", "name", "priceCents", "visit"];

test("T2: el precio editado con updateService se ve en /api/catalogo y en la ficha", async (t) => {
  await withDb(t);
  const { services: configServices } = await import("../../config/site.ts");
  const { updateService, findPublicService } = await import("../../lib/catalog-store.ts");
  const { GET } = await import("../../app/api/catalogo/route.ts");

  await updateService("consulta", { priceCents: 12345 }, "dentista-1");

  const response = await GET();
  assert.equal(response.status, 200);
  const body = await response.json();
  const fromApi = body.services.find((service) => service.id === "consulta");
  assert.equal(fromApi.priceCents, 12345);
  for (const service of body.services) assert.deepEqual(Object.keys(service).sort(), publicShape);

  // app/servicios/[servicio]/page.tsx resuelve el servicio con findPublicService.
  const fromDetailPage = await findPublicService("consulta");
  assert.equal(fromDetailPage.priceCents, 12345);
  // Los textos largos (intent/visit/icon) siguen viniendo de config por id.
  const config = configServices.find((service) => service.id === "consulta");
  assert.equal(fromDetailPage.visit, config.visit);
  assert.equal(fromDetailPage.intent, config.intent);
  assert.equal(fromDetailPage.icon, config.icon);
});

test("T2: un servicio inactivo da 404 en la ficha y desaparece de API, landing y sitemap", async (t) => {
  await withDb(t);
  const { updateService, getPublicServices, findPublicService } = await import("../../lib/catalog-store.ts");
  const { GET } = await import("../../app/api/catalogo/route.ts");
  const { default: sitemap } = await import("../../app/sitemap.ts");
  const { treatmentCard } = await import("../../app/public-content.ts");

  await updateService("restauraciones", { active: false }, "dentista-1");

  // La ficha hace notFound() cuando findPublicService devuelve null.
  assert.equal(await findPublicService("restauraciones"), null);

  const body = await (await GET()).json();
  assert.deepEqual(body.services.map((service) => service.id), ["consulta", "limpieza", "ortodoncia", "endodoncia", "protesis", "blanqueamiento"]);

  const landingIds = (await getPublicServices()).map(treatmentCard).map((card) => card.id);
  assert.deepEqual(landingIds, ["consulta", "limpieza", "ortodoncia", "endodoncia", "protesis", "blanqueamiento"]);

  const urls = (await sitemap()).map((entry) => entry.url);
  assert.ok(urls.includes("https://clinica.example/servicios/consulta"));
  assert.ok(!urls.includes("https://clinica.example/servicios/restauraciones"));
  assert.ok(urls.includes("https://clinica.example"));
});

test("T2: un servicio nuevo de la BD no da 404 y aparece en landing, API y sitemap", async (t) => {
  const db = await withDb(t);
  const { getPublicServices, findPublicService } = await import("../../lib/catalog-store.ts");
  const { GET } = await import("../../app/api/catalogo/route.ts");
  const { default: sitemap } = await import("../../app/sitemap.ts");
  const { treatmentCard } = await import("../../app/public-content.ts");

  await db.query(
    `INSERT INTO services (id, name, short_description, duration_minutes, price_cents, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    ["implante-dental", "Implante dental", "Rehabilitación con implante unitario", 60, 45000, 5],
  );

  const detail = await findPublicService("implante-dental");
  assert.ok(detail, "la ficha del servicio nuevo debe existir (no 404)");
  assert.equal(detail.priceCents, 45000);
  // Sin presentación en config: icon null y textos vacíos, nunca inventados.
  assert.equal(detail.icon, null);
  assert.equal(detail.intent, "");
  assert.equal(detail.visit, "");

  const card = treatmentCard(detail);
  assert.equal(card.id, "implante-dental");
  assert.equal(card.icon, "tooth");
  assert.equal(card.priceCents, 45000);

  const listing = await getPublicServices();
  assert.deepEqual(listing.map((service) => service.id), ["implante-dental", "consulta", "limpieza", "ortodoncia", "endodoncia", "restauraciones", "protesis", "blanqueamiento"]);

  const body = await (await GET()).json();
  assert.ok(body.services.some((service) => service.id === "implante-dental"));

  const urls = (await sitemap()).map((entry) => entry.url);
  assert.ok(urls.includes("https://clinica.example/servicios/implante-dental"));
});
