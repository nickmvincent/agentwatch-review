import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./test/e2e",
  testMatch: "**/*.playwright.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // Use single worker to avoid resource contention with slow filesystem scans
  workers: 1,
  reporter: "html",
  use: {
    baseURL: "http://localhost:8800",
    trace: "on-first-retry",
    screenshot: "only-on-failure"
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] }
    }
  ],
  webServer: {
    command: "bun run src/standalone.ts",
    url: "http://localhost:8800/api/health",
    reuseExistingServer: false,
    timeout: 30000
  }
});
