import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { getRequestListener } from "@hono/node-server"
import { visitor } from "./cloudflareAccess.ts"
import { markOutside } from "./http/context.ts"
import { pageFromMain, sharedApi } from "./network.ts"
import { settingValues } from "./settings.ts"
import { createTunnel } from "./tunnelEngine.ts"

/*
 * The whole staff app away from the restaurant, for roles with remote.access (owner request, 2026-12-25). Three locks,
 * each enough to refuse: Cloudflare Access signs every request after a code sent by e-mail, checked here; a manager
 * approves the phone for one login; and the role is read again on every request. Its own listener and tunnel, never shared.
 */
/** Nobody signs in for these, or they would turn a phone into something that belongs inside. */
const refused = (path: string) => path === "/api/setup" || path === "/api/open" || path === "/api/device/dedicate" || path.startsWith("/api/print-agent")

let door: Server | undefined
async function openDoor() {
  if (door) return (door.address() as AddressInfo).port
  const listener = getRequestListener(sharedApi(), { overrideGlobalObjects: false })
  const server = createServer(async (request, response) => {
    response.setHeader("strict-transport-security", "max-age=31536000")
    response.setHeader("x-robots-tag", "noindex, nofollow")
    const answer = (code: number, value: object) => response.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify(value))
    try {
      const { MANAGER_TEAM: team, MANAGER_AUDIENCE: audience } = await settingValues()
      const token = request.headers["cf-access-jwt-assertion"]
      const who = team && audience ? await visitor(typeof token === "string" ? token : undefined, team, audience) : null
      // Not 401: the app would take it for a revoked phone and forget its registration.
      if (!who) return void answer(403, { error: "Confirme seu e-mail de novo: recarregue a página." })
      const path = (request.url ?? "/").split("?")[0]
      if (path.startsWith("/api/")) {
        // Judge the address as the routes will read it: "/api/./setup" and "/api/%73etup" are the same place there.
        let plain = ""
        try { plain = decodeURIComponent(new URL(path, "http://localhost").pathname) } catch { /* Refused below. */ }
        if (request.method === "GET" && plain === "/api/setup") return void answer(200, { needed: false })
        if (!plain.startsWith("/api/") || refused(plain)) return void answer(404, { error: "Não encontrado." })
        // The live connection can stay open for days. It ends with the visit Cloudflare allowed.
        const end = setTimeout(() => response.destroy(), Math.min(who.until - Date.now(), 2 ** 31 - 1))
        response.once("close", () => clearTimeout(end))
        return void await listener(request, response)
      }
      if (!["GET", "HEAD"].includes(request.method ?? "")) return void answer(404, { error: "Não encontrado." })
      pageFromMain(request, response)
    } catch {
      if (response.headersSent) response.destroy()
      else answer(503, { error: "Serviço temporariamente indisponível" })
    }
  })
  server.on("connection", socket => markOutside(socket, "manager"))
  await new Promise<void>((ready, fail) => server.once("error", fail).listen(0, "127.0.0.1", ready))
  door = server
  return (server.address() as AddressInfo).port
}
function closeDoor() {
  door?.close()
  door?.closeAllConnections()
  door = undefined
}

const tunnel = createTunnel({ files: "manager-tunnel", label: "Manager tunnel", example: "gestao", failed: "Não foi possível preparar o acesso da gerência.",
  target: async () => {
    const { MANAGER_DOMAIN: host, MANAGER_TEAM: team, MANAGER_AUDIENCE: audience, NETWORK_DOMAIN: screens, COURIER_DOMAIN: couriers, STORE_DOMAIN: store, CLOUDFLARE_TOKEN: token } = await settingValues()
    const clash = !host ? undefined : host === screens ? "Use um nome diferente do endereço das telas." : host === couriers ? "Use um nome diferente do endereço dos entregadores."
      : host === store ? "Use um nome diferente do endereço da loja." : !team || !audience ? "Informe a equipe e o código AUD do Cloudflare Access. Sem eles o endereço fica fechado." : undefined
    return { host, on: true, token, clash }
  },
  door: { open: openDoor, port: () => door ? (door.address() as AddressInfo).port : undefined, close: closeDoor } })
export const { start: startManagerTunnel, sync: syncManagerTunnel, watch: watchManagerTunnel, status: managerTunnelStatus } = tunnel
