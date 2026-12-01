import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL;
if (!baseURL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL)) {
  throw new Error("Finance E2E must use the private local server started by scripts/verify-finance-e2e.mjs.");
}

export default defineConfig({
  testDir: ".",
  testMatch: "finance-operations.spec.ts",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    screenshot: "off",
    trace: "off",
    video: "off",
  },
});
