import { defineConfig } from "@playwright/test";

// A real device build with an in-WebView SQLite backend, not a localhost Worker.
export default defineConfig({
  testDir: "./tests/device-ui",
  globalSetup: "./tests/device-ui/build.ts",
  workers: 2,
  timeout: 35_000,
  outputDir: "test-results/device",
  use: {
    locale: "ru-RU", timezoneId: "Europe/Astrakhan", isMobile: true, hasTouch: true,
    viewport: { width: 360, height: 720 }, reducedMotion: "reduce", serviceWorkers: "block",
    baseURL: "https://localhost", actionTimeout: 7000, screenshot: "only-on-failure",
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined },
  },
});
