import { getRequestListener } from "@hono/node-server"
import { createApp, jsonHeaders } from "./http/app.ts"
import { loopbackHosts } from "./http/context.ts"
import { ensureMenu } from "./menu.ts"
import { BlockList } from "node:net"
import { networkInterfaces } from "node:os"
import { closeStreams } from "./live.ts"
import { createServer as createHttpServer } from "node:http"
import { createServer as createHttpsServer } from "node:https"
import { createHash, randomInt } from "node:crypto"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, extname, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { db } from "./db.ts"
import type { IncomingMessage, ServerResponse } from "node:http"

const serverDirectory = dirname(fileURLToPath(import.meta.url))
const appDirectory = resolve(serverDirectory, "..")
const builtAppDirectory = resolve(appDirectory, "dist")
const port = Number(process.env.API_PORT ?? 3001)
const host = process.env.API_HOST ?? "127.0.0.1"
const tlsCertPath = process.env.API_TLS_CERT_PATH ? resolve(process.env.API_TLS_CERT_PATH) : ""
const tlsKeyPath = process.env.API_TLS_KEY_PATH ? resolve(process.env.API_TLS_KEY_PATH) : ""
const isLoopback = loopbackHosts.has(host)
if (Boolean(tlsCertPath) !== Boolean(tlsKeyPath)) throw new Error("Set both API_TLS_CERT_PATH and API_TLS_KEY_PATH")
const testHost = process.argv[2] === "--http-test" ? process.argv[3] : undefined
const allowedPeers = new BlockList()
if (testHost) {
  const lan = Object.values(networkInterfaces()).flat().find(item => item?.address === testHost && item.family === "IPv4")
  if (!lan?.cidr || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(testHost)
    || tlsCertPath || !isLoopback) {
    throw new Error("HTTP phone testing requires a private IPv4 interface and a loopback API.")
  }
  allowedPeers.addSubnet(testHost, Number(lan.cidr.split("/")[1]))
}
if (!isLoopback && (!tlsCertPath || !tlsKeyPath)) {
  throw new Error("LAN binding requires trusted TLS files. Set API_TLS_CERT_PATH and API_TLS_KEY_PATH before using a non-loopback API_HOST.")
}
if (tlsCertPath && (!existsSync(tlsCertPath) || !existsSync(tlsKeyPath))) {
  throw new Error("The configured TLS certificate or private key file does not exist")
}
const pairingCode = String(randomInt(0, 100_000_000)).padStart(8, "0")
const pairingCodeHash = createHash("sha256").update(pairingCode).digest()

const state = await db.serviceState.findUnique({ where: { id: 1 } })
if (!state) throw new Error("Run npm run db:import or npm run db:demo before starting the API.")
const demo = state.origin === "demo"
await ensureMenu()

const app = createApp({
  demo, pairingCodeHash, tls: Boolean(tlsCertPath),
  checkDatabase: () => db.serviceState.findUniqueOrThrow({ where: { id: 1 } }),
})
const handleHono = getRequestListener(app.fetch, { overrideGlobalObjects: false })

function send(response: ServerResponse, statusCode: number, value: unknown): void {
  const body = JSON.stringify(value)
  response.writeHead(statusCode, {
    ...jsonHeaders(Boolean(tlsCertPath)),
    "content-length": Buffer.byteLength(body),
  })
  response.end(body)
}

const serverHandler = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
  if (testHost && request.socket.localAddress === testHost && !allowedPeers.check(request.socket.remoteAddress ?? "")) {
    return send(response, 403, { error: "Acesso restrito à rede local" })
  }
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`)
  const path = url.pathname

  if ((request.method === "GET" || request.method === "HEAD") && !path.startsWith("/api/")) {
    const staticResponse = serveBuiltApp(request, response, path)
    if (staticResponse) return
  }

  return handleHono(request, response)
}

function serveBuiltApp(request: IncomingMessage, response: ServerResponse, requestPath: string): boolean {
  const indexPath = resolve(builtAppDirectory, "index.html")
  if (!existsSync(indexPath)) return false

  let decodedPath
  try {
    decodedPath = decodeURIComponent(requestPath)
  } catch {
    send(response, 400, { error: "Invalid URL path" })
    return true
  }
  const candidate = resolve(builtAppDirectory, `.${decodedPath}`)
  if (candidate !== builtAppDirectory && !candidate.startsWith(`${builtAppDirectory}${sep}`)) {
    send(response, 403, { error: "Forbidden" })
    return true
  }

  let filePath = candidate
  if (!existsSync(filePath) || !statSync(filePath).isFile()) filePath = indexPath
  const contentTypes: Record<string, string> = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
  }
  const body = readFileSync(filePath)
  response.writeHead(200, {
    "content-type": contentTypes[extname(filePath)] ?? "application/octet-stream",
    "content-length": body.length,
    "cache-control": filePath === indexPath ? "no-cache" : "public, max-age=3600",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "SAMEORIGIN",
    ...(tlsCertPath ? { "strict-transport-security": "max-age=31536000" } : {}),
  })
  response.end(request.method === "HEAD" ? undefined : body)
  return true
}

function handle(request: IncomingMessage, response: ServerResponse) {
  void serverHandler(request, response).catch(() => {
    if (response.headersSent) response.destroy()
    else send(response, 503, { error: "Serviço temporariamente indisponível" })
  })
}

const server = tlsCertPath
  ? createHttpsServer({ cert: readFileSync(tlsCertPath), key: readFileSync(tlsKeyPath) }, handle)
  : createHttpServer(handle)

// Both listeners share the same Prisma client, pairing session and SSE subscribers.
const phoneServer = testHost ? createHttpServer(handle) : undefined
server.listen(port, host, () => {
  phoneServer?.listen(8088, testHost, () => console.log(`Phone (HTTP test only): http://${testHost}:8088`))
  console.log(`Restaurant app listening on ${tlsCertPath ? "https" : "http"}://${host}:${port}`)
  console.log("PostgreSQL connected")
  console.log(`Pairing code for this server session: ${pairingCode}`)
})

function close() {
  closeStreams()
  const listeners = phoneServer ? [server, phoneServer] : [server]
  void Promise.all(listeners.map(listener => new Promise<void>(resolveClose => {
    listener.close(() => resolveClose())
  }))).then(() => db.$disconnect())
}

process.once("SIGINT", close)
process.once("SIGTERM", close)
