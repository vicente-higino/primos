import { defineConfig } from "@playwright/test"
import { liveFolder, livePorts } from "./tests/live/ports"

// Flows that need the API and PostgreSQL. Point DATABASE_URL at a fresh, migrated verify_* database and set
// PRIMOS_TEST=1; tests/live/serve.ts refuses anything else. Projects share one database, so they run one at a time.
export default defineConfig({
  ...(process.env.PRIMOS_SHIFT === "1" ? { testMatch: "**/shift.spec.ts" } : { testIgnore: "**/shift.spec.ts" }),
  testDir: "./tests/live",
  outputDir: "./" + liveFolder + "-results",
  workers: 1,
  timeout: 30_000,
  webServer: {
    command: "node tests/live/serve.ts",
    // Ready once Vite answers and proxies to the API, not merely when the port opens.
    url: `http://127.0.0.1:${livePorts.web}/api/health`, timeout: 180_000, stdout: "pipe", reuseExistingServer: false,
  },
  use: { screenshot: "on", baseURL: "http://127.0.0.1:" + livePorts.web },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { viewport: { width: 375, height: 720 }, isMobile: true, hasTouch: true } },
  ],
})
