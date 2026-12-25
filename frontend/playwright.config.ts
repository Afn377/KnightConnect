import { defineConfig, devices } from "@playwright/test";

const python = process.env.E2E_PYTHON || "python";

/**
 * Runs the real app: Django on :8000 with a fresh database of demo data, and the built
 * frontend on :3000. Build first with `npm run build`, then run `npm run test:e2e`.
 */
export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  // The tests share one database, so they run one at a time.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3000",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `bash e2e/start-backend.sh ${python}`,
      url: "http://localhost:8000/api/health/",
      timeout: 120_000,
    },
    { command: "npm run start", url: "http://localhost:3000", timeout: 60_000 },
  ],
});
