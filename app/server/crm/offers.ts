import { isDeepStrictEqual } from "node:util"
import { Prisma } from "../../generated/prisma/client.ts"
import type { MenuItem } from "../../src/catalog.ts"
import { channelItems, inChannel } from "../../src/channelPrices.ts"
import { evaluate, matches, type Facts } from "../../src/crm/engine.ts"
import type { CampaignFields, CampaignRow, Objective, OfferRow } from "../../src/crm/model.ts"
import { conditionsOf, describe, standing, type Benefit, type Definitions, type Names, type OfferKind, type Promotion, type Reward, type Status, type TierProgram } from "../../src/crm/offers.ts"

import { initialChoices, prepare } from "../../src/recipes.ts"
import { deliveryPlan } from "../areas.ts"
import { db } from "../db.ts"
import { currentMenu } from "../menu.ts"
import { paymentConfig } from "../payments/config.ts"
import { check, clock, config, dayOf, liveOffers, lockCrm, record, text, today, versionOf, type Operator, type Tx } from "./common.ts"
import { neededCosts } from "./costs.ts"
import { bare, pricedLines, type CostedLine } from "./pricing.ts"
import { segmentMembers } from "./segments.ts"

const nouns: Record<OfferKind, string> = { promotion: "Promoção", reward: "Recompensa", points: "Programa de pontos", cashback: "Cashback", card: "Cartão de selos", tiers: "Níveis", referral: "Indicação" }
const single = new Set<OfferKind>(["points", "cashback", "tiers", "referral"])

export async function namesFor(tx: Tx | typeof db = db): Promise<Names> {
  // One after the other: inside a transaction there is a single connection.
  const { items } = await currentMenu(tx as Tx), { methods } = await paymentConfig(tx as Tx), plan = await deliveryPlan(tx as Tx), tags = await tx.tag.findMany(), segments = await tx.segment.findMany({ select: { id: true, name: true } })
  const offers = await tx.offer.findMany({ select: { id: true, name: true } }), tiers = await tx.offerVersion.findMany({ where: { offer: { kind: "tiers" } }, orderBy: { version: "asc" } })
  const find = <T extends { id: string | number; name: string }>(rows: T[]) => { const map = new Map(rows.map(r => [r.id, r.name])); return (id: string | number) => map.get(id) ?? "item removido" }
  const areas = find([{ id: "default", name: "área padrão" }, ...plan.areas])
  return { product: find(items), method: find(methods), area: areas, tag: find(tags), segment: find(segments), offer: find(offers), tier: find(tiers.flatMap(t => (t.definition as unknown as TierProgram).levels)) }
}

type Input<K extends OfferKind = OfferKind> = { kind: K; name: string; campaignId: number | null; definition: Definitions[K] }
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonObject

export async function saveOffer(tx: Tx, who: Operator, body: Input & { id?: number; revision?: number }) {
  const name = text(body.name)
  check(name, "Dê um nome.")
  if (body.campaignId) check(await tx.campaign.count({ where: { id: body.campaignId, status: { not: "archived" } } }), "Campanha não encontrada.")
  if (body.id === undefined) {
    const { id } = await tx.offer.create({ data: { kind: body.kind, name, campaignId: body.campaignId, draft: json(body.definition), actor: who.actor } })
    await record(tx, who, nouns[body.kind] + ": rascunho criado", name)
    return id
  }
  const row = await tx.offer.findUnique({ where: { id: body.id } })
  check(row && row.kind === body.kind && row.status !== "archived", "Este item não pode ser alterado.")
  check(row.revision === body.revision, "Alterado em outra tela. Reabra antes de salvar.")
  // The published terms stay in force until someone publishes these.
  await tx.offer.update({ where: { id: row.id }, data: { name: row.version ? row.name : name, campaignId: body.campaignId, draft: json({ ...body.definition, ...(row.version && name !== row.name ? { newName: name } : {}) }), revision: { increment: 1 } } })
  await record(tx, who, nouns[body.kind] + ": rascunho alterado", name)
  return row.id
}

/** What must be true before customers can receive it. */
async function problem(tx: Tx, kind: OfferKind, id: number, d: Definitions[OfferKind]): Promise<string | null> {
  const published = async (offerId: number, wanted: "promotion" | "reward") => { const o = await tx.offer.findUnique({ where: { id: offerId } }); return !!o && o.kind === wanted && o.version > 0 && o.status !== "archived" && o.id !== id }
  if ("startsOn" in d && d.startsOn && d.endsOn && d.endsOn < d.startsOn) return "O fim vem antes do início."
  if ("endsOn" in d && d.endsOn && d.endsOn < today()) return "O período já terminou."
  if (kind === "promotion" || kind === "reward") {
    const p = d as Promotion | Reward
    if (!p.benefits.length) return "Escolha o que o cliente recebe."
    if ("group" in p && p.combine === "group" && !p.group.trim()) return "Dê um nome ao grupo."
    for (const b of p.benefits) if (b.kind === "coupon") {
      if (!await published(b.offerId, "promotion")) return "Publique a promoção do cupom futuro antes."
      if ((await versionOf(tx, "promotion", b.offerId, (await tx.offer.findUniqueOrThrow({ where: { id: b.offerId } })).version)).trigger !== "code") return "O cupom futuro precisa de uma promoção com cupom."
    }
  }
  if (kind === "card" && !await published((d as Definitions["card"]).rewardId, "reward")) return "Publique a recompensa do cartão antes."
  if (kind === "referral") for (const g of [(d as Definitions["referral"]).referrer, (d as Definitions["referral"]).referred]) if (g.kind === "coupon" && !await published(g.offerId, "promotion")) return "Publique a promoção do cupom antes."
  if (kind === "tiers") {
    const { levels } = d as TierProgram
    if (!levels.length) return "Crie pelo menos um nível."
    if (levels.some((l, i) => i > 0 && (l.spentCents < levels[i - 1].spentCents || l.orders < levels[i - 1].orders))) return "Cada nível precisa exigir pelo menos o que o anterior exige."
  }
  return null
}
const canPublish = (who: Operator, kind: OfferKind) => check(who.access[kind === "promotion" ? "promotions.publish" : "loyalty.manage"], "Sua função não permite publicar.")

export async function publishOffer(tx: Tx, who: Operator, body: { id: number; revision: number; accept?: boolean }) {
  await lockCrm(tx)
  const row = await tx.offer.findUnique({ where: { id: body.id } })
  check(row && row.revision === body.revision && row.status !== "archived", "Alterado em outra tela. Reabra antes de publicar.")
  canPublish(who, row.kind)
  if (single.has(row.kind)) check(!await tx.offer.count({ where: { kind: row.kind, status: "active", id: { not: row.id } } }), "Já existe um programa ativo deste tipo. Pause o outro antes.")
  if (row.kind === "cashback" && !(await config(tx)).cashbackPolicy) {
    check(body.accept, "Confirme como o cashback entra nos relatórios antes de ativar.")
    const saved = await tx.crmSettings.findUniqueOrThrow({ where: { id: 1 } })
    await tx.crmSettings.update({ where: { id: 1 }, data: { version: { increment: 1 }, values: { ...saved.values as object, cashbackPolicy: { by: who.actor, at: new Date().toISOString() } } } })
    await record(tx, who, "Regra do cashback nos relatórios aceita", row.name)
  }
  const { newName, ...draft } = (row.draft ?? {}) as { newName?: string }
  const definition = (row.draft ? draft : (await tx.offerVersion.findUniqueOrThrow({ where: { offerId_version: { offerId: row.id, version: row.version } } })).definition) as unknown as Definitions[OfferKind]
  const issue = await problem(tx, row.kind, row.id, definition)
  check(!issue, issue ?? "")
  const version = row.draft ? row.version + 1 : row.version
  if (row.draft) await tx.offerVersion.create({ data: { offerId: row.id, version, definition: json(definition), actor: who.actor } })
  await tx.offer.update({ where: { id: row.id }, data: { version, status: "active", draft: Prisma.DbNull, ...(newName ? { name: newName } : {}), revision: { increment: 1 } } })
  await record(tx, who, nouns[row.kind] + (row.version ? ": nova versão publicada" : " ativada"), newName ?? row.name, `Versão ${version} · ${describe(row.kind, definition, await namesFor(tx))}`)
}
export async function setOfferStatus(tx: Tx, who: Operator, body: { id: number; revision: number; status: "active" | "paused" | "archived" }) {
  await lockCrm(tx)
  const row = await tx.offer.findUnique({ where: { id: body.id } })
  check(row && row.revision === body.revision, "Alterado em outra tela. Reabra.")
  check(row.kind === "promotion" ? who.access["promotions.publish"] || (body.status === "paused" && who.access["promotions.pause"]) : who.access["loyalty.manage"], "Sua função não permite esta alteração.")
  if (body.status === "active") {
    check(row.version > 0, "Publique antes de ativar.")
    if (single.has(row.kind)) check(!await tx.offer.count({ where: { kind: row.kind, status: "active", id: { not: row.id } } }), "Já existe um programa ativo deste tipo. Pause o outro antes.")
  }
  // Archived ones come back paused, so nothing starts by accident.
  const status: Status = row.status === "archived" && body.status !== "archived" ? row.version ? "paused" : "draft" : body.status === "paused" && !row.version ? "draft" : body.status
  await tx.offer.update({ where: { id: row.id }, data: { status, revision: { increment: 1 } } })
  await record(tx, who, nouns[row.kind] + { active: " ativada", paused: " pausada", archived: " arquivada", draft: " restaurada" }[status], row.name)
}
export async function duplicateOffer(tx: Tx, who: Operator, body: { id: number; name: string; startsOn?: string | null; endsOn?: string | null; campaignId?: number | null }) {
  const row = await tx.offer.findUnique({ where: { id: body.id }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } })
  check(row, "Item não encontrado.")
  const { newName: _, ...definition } = (row.draft ?? row.versions[0]?.definition) as { newName?: string }
  return saveOffer(tx, who, { kind: row.kind, name: body.name, campaignId: body.campaignId === undefined ? row.campaignId : body.campaignId, definition: { ...definition, ...(body.startsOn !== undefined ? { startsOn: body.startsOn ?? undefined } : {}), ...(body.endsOn !== undefined ? { endsOn: body.endsOn ?? undefined } : {}) } as unknown as Definitions[OfferKind] })
}

export async function offerRows(kinds: OfferKind[], archived = false): Promise<OfferRow[]> {
  const rows = await db.offer.findMany({ where: { kind: { in: kinds }, status: archived ? "archived" : { not: "archived" } }, orderBy: { id: "desc" }, include: { versions: { orderBy: { version: "desc" }, take: 1 }, image: { select: { offerId: true } } } })
  const used = new Map((await db.benefitUse.groupBy({ by: ["offerId"], where: { state: { not: "released" }, offerId: { in: rows.map(r => r.id) } }, _count: true, _sum: { itemCents: true, feeCents: true } })).map(u => [u.offerId, u]))
  const names = await namesFor(), day = today()
  return rows.map(r => {
    const { newName, ...draft } = (r.draft ?? {}) as { newName?: string }, own = r.versions[0]?.definition as unknown as Definitions[OfferKind] | undefined
    const definition = own ?? draft as unknown as Definitions[OfferKind], use = used.get(r.id)
    return { id: r.id, kind: r.kind, name: newName ?? r.name, status: r.status, standing: standing(r.status, definition as { startsOn?: string }, day), version: r.version, revision: r.revision, campaignId: r.campaignId, changed: !!r.draft && r.version > 0 && (!isDeepStrictEqual(draft, own) || !!newName),
      definition, draft: r.draft ? draft as unknown as Definitions[OfferKind] : null, summary: describe(r.kind, definition, names), uses: use?._count ?? 0, discountCents: (use?._sum.itemCents ?? 0) + (use?._sum.feeCents ?? 0), image: !!r.image, updatedBy: r.versions[0]?.actor ?? r.actor, at: (r.versions[0]?.createdAt ?? r.createdAt).toISOString() }
  })
}
export async function offerHistory(id: number) {
  const row = await db.offer.findUnique({ where: { id }, include: { versions: { orderBy: { version: "desc" } } } }), names = await namesFor()
  return row && row.versions.map(v => ({ version: v.version, actor: v.actor, at: v.createdAt.toISOString(), summary: describe(row.kind, v.definition as unknown as Definitions[OfferKind], names) }))
}

// ---- What a manager should know before publishing

const discounts = (b: Benefit) => b.kind !== "points" && b.kind !== "cashback" && b.kind !== "coupon"
/** One plain unit of a product at its price in the counter, with every required choice at its cheapest. */
function sample(listed: MenuItem, menu: MenuItem[]): CostedLine | null {
  try {
    const item = inChannel(listed, "Counter"), items = channelItems(menu, "Counter")
    const changes = initialChoices(item, items)
    for (const g of item.groups) if (!g.halves && (g.max ?? 1) === 1 && !changes[g.label] && g.options.length) changes[g.label] = g.defaultLabel ?? [...g.options].sort((a, b) => a.price - b.price)[0].label
    prepare(item, changes, true, items)
    return pricedLines([{ id: item.id, productId: item.id, name: item.name, quantity: 1, changes }], items, "Counter")[0]
  } catch { return null }
}
export async function offerWarnings(kind: OfferKind, d: Definitions[OfferKind], offerId: number | null) {
  const warnings: string[] = []
  if (kind !== "promotion" && kind !== "reward") return { warnings, products: [] }
  const p = d as Promotion & Reward, { items } = await currentMenu(), settings = await config(), names = await namesFor()
  const active = items.filter(i => i.availability === "active")
  const selectors = p.benefits.flatMap(b => b.kind === "buyGet" ? [b.buy, b.get] : b.kind === "bundle" ? b.parts.map(x => x.of) : "of" in b ? [b.of] : [])
  const samples = active.flatMap(i => { const l = sample(i, items); return l && selectors.some(s => matches(s, l) || (s.options.length > 0 && matches({ ...s, options: [] }, l))) ? [l] : [] })
  const costs = await neededCosts(db, samples), facts: Facts = { source: "Counter", type: "Delivery", method: null, areaId: null, ...clock(), customer: null }
  // Enough units of each product for its own rule to apply, judged without the conditions about the customer.
  const free = { ...p, rules: { all: true, groups: [] } }
  const products = samples.map(l => {
    const units = Math.max(1, ...p.benefits.map(b => b.kind === "buyGet" ? b.units + b.gets : b.kind === "percent" ? b.minUnits ?? 1 : b.kind === "steps" && b.by === "units" ? b.steps.at(-1)?.from ?? 1 : 1))
    const priced = evaluate({ lines: [{ ...bare([l])[0], units }], feeCents: 0, facts, candidates: [{ offerId: 0, version: 0, kind: "promotion", name: "", points: 0, chosen: false, def: { ...free, startsOn: undefined, endsOn: undefined } }] })
    const cost = costs.each.get(l.id)!, net = priced.itemsCents - priced.discountCents
    return { id: l.id, name: l.name, priceCents: l.unitCents, units, discountCents: priced.discountCents, costCents: cost.missing ? null : cost.cents * units, marginCents: cost.missing ? null : net - cost.cents * units, marginPercent: cost.missing || net <= 0 ? null : (net - cost.cents * units) / net }
  }).filter(x => x.discountCents > 0)
  const list = (rows: { name: string }[]) => rows.slice(0, 5).map(r => r.name).join(", ") + (rows.length > 5 ? ` e mais ${rows.length - 5}` : "")
  const losing = products.filter(x => x.marginCents !== null && x.marginCents < 0), unknown = products.filter(x => x.costCents === null), thin = products.filter(x => settings.marginPercent !== null && x.marginPercent !== null && x.marginPercent * 10_000 < settings.marginPercent && x.marginCents! >= 0)
  if (losing.length) warnings.push("Pode dar prejuízo em ingredientes: " + list(losing) + ".")
  if (thin.length) warnings.push("Margem abaixo do mínimo definido: " + list(thin) + ".")
  if (unknown.length) warnings.push("Sem custo cadastrado, margem desconhecida: " + list(unknown) + ".")
  if (p.benefits.some(b => b.kind === "delivery") && !conditionsOf(p.rules).some(c => c.kind === "area" || c.kind === "subtotal")) warnings.push("Entrega com desconto em todas as áreas e sem pedido mínimo. Confira as áreas distantes.")
  if (kind === "promotion" && p.benefits.some(discounts) && !p.maxCents && !p.limits.budget && !p.limits.total && p.benefits.some(b => b.kind === "percent" || b.kind === "steps")) warnings.push("Sem valor máximo por pedido, sem orçamento e sem limite de usos.")
  if (settings.guard.maxPercent !== undefined) warnings.push(`O desconto do pedido é limitado a ${settings.guard.maxPercent / 100}% nos limites da loja.`)
  if (kind === "promotion" && p.combine !== "alone") {
    const others = (await liveOffers(db, ["promotion"])).filter(o => o.id !== offerId && o.definition.combine !== "alone" && overlaps(p, o.definition) && !(p.combine === "group" && o.definition.group === p.group) && o.definition.benefits.some(discounts))
    if (others.length) warnings.push("Pode somar com: " + list(others) + ".")
  }
  for (const c of conditionsOf(p.rules)) if (c.kind === "segment") for (const id of c.in) if (!(await segmentMembers(db, id)).length) warnings.push(`O segmento ${names.segment(id)} está vazio.`)
  return { warnings, products: products.sort((a, b) => (a.marginPercent ?? 9) - (b.marginPercent ?? 9)).slice(0, 30) }
}
/** Whether two offers can be in force on the same day of the week in the same period. */
export function overlaps(a: Promotion, b: Promotion) {
  if ((a.endsOn && b.startsOn && a.endsOn < b.startsOn) || (b.endsOn && a.startsOn && b.endsOn < a.startsOn)) return false
  const days = (p: Promotion) => { const c = p.rules.all ? conditionsOf(p.rules).find(x => x.kind === "weekday" && !x.not) : undefined; return c?.kind === "weekday" ? c.in : [1, 2, 3, 4, 5, 6, 7] }
  return days(a).some(d => days(b).includes(d))
}

// ---- Campaigns

export async function saveCampaign(tx: Tx, who: Operator, body: { id?: number; revision?: number; fields: CampaignFields }) {
  const f = body.fields, name = text(f.name)
  check(name, "Dê um nome à campanha.")
  check(f.endsOn >= f.startsOn, "O fim vem antes do início.")
  if (f.segmentId) check(await tx.segment.count({ where: { id: f.segmentId, archivedAt: null } }), "Segmento não encontrado.")
  const data = { ...f, name, startsOn: new Date(f.startsOn), endsOn: new Date(f.endsOn), actor: who.actor }
  if (body.id === undefined) {
    const { id } = await tx.campaign.create({ data })
    await record(tx, who, "Campanha criada", name)
    return id
  }
  const { count } = await tx.campaign.updateMany({ where: { id: body.id, revision: body.revision, status: { not: "archived" } }, data: { ...data, revision: { increment: 1 } } })
  check(count, "A campanha mudou em outra tela. Reabra.")
  await record(tx, who, "Campanha alterada", name)
  return body.id
}
export async function setCampaignStatus(tx: Tx, who: Operator, body: { id: number; revision: number; status: "active" | "paused" | "archived" }) {
  await lockCrm(tx)
  const row = await tx.campaign.findUnique({ where: { id: body.id }, include: { offers: { select: { version: true } } } })
  check(row && row.revision === body.revision, "A campanha mudou em outra tela. Reabra.")
  if (body.status === "active") check(row.offers.some(o => o.version > 0), "Publique ao menos uma oferta da campanha antes.")
  if (body.status === "active") check(dayOf(row.endsOn)! >= today(), "O período da campanha já terminou.")
  await tx.campaign.update({ where: { id: row.id }, data: { status: body.status, revision: { increment: 1 } } })
  await record(tx, who, { active: "Campanha ativada", paused: "Campanha pausada", archived: "Campanha encerrada" }[body.status], row.name)
}
/** The campaign and drafts of its offers, moved to another period. Nothing in the copy is active. */
export async function duplicateCampaign(tx: Tx, who: Operator, body: { id: number; name: string; startsOn: string; endsOn: string }) {
  const row = await tx.campaign.findUnique({ where: { id: body.id }, include: { offers: { where: { status: { not: "archived" } } } } })
  check(row, "Campanha não encontrada.")
  const id = await saveCampaign(tx, who, { fields: { name: body.name, description: row.description, objective: row.objective as Objective, segmentId: row.segmentId, startsOn: body.startsOn, endsOn: body.endsOn, budget: row.budget, maxUses: row.maxUses, perCustomer: row.perCustomer, owner: row.owner, notes: row.notes } })
  for (const o of row.offers) await duplicateOffer(tx, who, { id: o.id, name: `${o.name} · ${body.name}`.slice(0, 80), startsOn: body.startsOn, endsOn: body.endsOn, campaignId: id })
  return id
}
export async function campaignRows(archived = false): Promise<CampaignRow[]> {
  const rows = await db.campaign.findMany({ where: { status: archived ? "archived" : { not: "archived" } }, orderBy: [{ startsOn: "desc" }, { id: "desc" }], include: { offers: { select: { id: true, name: true, status: true, versions: { orderBy: { version: "desc" }, take: 1, select: { definition: true } } } } } })
  const used = new Map((await db.benefitUse.groupBy({ by: ["campaignId"], where: { state: { not: "released" }, campaignId: { not: null } }, _count: true, _sum: { itemCents: true, feeCents: true } })).map(u => [u.campaignId, u])), day = today()
  const result: CampaignRow[] = []
  for (const r of rows) {
    const period = { startsOn: dayOf(r.startsOn)!, endsOn: dayOf(r.endsOn)! }, use = used.get(r.id)
    result.push({ id: r.id, name: r.name, description: r.description, objective: r.objective as Objective, segmentId: r.segmentId, ...period, budget: r.budget, maxUses: r.maxUses, perCustomer: r.perCustomer, owner: r.owner, notes: r.notes, status: r.status, revision: r.revision, standing: standing(r.status, period, day),
      offers: r.offers.map(o => ({ id: o.id, name: o.name, standing: standing(o.status, (o.versions[0]?.definition ?? null) as { startsOn?: string } | null, day) })), uses: use?._count ?? 0, spentCents: (use?._sum.itemCents ?? 0) + (use?._sum.feeCents ?? 0), audience: r.segmentId ? (await segmentMembers(db, r.segmentId)).length : null })
  }
  return result
}
