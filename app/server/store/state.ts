import { createHash } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { Prisma, type StoreState } from "../../generated/prisma/client.ts"
import type { Permission } from "../../src/permissions.ts"
import { defaultConfig, hoursOf, kindLabels, missingToOpen, orderKinds, type OrderKind, type Pause, type Published, type StoreConfig, type Switches, type TodayHours } from "../../src/store/config.ts"
import { timeText } from "../../src/store/hours.ts"
import { todayChanges, type TodayAction } from "../../src/store/status.ts"
import { deliveryPlan } from "../areas.ts"
import { db } from "../db.ts"
import { currentMenu } from "../menu.ts"
import { paymentConfig } from "../payments/config.ts"

export type Tx = Prisma.TransactionClient
export type By = { actor: string; deviceId: string }
/** Shown as written, to staff or to the customer. */
export class StoreError extends Error {
  code: string
  constructor(message: string, code = "refused") { super(message); this.code = code }
}
export function check(ok: unknown, message: string, code?: string): asserts ok { if (!ok) throw new StoreError(message, code) }
export const digest = (value: string) => createHash("sha256").update(value).digest("hex")
export const record = (tx: Tx, who: By, action: string, target: string, detail = "") =>
  tx.managementEvent.create({ data: { actor: who.actor, deviceId: who.deviceId, action, target: target.slice(0, 200), detail: detail.slice(0, 1000) } })

/** One submission, switch or publication at a time, so two customers never take the last place together. */
export async function lockStore(tx: Tx): Promise<StoreState> {
  await tx.$queryRaw`SELECT id FROM "StoreState" WHERE id = 1 FOR UPDATE`
  return tx.storeState.findUniqueOrThrow({ where: { id: 1 } })
}

/** Older versions may lack fields added since. */
export function complete(saved: unknown): StoreConfig {
  const value = (saved ?? {}) as Partial<StoreConfig>, merge = <K extends "texts" | "kinds" | "schedule" | "limits" | "payments" | "pix" | "card" | "acceptance" | "recommend" | "slips" | "drawings">(key: K) => ({ ...defaultConfig[key], ...value[key] })
  return { ...defaultConfig, ...value, texts: merge("texts"), kinds: merge("kinds"), schedule: merge("schedule"), limits: merge("limits"), payments: merge("payments"), pix: merge("pix"), card: merge("card"), acceptance: merge("acceptance"), recommend: merge("recommend"), slips: merge("slips"), drawings: merge("drawings") }
}

/** Starting point: the categories on sale and the everyday methods. Whatever only the owner knows stays empty. */
async function suggested(tx: Tx | typeof db): Promise<StoreConfig> {
  const { items } = await currentMenu(tx as Tx), { methods } = await paymentConfig(tx as Tx), plan = await deliveryPlan(tx as Tx)
  const usual = methods.filter(m => m.active && ["cash", "pix", "credit", "debit", "meal", "food"].includes(m.category))
  return { ...defaultConfig, kinds: { ...defaultConfig.kinds, delivery: plan.version > 0 },
    categories: [...new Set(items.filter(i => i.availability !== "archived").map(i => i.category))].map(name => ({ name })),
    payments: { delivery: usual.filter(m => m.delivery).map(m => m.id), pickup: usual.filter(m => m.pickup).map(m => m.id), table: usual.filter(m => m.dineIn).map(m => m.id) } }
}
export async function draftOf(state: StoreState, tx: Tx | typeof db = db): Promise<StoreConfig> {
  return Object.keys(state.draft as object).length ? complete(state.draft) : suggested(tx)
}
export async function publishedConfig(state: Pick<StoreState, "published">, tx: Tx | typeof db = db): Promise<Published | null> {
  if (state.published === null) return null
  const row = await tx.storeVersion.findUniqueOrThrow({ where: { version: state.published } })
  return { version: row.version, config: complete(row.config) }
}
export const readState = (tx: Tx | typeof db = db) => tx.storeState.findUniqueOrThrow({ where: { id: 1 } })

/** Methods of Pagamentos the store may offer. Never Fiado, which needs a known customer at the Caixa. */
export async function offered(tx: Tx | typeof db = db) {
  return (await paymentConfig(tx as Tx)).methods.filter(m => m.active && m.category !== "customerCredit")
}
export async function openProblems(config: StoreConfig, tx: Tx | typeof db = db) {
  return missingToOpen(config, { methods: await offered(tx), areas: (await deliveryPlan(tx as Tx)).version > 0 })
}

/** Written only by setToday. */
export const todayOf = (s: Pick<StoreState, "today">) => s.today as TodayHours | null
export const presentSwitches = (s: StoreState): Switches => ({ accepting: s.accepting, pause: s.pause as Pause | null, pausedUntil: s.pausedUntil?.toISOString() ?? null, extraPrep: s.extraPrep, extraTravel: s.extraTravel, manualUntil: s.manualUntil?.toISOString() ?? null, today: todayOf(s) })
/** A pause with an end stops by itself. */
export const pausedNow = (s: Pick<StoreState, "pause" | "pausedUntil">, at: number): Pause | null => s.pause && (!s.pausedUntil || +s.pausedUntil > at) ? s.pause as Pause : null

/** Which part of the configuration each permission may change. */
export const sections: Record<string, { needs: Permission; keys: (keyof StoreConfig)[]; label: string }> = {
  identity: { needs: "store.content", label: "Identidade", keys: ["name", "description", "legalName", "document", "phone", "whatsapp", "email", "address", "instagram", "facebook", "color", "logo", "cover"] },
  content: { needs: "store.content", label: "Conteúdo", keys: ["announcement", "banners", "texts", "faq", "feedback", "indexed"] },
  hours: { needs: "store.hours", label: "Horários", keys: ["hours", "pickupHours", "special", "cutoffMinutes", "schedule"] },
  products: { needs: "store.products", label: "Produtos", keys: ["categories", "products", "recommend", "drawings"] },
  delivery: { needs: "store.delivery", label: "Entrega", keys: ["areas", "minimumCents"] },
  sales: { needs: "store.sales", label: "Pedidos e pagamento", keys: ["kinds", "payments", "acceptance", "limits", "prepMinutes", "keepDays"] },
  slips: { needs: "store.links", label: "QR code nas vias", keys: ["slips"] },
  // Whoever changes the key decides where customers send their money.
  pix: { needs: "payments.manage", label: "Pix agora", keys: ["pix"] },
  card: { needs: "payments.manage", label: "Cartão agora", keys: ["card"] },
}

export async function saveDraft(who: By, section: string, values: Partial<StoreConfig>, draftVersion: number) {
  return db.$transaction(async tx => {
    const state = await lockStore(tx)
    check(state.draftVersion === draftVersion, "Outra tela alterou o rascunho. Atualize e refaça a alteração.")
    const draft = await draftOf(state, tx)
    for (const key of sections[section].keys) if (values[key] !== undefined) Object.assign(draft, { [key]: values[key] })
    await tx.storeState.update({ where: { id: 1 }, data: { draft: draft as unknown as Prisma.InputJsonValue, draftVersion: { increment: 1 } } })
    await record(tx, who, "Loja online · rascunho alterado", sections[section].label)
  })
}
export async function publish(who: By, draftVersion: number, note: string) {
  await db.$transaction(async tx => {
    const state = await lockStore(tx)
    check(state.draftVersion === draftVersion, "Outra tela alterou o rascunho. Confira a prévia de novo.")
    const config = await draftOf(state, tx)
    // An open store never publishes something it could not open with.
    if (state.accepting) { const [problem] = await openProblems(config, tx); check(!problem, problem ?? "") }
    await put(tx, who, config, note)
  })
  live = undefined
}
const nothingDue = { due: Prisma.DbNull, dueAt: null, dueNote: "", dueActor: "", dueProblem: "" }
/** Whatever was scheduled is given up: it was made from an older store, and would bring it back. */
async function put(tx: Tx, who: By, config: StoreConfig, note: string, draft: StoreConfig = config) {
  const last = (await tx.storeVersion.aggregate({ _max: { version: true } }))._max.version ?? 0, version = last + 1
  await tx.storeVersion.create({ data: { version, config: config as unknown as Prisma.InputJsonValue, note: note.trim(), actor: who.actor } })
  await tx.storeState.update({ where: { id: 1 }, data: { ...nothingDue, published: version, draft: draft as unknown as Prisma.InputJsonValue, draftVersion: { increment: 1 } } })
  await record(tx, who, "Loja online publicada", "Versão " + version, note)
}
/** Keeps the draft as it is now, to publish at that time. Changes made afterwards stay in the draft. */
export async function schedule(who: By, draftVersion: number, note: string, at: Date) {
  return db.$transaction(async tx => {
    const state = await lockStore(tx)
    check(state.draftVersion === draftVersion, "Outra tela alterou o rascunho. Confira a prévia de novo.")
    check(+at > Date.now() && +at < Date.now() + 366 * 86_400_000, "Escolha um horário futuro, em até um ano.")
    const config = await draftOf(state, tx)
    if (state.accepting) { const [problem] = await openProblems(config, tx); check(!problem, problem ?? "") }
    await tx.storeState.update({ where: { id: 1 }, data: { due: config as unknown as Prisma.InputJsonValue, dueAt: at, dueNote: note.trim(), dueActor: who.actor, dueProblem: "" } })
    await record(tx, who, "Loja online · publicação programada", at.toISOString(), note)
  })
}
export async function unschedule(who: By) {
  return db.$transaction(async tx => {
    const state = await lockStore(tx)
    check(state.dueAt || state.dueProblem, "Não há publicação programada. Atualize a tela.")
    await tx.storeState.update({ where: { id: 1 }, data: nothingDue })
    if (state.dueAt) await record(tx, who, "Loja online · programação cancelada", state.dueAt.toISOString())
  })
}
/** Publishes what was scheduled, also when the computer was off at that time. What it can no longer open with is given up, with the reason. */
export async function publishDue(now = new Date()) {
  if (!await db.storeState.count({ where: { dueAt: { lte: now } } })) return false
  await db.$transaction(async tx => {
    const state = await lockStore(tx)
    if (!state.dueAt || state.dueAt > now) return
    const who = { actor: state.dueActor, deviceId: "loja-online" }, config = complete(state.due)
    const [problem] = state.accepting ? await openProblems(config, tx) : []
    if (problem) {
      await tx.storeState.update({ where: { id: 1 }, data: { ...nothingDue, dueProblem: problem } })
      await record(tx, who, "Loja online · programação não publicada", state.dueAt.toISOString(), problem)
      return
    }
    // A draft someone kept working on is not lost. One without changes of its own follows the store.
    const draft = await draftOf(state, tx), before = await publishedConfig(state, tx)
    await put(tx, who, config, state.dueNote, before && isDeepStrictEqual(draft, before.config) ? config : draft)
  })
  live = undefined
  return true
}
/** Publishes an earlier version again. The draft in progress is replaced by it. */
export async function rollback(who: By, version: number, draftVersion: number) {
  await db.$transaction(async tx => {
    const state = await lockStore(tx)
    check(state.draftVersion === draftVersion, "Outra tela alterou o rascunho. Atualize a tela.")
    const row = await tx.storeVersion.findUnique({ where: { version } })
    check(row && version !== state.published, "Escolha uma versão anterior.")
    // The money keeps going to the key in force. An older page never brings back an older account.
    const now = (await publishedConfig(state, tx))!.config, config = { ...complete(row.config), pix: now.pix, card: now.card }
    if (state.accepting) { const [problem] = await openProblems(config, tx); check(!problem, problem ?? "") }
    await put(tx, who, config, "Volta à versão " + version)
  })
  live = undefined
}
/** Leaves out what was typed since the last publication. */
export async function discardDraft(who: By, draftVersion: number) {
  return db.$transaction(async tx => {
    const state = await lockStore(tx)
    check(state.draftVersion === draftVersion && state.published !== null, "Atualize a tela.")
    const { config } = (await publishedConfig(state, tx))!
    await tx.storeState.update({ where: { id: 1 }, data: { draft: config as unknown as Prisma.InputJsonValue, draftVersion: { increment: 1 } } })
    await record(tx, who, "Loja online · rascunho descartado", "")
  })
}

export async function setOpen(who: By, accepting: boolean) {
  return db.$transaction(async tx => {
    const state = await lockStore(tx)
    if (accepting) {
      const published = await publishedConfig(state, tx)
      check(published, "Publique a loja antes de abrir.")
      const [problem] = await openProblems(published.config, tx)
      check(!problem, problem ?? "")
    }
    await tx.storeState.update({ where: { id: 1 }, data: { accepting, revision: { increment: 1 }, ...(accepting ? { pause: null, pausedUntil: null } : {}) } })
    await record(tx, who, accepting ? "Loja online aberta" : "Loja online fechada", "")
  })
}
export async function setPause(who: By, pause: Pause | null, until: Date | null) {
  return db.$transaction(async tx => {
    await lockStore(tx)
    check(!until || +until > Date.now(), "Escolha um horário futuro.")
    await tx.storeState.update({ where: { id: 1 }, data: { pause, pausedUntil: pause ? until : null, revision: { increment: 1 } } })
    await record(tx, who, pause ? "Pedidos online pausados" : "Pedidos online retomados", pause ?? "", until ? "até " + until.toISOString() : "")
  })
}
/** Opens or closes at another time, only today. The published hours come back by themselves. `to` null closes now. */
export async function setToday(who: By, action: TodayAction | "normal", kinds: OrderKind[], to: Date | null) {
  return db.$transaction(async tx => {
    const state = await lockStore(tx), today = todayOf(state), at = Date.now()
    if (action === "normal") {
      check(today, "A loja já segue o horário normal. Atualize a tela.")
      await tx.storeState.update({ where: { id: 1 }, data: { today: Prisma.DbNull, revision: { increment: 1 } } })
      return record(tx, who, "Loja online · horário normal", "")
    }
    const published = await publishedConfig(state, tx)
    check(published && state.accepting, "Ligue a loja antes de mudar o horário de hoje.")
    const { config } = published, time = to ? +to : at
    check(time >= at && time < at + 18 * 3_600_000, "Escolha um horário nas próximas 18 horas.")
    check(action === "close" || time - config.cutoffMinutes * 60_000 > at, "Escolha um horário mais tarde: a loja para de aceitar pedidos " + config.cutoffMinutes + " min antes de fechar.")
    const changes = todayChanges(Object.fromEntries(orderKinds.filter(k => config.kinds[k]).map(k => [k, hoursOf(config, k, today)])), kinds, action, time, at), changed = Object.keys(changes) as (keyof TodayHours)[]
    check(changed.length, "Esse horário não muda nada. Atualize a tela.")
    await tx.storeState.update({ where: { id: 1 }, data: { today: { ...today, ...changes } as Prisma.InputJsonValue, revision: { increment: 1 } } })
    await record(tx, who, "Loja online · horário de hoje", changed.map(k => kindLabels[k]).join(" e "), changed.map(k => kindLabels[k] + " fecha às " + timeText(changes[k]!.to)).join(" · "))
  })
}
/** A change of today ends by itself. */
export async function clearToday(now = new Date()) {
  const state = await db.storeState.findFirst({ where: { NOT: { today: { equals: Prisma.DbNull } } } })
  if (!state || Object.values(todayOf(state)!).some(t => t.until > +now)) return false
  return (await db.storeState.updateMany({ where: { id: 1, revision: state.revision }, data: { today: Prisma.DbNull, revision: { increment: 1 } } })).count > 0
}
/** Extra minutes apply to new orders only. What was promised to a customer does not move. */
export async function setExtra(who: By, extraPrep: number, extraTravel: number) {
  return db.$transaction(async tx => {
    await lockStore(tx)
    await tx.storeState.update({ where: { id: 1 }, data: { extraPrep, extraTravel, revision: { increment: 1 } } })
    await record(tx, who, "Prazo da loja online", "", `Preparo +${extraPrep} min · entrega +${extraTravel} min`)
  })
}
export async function setManual(who: By, until: Date | null) {
  return db.$transaction(async tx => {
    await lockStore(tx)
    await tx.storeState.update({ where: { id: 1 }, data: { manualUntil: until, revision: { increment: 1 } } })
    await record(tx, who, until ? "Aceite automático pausado" : "Aceite automático retomado", "")
  })
}

let live: { at: number; value: Promise<Published | null> } | undefined
/** The published configuration for pages, photos and counters, read at most once a second. Orders always read it again. */
export function liveConfig() {
  if (!live || Date.now() - live.at > 1_000) { const value = readState().then(state => publishedConfig(state)); value.catch(() => { live = undefined }); live = { at: Date.now(), value } }
  return live.value
}
