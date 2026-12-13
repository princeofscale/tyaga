import { defineConfig } from "@playwright/test";

const visualMode = process.env.TYAGA_PLAYWRIGHT_MODE === "visual";
const visualSpecs = ["**/design.spec.ts", "**/visual-extra.spec.ts"];

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: visualMode ? 90000 : 45000,
  fullyParallel: false,
  reporter: process.env.CI
    ? [["html", { open: "never" }], ["github"], ["./scripts/e2e-artifact-reporter.mjs"]]
    : "list",
  use: {
    baseURL: visualMode ? "http://127.0.0.1:5686" : "http://localhost:5173",
    browserName: "chromium",
    locale: "ru-RU",
    timezoneId: visualMode ? "Europe/Saratov" : "Europe/Amsterdam",
    viewport: { width: 1440, height: 1080 },
    reducedMotion: "reduce",
    // A missing locator should not consume an entire long scenario timeout in CI.
    ...(process.env.CI ? { actionTimeout: 10_000, navigationTimeout: 30_000 } : {}),
    // Сервис-воркер включается только в сценарии офлайна (offline-and-set-prefill.spec.ts).
    serviceWorkers: "block",
    trace: "retain-on-failure",
    video: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? {
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
          args: ["--no-sandbox"],
        }
      : {},
  },
  projects: visualMode
    ? [
        {
          name: "visual",
          testMatch: visualSpecs,
        },
      ]
    : [
        {
          name: "app",
          testIgnore: visualSpecs,
        },
      ],
  webServer: visualMode
    ? [
        {
          command: "npx vite preview --strictPort --port 5686 --host 127.0.0.1",
          url: "http://127.0.0.1:5686",
          reuseExistingServer: false,
          timeout: 60000,
        },
      ]
    : [
        {
          command: process.env.CI
            ? "rm -rf .wrangler/e2e && npx wrangler d1 migrations apply DB --local --persist-to .wrangler/e2e && npm run preview:server -- --port 8787 --persist-to .wrangler/e2e"
            : "npx wrangler d1 migrations apply DB --local --persist-to .wrangler/e2e && npm run preview:server -- --port 8787 --persist-to .wrangler/e2e",
          url: "http://localhost:8787/api/auth/session",
          reuseExistingServer: !process.env.CI,
          timeout: 60000,
        },
        {
          command: "npx vite preview --port 5173 --host 0.0.0.0",
          url: "http://localhost:5173",
          reuseExistingServer: !process.env.CI,
          timeout: 60000,
        },
      ],
  outputDir: visualMode ? "test-results/visual" : "test-results/playwright",
});
