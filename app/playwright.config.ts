import { defineConfig } from "@playwright/test"

/** PRIMOS_FIXTURE_PORT lets several checkouts run at once. */
const port = Number(process.env.PRIMOS_FIXTURE_PORT ?? 5397)

export default defineConfig({
  testDir: "./tests/browser",
  outputDir: "./node_modules/.tmp/playwright-results",
  webServer: {
    command: "node tests/browser/serve.mjs",
    port, timeout: 120_000, stdout: "pipe",
  },
  use: { screenshot: "on", baseURL: "http://127.0.0.1:" + port },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { viewport: { width: 375, height: 720 }, isMobile: true, hasTouch: true } },
  ],
})
