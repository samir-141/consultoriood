import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const vault = path.join(root, "project-management/architecture-vault");
const files = ["app", "lib", "config"].flatMap(dir =>
  fs.readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" })
    .map(file => dir + "/" + file.replaceAll("\\", "/"))
    .filter(file => /\.(tsx?|css)$/.test(file))
).sort();
const modules = new Map();

function note(file) {
  const folder = file.startsWith("app/api/") ? "APIs" : file.startsWith("lib/") ? "Backend" : "Frontend";
  const name = file.replace(/\.[^.]+$/, "").replaceAll("/", " · ").replace(/[\[\]]/g, "");
  return folder + "/" + name;
}

function link(file) {
  return "[[" + note(file) + "|" + file + "]]";
}

function write(name, body) {
  const target = path.join(vault, name + ".md");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, body.trimEnd() + "\n");
}

for (const file of files) {
  const source = fs.readFileSync(path.join(root, file), "utf8");
  const imports = new Set();
  const packages = new Set();
  const methods = [];
  if (!file.endsWith(".css")) {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
    for (const node of ast.statements) {
      if (ts.isFunctionDeclaration(node) && node.name && /^(GET|POST|PUT|PATCH|DELETE|HEAD)$/.test(node.name.text)) methods.push(node.name.text);
      if (!(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) || !node.moduleSpecifier) continue;
      const spec = node.moduleSpecifier.text;
      if (!(spec.startsWith(".") || spec.startsWith("@/"))) {
        packages.add(spec);
        continue;
      }
      const base = spec.startsWith("@/") ? spec.slice(2) : path.posix.join(path.posix.dirname(file), spec);
      const dependency = [base, base + ".ts", base + ".tsx", base + "/index.ts"].find(p => files.includes(p));
      if (dependency) imports.add(dependency);
    }
  }
  modules.set(file, { source, imports, packages, methods, incoming: [] });
}
for (const [file, mod] of modules) {
  for (const dependency of mod.imports) modules.get(dependency).incoming.push(file);
}

const handlers = files.filter(f => f.startsWith("app/api/") && f.endsWith("/route.ts"));
const pages = files.filter(f => f.endsWith("/page.tsx"));
const route = f => "/" + f.split("/").slice(1, -1).join("/");
const calls = new Map();
for (const file of files.filter(f => !f.startsWith("app/api/"))) {
  const literals = [...modules.get(file).source.matchAll(/(["'`])(\/api\/[^"'`\n]*?)\1/g)]
    .map(m => m[2].split("?")[0].replace(/\$\{[^}]+\}/g, ":param"));
  calls.set(file, handlers.filter(f => literals.includes(route(f).replace(/\[[^\]]+\]/g, ":param"))));
}
const cycles = new Set();
function walk(file, chain, visited) {
  if (chain.includes(file)) {
    const cycle = chain.slice(chain.indexOf(file));
    const rotations = cycle.map((_, i) => [...cycle.slice(i), ...cycle.slice(0, i)].join(" → "));
    cycles.add(rotations.sort()[0]);
    return;
  }
  if (visited.has(file)) return;
  for (const dependency of modules.get(file).imports) walk(dependency, [...chain, file], visited);
  visited.add(file);
}
const visited = new Set();
for (const file of files) walk(file, [], visited);

for (const [file, mod] of modules) {
  const lines = ["# " + file, "", "[[Index]]", ""];
  if (handlers.includes(file) || pages.includes(file)) lines.push("Ruta `" + route(file) + "` " + mod.methods.join(", "), "");
  if (mod.imports.size) lines.push("Importa " + [...mod.imports].map(link).join(", "), "");
  if (mod.incoming.length) lines.push("Importado por " + mod.incoming.map(link).join(", "), "");
  if (mod.packages.size) lines.push("Imports de plataforma o paquetes " + [...mod.packages].map(p => "`" + p + "`").join(", "), "");
  if (calls.get(file)?.length) lines.push("Referencias a rutas " + calls.get(file).map(link).join(", "), "");
  write(note(file), lines.join("\n"));
}
const tables = [];
for (const file of ["lib/schema.ts", "lib/clinical-schema.ts", "lib/payment-schema.ts"]) {
  const definitions = modules.get(file).source.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)\s*\(([\s\S]*?)\);/gi);
  for (const [, name, body] of definitions) {
    const refs = [...body.matchAll(/(\w+)\s+(?:text|integer|uuid)\b[^,\n]*?REFERENCES (\w+)\((\w+)\)/gi)];
    tables.push("| `" + name + "` | " + refs.map(([, col, table, id]) => "`" + col + " → " + table + "." + id + "`").join(", ") + " | " + link(file) + " |");
  }
}
write("Database/Modelo", "# Modelo relacional\n\n[[Index]] · " + link("lib/db.ts") + "\n\n| Tabla | Claves foráneas declaradas | Definición |\n|---|---|---|\n" + tables.join("\n"));
const fanIn = [...modules].sort((a, b) => b[1].incoming.length - a[1].incoming.length);
write("Dependencies/Imports", "# Dependencias estáticas\n\n[[Index]]\n\n" +
  (cycles.size ? "Ciclos detectados\n\n" + [...cycles].join("\n") : "El recorrido de imports internos estáticos no detectó ciclos.") +
  "\n\n## Módulos con más consumidores directos\n\n" + fanIn.slice(0, 10).map(([f, m]) => "- " + link(f) + " (" + m.incoming.length + ")").join("\n") +
  "\n\n## Sin importador interno detectado\n\nLas convenciones de Next.js cargan páginas, rutas y layouts sin un import explícito. La lista también incluye estilos y módulos que necesitan revisión manual antes de considerarlos código muerto.\n\n" +
  fanIn.filter(([, m]) => !m.incoming.length).map(([f]) => "- " + link(f)).join("\n"));
write("Flows/Consumidores", "# Consumidores de API\n\n[[Index]]\n\nReferencias literales de módulos a rutas. Las URLs construidas por concatenación, los enlaces de descarga compuestos y los consumidores externos requieren comprobación manual.\n\n" +
  [...calls].filter(([, routes]) => routes.length).map(([f, routes]) => "- " + link(f) + " → " + routes.map(link).join(", ")).join("\n"));
write("Flows/FlujosDeInformacion", [
  "# Flujos de información y puntos críticos",
  "",
  "[[Index]] · [[Database/Modelo]] · [[Flows/Consumidores]] · [[Dependencies/AcoplamientoYCobertura]]",
  "",
  "## Flujo de reserva, confirmación y cola de mensajes",
  "",
  "```mermaid",
  "flowchart LR",
  '  U["Paciente (/reservar)"] -->|"GET /api/disponibilidad*"| S["lib/scheduling.ts"]',
  '  U -->|"GET /api/reniec"| R["app/api/reniec/route.ts"]',
  '  U -->|"POST /api/reservas (Idempotency-Key)"| S',
  '  S -->|"EXCLUDE gist + hold 10m"| DB[("PGlite / Postgres")]',
  '  U -->|"POST /api/reservas/[token] (/mi-cita/[token])"| S',
  '  S -->|"CONFIRMED -> whatsapp_jobs"| DB',
  '  Rec["Recepción (/panel/mensajes)"] -->|"GET/POST /api/panel/mensajes"| DB',
  "```",
  "",
  "## Flujo clínico, asignaciones y pagos manuales",
  "",
  "```mermaid",
  "flowchart TD",
  '  Staff["Personal (/ingresar)"] -->|"POST /api/sesion"| Auth["lib/auth.ts"]',
  '  Auth -->|"Cookie HttpOnly dental_session"| DB[("users + sessions")]',
  '  Rec["Recepción / Admin (/panel/citas, /panel/pacientes)"] -->|"POST /api/panel/asignaciones"| DB',
  '  Od["Odontólogo / Admin (/panel/clinica)"] -->|"GET/POST /api/panel/clinica/[id]"| Clin["lib/clinical.ts"]',
  '  Clin -->|"requireAssignment + clinical_audit"| DB',
  '  Rec -->|"GET/POST /api/panel/pagos"| Pay["lib/payments.ts"]',
  '  Pay -->|"balances + manual_payment_events"| DB',
  "```",
  "",
  "## Puntos críticos del sistema",
  "",
  "- **Exclusión de solapamientos y retenciones:** [[Backend/lib · schema|lib/schema.ts]] (`EXCLUDE USING gist` en `appointments` y `agenda_blocks`), [[Backend/lib · scheduling|lib/scheduling.ts]].",
  "- **Autenticación y modo demo:** [[Backend/lib · auth|lib/auth.ts]], [[Backend/lib · db|lib/db.ts]], [[APIs/app · api · sesion · route|app/api/sesion/route.ts]].",
  "- **Consulta externa de identidad:** [[APIs/app · api · reniec · route|app/api/reniec/route.ts]], [[Frontend/app · components · reniec-lookup|app/components/reniec-lookup.ts]].",
  "- **Aislamiento clínico y auditoría:** [[Backend/lib · clinical|lib/clinical.ts]], [[Backend/lib · clinical-files|lib/clinical-files.ts]].",
  "- **Integridad de saldos y comprobantes:** [[Backend/lib · payments|lib/payments.ts]].",
].join("\n"));

const testFiles = fs.existsSync(path.join(root, "tests/e2e"))
  ? fs.readdirSync(path.join(root, "tests/e2e"), { recursive: true, encoding: "utf8" })
    .filter(f => /\.(ts|mjs)$/.test(f))
    .map(f => "tests/e2e/" + f.replaceAll("\\", "/"))
  : [];
const testSources = ["scripts/verify-local.mjs", ...testFiles]
  .filter(f => fs.existsSync(path.join(root, f)))
  .map(f => ({ file: f, text: fs.readFileSync(path.join(root, f), "utf8") }));
const endpointCoverage = handlers.map(h => {
  const apiRoute = route(h).replace(/\[[^\]]+\]/g, "");
  const matched = testSources.filter(t => t.text.includes(apiRoute)).map(t => "`" + t.file + "`");
  return "| `" + route(h) + "` | " + (matched.length ? matched.join(", ") : "Sin referencia directa detectada en suites base") + " |";
});
const largestModules = [...modules.entries()]
  .map(([f, m]) => ({ file: f, lines: m.source.split(/\r?\n/).length, fanIn: m.incoming.length, fanOut: m.imports.size }))
  .sort((a, b) => (b.fanIn + b.fanOut) - (a.fanIn + a.fanOut) || b.lines - a.lines)
  .slice(0, 12);
write("Dependencies/AcoplamientoYCobertura", `# Acoplamiento y cobertura de pruebas

[[Index]] · [[Dependencies/Imports]] · [[Flows/FlujosDeInformacion]]

## Módulos con mayor acoplamiento o tamaño

| Módulo | Líneas | Entrantes (fan-in) | Salientes (fan-out) |
|---|---:|---:|---:|
${largestModules.map(m => `| ${link(m.file)} | ${m.lines} | ${m.fanIn} | ${m.fanOut} |`).join("\n")}

## Cobertura estática de endpoints en suites base

| Endpoint | Referencias en \`scripts/verify-local.mjs\` y \`tests/e2e/*\` |
|---|---|
${endpointCoverage.join("\n")}`);

write("Index", "# Arquitectura del consultorio\n\n[[Database/Modelo|Modelo]] · [[Dependencies/Imports|Imports]] · [[Dependencies/AcoplamientoYCobertura|Acoplamiento y Cobertura]] · [[Flows/Consumidores|Consumidores]] · [[Flows/FlujosDeInformacion|Flujos de Información]]\n\n" +
  "Mapa extraído de `app/`, `lib/` y `config/`. Regenerar desde la raíz con `node scripts/update-architecture-vault.mjs`. Tras renombrar o retirar módulos, revisar sus notas anteriores.\n\n" +
  "## Páginas\n\n" + pages.map(f => "- `" + route(f) + "` " + link(f)).join("\n") +
  "\n\n## Endpoints\n\n" + handlers.map(f => "- `" + modules.get(f).methods.join(", ") + " " + route(f) + "` " + link(f)).join("\n"));
