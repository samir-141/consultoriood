import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

// Independent axe-core pass over public and private routes. Results are summary-only:
// no DOM snippets, cookies, tokens or fixture values are written to disk.
const BASE_URL = process.env.VISUAL_BASE_URL || "http://127.0.0.1:3324";
const OUT = path.join(process.cwd(), "project-management", "evidence", "logs", "axe-audit.json");
const AXE_PATH = path.join(process.cwd(), "node_modules", "axe-core", "axe.min.js");
const VIEWPORTS = [
  { name: "320x568", width: 320, height: 568 },
  { name: "1366x768", width: 1366, height: 768 },
];
const PASSWORD = "DemoDental!101";

const PUBLIC_ROUTES = [
  { id: "home", url: "/" },
  { id: "servicio", url: "/servicios/evaluacion" },
  { id: "privacidad", url: "/privacidad" },
  { id: "mi-cita-index", url: "/mi-cita" },
  { id: "mi-cita-invalid", url: "/mi-cita/token-invalido-000" },
  { id: "not-found", url: "/ruta-inexistente-visual" },
  { id: "reservar", url: "/reservar" },
];
const ADMIN_ROUTES = [
  { id: "panel", url: "/panel" },
  { id: "panel-agenda", url: "/panel/agenda" },
  { id: "panel-citas", url: "/panel/citas" },
  { id: "panel-pacientes", url: "/panel/pacientes" },
  { id: "panel-mensajes", url: "/panel/mensajes" },
  { id: "panel-clinica", url: "/panel/clinica?paciente=paciente-demo-1" },
  { id: "panel-pagos", url: "/panel/pagos?paciente=paciente-demo-1" },
];

function sanitizeRoute(raw) {
  return String(raw)
    .replace(/\?.*$/, "")
    .replace(/\/(mi-cita|api\/reservas)\/[A-Za-z0-9_-]{8,}/g, "/$1/[REDACTED_TOKEN]");
}

async function blockOutside(context, blocked) {
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = req.url();
    if (/^(data|blob|about):/.test(url)) return route.continue();
    let parsed;
    try { parsed = new URL(url); } catch { return route.abort(); }
    if (["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)) {
      if (parsed.pathname === "/api/reniec") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, dni: parsed.searchParams.get("dni") || "", fullName: "[FIXTURE_NAME]", firstName: "[FIXTURE_NAME]", paternalSurname: "[FIXTURE_SURNAME]", maternalSurname: "[FIXTURE_SURNAME]" }),
        });
      }
      return route.continue();
    }
    blocked.add(parsed.hostname);
    return req.resourceType() === "document"
      ? route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><html lang='es'><body>External resource blocked.</body></html>" })
      : route.abort();
  });
}

async function runAxe(page, routeId, url, viewport) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  await page.goto(`${BASE_URL}${url}`, { waitUntil: "load", timeout: 30000 });
  await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
  await page.addScriptTag({ path: AXE_PATH });
  const result = await page.evaluate(async () => {
    const raw = await window.axe.run(document, {
      resultTypes: ["violations", "incomplete"],
      exclude: [["nextjs-portal"]],
    });
    return {
      violations: raw.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })),
      incomplete: raw.incomplete.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })),
      passes: raw.passes.length,
      testEngine: raw.testEngine.version,
    };
  });
  return {
    routeId,
    url: sanitizeRoute(url),
    viewport: viewport.name,
    status: "ok",
    ...result,
  };
}

async function main() {
  await mkdir(path.dirname(OUT), { recursive: true });
  const browser = await chromium.launch({ headless: false });
  const blocked = new Set();
  const records = [];
  try {
    const publicCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await blockOutside(publicCtx, blocked);
    const publicPage = await publicCtx.newPage();
    for (const vp of VIEWPORTS) {
      for (const route of PUBLIC_ROUTES) {
        try { records.push(await runAxe(publicPage, route.id, route.url, vp)); }
        catch (e) { records.push({ routeId: route.id, url: sanitizeRoute(route.url), viewport: vp.name, status: `error: ${String(e).slice(0, 120)}` }); }
      }
    }
    // Error state of the login form (expected 401 is intentionally triggered).
    await publicPage.setViewportSize({ width: 1366, height: 768 });
    await publicPage.goto(`${BASE_URL}/ingresar`, { waitUntil: "load" });
    await publicPage.getByLabel("Correo").fill("bad@demo.test");
    await publicPage.getByLabel("Contraseña").fill("WrongPass123");
    await publicPage.getByRole("button", { name: /ingresar al panel/i }).click();
    await publicPage.locator('[role="alert"]').first().waitFor({ state: "visible", timeout: 20000 });
    try { records.push(await runAxe(publicPage, "ingresar-error", "/ingresar", VIEWPORTS[1])); }
    catch (e) { records.push({ routeId: "ingresar-error", status: `error: ${String(e).slice(0, 120)}` }); }
    await publicCtx.close();

    const adminCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await blockOutside(adminCtx, blocked);
    const adminPage = await adminCtx.newPage();
    await adminPage.goto(`${BASE_URL}/ingresar`, { waitUntil: "networkidle" });
    await adminPage.getByLabel("Correo").fill("admin@clinicagd.pe");
    await adminPage.getByLabel("Contraseña").fill(PASSWORD);
    await adminPage.getByRole("button", { name: /ingresar al panel/i }).click();
    await adminPage.waitForURL("**/panel", { timeout: 20000 });
    for (const vp of VIEWPORTS) {
      for (const route of ADMIN_ROUTES) {
        try { records.push(await runAxe(adminPage, route.id, route.url, vp)); }
        catch (e) { records.push({ routeId: route.id, url: sanitizeRoute(route.url), viewport: vp.name, status: `error: ${String(e).slice(0, 120)}` }); }
      }
    }
    await adminCtx.close();
  } finally {
    await Promise.race([browser.close().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
  }
  const summary = {
    tool: "axe-core",
    timestamp: new Date().toISOString(),
    headed: true,
    viewports: VIEWPORTS.map((v) => v.name),
    totalScans: records.length,
    failedScans: records.filter((r) => r.status !== "ok").length,
    violationIds: [...new Set(records.flatMap((r) => r.violations?.map((v) => v.id) || []))],
    incompleteIds: [...new Set(records.flatMap((r) => r.incomplete?.map((v) => v.id) || []))],
    blockedExternalHosts: [...blocked],
    records,
  };
  await writeFile(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ totalScans: summary.totalScans, failedScans: summary.failedScans, violationIds: summary.violationIds, incompleteIds: summary.incompleteIds, blockedExternalHosts: summary.blockedExternalHosts }, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
