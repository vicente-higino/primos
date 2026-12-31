import { getRequestListener } from "@hono/node-server"
import { createApp, jsonHeaders } from "./http/app.ts"
import { loopbackHosts } from "./http/context.ts"
import { ensureMenu } from "./menu.ts"
import { undoInterrupted } from "./restore.ts"
import { untilOpened } from "./trial.ts"
import { opened, closing } from "./lifetime.ts"
import { httpTestNetwork } from "./httpTestNetwork.ts"
import { closeStreams } from "./live.ts"
import { createServer as createHttpServer } from "node:http"
import { createServer as createHttpsServer } from "node:https"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, extname, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { db } from "./db.ts"
import { portTaken } from "./paths.ts"
import { storeAsset, storePage } from "./store/door.ts"
import type { IncomingMessage, ServerResponse } from "node:http"

const serverDirectory = dirname(fileURLToPath(import.meta.url))
const appDirectory = resolve(serverDirectory, "..")
const builtAppDirectory = resolve(appDirectory, "dist")
const port = Number(process.env.API_PORT ?? 3001)
const requestedHost = process.env.API_HOST ?? "127.0.0.1"
const tlsCertPath = process.env.API_TLS_CERT_PATH ? resolve(process.env.API_TLS_CERT_PATH) : ""
const tlsKeyPath = process.env.API_TLS_KEY_PATH ? resolve(process.env.API_TLS_KEY_PATH) : ""
if (Boolean(tlsCertPath) !== Boolean(tlsKeyPath)) throw new Error("Set both API_TLS_CERT_PATH and API_TLS_KEY_PATH")
const phoneTest = process.argv[2] === "--http-test"
if (tlsCertPath && (!existsSync(tlsCertPath) || !existsSync(tlsKeyPath))) {
  throw new Error("The configured TLS certificate or private key file does not exist")
}
const testNetwork = httpTestNetwork({
  host: requestedHost, loopback: loopbackHosts.has(requestedHost), tls: Boolean(tlsCertPath),
  flag: process.env.API_ALLOW_HTTP, phoneAddress: phoneTest ? process.argv[3] ?? "" : undefined,
})
const host = testNetwork && !phoneTest ? "127.0.0.1" : requestedHost
const testPort = phoneTest ? 8088 : port

const state = await db.serviceState.findUnique({ where: { id: 1 } })
if (!state) throw new Error("Run npm run db:import or npm run db:demo before starting the API.")
const demo = state.origin === "demo"
await undoInterrupted()
await ensureMenu()
// Before anything that prints, sends, charges or takes an order.
await untilOpened(host, port)

const app = createApp({
  demo, tls: Boolean(tlsCertPath),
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
  if (testNetwork && request.socket.localAddress === testNetwork.address && !testNetwork.allowedPeers.check(request.socket.remoteAddress ?? "")) {
    return send(response, 403, { error: "Acesso restrito à rede local" })
  }
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`)
  const path = url.pathname

  // The online store's own files, for the preview inside Gestão. They hold no data.
  if (request.method === "GET" && path.startsWith("/loja/")) {
    const page = path === "/loja/" ? await storePage() : null, file = page ? { body: Buffer.from(page), type: "text/html; charset=utf-8" } : await storeAsset(path)
    if (!file) return send(response, 404, { error: "Não encontrado." })
    response.writeHead(200, { "content-type": file.type, "content-length": file.body.length, "cache-control": "no-cache", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "SAMEORIGIN" })
    return void response.end(file.body)
  }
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
    send(response, 400, { error: "Endereço inválido." })
    return true
  }
  const candidate = resolve(builtAppDirectory, `.${decodedPath}`)
  if (candidate !== builtAppDirectory && !candidate.startsWith(`${builtAppDirectory}${sep}`)) {
    send(response, 403, { error: "Acesso negado." })
    return true
  }

  let filePath = candidate
  // A page from before an update asks for files that are gone. The start page in their place would look like a broken program.
  if (decodedPath.startsWith("/assets/") && !existsSync(candidate)) {
    send(response, 404, { error: "Não encontrado." })
    return true
  }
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

// Both listeners share the same Prisma client and SSE subscribers.
const phoneServer = testNetwork ? createHttpServer(handle) : undefined
server.once("error", (error: NodeJS.ErrnoException) => {
  console.error("Could not listen:", error.message)
  // Windows answers EACCES for a port that another program holds for itself.
  process.exit(error.code === "EADDRINUSE" || error.code === "EACCES" ? portTaken : 1)
})
server.listen(port, host, () => {
  if (testNetwork) phoneServer?.listen(testPort, testNetwork.address, () => {
    console.warn(`HTTP test only: http://${testNetwork.address}:${testPort} — unencrypted. Use fictional data on a trusted private network.`)
  })
  console.log(`Restaurant app listening on ${tlsCertPath ? "https" : "http"}://${host}:${port}`)
  console.log("PostgreSQL connected")
  opened()
})

function close() {
  closing()
  closeStreams()
  const listeners = phoneServer ? [server, phoneServer] : [server]
  void Promise.all(listeners.map(listener => new Promise<void>(resolveClose => {
    listener.close(() => resolveClose())
  }))).then(() => db.$disconnect())
}

process.once("SIGINT", close)
process.once("SIGTERM", close)
