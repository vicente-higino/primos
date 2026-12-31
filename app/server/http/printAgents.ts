import { createHash, randomBytes } from "node:crypto"
import { networkInterfaces } from "node:os"
import { z } from "zod"
import { privateIPv4, type PrintAgent, type WindowsQueue } from "../../src/printing.ts"
import { db } from "../db.ts"
import { agentInfo, agentOnline, dropAgent, finishJob, nextJob, takeJob } from "../printing/agents.ts"
import { queueList, usableQueues } from "../printing/discovery.ts"
import { installer } from "../printing/installer.ts"
import { key } from "./common.ts"
import { decodeJson, InputError, operator, parse, readBounded, readJson, type Api, type RequestContext } from "./context.ts"

const hash = (value: string) => createHash("sha256").update(value).digest("hex")
const secret = () => randomBytes(32).toString("base64url")
const body = async (c: RequestContext) => decodeJson(await readBounded(c.req.raw.body, 64_000))
const jobId = z.uuid()
const enrollment = z.strictObject({ code: z.string().regex(/^[\w-]{43}$/) })
const startup = z.enum(["boot", "login"])
const poll = z.strictObject({ queues: queueList.max(50).optional(),
  info: z.strictObject({ version: z.int().min(1).max(9999), startup, spooler: z.boolean() }).optional() })
const result = z.strictObject({ result: z.enum(["sent", "incompatible", "offline", "attention", "unavailable", "uncertain"]) })

/**
 * Routes for the agent program itself. They run before the staff access middleware because the agent has its
 * own credential, which reaches nothing else: this computer's queue list and the slips addressed to it.
 */
export function registerAgentAccess(app: Api) {
  app.post("/api/print-agent/enroll", async c => {
    const { code } = parse(enrollment, await body(c))
    const token = secret()
    const agent = await db.$transaction(async tx => {
      const row = await tx.printAgent.findUnique({ where: { codeHash: hash(code) } })
      // The conditional update lets a single-use code win once, even with simultaneous requests.
      if (!row || !(await tx.printAgent.updateMany({ where: { id: row.id, codeHash: hash(code), codeExpiresAt: { gt: new Date() } },
        data: { codeHash: null, codeExpiresAt: null, tokenHash: hash(token) } })).count) return null
      await tx.managementEvent.create({ data: { actor: "Agente de impressão", deviceId: "print-agent:" + row.id,
        action: "Computador de impressão conectado", target: row.name, detail: "" } })
      return row
    })
    if (!agent) return c.json({ error: "Instalador vencido ou já usado." }, 403)
    dropAgent(agent.id)
    return c.json({ token, name: agent.name }, 201)
  })

  async function identify(c: RequestContext) {
    const token = (c.req.header("authorization") ?? "").replace(/^Bearer /, "")
    return token ? db.printAgent.findUnique({ where: { tokenHash: hash(token) } }) : null
  }
  const unknown = { error: "Computador não autorizado." }
  app.post("/api/print-agent/poll", async c => {
    const agent = await identify(c)
    if (!agent) return c.json(unknown, 401)
    const { queues, info } = parse(poll, await body(c))
    if (queues) {
      const usable = usableQueues(queues)
      if (JSON.stringify(usable) !== JSON.stringify(savedQueues(agent.queues)))
        await db.printAgent.updateMany({ where: { id: agent.id }, data: { queues: usable } })
    }
    return c.json({ job: await nextJob(agent.id, c.req.raw.signal, info) })
  })
  app.post("/api/print-agent/jobs/:id/take", async c => {
    const agent = await identify(c)
    if (!agent) return c.json(unknown, 401)
    const slip = takeJob(agent.id, parse(jobId, c.req.param("id")))
    return c.json({ payload: slip && JSON.stringify(slip) })
  })
  app.post("/api/print-agent/jobs/:id/result", async c => {
    const agent = await identify(c)
    if (!agent) return c.json(unknown, 401)
    const outcome = parse(result, await body(c))
    return c.json({ ok: finishJob(agent.id, parse(jobId, c.req.param("id")), outcome.result) })
  })
}

// JSONB reorders object keys, so rebuild each row in a fixed order.
const stored = z.array(z.object({ name: z.string(), supported: z.boolean() })).catch([])
function savedQueues(value: unknown): WindowsQueue[] {
  return stored.parse(value).map(({ name, supported }) => ({ name, supported }))
}

export async function printAgents(): Promise<PrintAgent[]> {
  const rows = await db.printAgent.findMany({ orderBy: { id: "asc" } })
  return rows.map(row => ({ id: row.id, name: row.name, installed: row.tokenHash !== null,
    online: row.tokenHash !== null && agentOnline(row.id), info: row.tokenHash ? agentInfo(row.id) : undefined, queues: savedQueues(row.queues) }))
}

/** Addresses another computer could use to reach this server, home and office ranges first. */
export function lanAddresses() {
  return Object.values(networkInterfaces()).flat()
    .flatMap(item => item?.family === "IPv4" && !item.internal && privateIPv4(item.address) ? [item.address] : [])
    .sort((a, b) => Number(b.startsWith("192.168.")) - Number(a.startsWith("192.168.")))
}

const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("install"), id: key.nullable(), name: z.string().trim().min(1).max(48), startup: startup.default("login"),
    // Goes into a script: only a plain origin, with no quotes, path or credentials.
    server: z.string().max(200).regex(/^https?:\/\/[a-z0-9][a-z0-9.-]*(:\d{1,5})?$/i) }),
  z.strictObject({ action: z.literal("remove"), id: key }),
])
const gone = () => new InputError("Este computador já foi removido. Atualize a lista.", 409)

export function registerPrintAgents(app: Api) {
  app.post("/api/printers/agents", async c => {
    const { actor, deviceId } = operator(c, "printers.manage", true)
    const input = parse(command, await readJson(c), "Confira o nome e o endereço do servidor.")
    if (input.action === "remove") {
      await db.$transaction(async tx => {
        const row = await tx.printAgent.findUnique({ where: { id: input.id } })
        if (!row || !(await tx.printAgent.deleteMany({ where: { id: row.id } })).count) throw gone()
        await tx.managementEvent.create({ data: { actor, deviceId, action: "Computador de impressão removido", target: row.name, detail: "" } })
      })
      dropAgent(input.id)
      return c.json({ ok: true })
    }
    const code = secret()
    const data = { name: input.name, codeHash: hash(code), codeExpiresAt: new Date(Date.now() + 30 * 60_000) }
    await db.$transaction(async tx => {
      const agents = await tx.printAgent.findMany({ select: { id: true, name: true } })
      if (agents.some(a => a.id !== input.id && a.name.toLowerCase() === input.name.toLowerCase()))
        throw new InputError("Já existe um computador com este nome.", 409)
      if (input.id === null) {
        if (agents.length >= 16) throw new InputError("Limite de 16 computadores.", 409)
        await tx.printAgent.create({ data })
      } else if (!(await tx.printAgent.updateMany({ where: { id: input.id }, data })).count) throw gone()
      await tx.managementEvent.create({ data: { actor, deviceId, action: "Instalador de impressão gerado", target: input.name, detail: input.server } })
    })
    return c.json({ installer: installer(input.server, code, input.startup) })
  })
}
