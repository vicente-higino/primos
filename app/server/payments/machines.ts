import { createHash } from "node:crypto"
import { Prisma, type MachineCharge as Row } from "../../generated/prisma/client.ts"
import { CashError, payable, payOrder, type PayBody } from "../cash.ts"
import { db } from "../db.ts"
import { ordersChanged } from "../live.ts"
import { settingValues } from "../settings.ts"
import { isOpen, machineType, type ChargeDecision, type MachineCharge, type PointMachine } from "../../src/machineCharge.ts"
import { canReceive, type Employee } from "../../src/staff.ts"
import type { Terminal } from "../../src/terminals.ts"
import { money } from "../../src/ticketLabels.ts"
import { openCharge } from "./charging.ts"
import { chooseMethod } from "./record.ts"
import { PaymentError } from "./config.ts"
import { point, pointMachines, setPointMode, type PointProvider } from "./point.ts"
import { chargeOnce, ProviderDeclined, type Charge, type Notice } from "./provider.ts"

/*
 * Charging on Mercado Pago's card machines from the Caixa (owner request, 2026-12-27). Each charge is a row before the
 * provider hears of it, so a power cut or a lost answer is only asked about again. It is recorded by the Caixa's own payOrder,
 * in the shift that asked, when a lookup says it was paid. Off for every machine until a manager connects it.
 */
const second = 1_000, minute = 60 * second, lasts = 10
/** Without a certain answer for this long, someone looks at the machine. */
const patience = 45 * second
/** How long after its end the provider may still tell of a payment. */
const grace = 2 * minute
const problems = { late: "Pago na maquininha depois de encerrado aqui", returned: "Pago e devolvido na maquininha" } as const

const saved = async () => { const { MERCADO_PAGO_TOKEN: token, MERCADO_PAGO_SECRET: secret } = await settingValues(); return token ? { token, secret } : null }
async function needToken() {
  const found = await saved()
  if (!found) throw new PaymentError("Salve o access token do Mercado Pago em Integrações antes.")
  return found.token
}
/** The provider's own words stay in the log. */
async function asking<T>(work: Promise<T>) {
  try { return await work } catch (error) {
    console.error("Card machines:", error instanceof Error ? error.message : "")
    throw new PaymentError("O Mercado Pago não respondeu como esperado. Confira a internet e o access token em Integrações.")
  }
}

/** The machines in the account, and which of ours each one is. */
export async function machines(): Promise<PointMachine[]> {
  const found = await asking(pointMachines(await needToken())), linked = await db.paymentTerminal.findMany({ where: { machineId: { not: null } }, select: { id: true, machineId: true } })
  return found.map(m => ({ ...m, terminalId: linked.find(t => t.machineId === m.id)?.id ?? null }))
}

// Only a checkout with a payment form open asks. Share one read across screens, separately
// from the charge worker so a slow terminal list never holds up an approval or cancellation.
type Modes = Map<string, PointMachine["mode"]>
type Reading = { account: string; at: number; modes: Modes }
const accountKey = (token: string) => createHash("sha256").update(token).digest("hex")
let latest: Reading | undefined
let reading: { account: string; result: Promise<Reading> } | undefined

async function readModes(token: string) {
  const account = accountKey(token)
  if (reading?.account === account) return reading.result
  if (latest?.account === account && Date.now() - latest.at < 2 * second) return latest
  const result = pointMachines(token).then(
    rows => new Map(rows.map(m => [m.id, m.mode])),
    () => new Map<string, PointMachine["mode"]>(),
  ).then(modes => ({ account, at: Date.now(), modes }))
  reading = { account, result }
  const found = await result
  if (reading?.result === result) {
    latest = found
    reading = undefined
  }
  return found
}

/** Cashiers see only local terminal IDs. Missing, unrecognized and unreachable are all unknown. */
export async function machineModes() {
  const linked = await db.paymentTerminal.findMany({ where: { active: true, archivedAt: null, machineId: { not: null } }, select: { id: true, machineId: true } })
  if (!linked.length) return {}
  const settings = await saved()
  const found = settings && await readModes(settings.token)
  return Object.fromEntries(linked.map(t => [t.id, found?.modes.get(t.machineId!) ?? "unknown"]))
}

type By = { actor: string; deviceId: string }
export async function connectMachine({ terminalId, version, machineId }: { terminalId: string; version: number; machineId: string | null }, by: By) {
  const before = await db.paymentTerminal.findUnique({ where: { id: terminalId } })
  const current = () => new PaymentError("As configurações de pagamento mudaram em outra tela. Confira e tente novamente.")
  if (!before || before.version !== version || before.archivedAt || (machineId ? before.machineId : !before.machineId)) throw current()
  if (machineId) {
    const token = await needToken(), all = await asking(pointMachines(token))
    if (!all.some(m => m.id === machineId)) throw new PaymentError("Esta maquininha não está mais na conta do Mercado Pago.")
    if (await db.paymentTerminal.count({ where: { machineId } })) throw new PaymentError("Esta maquininha já está ligada a outro cadastro.")
    await asking(setPointMode(token, machineId, true))
  }
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "PaymentPolicy" WHERE id = 1 FOR UPDATE`
    await tx.$queryRaw`SELECT id FROM "PaymentTerminal" WHERE id = ${terminalId} FOR UPDATE`
    if (await tx.machineCharge.count({ where: { terminalId, ...openCharge } })) throw new PaymentError("Há uma cobrança aberta nesta maquininha.")
    const { count } = await tx.paymentTerminal.updateMany({ where: { id: terminalId, version, archivedAt: null }, data: { machineId, version: { increment: 1 } } })
    if (!count) throw current()
    await tx.paymentPolicy.update({ where: { id: 1 }, data: { version: { increment: 1 } } })
    await tx.managementEvent.create({ data: { ...by, action: machineId ? "Cobrança automática ligada" : "Cobrança automática desligada", target: before.name, detail: machineId ?? before.machineId! } })
  })
  latest = reading = undefined
  if (machineId) return { alone: true }
  // Already off here. When the provider does not answer, the machine itself has the same switch.
  const token = (await saved())?.token
  return { alone: !!token && await setPointMode(token, before.machineId!, false).then(() => true, error => { console.error("Card machines:", error instanceof Error ? error.message : ""); return false }) }
}

const lockCharge = (tx: Prisma.TransactionClient, id: string) => tx.$queryRaw`SELECT id FROM "MachineCharge" WHERE id = ${id} FOR UPDATE`
const inCents = (value: Prisma.Decimal) => value.times(100).toNumber()

/** Writes the charge down after every check of an ordinary payment, then sends it. The same id again is the same charge. */
export async function startCharge(id: string, body: PayBody, staff: Employee, deviceId: string, terminal: Terminal | null) {
  const settings = await saved()
  if (!settings) throw new PaymentError("Sem conexão com o Mercado Pago. Registre o pagamento sem cobrar por aqui.")
  try {
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "CashShift" WHERE id = ${body.shiftId} FOR UPDATE`
      const shift = await tx.cashShift.findUnique({ where: { id: body.shiftId } })
      if (!shift || shift.closedAt) throw new CashError("Caixa fechado. Confira o turno atual.")
      if (!canReceive(staff, shift.openedBy, terminal)) throw new CashError("Caixa aberto por outro operador.")
      const known = await tx.machineCharge.findUnique({ where: { id } })
      if (known) {
        if (known.actor !== staff.login || known.orderId !== body.orderId) throw new CashError("Cobrança inválida.")
        return
      }
      const request: PayBody = { ...body, confirmed: true, tendered: undefined }
      const { order, amount, collection } = await payable(tx, request, staff, terminal === "Delivery")
      if (collection) throw new CashError("O entregador já recebeu este pedido. Faça o acerto.")
      const chosen = await chooseMethod(tx, request, { login: staff.login, sale: { source: order.source, orderType: order.orderType as never } })
      if (!chosen.terminal?.machineId) throw new PaymentError("Esta maquininha não recebe cobranças do Caixa.")
      // A stale screen cannot send after another screen saw the switch. Never block a replay
      // or change the outcome of an existing charge on the basis of the machine's current mode.
      const mode = latest?.account === accountKey(settings.token) && Date.now() - latest.at < 15 * second
        ? latest.modes.get(chosen.terminal.machineId) : undefined
      if (mode === "alone") throw new PaymentError("Maquininha em modo manual. Digite o valor nela.")
      if (mode !== "integrated") throw new PaymentError("Aguarde a confirmação do modo PDV antes de cobrar.")
      if (amount.lte(0)) throw new CashError("Não há valor a cobrar.")
      const now = Date.now()
      await tx.machineCharge.create({ data: { id, orderId: order.id, shiftId: shift.id, terminalId: chosen.terminal.id, machineId: chosen.terminal.machineId, method: chosen.row.id, amount,
        request: { ...request, terminalId: chosen.terminal.id, expectedDueCents: body.expectedDueCents }, actor: staff.login, deviceId, checkAt: new Date(now), createdAt: new Date(now), expiresAt: new Date(now + lasts * minute) } })
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new PaymentError("Esta maquininha ainda tem outra cobrança aberta.")
    throw error
  }
  machinesSoon()
}

/** Records the money as the Caixa would have. What cannot be recorded waits for a person, and never holds the order. */
async function settle(row: Row, now: number, externalId?: string) {
  const change = { state: "paid", checkAt: null, finishedAt: new Date(now), ...(externalId ? { externalId } : {}) } as const
  try {
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "CashShift" WHERE id = ${row.shiftId} FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${row.orderId} FOR UPDATE`
      await lockCharge(tx, row.id)
      const current = await tx.machineCharge.findUniqueOrThrow({ where: { id: row.id }, include: { shift: { select: { closedAt: true } } } })
      if (current.state === "paid") return
      if (!isOpen(current.state)) return void await tx.machineCharge.update({ where: { id: row.id }, data: { ...change, problem: problems.late } })
      if (current.shift.closedAt) throw new CashError("O caixa já fechou.")
      const payment = await payOrder(tx, row.shiftId, { login: row.actor }, row.deviceId, row.request as unknown as PayBody, false, true)
      await tx.machineCharge.update({ where: { id: row.id }, data: { ...change, paymentId: payment.id } })
    }, { timeout: 20_000, maxWait: 15_000 })
  } catch (error) {
    if (!(error instanceof CashError || error instanceof PaymentError)) throw error
    await db.machineCharge.updateMany({ where: { id: row.id, state: { not: "paid" } }, data: { ...change, problem: error.message } })
  }
}

/** What the provider answered. True when a screen has something new to show. */
async function apply(row: Row, answer: Charge | null, now: number) {
  // An answer about another amount or operation says nothing about this one.
  const sure = answer && answer.state !== "unknown" && answer.key === row.id && answer.amountCents === inCents(row.amount) ? answer : null
  const open = isOpen(row.state), over = now > +row.expiresAt + grace
  // Someone may have decided meanwhile, and their word stays.
  const set = async (data: Prisma.MachineChargeUpdateManyMutationInput) => (await db.machineCharge.updateMany({ where: { id: row.id, state: row.state }, data })).count > 0
  if (sure?.state === "confirmed") {
    if (sure.refundedCents) return set({ state: "paid", externalId: sure.id, checkAt: null, finishedAt: new Date(now), problem: problems.returned })
    await settle(row, now, sure.id)
    return true
  }
  if (sure && sure.state !== "waiting") {
    const refused = sure.state === "refused" && row.state === "creating"
    // Refused before it ever reached the machine: there is no operation to follow.
    return await set(open ? { state: refused ? "failed" : sure.state as "refused" | "canceled" | "expired", ...(refused ? {} : { externalId: sure.id }), checkAt: null, finishedAt: new Date(now) } : { checkAt: null }) && open
  }
  const state = !open ? row.state : over ? "check" : sure ? sure.review ? "check" : row.state === "check" && !row.externalId ? "waiting" : row.state === "check" ? "check" : "waiting"
    : row.state === "creating" && now - +row.createdAt >= patience ? "check" : row.state
  await set({ state, ...(sure ? { externalId: sure.id } : {}), checkAt: !open && over ? null : new Date(now + (state === "check" || !open ? 15 : 2) * second) })
  return state !== row.state
}

async function follow(provider: PointProvider, now: number) {
  let changed = false
  const due = await db.machineCharge.findMany({ where: { checkAt: { lte: new Date(now) } }, orderBy: { checkAt: "asc" }, take: 20, include: { order: { select: { number: true } } } })
  for (const row of due) {
    let answer: Charge | null = null
    try {
      if (row.state === "creating" && !row.cancelAsked && now - +row.createdAt < patience) {
        const method = await db.paymentMethod.findUniqueOrThrow({ where: { id: row.method }, select: { category: true } })
        answer = await chargeOnce(provider, { key: row.id, orderNumber: row.order.number, amountCents: inCents(row.amount), method: machineType(method.category) ?? "", terminal: row.machineId, minutes: lasts })
      } else {
        answer = await provider.find(row.id, row.externalId ?? undefined)
        if (row.cancelAsked && answer?.state === "waiting" && !answer.review) answer = await provider.cancel(row.id, answer.id)
      }
    } catch (error) { if (!(error instanceof ProviderDeclined)) console.error("Card machine charge:", error instanceof Error ? error.message : "") }
    try { changed = await apply(row, answer, now) || changed } catch (error) {
      console.error("Card machine charge not recorded:", error instanceof Error ? error.name : "")
      await db.machineCharge.updateMany({ where: { id: row.id, state: row.state }, data: { checkAt: new Date(now + 15 * second) } })
    }
  }
  return changed
}

let current: Promise<boolean> | undefined
/** One round at a time, so a charge is never sent by two of them. */
export async function machineStep(now?: number): Promise<boolean> {
  while (current) await current.catch(() => false)
  current = (async () => {
    if (!await db.machineCharge.count({ where: { checkAt: { not: null } } })) return false
    const found = await saved()
    // Without the key nobody can ask any more, so a person decides.
    if (!found) return (await db.machineCharge.updateMany({ where: { state: { in: ["creating", "waiting"] } }, data: { state: "check" } })).count > 0
    return follow(point(found.token, found.secret), now ?? Date.now())
  })()
  try { return await current } finally { current = undefined }
}
export const machinesSoon = () => void machineStep().then(changed => { if (changed) ordersChanged() }).catch(error => console.error("Card machines:", error instanceof Error ? error.name : ""))
let timer: NodeJS.Timeout | undefined
export function startMachines() { timer ??= setInterval(() => { if (!current) machinesSoon() }, 1_000).unref() }
export function stopMachines() { clearInterval(timer); timer = undefined }

/** A notice only says which charge to look up. Its signature was already checked. */
export async function machineNoticed(id: string) {
  const { count } = await db.machineCharge.updateMany({ where: { externalId: { equals: id, mode: "insensitive" }, checkAt: { not: null } }, data: { checkAt: new Date() } })
  if (count) machinesSoon()
}
export type { Notice }

/** Open ones, what just ended, and money that still needs someone. No customer data. */
export async function charges(deliveryOnly = false): Promise<MachineCharge[]> {
  const rows = await db.machineCharge.findMany({ where: { OR: [openCharge, { problem: { not: null }, resolvedBy: null }, { finishedAt: { gt: new Date(Date.now() - 10 * minute) } }], ...(deliveryOnly ? { order: { delivery: { isNot: null } } } : {}) },
    orderBy: { createdAt: "desc" }, take: 100, include: { order: { select: { number: true } }, terminal: { select: { name: true } } } })
  const names = new Map((await db.paymentMethod.findMany({ where: { id: { in: rows.map(r => r.method) } }, select: { id: true, name: true } })).map(m => [m.id, m.name]))
  return rows.map(r => ({ id: r.id, orderId: r.orderId, number: r.order.number, terminalId: r.terminalId, machine: r.terminal.name, methodId: r.method, method: names.get(r.method) ?? r.method, cents: inCents(r.amount), state: r.state,
    cancelAsked: r.cancelAsked, problem: r.resolvedBy ? null : r.problem, part: (r.request as { amountCents?: number }).amountCents !== undefined, at: r.createdAt.toISOString() }))
}

/** cancel asks the provider to take it off the machine. The others are the word of someone who looked at it. */
export async function decideCharge(id: string, action: ChargeDecision, staff: Employee, deviceId: string, terminal: Terminal | null) {
  const row = await db.machineCharge.findUnique({ where: { id }, include: { shift: { select: { openedBy: true } }, order: { select: { number: true, delivery: { select: { orderId: true } } } }, terminal: { select: { name: true } } } })
  if (!row || (terminal === "Delivery" && !row.order.delivery)) throw new PaymentError("Cobrança não encontrada.")
  if (!canReceive(staff, row.shift.openedBy, terminal)) throw new CashError("Caixa aberto por outro operador.")
  const changed = new PaymentError("Esta cobrança mudou. Confira a tela.")
  const record = (text: string) => db.managementEvent.create({ data: { actor: staff.login, deviceId, action: text, target: "#" + row.order.number, detail: row.terminal.name + " · " + money(row.amount.toNumber()) } })
  if (action === "cancel") {
    if (!(await db.machineCharge.updateMany({ where: { id, state: { in: ["creating", "waiting"] } }, data: { cancelAsked: true, checkAt: new Date() } })).count) throw changed
    await machineStep()
  } else if (action === "approved") {
    if (row.state !== "check") throw changed
    await record("Cobrança confirmada na maquininha")
    await settle(row, Date.now())
  } else if (action === "declined") {
    // Still followed until its time ends: a payment that shows up later is never lost.
    if (!(await db.machineCharge.updateMany({ where: { id, state: "check" }, data: { state: "failed", cancelAsked: true, checkAt: new Date(), finishedAt: new Date() } })).count) throw changed
    await record("Cobrança não aprovada na maquininha")
    machinesSoon()
  } else {
    if (!(await db.machineCharge.updateMany({ where: { id, problem: { not: null }, resolvedBy: null }, data: { resolvedBy: staff.login } })).count) throw changed
    await record("Cobrança da maquininha resolvida")
  }
}
