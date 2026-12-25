import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { getRequestListener } from "@hono/node-server"
import { markOutside } from "./http/context.ts"
import { pageFromMain, sharedApi } from "./network.ts"
import { settingValues } from "./settings.ts"
import { createTunnel } from "./tunnelEngine.ts"

/*
 * The couriers' screen on mobile data. Its tunnel delivers visitors to a separate listener, the door below, which knows
 * only the routes of that screen. The door marks its connections as outside: they never count as this computer, whatever
 * their address or headers say.
 */
const routes = new Set(["POST /api/session", "DELETE /api/session", "POST /api/session/renew", "POST /api/password", "GET /api/health", "GET /api/events", "GET /api/queue", "POST /api/delivery"])

let door: Server | undefined
/** Listens only on this computer, for the tunnel program. */
export async function openDoor() {
  if (door) return (door.address() as AddressInfo).port
  const listener = getRequestListener(sharedApi(), { overrideGlobalObjects: false })
  const server = createServer((request, response) => {
    response.setHeader("strict-transport-security", "max-age=31536000")
    response.setHeader("x-robots-tag", "noindex, nofollow")
    const path = (request.url ?? "/").split("?")[0]
    const answer = (code: number, value: object) => response.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify(value))
    if (routes.has(request.method + " " + path)) void listener(request, response)
    // The first manager is never created from the internet.
    else if (request.method === "GET" && path === "/api/setup") answer(200, { needed: false })
    else if (["GET", "HEAD"].includes(request.method ?? "") && !path.startsWith("/api/")) pageFromMain(request, response)
    else answer(404, { error: "Não encontrado." })
  })
  server.on("connection", socket => markOutside(socket, "courier"))
  await new Promise<void>((ready, fail) => server.once("error", fail).listen(0, "127.0.0.1", ready))
  door = server
  return (server.address() as AddressInfo).port
}
function closeDoor() {
  door?.close()
  door?.closeAllConnections()
  door = undefined
}

const tunnel = createTunnel({ files: "tunnel", label: "Tunnel", example: "entregas", failed: "Não foi possível preparar o acesso dos entregadores.",
  target: async () => {
    const { COURIER_DOMAIN: host, NETWORK_DOMAIN: screens, STORE_DOMAIN: store, MANAGER_DOMAIN: managers, CLOUDFLARE_TOKEN: token } = await settingValues()
    return { host, on: true, token, clash: host && host === screens ? "Use um nome diferente do endereço das telas." : host && host === store ? "Use um nome diferente do endereço da loja." : host && host === managers ? "Use um nome diferente do endereço da gerência." : undefined }
  },
  door: { open: openDoor, port: () => door ? (door.address() as AddressInfo).port : undefined, close: closeDoor } })
export const { start: startTunnel, sync: syncTunnel, watch, status: tunnelStatus } = tunnel
