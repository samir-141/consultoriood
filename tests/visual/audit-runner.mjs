import { chromium, firefox, webkit } from "playwright";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const BASE_URL = process.env.VISUAL_BASE_URL || "http://127.0.0.1:3324";
const PHASE = process.argv.find((a) => a.startsWith("--phase="))?.split("=")[1] || "before";
const BROWSER_ARG = process.argv.find((a) => a.startsWith("--browser="))?.split("=")[1] || "chromium";
const HEADED = !process.argv.includes("--headless");

const VIEWPORTS = BROWSER_ARG === "chromium"
  ? [
      { name: "320x568", width: 320, height: 568 },
      { name: "375x812", width: 375, height: 812 },
      { name: "430x932", width: 430, height: 932 },
      { name: "768x1024", width: 768, height: 1024 },
      { name: "1024x768", width: 1024, height: 768 },
      { name: "1280x800", width: 1280, height: 800 }, // intermediate desktop
      { name: "1366x768", width: 1366, height: 768 },
      { name: "1920x1080", width: 1920, height: 1080 },
      { name: "2560x1440", width: 2560, height: 1440 },
    ]
  : [
      { name: "320x568", width: 320, height: 568 },
      { name: "768x1024", width: 768, height: 1024 },
      { name: "1366x768", width: 1366, height: 768 },
    ];

const SCREENSHOT_VIEWPORTS = new Set(["320x568", "768x1024", "1366x768", "2560x1440"]);

const EVIDENCE_DIR = path.join(process.cwd(), "project-management", "evidence");
const PHASE_DIR = path.join(EVIDENCE_DIR, PHASE === "after" ? "after" : "before");
const SCREENSHOTS_DIR = path.join(EVIDENCE_DIR, "screenshots");
const TRACES_DIR = path.join(EVIDENCE_DIR, "traces");
const LOGS_DIR = path.join(EVIDENCE_DIR, "logs");

function sanitizeText(raw) {
  return String(raw)
    .replace(/(\/(?:mi-cita|api\/reservas)\/)[a-zA-Z0-9_-]{12,}/g, "$1[REDACTED_TOKEN]")
    .replace(/\+?51[\s.-]*\d{3}[\s.-]\d{3}[\s.-]\d{3}/g, "[FIXTURE_PHONE]")
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[FIXTURE_EMAIL]");
}

function sanitizeMetrics(metrics) {
  const mapText = (items, key) => items?.map((item) => ({ ...item, [key]: sanitizeText(item[key]) }));
  return {
    ...metrics,
    overflowingElements: mapText(metrics.overflowingElements, "cls"),
    smallTargets: mapText(metrics.smallTargets, "text"),
    contrastIssues: mapText(metrics.contrastIssues, "text"),
    clippedText: mapText(metrics.clippedText, "text"),
    missingAlt: metrics.missingAlt?.map((value) => sanitizeText(value)),
  };
}

function sanitizeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.pathname.startsWith("/mi-cita/") && u.pathname.length > "/mi-cita/".length) {
      return `${u.origin}/mi-cita/[REDACTED_TOKEN]`;
    }
    if (u.pathname.startsWith("/api/reservas/") && u.pathname.length > "/api/reservas/".length) {
      return `${u.origin}/api/reservas/[REDACTED_TOKEN]`;
    }
    return `${u.pathname}${u.search ? "?[params]" : ""}`;
  } catch {
    return sanitizeText(rawUrl);
  }
}

async function attachExternalBlocker(context, blockedLog) {
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("about:")) {
      return route.continue();
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return route.abort();
    }
    const isLocal = ["127.0.0.1", "localhost", "::1"].includes(parsed.hostname);
    if (isLocal) {
      if (parsed.pathname === "/api/reniec") {
        const dni = parsed.searchParams.get("dni") || "";
        if (dni === "00000000") {
          return route.fulfill({
            status: 404,
            contentType: "application/json",
            body: JSON.stringify({ ok: false, dni, message: "DNI no encontrado (simulado)." }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            dni,
            fullName: "LUCIA FERNANDA PAREDES QUISPE",
            firstName: "LUCIA FERNANDA",
            paternalSurname: "PAREDES",
            maternalSurname: "QUISPE",
          }),
        });
      }
      return route.continue();
    }
    blockedLog.push({ host: parsed.hostname, resourceType: req.resourceType() });
    if (req.resourceType() === "document") {
      return route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><html lang='es'><body style='font-family:sans-serif;padding:1rem;color:#3b1143;background:#f8f4f9'>Mapa externo bloqueado en entorno local aislado.</body></html>",
      });
    }
    return route.abort();
  });
}

async function measurePageMetrics(page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const docOverflow = document.documentElement.scrollWidth > vw + 1;
    const bodyOverflow = document.body ? document.body.scrollWidth > vw + 1 : false;

    const overflowingElements = [];
    const clippedText = [];
    const smallTargets = [];
    const contrastIssues = [];
    const missingAlt = [];

    function parseRgb(str) {
      if (!str || str === "transparent") return null;
      const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!m) return null;
      return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
    }

    function blend(fg, bg) {
      const a = fg.a ?? 1;
      return {
        r: Math.round(fg.r * a + bg.r * (1 - a)),
        g: Math.round(fg.g * a + bg.g * (1 - a)),
        b: Math.round(fg.b * a + bg.b * (1 - a)),
        a: 1,
      };
    }

    function luminance({ r, g, b }) {
      const [rs, gs, bs] = [r, g, b].map((c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
    }

    function contrastRatio(c1, c2) {
      const l1 = luminance(c1);
      const l2 = luminance(c2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }

    function effectiveBg(el) {
      const layers = [];
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const bg = parseRgb(getComputedStyle(cur).backgroundColor);
        if (bg && bg.a > 0) layers.push(bg);
        cur = cur.parentElement;
      }
      let result = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) {
        result = blend(layers[i], result);
      }
      return result;
    }

    function isVisible(el) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      if (el.closest(".visually-hidden")) return false;
      return true;
    }

    // Check elements exceeding viewport width
    const allEls = document.querySelectorAll("body *");
    for (const el of allEls) {
      if (!isVisible(el)) continue;
      const tag = el.tagName.toLowerCase();
      if (tag === "svg" || tag === "path") continue;
      // Ignore horizontal scroll containers and slides inside carousel track
      if (el.closest("[class*='testimonialsTrack'], [class*='tableWrapper'], [class*='odonScroll'], [class*='stepTabs']")) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.right > vw + 2 || rect.left < -2) {
        overflowingElements.push({
          tag,
          cls: typeof el.className === "string" ? el.className.slice(0, 60) : "",
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          vw,
        });
        if (overflowingElements.length >= 12) break;
      }
    }

    // Check touch targets
    const interactive = document.querySelectorAll("a[href], button, input:not([type='hidden']), select, textarea, summary");
    for (const el of interactive) {
      if (!isVisible(el)) continue;
      if (el.tagName === "INPUT" && (el.type === "checkbox" || el.type === "radio") && el.closest("label")) {
        // Check wrapping label hit target instead of raw checkbox/radio glyph
        continue;
      }
      const rect = el.getBoundingClientRect();
      const text = (el.innerText || el.getAttribute("aria-label") || el.getAttribute("name") || "").trim().slice(0, 35);
      // Skip inline sentence links inside paragraphs/lists unless tiny
      const inProse = Boolean(el.closest("p, li") && el.tagName === "A" && !el.closest("nav, header, footer"));
      if (!inProse && (rect.width < 24 || rect.height < 24)) {
        smallTargets.push({ tag: el.tagName.toLowerCase(), text, w: Math.round(rect.width), h: Math.round(rect.height) });
      } else if (vw <= 768 && !inProse && el.tagName !== "INPUT" && rect.height < 40) {
        smallTargets.push({ tag: el.tagName.toLowerCase(), text, w: Math.round(rect.width), h: Math.round(rect.height), mobileSub40: true });
      }
    }

    // Check text contrast on leaf-ish visible text elements
    const textEls = document.querySelectorAll("h1,h2,h3,h4,p,a,button,label,span,strong,small,dt,dd,th,td,li,summary");
    const seenContrast = new Set();
    for (const el of textEls) {
      if (!isVisible(el)) continue;
      const directText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === 3 && n.textContent.trim().length > 0)
        .map((n) => n.textContent.trim())
        .join(" ");
      if (!directText) continue;
      const style = getComputedStyle(el);
      const fg = parseRgb(style.color);
      if (!fg) continue;
      const bg = effectiveBg(el);
      const ratio = contrastRatio(blend(fg, bg), bg);
      const fontSize = parseFloat(style.fontSize);
      const fontWeight = parseInt(style.fontWeight, 10) || 400;
      const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
      const threshold = isLarge ? 3.0 : 4.5;
      if (ratio < threshold) {
        const key = `${el.tagName}:${style.color}:${bg.r},${bg.g},${bg.b}:${directText.slice(0, 20)}`;
        if (!seenContrast.has(key)) {
          seenContrast.add(key);
          contrastIssues.push({
            tag: el.tagName.toLowerCase(),
            text: directText.slice(0, 40),
            ratio: Number(ratio.toFixed(2)),
            threshold,
            fg: style.color,
            bg: `rgb(${bg.r},${bg.g},${bg.b})`,
          });
        }
      }
    }

    // Check images
    for (const img of document.querySelectorAll("img")) {
      if (img.getAttribute("alt") === null) {
        missingAlt.push(img.getAttribute("src") || "img");
      }
    }

    // Check clipped headings/text with scrollWidth > clientWidth when overflow hidden
    for (const el of document.querySelectorAll("h1,h2,h3,button,a")) {
      if (!isVisible(el)) continue;
      const style = getComputedStyle(el);
      if ((style.overflow === "hidden" || style.overflowX === "hidden") && el.scrollWidth > el.clientWidth + 3) {
        clippedText.push({
          tag: el.tagName.toLowerCase(),
          text: (el.innerText || "").trim().slice(0, 35),
          scrollW: el.scrollWidth,
          clientW: el.clientWidth,
        });
      }
    }

    const header = document.querySelector("header");
    const headerRect = header ? header.getBoundingClientRect() : null;
    const h1Count = document.querySelectorAll("h1").length;
    const hasMain = Boolean(document.querySelector("main"));

    return {
      vw,
      vh,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      docOverflow,
      bodyOverflow,
      overflowingElements,
      smallTargets: smallTargets.slice(0, 15),
      contrastIssues: contrastIssues.slice(0, 15),
      clippedText: clippedText.slice(0, 10),
      missingAlt,
      headerHeight: headerRect ? Math.round(headerRect.height) : 0,
      h1Count,
      hasMain,
    };
  });
}

async function checkKeyboardAndFocus(page) {
  const focusResults = [];
  await page.evaluate(() => {
    if (document.activeElement && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el.tagName.toLowerCase() === "nextjs-portal") return null;
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        tag: el.tagName.toLowerCase(),
        text: (el.innerText || el.getAttribute("aria-label") || el.getAttribute("name") || "").trim().slice(0, 30),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        boxShadow: style.boxShadow,
        visible: rect.width > 0 && rect.height > 0,
        obscuredTop: rect.top < 0,
      };
    });
    if (info) focusResults.push(info);
  }
  const missingFocusRing = focusResults.filter(
    (f) => f.outlineStyle === "none" && (!f.boxShadow || f.boxShadow === "none"),
  );
  await page.evaluate(() => {
    if (document.activeElement && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  return { tabStopsChecked: focusResults.length, missingFocusRing };
}

async function loginAs(page, email, password = "DemoDental!101") {
  await page.goto(`${BASE_URL}/ingresar`, { waitUntil: "networkidle" });
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: /ingresar al panel/i }).click();
  await page.waitForURL("**/panel", { timeout: 15000 });
  await page.waitForLoadState("networkidle");
}

async function safeGoto(page, url, opts = { waitUntil: "load", timeout: 25000 }) {
  try {
    return await page.goto(url, opts);
  } catch (err) {
    if (String(err).includes("interrupted by another navigation")) {
      await page.waitForTimeout(350);
      return await page.goto(url, opts);
    }
    throw err;
  }
}

async function auditRouteAcrossViewports(page, routeId, url, { captureSuffix = "", afterLoad } = {}) {
  console.log(`[audit] ${PHASE}/${BROWSER_ARG}: ${routeId}`);
  const records = [];
  for (let i = 0; i < VIEWPORTS.length; i++) {
    const vp = VIEWPORTS[i];
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const start = Date.now();
    let res = null;
    if (i === 0 || routeId === "home" || routeId === "panel-citas" || routeId === "panel-agenda") {
      res = await safeGoto(page, `${BASE_URL}${url}`, { waitUntil: "load", timeout: 25000 });
      await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
      await page.locator("main").first().waitFor({ state: "attached", timeout: 10000 }).catch(() => {});
    }
    if (afterLoad) {
      await afterLoad(page, vp);
    }
    if (routeId === "home" && SCREENSHOT_VIEWPORTS.has(vp.name)) {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 0.55));
      await page.waitForTimeout(250);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(200);
    const loadMs = Date.now() - start;
    let metrics;
    try {
      metrics = await measurePageMetrics(page);
    } catch {
      await page.waitForLoadState("load").catch(() => {});
      await page.waitForTimeout(400);
      metrics = await measurePageMetrics(page);
    }

    let screenshotFile = null;
    if (BROWSER_ARG === "chromium" && SCREENSHOT_VIEWPORTS.has(vp.name)) {
      const safeName = `${routeId}${captureSuffix}__${vp.name}.png`;
      screenshotFile = path.join(PHASE_DIR, safeName);
      await page.screenshot({ path: screenshotFile, fullPage: true });
    } else if (BROWSER_ARG !== "chromium" && (routeId === "home" || routeId === "reservar" || routeId === "mi-cita-index")) {
      const safeName = `${PHASE}-${BROWSER_ARG}-${routeId}__${vp.name}.png`;
      screenshotFile = path.join(SCREENSHOTS_DIR, safeName);
      await page.screenshot({ path: screenshotFile, fullPage: true });
    }
    const kbd = vp.name === "1366x768" || vp.name === "320x568" ? await checkKeyboardAndFocus(page) : null;
    const cleanKbd = kbd
      ? { ...kbd, missingFocusRing: kbd.missingFocusRing.map((f) => ({ ...f, text: sanitizeText(f.text) })) }
      : null;

    records.push({
      routeId,
      url: sanitizeUrl(`${BASE_URL}${url}`),
      viewport: vp.name,
      status: res?.status() ?? null,
      loadMs,
      ...sanitizeMetrics(metrics),
      keyboard: cleanKbd,
      screenshot: screenshotFile ? path.relative(process.cwd(), screenshotFile).replace(/\\/g, "/") : null,
    });
  }
  return records;
}

async function main() {
  await mkdir(PHASE_DIR, { recursive: true });
  await mkdir(SCREENSHOTS_DIR, { recursive: true });
  await mkdir(TRACES_DIR, { recursive: true });
  await mkdir(LOGS_DIR, { recursive: true });

  const launcher = BROWSER_ARG === "firefox" ? firefox : BROWSER_ARG === "webkit" ? webkit : chromium;
  let executablePath;
  if (BROWSER_ARG === "webkit" && !existsSync(webkit.executablePath())) {
    const fallbackWk = path.join(process.env.LOCALAPPDATA || "", "ms-playwright", "webkit-2359", "Playwright.exe");
    if (existsSync(fallbackWk)) executablePath = fallbackWk;
  }
  const browser = await launcher.launch({ headless: !HEADED, ...(executablePath ? { executablePath } : {}) });

  const blockedExternal = [];
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const allMatrix = [];
  const interactiveNotes = [];

  try {
    // 1. Public context (trace only on public routes in Chromium before/after)
    const publicContext = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await attachExternalBlocker(publicContext, blockedExternal);
    const shouldTrace = BROWSER_ARG === "chromium";
    if (shouldTrace) {
      await publicContext.tracing.start({ screenshots: true, snapshots: true, sources: false });
    }

    const page = await publicContext.newPage();
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push({ route: sanitizeUrl(page.url()), text: sanitizeText(msg.text()).slice(0, 200) });
    });
    page.on("pageerror", (err) => {
      pageErrors.push({ route: sanitizeUrl(page.url()), text: sanitizeText(err).slice(0, 200) });
    });
    page.on("response", (res) => {
      if (res.status() >= 500) {
        failedRequests.push({ route: sanitizeUrl(res.url()), status: res.status() });
      }
    });

    // Public routes matrix
    allMatrix.push(...(await auditRouteAcrossViewports(page, "home", "/")));
    allMatrix.push(...(await auditRouteAcrossViewports(page, "servicio-evaluacion", "/servicios/evaluacion")));
    allMatrix.push(...(await auditRouteAcrossViewports(page, "privacidad", "/privacidad")));
    allMatrix.push(...(await auditRouteAcrossViewports(page, "mi-cita-index", "/mi-cita")));
    allMatrix.push(...(await auditRouteAcrossViewports(page, "mi-cita-invalid", "/mi-cita/token-invalido-000")));
    allMatrix.push(...(await auditRouteAcrossViewports(page, "not-found", "/ruta-inexistente-visual")));
    allMatrix.push(...(await auditRouteAcrossViewports(page, "ingresar", "/ingresar")));

    // Interactive checks on Home (mobile popover menu + reduced motion + testimonials carousel)
    await page.setViewportSize({ width: 375, height: 812 });
    await safeGoto(page, `${BASE_URL}/`, { waitUntil: "load" });
    const menuBtn = page.getByRole("button", { name: /abrir menú/i });
    const menuBtnVisible = await menuBtn.isVisible().catch(() => false);
    if (menuBtnVisible) {
      await menuBtn.click();
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-home-mobile-menu.png`) });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(150);
    }
    interactiveNotes.push({ check: "home_mobile_popover", menuBtnVisible });

    // Interactive login error state
    await page.setViewportSize({ width: 1366, height: 768 });
    await safeGoto(page, `${BASE_URL}/ingresar`, { waitUntil: "load" });
    await page.getByLabel("Correo").fill("bad@demo.test");
    await page.getByLabel("Contraseña").fill("WrongPass123");
    await page.getByRole("button", { name: /ingresar al panel/i }).click();
    await page.locator('[role="alert"]').first().waitFor({ state: "visible", timeout: 20000 });
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-ingresar-error.png`) });
    interactiveNotes.push({ check: "ingresar_invalid_error", ok: true });

    // Booking flow (/reservar): step 1, 45min service, empty/invalid form error, RENIEC simulation, confirmation + /mi-cita/[token]
    allMatrix.push(...(await auditRouteAcrossViewports(page, "reservar", "/reservar", {
      afterLoad: async (p) => {
        await p.locator("button:has-text('Disponible')").first().waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
      },
    })));

    // Complete a booking in dummy DB so we can also inspect Step 2, Step 3, and /mi-cita/[token]
    await page.setViewportSize({ width: 1366, height: 768 });
    await safeGoto(page, `${BASE_URL}/reservar`, { waitUntil: "load" });
    await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
    // Navigate to next month and pick an enabled future weekday so slots are always available regardless of clock time
    await page.getByRole("button", { name: /siguiente mes/i }).click();
    await page.waitForTimeout(300);
    await page.locator("button[aria-label^='Día ']:not(:disabled)").nth(2).click();
    await page.locator("#service-select").selectOption("limpieza");
    const firstSlot = page.locator("button:has-text('Disponible')").first();
    await firstSlot.waitFor({ state: "visible", timeout: 20000 });
    await firstSlot.click();
    await page.getByRole("button", { name: /completar mis datos/i }).click();
    await page.waitForTimeout(250);
    // Test empty validation error
    await page.getByRole("button", { name: /confirmar reserva/i }).click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-reservar-step2-errors.png`), fullPage: true });
    // Fill with synthetic patient and mocked RENIEC
    await page.locator("#patient-dni").fill("71234567");
    const reniecBtn = page.getByRole("button", { name: /autocompletar/i });
    if (await reniecBtn.isVisible().catch(() => false)) {
      await reniecBtn.click();
      await page.waitForTimeout(200);
    }
    await page.locator("#patient-name").fill("Paciente Auditoria Visual");
    await page.locator("#patient-phone").fill("966111222");
    await page.locator("#patient-email").fill("visual.test@example.test");
    await page.locator("#patient-reason").fill("Control visual automatizado");
    await page.getByRole("button", { name: /confirmar reserva/i }).click();
    await page.locator("h1:has-text('¡Tu')").waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-reservar-step3-confirmed.png`), fullPage: true });

    const manageHref = await page.locator("a[href*='/mi-cita/']").first().getAttribute("href");
    if (manageHref) {
      // Capture /mi-cita/[token] across key viewports (DO NOT log raw token!)
      for (const vp of VIEWPORTS.filter((v) => SCREENSHOT_VIEWPORTS.has(v.name))) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await safeGoto(page, `${BASE_URL}${manageHref}`, { waitUntil: "load" });
        await page.waitForTimeout(200);
        const m = await measurePageMetrics(page);
        if (BROWSER_ARG === "chromium") {
          await page.screenshot({ path: path.join(PHASE_DIR, `mi-cita-token__${vp.name}.png`), fullPage: true });
        } else {
          await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-mi-cita-token__${vp.name}.png`), fullPage: true });
        }
        allMatrix.push({
          routeId: "mi-cita-token",
          url: "/mi-cita/[REDACTED_TOKEN]",
          viewport: vp.name,
          status: 200,
          ...m,
        });
      }
      // Also open reschedule form on /mi-cita/[token]
      await page.setViewportSize({ width: 1366, height: 768 });
      const reschedBtn = page.getByRole("button", { name: /elegir otro horario/i });
      if (await reschedBtn.isVisible().catch(() => false)) {
        await reschedBtn.click();
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-mi-cita-reschedule.png`), fullPage: true });
      }
      interactiveNotes.push({ check: "reservar_to_mi_cita_token", ok: true });
    }

    if (shouldTrace) {
      // Stop tracing before any private routes or credentials!
      await publicContext.tracing.stop({ path: path.join(TRACES_DIR, `public-${PHASE}.zip`) });
    }
    await publicContext.close();

    // 2. Private routes across roles (Chromium gets full viewport matrix; Firefox/WebKit get key viewports)
    if (BROWSER_ARG === "chromium") {
      // Role: ADMIN (full access to all panel routes including /panel/pagos, /panel/citas, /panel/clinica, /panel/agenda, /panel/pacientes, /panel/mensajes)
      const adminCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      await attachExternalBlocker(adminCtx, blockedExternal);
      const adminPage = await adminCtx.newPage();
      adminPage.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push({ route: sanitizeUrl(adminPage.url()), text: sanitizeText(msg.text()).slice(0, 200) });
      });
      adminPage.on("pageerror", (err) => {
        pageErrors.push({ route: sanitizeUrl(adminPage.url()), text: sanitizeText(err).slice(0, 200) });
      });
      await loginAs(adminPage, "admin@demo.test");

      allMatrix.push(...(await auditRouteAcrossViewports(adminPage, "panel-admin", "/panel")));
      allMatrix.push(...(await auditRouteAcrossViewports(adminPage, "panel-agenda", "/panel/agenda")));
      allMatrix.push(...(await auditRouteAcrossViewports(adminPage, "panel-citas", "/panel/citas")));
      allMatrix.push(...(await auditRouteAcrossViewports(adminPage, "panel-pacientes", "/panel/pacientes")));
      allMatrix.push(...(await auditRouteAcrossViewports(adminPage, "panel-mensajes", "/panel/mensajes")));

      // Interactive checks on Agenda (week view + create appointment panel)
      try {
        await adminPage.goto(`${BASE_URL}/panel/agenda`, { waitUntil: "load" });
        await adminPage.getByRole("button", { name: /vista semana/i }).click();
        await adminPage.waitForTimeout(250);
        await adminPage.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-agenda-week.png`), fullPage: true });
        await adminPage.getByRole("button", { name: /^Nueva cita$/i }).click();
        await adminPage.waitForTimeout(200);
        await adminPage.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-agenda-create-panel.png`), fullPage: true });
        interactiveNotes.push({ check: "agenda_week_and_create", ok: true });
      } catch (e) {
        interactiveNotes.push({ check: "agenda_week_and_create", ok: false, error: String(e).slice(0, 180) });
      }

      // Role: RECEPCION dashboard
      const recCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      await attachExternalBlocker(recCtx, blockedExternal);
      const recPage = await recCtx.newPage();
      await loginAs(recPage, "recepcion@demo.test");
      await recPage.waitForFunction(() => !document.body.innerText.includes("Cargando la agenda"), { timeout: 10000 }).catch(() => {});
      await recPage.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-panel-recepcion.png`), fullPage: true });

      // Role: ODONTOLOGO dashboard
      const docCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      await attachExternalBlocker(docCtx, blockedExternal);
      const docPage = await docCtx.newPage();
      await loginAs(docPage, "odontologia@demo.test");
      await docPage.waitForFunction(() => !document.body.innerText.includes("Cargando la agenda"), { timeout: 10000 }).catch(() => {});
      await docPage.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-panel-odontologo.png`), fullPage: true });

      // Visit clinica & pagos last in BEFORE phase because impure CSS Module selectors break Webpack dev compilation globally once hit
      try {
        allMatrix.push(...(await auditRouteAcrossViewports(adminPage, "panel-clinica", "/panel/clinica?paciente=paciente-demo-1")));
      } catch (e) {
        interactiveNotes.push({ check: "panel-clinica-matrix", ok: false, error: String(e).slice(0, 180) });
      }
      try {
        allMatrix.push(...(await auditRouteAcrossViewports(adminPage, "panel-pagos", "/panel/pagos?paciente=paciente-demo-1")));
      } catch (e) {
        interactiveNotes.push({ check: "panel-pagos-matrix", ok: false, error: String(e).slice(0, 180) });
      }

      // Interactive checks on Pagos (register a dummy payment + review disclosure + error state)
      try {
        await adminPage.setViewportSize({ width: 1366, height: 768 });
        await adminPage.goto(`${BASE_URL}/panel/pagos?paciente=paciente-demo-1`, { waitUntil: "load" });
        await adminPage.locator("summary:has-text('Registrar abono')").waitFor({ state: "visible", timeout: 8000 });
        await adminPage.locator("summary:has-text('Registrar abono')").click();
        await adminPage.waitForTimeout(150);
        await adminPage.getByPlaceholder("80,00").fill("40.00");
        await adminPage.getByPlaceholder("Número de operación").fill("YAPE-DEMO-3324");
        await adminPage.getByRole("button", { name: /^Registrar abono$/i }).click();
        await adminPage.waitForTimeout(400);
        await adminPage.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-pagos-registered.png`), fullPage: true });
        interactiveNotes.push({ check: "pagos_register_flow", ok: true });
      } catch (e) {
        await adminPage.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-pagos-error.png`), fullPage: true }).catch(() => {});
        interactiveNotes.push({ check: "pagos_register_flow", ok: false, error: String(e).slice(0, 180) });
      }

      // Interactive checks on Clinica (odontograma tab + view mode)
      try {
        await adminPage.goto(`${BASE_URL}/panel/clinica?paciente=paciente-demo-1&paso=odontograma`, { waitUntil: "load" });
        await adminPage.getByRole("tab", { name: /2\. Visualizar Datos/i }).waitFor({ state: "visible", timeout: 8000 });
        await adminPage.waitForTimeout(300);
        await adminPage.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-clinica-odontograma.png`), fullPage: true });
        await adminPage.getByRole("tab", { name: /2\. Visualizar Datos/i }).click();
        await adminPage.waitForTimeout(250);
        await adminPage.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-clinica-viewer.png`), fullPage: true });
        interactiveNotes.push({ check: "clinica_odontograma_and_viewer", ok: true });
      } catch (e) {
        await adminPage.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-clinica-error.png`), fullPage: true }).catch(() => {});
        interactiveNotes.push({ check: "clinica_odontograma_and_viewer", ok: false, error: String(e).slice(0, 180) });
      }

      await adminCtx.close();

      await recPage.goto(`${BASE_URL}/panel/clinica`, { waitUntil: "load" }).catch(() => {});
      await recPage.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-recepcion-restricted-clinica.png`), fullPage: true }).catch(() => {});
      await recCtx.close();

      await docPage.goto(`${BASE_URL}/panel/pagos`, { waitUntil: "load" }).catch(() => {});
      await docPage.screenshot({ path: path.join(SCREENSHOTS_DIR, `${PHASE}-${BROWSER_ARG}-odontologo-restricted-pagos.png`), fullPage: true }).catch(() => {});
      await docCtx.close();
    }
  } finally {
    await Promise.race([browser.close().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
  }

  const summary = {
    phase: PHASE,
    browser: BROWSER_ARG,
    headed: HEADED,
    timestamp: new Date().toISOString(),
    viewportsTested: VIEWPORTS.map((v) => v.name),
    totalChecks: allMatrix.length,
    docOverflowCount: allMatrix.filter((r) => r.docOverflow || r.bodyOverflow).length,
    elementOverflowCount: allMatrix.filter((r) => r.overflowingElements?.length > 0).length,
    smallTargetCount: allMatrix.filter((r) => r.smallTargets?.length > 0).length,
    contrastIssueCount: allMatrix.filter((r) => r.contrastIssues?.length > 0).length,
    clippedTextCount: allMatrix.filter((r) => r.clippedText?.length > 0).length,
    consoleErrorCount: consoleErrors.length,
    pageErrorCount: pageErrors.length,
    failedRequestCount: failedRequests.length,
    blockedExternalCount: blockedExternal.length,
    blockedExternalHosts: [...new Set(blockedExternal.map((b) => b.host))],
    consoleErrors,
    pageErrors,
    failedRequests,
    interactiveNotes,
    matrix: allMatrix,
  };

  const outPath = path.join(LOGS_DIR, `${PHASE}-${BROWSER_ARG}-audit.json`);
  await writeFile(outPath, JSON.stringify(summary, null, 2));
  console.log(`Audit complete -> ${outPath}`);
  console.log(JSON.stringify({
    phase: summary.phase,
    browser: summary.browser,
    totalChecks: summary.totalChecks,
    docOverflowCount: summary.docOverflowCount,
    elementOverflowCount: summary.elementOverflowCount,
    smallTargetCount: summary.smallTargetCount,
    contrastIssueCount: summary.contrastIssueCount,
    clippedTextCount: summary.clippedTextCount,
    consoleErrorCount: summary.consoleErrorCount,
    pageErrorCount: summary.pageErrorCount,
    failedRequestCount: summary.failedRequestCount,
    blockedExternalHosts: summary.blockedExternalHosts,
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
