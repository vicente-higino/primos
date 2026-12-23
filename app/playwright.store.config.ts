import { defineConfig } from "@playwright/test"
import { folder, ports } from "./tests/store/ports"

// The online store and the screens that run it, against the real server. Point DATABASE_URL at a fresh, migrated verify_*
// database, set PRIMOS_TEST=1 and run npm run build first. Passkeys need localhost, not 127.0.0.1.
export default defineConfig({
  testDir: "./tests/store", outputDir: "./" + folder + "-results", workers: 1, timeout: 40_000,
  webServer: { command: "node tests/store/serve.ts", url: `http://localhost:${ports.store}/api/store/menu`, timeout: 60_000, stdout: "pipe", reuseExistingServer: false },
  use: { baseURL: "http://localhost:" + ports.store, screenshot: "only-on-failure", locale: "pt-BR", timezoneId: "America/Sao_Paulo" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true } },
  ],
})
