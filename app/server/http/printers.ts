import { z } from "zod"
import { db } from "../db.ts"
import { installedPrinters } from "../printing/discovery.ts"
import { agentTarget, equipmentWarnings, orderTypes, privateIPv4, roleLabels, roleRules, roles, routeWarnings, simulations, triggers } from "../../src/printing.ts"
import type { PrinterConfig } from "../../src/printing.ts"
import { paperReadings, sendTcp, slipText, validTarget } from "../printing/adapters.ts"
import { big, formatSlip, pair, rule, strong } from "../printing/layout.ts"
import { pendingStates } from "../printing/worker.ts"
import { stationList } from "../stations.ts"
import { networkStatus } from "../network.ts"
import { slipAddress } from "../store/slips.ts"
import { lanAddresses, printAgents } from "./printAgents.ts"
import { cursor, key, station, version } from "./common.ts"
import { InputError, operator, parse, readJson, trusted, type Api } from "./context.ts"

const settings = z.strictObject({
  name: z.string().trim().min(1).max(48), enabled: z.boolean(), width: z.union([z.literal(58), z.literal(80)]),
  copies: z.int().min(1).max(3), large: z.boolean(), cut: z.boolean(), spacing: z.int().min(0).max(1),
  backupId: key.nullable(), simulation: z.enum(simulations),
  target: z.string().max(175).refine(validTarget),
  stations: z.array(station).max(24), triggers: z.array(z.enum(triggers)).max(triggers.length),
  orderTypes: z.array(z.enum(orderTypes)).min(1).max(orderTypes.length), joined: z.boolean(),
})
const chosen = z.strictObject({ id: key, version })
const job = { id: key, updatedAt: z.iso.datetime(), requestId: z.uuid(), reason: z.string().trim().min(1).max(120) }
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("save"), id: key.nullable(), version, settings }),
  z.strictObject({ action: z.literal("arrange"), counter: chosen, delivery: chosen, kitchen: chosen }),
  z.strictObject({ action: z.literal("test"), id: key, requestId: z.uuid(), version }),
  z.strictObject({ action: z.literal("dismiss"), ...job }),
  z.strictObject({ action: z.literal("retry"), ...job }),
  z.strictObject({ action: z.literal("redirect"), ...job, printerId: key }),
  z.strictObject({ action: z.literal("reprint"), ...job, printerId: key }),
])
const query = z.strictObject({ before: cursor, filter: z.enum(["all", "problems", "pending"]).default("all") })
const problems = ["retry", "failed", "uncertain"]
// Slips held by a paused printer count too: nothing else would tell that they are waiting.
const needsAttention = { OR: [{ status: { in: problems } }, { status: { in: ["pending"] }, printer: { enabled: false } }] }
const conflict = () => new InputError("A fila ou a configuração mudou. Atualize e confira.", 409)
const actions = { test: "Teste de impressão", save: "Configuração de impressora", arrange: "Configuração de impressora", dismiss: "Impressão encerrada",
  retry: "Nova tentativa de impressão", redirect: "Impressão redirecionada", reprint: "Segunda via" }

async function queues() {
  if (process.platform !== "win32") throw new InputError("O servidor precisa estar no Windows para listar impressoras.", 409)
  try { return await installedPrinters() }
  catch { throw new InputError("Não foi possível consultar as impressoras. Confira o serviço de impressão do Windows.", 409) }
}

const localOnly = () => new InputError("Configure novos destinos no computador do servidor.", 403)
export function registerPrinters(app: Api) {
  app.get("/api/printers/windows", async c => {
    operator(c, "printers.manage", true)
    if (!trusted(c)) throw localOnly()
    return c.json({ queues: await queues() })
  })
  app.post("/api/printers/check", async c => {
    operator(c, "printers.manage", true)
    if (!trusted(c)) throw localOnly()
    const { ip, sensor } = parse(z.strictObject({ ip: z.string().max(15).refine(privateIPv4), sensor: z.boolean().optional() }), await readJson(c))
    if (process.env.PRIMOS_TEST === "1") throw new InputError("Conexões físicas desativadas no ambiente de teste.", 403)
    const result = await sendTcp(ip, Buffer.alloc(0), 9100, sensor)
    return c.json({ connected: result.paper ? result.paper !== "offline" : result.status === "sent", paper: result.paper })
  })
  app.get("/api/printers/alerts", async c => {
    operator(c, "printers.manage", true)
    const [problems, printers, agents, stations] = await Promise.all([
      db.printJob.count({ where: needsAttention }),
      db.printer.findMany({ where: { enabled: true }, select: { id: true, name: true, target: true, enabled: true, triggers: true, orderTypes: true, stations: true } }),
      printAgents(),
      stationList(),
    ])
    return c.json({ problems, issues: [...equipmentWarnings(printers, agents, paperReadings(printers)), ...routeWarnings(printers as PrinterConfig[], stations)] })
  })
  app.get("/api/printers", async c => {
    operator(c, "printers.manage", true)
    const { filter, before } = parse(query, c.req.query())
    const shown = filter === "problems" ? needsAttention : filter === "pending" ? { status: { in: pendingStates } } : {}
    const [agents, printers, jobs, pending, attention] = await Promise.all([
      printAgents(),
      db.printer.findMany({ orderBy: { id: "asc" } }),
      db.printJob.findMany({ where: { id: before ? { lt: before } : undefined, ...shown },
        select: { id: true, printerId: true, target: true, status: true, attempts: true, label: true, note: true, createdAt: true, updatedAt: true },
        orderBy: { id: "desc" }, take: 31 }),
      db.printJob.count({ where: { status: { in: pendingStates } } }),
      db.printJob.count({ where: needsAttention }),
    ])
    return c.json({ agents, addresses: lanAddresses(), origin: networkStatus().origin, printers, paper: paperReadings(printers),
      jobs: jobs.slice(0, 30), more: jobs.length > 30, pending, problems: attention, localSetup: trusted(c) })
  })
  app.get("/api/printers/jobs/:id", async c => {
    operator(c, "printers.manage", true)
    const id = parse(z.string().regex(/^\d{1,10}$/).transform(Number).pipe(key), c.req.param("id"))
    const row = await db.printJob.findUnique({ where: { id }, include: { printer: true } })
    if (!row) return c.notFound()
    return c.json({ text: row.output ?? slipText(formatSlip(row.content, row.printer), row.qr), captured: row.output !== null })
  })
  app.post("/api/printers", async c => {
    const { actor, deviceId } = operator(c, "printers.manage", true)
    const body = parse(command, await readJson(c), "Confira os dados da impressora e o destino disponível.")
    const local = trusted(c)
    // Keep PowerShell outside the transaction. An existing offline queue can still be paused.
    if (local && body.action === "save" && body.settings.target.startsWith("windows:")) {
      const target = body.settings.target
      const previous = body.id && await db.printer.findUnique({ where: { id: body.id } })
      if ((!previous || previous.target !== target) && !(await queues()).some(q => q.supported && q.name === target.slice(8)))
        throw new InputError("Selecione uma impressora instalada e compatível no servidor.", 400)
    }
    // Same for a printer on another computer: check a new choice, but let a removed computer's printer be paused.
    if (local && body.action === "save") {
      const { target } = body.settings
      const remote = agentTarget(target)
      const previous = remote && body.id && await db.printer.findUnique({ where: { id: body.id } })
      if (remote && (!previous || previous.target !== target) && !(await printAgents())
        .some(a => a.id === remote.id && a.installed && a.queues.some(q => q.supported && q.name === remote.queue)))
        throw new InputError("Selecione uma impressora compatível de um computador conectado.", 400)
    }
    const result = await db.$transaction(async tx => {
      const audit = (target: string, detail: string) => tx.managementEvent.create({ data: {
        actor, deviceId, action: actions[body.action], target, detail,
      } })
      if (body.action === "save") {
        const { settings: data, id } = body
        const printers = await tx.printer.findMany()
        if (!local && data.target !== (printers.find(p => p.id === id)?.target ?? "virtual")) throw localOnly()
        if (printers.some(p => p.id !== id && p.name.toLowerCase() === data.name.toLowerCase()))
          throw new InputError("Já existe uma impressora com este nome.", 409)
        if (data.backupId !== null && !printers.some(p => p.id === data.backupId && p.id !== id && p.enabled))
          throw new InputError("Escolha outra impressora ativa para reserva.", 409)
        const virtual = data.target !== "virtual" && printers.some(p => p.id === data.backupId && p.target === "virtual")
        // Saved before this rule existed: it goes away with the next change instead of refusing it.
        if (virtual && printers.some(p => p.id === id && p.backupId === data.backupId)) data.backupId = null
        else if (virtual)
          throw new InputError("A reserva precisa ser uma impressora de papel. A virtual não imprime.", 409)
        const list = await stationList(tx)
        if (!data.stations.every(s => list.some(item => item.id === s && !item.archived)))
          throw new InputError("Estação arquivada ou inexistente. Atualize e confira.")
        if (!id && printers.length >= 32) throw new InputError("Limite de 32 impressoras.", 409)
        if (id && !(await tx.printer.updateMany({ where: { id, version: body.version },
          data: { ...data, version: { increment: 1 } } })).count) throw conflict()
        const printerId = id ?? (await tx.printer.create({ data })).id
        await audit("Impressora " + printerId, [data.name, data.enabled ? "ativa" : "pausada", data.target,
          data.width + " mm", "Vias " + data.copies, "Reserva " + (data.backupId ?? "nenhuma"),
          list.filter(s => data.stations.includes(s.id)).map(s => s.name).join(", "), data.triggers.join(", "), data.orderTypes.join(", "), data.joined ? "Uma comanda por pedido" : ""].filter(Boolean).join(" · "))
        return { id: printerId }
      }
      if (body.action === "arrange") {
        const list = await stationList(tx), printers = await tx.printer.findMany()
        if (new Set(roles.map(role => body[role].id)).size !== roles.length) throw new InputError("Escolha uma impressora diferente para cada lugar.")
        for (const role of roles) {
          const { id, version } = body[role], printer = printers.find(p => p.id === id)
          if (!printer?.enabled || printer.version !== version) throw conflict()
          await tx.printer.update({ where: { id }, data: { ...roleRules(role, list), version: { increment: 1 } } })
          await audit("Impressora " + id, printer.name + " · Configuração pronta · " + roleLabels[role])
        }
        return { ok: true }
      }
      const event = "manual:" + body.requestId
      const printerId = "printerId" in body ? body.printerId : body.id
      if (body.action === "test") {
        const printer = await tx.printer.findFirst({ where: { id: printerId, enabled: true, version: body.version } })
        if (!printer) throw conflict()
        const label = "Teste · " + printer.name
        await tx.printJob.create({ data: { event, printerId, target: printer.target, kind: "test", label, qr: await slipAddress(tx, "any"),
          content: ["PRIMOS · TESTE", big("#1234"), printer.name, printer.width + " mm", rule, strong("1x Ação · pão de queijo"), "  Sem manteiga", pair("Total", "R$ 1,00"), rule, "1234567890".repeat(5).slice(0, (printer.width === 58 ? 32 : 48) / (printer.large ? 2 : 1)), "SEM VALOR FISCAL"].join("\n") } })
        await audit("Impressora " + printerId, label)
        return { ok: true }
      }
      await tx.$queryRaw`SELECT id FROM "PrintJob" WHERE id = ${body.id} FOR UPDATE`
      const row = await tx.printJob.findUnique({ where: { id: body.id } })
      if (!row || row.updatedAt.toISOString() !== body.updatedAt) throw conflict()
      const target = "Impressão " + row.id
      if (body.action === "dismiss") {
        if (!["pending", "retry", "failed", "uncertain"].includes(row.status)) throw conflict()
        await tx.printJob.update({ where: { id: row.id }, data: { status: "dismissed", note: body.reason } })
      } else if (body.action === "retry") {
        if (row.status !== "failed") throw conflict()
        const printer = await tx.printer.findFirst({ where: { id: row.printerId, enabled: true, target: row.target } })
        if (!printer) throw new InputError("Ative a impressora ou redirecione a impressão.", 409)
        await tx.printJob.update({ where: { id: row.id }, data: { status: "pending", attempts: 0, availableAt: new Date(), note: "" } })
      } else {
        const copy = body.action === "reprint"
        if (!(copy ? ["captured", "sent", "uncertain"] : ["pending", "retry", "failed"]).includes(row.status)) throw conflict()
        const printer = await tx.printer.findFirst({ where: { id: body.printerId, enabled: true } })
        if (!printer) throw conflict()
        if (!copy || row.status === "uncertain") await tx.printJob.update({ where: { id: row.id },
          data: { status: copy ? "dismissed" : "redirected", note: "Destino · " + printer.name } })
        const prefix = copy && !row.content.startsWith("2ª VIA") ? "2ª VIA\n" : ""
        await tx.printJob.create({ data: { event, printerId: printer.id, target: printer.target,
          content: prefix + row.content, label: (prefix ? "2ª via · " : "") + row.label,
          kind: row.kind, qr: row.qr, station: row.station, stations: row.stations, revision: row.revision, orderId: row.orderId } })
      }
      await audit(target, body.reason + ("printerId" in body ? " · Impressora " + body.printerId : ""))
      return { ok: true }
    })
    return c.json(result)
  })
}
