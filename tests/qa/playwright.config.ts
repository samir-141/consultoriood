import { defineConfig } from "@playwright/test";

if (!process.env.QA_OUTPUT) throw new Error("Run node tests/qa/run.mjs to start the private QA server.");

export default defineConfig({
  testDir: "..", workers: 1, retries: 0, timeout: 35_000,
  reporter: [["./reporter.ts"]],
  outputDir: process.env.QA_OUTPUT,
  use: {
    baseURL: "http://127.0.0.1:3321", browserName: "chromium", serviceWorkers: "block",
    trace: "off", screenshot: "off", video: "off",
    launchOptions: { args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] },
    proxy: { server: "http://127.0.0.1:1", bypass: "127.0.0.1" },
  },
  projects: [
    { name: "QA", testMatch: /qa[\\/]baseline\.spec\.ts$/ },
    { name: "legacy-api", testMatch: /e2e[\\/]bugs\.spec\.ts$/,
      grep: /con fecha inválida|rechaza campos vacíos|rechaza teléfono inválido|expone minAdvanceMinutes|ningún slot disponible de hoy/ },
    { name: "legacy-ui", testMatch: /e2e[\\/]functionality\.spec\.ts$/,
      grep: /Regla de doctor único|Regla de 15 minutos/ },
    { name: "legacy-auth", testMatch: /e2e[\\/]audit-security-links\.spec\.ts$/,
      grep: /Protección bidireccional de enlaces/ },
    { name: "qa-audit", testMatch: /qa[\\/]audit-extra\.spec\.ts$/ },
  ],
});
