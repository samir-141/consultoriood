import { defineConfig, devices } from "@playwright/test";

const LOCAL_TEST_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function resolveExternalBaseURL(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      `PLAYWRIGHT_BASE_URL inválida ("${trimmed}"). Debe ser una URL http(s) local (localhost, 127.0.0.1 o [::1]).`,
    );
  }

  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    || parsed.username
    || parsed.password
    || !LOCAL_TEST_HOSTS.has(parsed.hostname.toLowerCase())
  ) {
    throw new Error(
      `PLAYWRIGHT_BASE_URL rechazada ("${trimmed}"): solo se permiten hosts locales de prueba (localhost, 127.0.0.1, [::1]) para impedir ejecutar pruebas contra producción.`,
    );
  }

  return parsed.origin;
}

const externalBaseURL = resolveExternalBaseURL(process.env.PLAYWRIGHT_BASE_URL);

export default defineConfig({
  testDir: "./tests/e2e",
  testIgnore: ["**/finance-operations.spec.ts"],
  timeout: 30000,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [["list"], ["json", { outputFile: "test-results/results.json" }]],
  use: {
    baseURL: externalBaseURL || "http://127.0.0.1:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: externalBaseURL
    ? undefined
    : {
        command: "npm.cmd run dev -- -p 3000",
        url: "http://127.0.0.1:3000/api/catalogo",
        reuseExistingServer: false,
        timeout: 60000,
        env: { ...process.env, DENTAL_DEMO_MODE: "true" },
      },
});
