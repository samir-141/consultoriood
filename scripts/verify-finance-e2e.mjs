import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const temporary = await mkdtemp(join(tmpdir(), "dental-finance-e2e-"));
const probe = createServer();
probe.listen(0, "127.0.0.1");
await once(probe, "listening");
const { port } = probe.address();
await new Promise((resolveClose, reject) => probe.close(error => error ? reject(error) : resolveClose()));
const baseURL = `http://127.0.0.1:${port}`;
const env = {
  ...process.env,
  NODE_ENV: "production",
  NEXT_TELEMETRY_DISABLED: "1",
  DENTAL_DEMO_MODE: "true",
  DENTAL_DATA_DIR: join(temporary, "postgres"),
  PLAYWRIGHT_BASE_URL: baseURL,
  TRUSTED_PROXY_HEADERS: "true",
};
const next = join(root, "node_modules", "next", "dist", "bin", "next");
const playwright = join(root, "node_modules", "@playwright", "test", "cli.js");
const server = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
  cwd: root, env, windowsHide: true, stdio: "ignore",
});
let serverExit;
const ended = once(server, "exit").then(([code, signal]) => { serverExit = { code, signal }; });
try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (serverExit) break;
    try { if ((await fetch(`${baseURL}/api/catalogo`)).ok) { ready = true; break; } }
    catch { /* next start is still warming up */ }
    await delay(250);
  }
  if (!ready) throw new Error("Private next start did not become ready on its temporary database.");
  const args = [playwright, "test", "--config", "tests/e2e/finance-operations.config.ts"];
  if (process.argv[2]) args.push("--grep", process.argv[2]);
  const runner = spawn(process.execPath, args, {
    cwd: root, env, windowsHide: true, stdio: "inherit",
  });
  const [code] = await once(runner, "exit");
  if (code !== 0) process.exitCode = code ?? 1;
} finally {
  if (!serverExit) {
    server.kill();
    await ended;
  }
  await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
