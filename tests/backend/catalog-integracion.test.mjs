// F1 T4a: pruebas cruzadas T2 (páginas públicas) x T3 (panel de servicios).
// Levanta `next start` real contra una BD temporal y recorre todo por HTTP, porque la portada, la
// ficha y /reservar son páginas del App Router que no se pueden renderizar dentro del runner.
// Requiere `npm run build` previo (igual que `npm run verify`); sin build se omite con aviso.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const next = join(root, "node_modules", "next", "dist", "bin", "next");
const built = existsSync(join(root, ".next", "BUILD_ID"));

let server;
let base = "";
let directory = "";
let logs = "";
const cookies = {};
let bookingDate = "";
let bookingPhone = 0;
const publicOrigin = "https://clinica.example"; // el sitemap solo se emite con un origen https

async function freePort() {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise((done, reject) => socket.close((error) => (error ? reject(error) : done())));
  return port;
}

async function http(path, { method = "GET", body, cookie, origin, headers: extra } = {}) {
  const headers = { ...extra };
  if (cookie) headers.Cookie = cookie;
  if (!["GET", "HEAD"].includes(method)) headers.Origin = origin ?? base;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(base + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual",
  });
  const type = response.headers.get("content-type") ?? "";
  const data = type.includes("application/json") ? await response.json() : await response.text();
  return { status: response.status, data, response };
}

// Texto visible: sin comentarios de React ni etiquetas, con espacios normalizados.
const visible = (html) => html.replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const catalogIds = async () => (await http("/api/catalogo")).data.services.map((service) => service.id);
const price = (cents) => new RegExp(`S/\\s?${(cents / 100).toFixed(2).replace(".", "\\.")}`);
const book = (extra) => http("/api/reservas", {
  method: "POST", body: { date: bookingDate, professionalId: "odonto-a", phone: `900010${String(100 + bookingPhone++).slice(-3)}`, ...extra },
});

async function login(email) {
  const { status, response } = await http("/api/sesion", { method: "POST", body: { email, password: "DemoDental!101" } });
  assert.equal(status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

const patch = (id, body, who = "admin", extra = {}) => http(`/api/panel/servicios/${id}`, {
  method: "PATCH", body, cookie: cookies[who], ...extra,
});

test.before(async () => {
  if (!built) return;
  directory = await mkdtemp(join(tmpdir(), "consultorio-t4a-"));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, DENTAL_DATA_DIR: join(directory, "db"), DENTAL_DEMO_MODE: "true", DENTAL_PUBLIC_URL: publicOrigin },
  });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (data) => { logs = (logs + data).slice(-8_000); });
  for (let tries = 0; tries < 150; tries += 1) {
    if (server.exitCode !== null) break;
    try { if ((await fetch(base + "/api/catalogo")).ok) break; } catch { /* arrancando */ }
    await delay(200);
  }
  assert.equal(server.exitCode, null, "next start no arrancó:\n" + logs);
  for (const [who, email] of [["admin", "admin@clinicagd.pe"], ["dentist", "odontologia@clinicagd.pe"], ["reception", "recepcion@clinicagd.pe"]]) {
    cookies[who] = await login(email);
  }
  const day = new Date(Date.now() + 4 * 86_400_000);
  if (day.getUTCDay() === 0) day.setUTCDate(day.getUTCDate() + 1);
  bookingDate = day.toISOString().slice(0, 10);
});

test.after(async () => {
  if (server && server.exitCode === null) {
    const done = once(server, "exit");
    server.kill();
    await done;
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

const opts = { skip: built ? false : "falta `npm run build`: la integración T2+T3 usa el servidor de producción" };

test("T4a: editar el precio en el panel se ve en API, ficha, landing y reserva; la cita previa lo conserva", opts, async () => {
  const before = await book({ serviceId: "limpieza", time: "09:00", name: "Paciente previa" });
  assert.equal(before.status, 201);
  const oldPrice = before.data.appointment.priceCents;
  assert.equal((await http("/api/reservas/" + before.data.token, { method: "POST", body: { action: "confirm" } })).status, 200);
  assert.equal(oldPrice, 12000);

  const edit = await patch("limpieza", { priceCents: 13575 });
  assert.equal(edit.status, 200);
  assert.equal(edit.data.service.priceCents, 13575);

  const catalog = (await http("/api/catalogo")).data.services.find((service) => service.id === "limpieza");
  assert.equal(catalog.priceCents, 13575);

  const detail = await http("/servicios/limpieza");
  assert.equal(detail.status, 200);
  assert.match(visible(detail.data), price(13575));
  assert.doesNotMatch(visible(detail.data), price(12000));

  const landing = await http("/");
  assert.match(visible(landing.data), price(13575));
  assert.doesNotMatch(visible(landing.data), price(12000));

  const booking = await http("/reservar?servicio=limpieza");
  assert.match(booking.data, /priceCents\\*"?:13575/);
  assert.doesNotMatch(booking.data, /priceCents\\*"?:12000/);

  const fresh = await book({ serviceId: "limpieza", time: "11:00", name: "Paciente nueva" });
  assert.equal(fresh.status, 201);
  assert.equal(fresh.data.appointment.priceCents, 13575);

  // La cita previa conserva su precio, también tras reprogramarla.
  assert.equal((await http("/api/reservas/" + before.data.token)).data.appointment.priceCents, oldPrice);
  const moved = await http("/api/reservas/" + before.data.token, {
    method: "POST", body: { action: "reschedule", date: bookingDate, time: "12:00", professionalId: "odonto-a" },
  });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.appointment.priceCents, oldPrice);

  // El historial del panel registra el cambio con el usuario que lo hizo.
  const panel = (await http("/api/panel/servicios", { cookie: cookies.admin })).data;
  assert.deepEqual(panel.histories.limpieza.map((c) => [c.oldPriceCents, c.newPriceCents, c.changedBy]), [[12000, 13575, "demo-admin"]]);
});

test("T4a: desactivar un servicio lo quita de landing, sitemap, API y reserva; la cita previa sigue gestionable", opts, async () => {
  const held = await book({ serviceId: "restauraciones", time: "14:00", name: "Paciente restauraciones" });
  assert.equal(held.status, 201);
  assert.equal((await http("/api/reservas/" + held.data.token, { method: "POST", body: { action: "confirm" } })).status, 200);

  assert.ok((await http("/sitemap.xml")).data.includes(`${publicOrigin}/servicios/restauraciones`));
  assert.ok(visible((await http("/")).data).includes("Restauraciones"));

  const off = await patch("restauraciones", { active: false }, "dentist");
  assert.equal(off.status, 200);
  assert.equal(off.data.service.active, false);

  assert.deepEqual(await catalogIds(), ["consulta", "limpieza", "ortodoncia", "endodoncia", "protesis", "blanqueamiento"]);
  assert.equal((await http("/servicios/restauraciones")).status, 404);
  const sitemap = (await http("/sitemap.xml")).data;
  assert.ok(!sitemap.includes("/servicios/restauraciones"));
  assert.ok(sitemap.includes("/servicios/limpieza"));
  assert.ok(!(await http("/")).data.includes("/servicios/restauraciones"));
  assert.ok(!(await http("/reservar")).data.includes('"id\\":\\"restauraciones'));

  assert.equal((await book({ serviceId: "restauraciones", time: "15:00", name: "Otra paciente" })).status, 400);
  assert.equal((await http(`/api/disponibilidad?date=${bookingDate}&serviceId=restauraciones`)).status, 400);

  // El panel sigue listándolo (inactivo) y la cita previa se puede reprogramar a pesar de la baja.
  const panel = (await http("/api/panel/servicios", { cookie: cookies.admin })).data;
  assert.equal(panel.services.find((service) => service.id === "restauraciones").active, false);
  const moved = await http("/api/reservas/" + held.data.token, {
    method: "POST", body: { action: "reschedule", date: bookingDate, time: "16:00", professionalId: "odonto-a" },
  });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.appointment.priceCents, held.data.appointment.priceCents);

  // Reactivar lo devuelve a todas las superficies públicas.
  assert.equal((await patch("restauraciones", { active: true })).status, 200);
  assert.deepEqual(await catalogIds(), ["consulta", "limpieza", "ortodoncia", "endodoncia", "restauraciones", "protesis", "blanqueamiento"]);
  assert.equal((await http("/servicios/restauraciones")).status, 200);
});

test("T4a: las rutas públicas solo exponen la forma de PublicService", opts, async () => {
  const forbiddenKeys = ["active", "sortOrder", "updatedAt", "updatedBy", "short_description", "price_cents", "duration_minutes", "costCents"];
  const publicShape = ["description", "duration", "icon", "id", "intent", "name", "priceCents", "visit"];
  const { data } = await http("/api/catalogo");
  for (const service of data.services) assert.deepEqual(Object.keys(service).sort(), publicShape);

  // Ninguna ruta pública (JSON, HTML ni payload RSC de /reservar) filtra columnas internas.
  for (const path of ["/api/catalogo", "/", "/reservar", "/servicios/limpieza", "/sitemap.xml"]) {
    const { status, data: body } = await http(path);
    assert.equal(status, 200, path);
    const text = typeof body === "string" ? body : JSON.stringify(body);
    for (const key of forbiddenKeys) {
      assert.ok(!new RegExp(`\\\\*"${key}\\\\*"\\s*:`).test(text), `${path} expone "${key}"`);
    }
    assert.ok(!text.includes("demo-admin") && !text.includes("demo-dentist"), `${path} expone un id de usuario`);
  }
  // Sin sesión no hay acceso a los datos de administración.
  assert.equal((await http("/api/panel/servicios")).status, 401);
  assert.equal((await patch("limpieza", { priceCents: 1 }, "nobody")).status, 401);
});

test("T4a: RECEPCION recibe 403 en las rutas del panel de servicios, aun con datos válidos", opts, async () => {
  assert.equal((await http("/api/panel/servicios", { cookie: cookies.reception })).status, 403);
  const denied = await patch("limpieza", { priceCents: 1000 }, "reception");
  assert.equal(denied.status, 403);
  assert.equal((await patch("limpieza", { active: false }, "reception")).status, 403);
  assert.equal((await patch("no-existe", { priceCents: 1000 }, "reception")).status, 403);
  // La página del panel no se entrega a RECEPCION (redirige a /panel) ni a visitantes sin sesión (a /ingresar).
  // Con streaming Next responde 200 con un redirect en el cuerpo, así que se comprueba el destino y la ausencia del contenido.
  const intro = "Edita la información, duración y precio";
  const asReception = await http("/panel/servicios", { cookie: cookies.reception });
  assert.ok(!asReception.data.includes(intro));
  assert.ok(asReception.status >= 300 && asReception.status < 400 || /NEXT_REDIRECT|url=\/panel/.test(asReception.data));
  const anonymous = await http("/panel/servicios");
  assert.ok(!anonymous.data.includes(intro));
  assert.match(anonymous.response.headers.get("location") ?? anonymous.data, /\/ingresar/);
  const asAdmin = await http("/panel/servicios", { cookie: cookies.admin });
  assert.equal(asAdmin.status, 200);
  assert.ok(asAdmin.data.includes(intro));
  // Nada cambió.
  assert.equal((await http("/api/catalogo")).data.services.find((service) => service.id === "limpieza").priceCents, 13575);
});

test("T4a: un Origin inválido se rechaza en el panel de servicios igual que en el resto del panel", opts, async () => {
  const hostile = "https://otro.example.test";
  const rejected = await patch("limpieza", { priceCents: 999 }, "admin", { origin: hostile });
  assert.equal(rejected.status, 403);
  assert.match(rejected.data.error, /Origen/);
  assert.equal((await patch("limpieza", { priceCents: 999 }, "admin", { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
  // Mismo comportamiento que otra ruta de escritura del panel.
  const other = await http("/api/panel/mensajes", { method: "POST", body: {}, cookie: cookies.admin, origin: hostile });
  assert.equal(other.status, rejected.status);
  assert.equal(other.data.error, rejected.data.error);
  assert.equal((await http("/api/catalogo")).data.services.find((service) => service.id === "limpieza").priceCents, 13575);
});

test("T4a: validaciones del PATCH del panel por HTTP", opts, async () => {
  for (const body of [
    { priceCents: 12.5 }, { priceCents: -1 }, { priceCents: "100" }, { priceCents: 1_000_000_000 },
    { duration: 0 }, { duration: 481 }, { active: "yes" }, { name: "" }, { costCents: 5 }, {},
  ]) assert.equal((await patch("limpieza", body)).status, 400, JSON.stringify(body));
  assert.equal((await patch("no-existe", { priceCents: 100 })).status, 404);
  assert.equal((await http("/api/panel/servicios/limpieza", { method: "PATCH", body: {}, cookie: cookies.admin })).status, 400);
  const { data } = await http("/api/catalogo");
  assert.equal(data.services.find((service) => service.id === "limpieza").priceCents, 13575);
});
