import { Hono } from "hono"
import { terminals } from "../../src/terminals.ts"

export function jsonHeaders(tls: boolean) {
  return {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "SAMEORIGIN",
    ...(tls ? { "strict-transport-security": "max-age=31536000" } : {}),
  }
}

export function createApp(options: { demo: boolean; tls: boolean; checkDatabase: () => Promise<unknown> }) {
  const app = new Hono()
  const headers = jsonHeaders(options.tls)
  app.onError((_, c) => c.json({ error: "Serviço temporariamente indisponível" }, 503, headers))
  app.get("/api/health", async c => {
    await options.checkDatabase()
    return c.json({ ok: true, database: "connected", demo: options.demo, terminals }, 200, headers)
  })
  return app
}
