import { fork, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
if ((await readdir(root)).some(name => /^\.env(?:$|\.(?:local|production)(?:$|\.))/.test(name))) {
  throw new Error("Use a QA checkout without Next environment files.");
}
const temporary = await mkdtemp(join(tmpdir(), "dental-independent-qa-"));
const env = {
  NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", CI: "1",
  DENTAL_DEMO_MODE: "true",
  DENTAL_DATA_DIR: join(temporary, "postgres"), QA_OUTPUT: join(temporary, "output"),
};
for (const key of ["PATH", "TEMP", "TMP", "SystemRoot", "LOCALAPPDATA", "USERPROFILE", "HOME", "COMSPEC", "PATHEXT"]) {
  if (process.env[key]) env[key] = process.env[key];
}
const options = { cwd: root, env, windowsHide: true };
const server = fork(join(here, "server.mjs"), { ...options, execArgv: [], stdio: ["ignore", "ignore", "ignore", "ipc"] });
const exited = once(server, "exit");
try {
  await Promise.race([once(server, "message"), exited.then(() => { throw new Error("Own server failed to start. Check local build and port 3321."); })]);
  const args = [join(root, "node_modules/@playwright/test/cli.js"), "test", "--config", join(here, "playwright.config.ts")];
  // Accept only a test-title filter. Never accept a base URL, port, or external server.
  if (process.argv[2]) args.push("--grep", process.argv[2]);
  const runner = spawn(process.execPath, args, { ...options, stdio: ["ignore", "inherit", "inherit"] });
  const [code] = await once(runner, "exit");
  process.exitCode = code ?? 1;
} finally {
  if (server.exitCode === null && server.signalCode === null) server.kill();
  await exited;
  await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
