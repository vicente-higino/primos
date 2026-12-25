import type { Context, Hono } from "hono"
import type { HttpBindings } from "@hono/node-server"
import type { z } from "zod"
import type { employee } from "../access.ts"
import type { Access, Permission } from "../../src/permissions.ts"
import type { Station } from "../../src/domain.ts"
import type { Terminal } from "../../src/terminals.ts"

export type Env = {
  Bindings: HttpBindings
  Variables: {
    device: { id: string; station: Station | null; otherStations: Station[]; terminal: Terminal | null; outside: string | null; outsideLogin: string | null }
    staff: Awaited<ReturnType<typeof employee>>
    access: Access | null
    sessionHash: string
    audit: { actor?: string; deviceId: string }
  }
}
export type Api = Hono<Env>
export type RequestContext = Context<Env>
export const loopbackHosts = new Set(["127.0.0.1", "::1", "localhost"])
/** The internet doors: couriers see their own deliveries, managers what their role opens. */
export type Door = "courier" | "manager"
/** Connections that came through a tunnel. They reach this process from its own computer but are strangers. */
const tunneled = new WeakMap<object, Door>()
export const markOutside = (socket: object, door: Door) => { tunneled.set(socket, door) }
export const outside = (c: RequestContext) => c.env?.incoming && tunneled.get(c.env.incoming.socket)

export function peer(c: RequestContext) {
  const socket = c.env?.incoming?.socket
  // Never a loopback value. The header only separates login attempts by visitor.
  if (outside(c)) return "outside:" + (c.req.header("cf-connecting-ip") ?? "").slice(0, 45)
  // A connection from an address to itself comes from this computer, as when it opens its own network name.
  if (socket?.remoteAddress && socket.remoteAddress === socket.localAddress) return "127.0.0.1"
  return socket?.remoteAddress ?? "unknown"
}

/**
 * What the restaurant network may not do, since it can use plain HTTP and any screen on it may be open to everyone: the
 * server computer itself, and phones approved for the managers' address (owner request, 2026-12-25). Only for routes after
 * the login check, which is what refuses other phones.
 */
export const trusted = (c: RequestContext) => loopbackHosts.has(peer(c)) || outside(c) === "manager"

export class InputError extends Error {
  status: 400 | 403 | 409
  constructor(message = "Dados inválidos.", status: 400 | 403 | 409 = 400) {
    super(message)
    this.status = status
  }
}

export function forbidden(): never {
  throw new InputError("Esta tela ou função não permite esta operação.", 403)
}

/** Signed-in employee holding any of the given permissions. general: not on a dedicated terminal. */
export function operator(c: RequestContext, permission: Permission | Permission[], general = false) {
  const { device, staff, access } = c.var
  const allowed = [permission].flat().some(p => access?.[p])
  if (!staff || !access || !allowed || (general && device.terminal)) forbidden()
  return { staff, access, actor: staff.login, deviceId: device.id }
}

// Limit actual bytes, including requests without Content-Length. Never echo parser excerpts.
export async function readBounded(body: ReadableStream<Uint8Array> | null, limit = 1_000_000, tooLarge = "Os dados enviados passam do limite.") {
  const reader = body?.getReader()
  if (!reader) throw new InputError()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      reader.releaseLock()
      throw new InputError(tooLarge)
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

export function decodeJson(bytes: Buffer): unknown {
  try { return JSON.parse(bytes.toString("utf8")) }
  catch { throw new InputError() }
}

export async function readJson(c: RequestContext): Promise<unknown> {
  return decodeJson(await readBounded(c.req.raw.body))
}

// Objects strip unknown client fields. Dynamic option keys use explicit records.
export function parse<T>(schema: z.ZodType<T>, value: unknown, message?: string, status: 400 | 409 = 400): T {
  const result = schema.safeParse(value)
  if (!result.success) throw new InputError(message, status)
  return result.data
}
