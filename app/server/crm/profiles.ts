import { Prisma } from "../../generated/prisma/client.ts"
import { phoneKey, profileIssue, sameAddress, type Address } from "../../src/customers.ts"
import { channelList, channels, type Channel, type ConsentSource, type ConsentState, type CustomerPage, type GrantView, type Loyalty, type Preference, type Profile, type ProfileFields, type RhythmView, type Tag, type Tone } from "../../src/crm/model.ts"
import { lifeGroups, type GroupKey } from "../../src/crm/groups.ts"
import { limitsOf, rhythmOf, rhythmText, type RhythmFacts } from "../../src/crm/rhythm.ts"
import type { Access } from "../../src/permissions.ts"
import { normalize, searchTerms } from "../../src/search.ts"
import { db } from "../db.ts"
import { stored } from "../customers.ts"
import { buys, check, config, CrmError, dayOf, family, liveOffers, lockCrm, plusDays, record, text, today, versionOf, type By, type Operator, type Tx } from "./common.ts"
import { couponPage, randomCode } from "./coupons.ts"
import { duplicatesOf } from "./merge.ts"
import { rhythmFacts } from "./rhythm.ts"
import { membersOf, segmentMembers } from "./segments.ts"
import { checkCard, grantReward, welcome } from "./settle.ts"
import { tierView } from "./tiers.ts"
import { balance, give, take } from "./wallet.ts"

export const pageSize = 50
type Filter = { search?: string; tag?: number; segment?: number; group?: GroupKey; /** New in a period, or back in it after buying before. */ came?: { kind: "new" | "back"; from: string; to: string }; status?: string; sort?: "name" | "recent" | "spent" }
const digits = (value: string) => value.replace(/\D/g, "")

/** How often someone buys, without any amount. */
export const rhythmView = (facts: RhythmFacts | undefined): RhythmView | null => facts ? { status: rhythmOf(facts), usual: limitsOf(facts) && Math.round(facts.usual!), text: rhythmText(facts) } : null
export async function customerPage(f: Filter, offset: number, access: Access): Promise<CustomerPage> {
  const words = f.search ?? "", number = phoneKey(words), byPhone = number.length >= 4 && !/[a-z]/i.test(words), document = byPhone && access["customers.edit"] ? digits(words) : ""
  const lists: number[][] = f.segment ? [await segmentMembers(db, f.segment)] : [], group = f.group && lifeGroups(await config()).find(g => g.key === f.group), ago = (day: string) => Math.max(0, Math.round((Date.parse(today()) - Date.parse(day)) / 86_400_000))
  check(!group?.money || access["customers.insights"], "Sua função não vê gastos dos clientes.")
  if (group) lists.push(await membersOf(db, group.rules))
  if (f.came) { const { kind, from, to } = f.came, span = { min: ago(to), max: ago(from) }; lists.push(await membersOf(db, { all: true, groups: [{ all: true, items: kind === "new" ? [{ field: "first", ...span }] : [{ field: "visited", ...span }, { field: "first", min: span.max + 1 }] }] })) }
  const members = lists.length ? lists.reduce((a, b) => { const both = new Set(b); return a.filter(id => both.has(id)) }) : null
  const escaped = (t: string) => "%" + t.replace(/[\\%_]/g, "\\$&") + "%"
  const where = Prisma.join([Prisma.sql`c."mergedIntoId" IS NULL`, Prisma.sql`${f.status ? Prisma.sql`c.status::text = ${f.status}` : Prisma.sql`c.status <> 'archived'`}`,
    ...(words ? [byPhone ? Prisma.sql`(c.phone LIKE ${escaped(number)} OR EXISTS (SELECT FROM "CustomerPhone" p WHERE p."customerId" = c.id AND p.phone LIKE ${escaped(number)}) OR (${document} <> '' AND c.document = ${document}))`
      : words.includes("@") ? Prisma.sql`c.email LIKE ${escaped(words.trim().toLowerCase())}` : Prisma.join(searchTerms(words).map(t => Prisma.sql`c."searchName" LIKE ${escaped(t)}`), " AND ")] : []),
    ...(f.tag ? [Prisma.sql`EXISTS (SELECT FROM "CustomerTag" t WHERE t."customerId" = c.id AND t."tagId" = ${f.tag})`] : []), ...(members ? [Prisma.sql`c.id = ANY(${members})`] : [])], " AND ")
  const [{ total }] = await db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM "Customer" c WHERE ${where}`
  const order = f.sort === "recent" ? Prisma.sql`s.last DESC NULLS LAST, c."searchName", c.id` : f.sort === "spent" && access["customers.insights"] ? Prisma.sql`s.net DESC NULLS LAST, c."searchName", c.id` : Prisma.sql`c."searchName", c.id`
  // By name, only the page's customers are totalled. The other orders need everyone's totals first.
  const all = f.sort === "recent" || f.sort === "spent"
  const page = all ? null : (await db.$queryRaw<{ id: number }[]>`SELECT c.id FROM "Customer" c WHERE ${where} ORDER BY ${order} LIMIT ${pageSize + 1} OFFSET ${offset}`).map(r => r.id)
  const ids = page && (await db.customer.findMany({ where: { OR: [{ id: { in: page } }, { mergedIntoId: { in: page } }] }, select: { id: true } })).map(r => r.id)
  const rows = await db.$queryRaw<{ id: number; name: string; phone: string; status: ProfileFields["status"]; tags: number[] | null; purchases: number; spentCents: number; lastOn: string | null }[]>`
    WITH ${buys(ids)}, s AS (SELECT customer, count(*)::int AS orders, sum(net)::float8 AS net, max(day) AS last FROM buys GROUP BY 1)
    SELECT c.id, c.name, c.phone, c.status::text AS status, (SELECT array_agg(t."tagId" ORDER BY t."tagId") FROM "CustomerTag" t JOIN "Tag" g ON g.id = t."tagId" WHERE t."customerId" = c.id AND g."archivedAt" IS NULL) AS tags,
      coalesce(s.orders, 0) AS purchases, coalesce(s.net, 0) AS "spentCents", to_char(s.last, 'YYYY-MM-DD') AS "lastOn"
    FROM "Customer" c LEFT JOIN s ON s.customer = c.id WHERE ${page ? Prisma.sql`c.id = ANY(${page})` : where} ORDER BY ${order} LIMIT ${pageSize + 1} OFFSET ${page ? 0 : offset}`
  const shown = rows.slice(0, pageSize), known = shown.map(r => r.id), facts = new Map((await rhythmFacts(db, ids ?? (await db.customer.findMany({ where: { OR: [{ id: { in: known } }, { mergedIntoId: { in: known } }] }, select: { id: true } })).map(r => r.id))).map(r => [r.id, r]))
  return { total, more: rows.length > pageSize, ...(group ? { group: { label: group.label, why: group.why } } : {}), rows: shown.map(r => ({ ...r, tags: r.tags ?? [], rhythm: rhythmView(facts.get(r.id)), spentCents: access["customers.insights"] ? r.spentCents : null })) }
}

export async function consentsOf(tx: Tx | typeof db, customerId: number): Promise<ConsentState[]> {
  const rows = await tx.consent.findMany({ where: { customerId }, distinct: ["channel"], orderBy: { id: "desc" } })
  return rows.map(r => ({ channel: r.channel as Channel, granted: r.granted, at: r.createdAt.toISOString(), source: r.source, policy: r.policy, actor: r.actor }))
}
export async function grantsOf(tx: Tx | typeof db, customerId: number, open = false): Promise<GrantView[]> {
  const day = today()
  const rows = await tx.rewardGrant.findMany({ where: { customerId, ...(open ? { canceledAt: null } : {}) }, orderBy: { id: "desc" }, take: 100, include: { offer: { select: { name: true } }, uses: { where: { state: { not: "released" } }, select: { state: true } } } })
  return rows.map(r => ({ id: r.id, offerId: r.offerId, name: r.offer.name, source: r.source, expiresOn: dayOf(r.expiresOn),
    state: r.canceledAt ? "canceled" as const : r.uses[0] ? r.uses[0].state === "used" ? "used" as const : "reserved" as const : r.expiresOn && dayOf(r.expiresOn)! < day ? "expired" as const : "available" as const })).filter(g => !open || g.state === "available")
}
export async function loyaltyOf(tx: Tx | typeof db, customerId: number): Promise<Loyalty> {
  const live = await liveOffers(tx, ["points", "cashback", "card", "tiers", "referral"]), has = (kind: string) => live.some(o => o.kind === kind)
  const row = await tx.customer.findUniqueOrThrow({ where: { id: customerId }, select: { enrolledAt: true, referralCode: true } })
  const cards: Loyalty["cards"] = []
  for (const o of live) if (o.kind === "card") {
    const def = await versionOf(tx as Tx, "card", o.id, o.version), reward = await tx.offer.findUnique({ where: { id: def.rewardId }, select: { name: true } })
    cards.push({ offerId: o.id, name: o.name, stamps: (await balance(tx, customerId, "stamps", o.id)).available, needed: def.needed, reward: reward?.name ?? "" })
  }
  const points = live.find(o => o.kind === "points")
  return { enrolled: !!row.enrolledAt, term: points ? (await versionOf(tx as Tx, "points", points.id, points.version)).term : null, points: await balance(tx, customerId, "points"), cashback: await balance(tx, customerId, "cashback"), cards, grants: await grantsOf(tx, customerId, true), tier: await tierView(tx, customerId), referralCode: row.referralCode,
    programs: { points: !!points, cashback: has("cashback"), cards: has("card"), tiers: has("tiers"), referral: has("referral"), enrollment: live.some(o => "enrolled" in o.definition && o.definition.enrolled) } }
}

const full = { tags: { select: { tagId: true } }, phones: { orderBy: { id: "asc" } } } satisfies Prisma.CustomerInclude
type Full = Prisma.CustomerGetPayload<{ include: typeof full }>
export const fieldsOf = (row: Full): ProfileFields => ({ name: row.name, phone: row.phone, shared: row.shared, preferredName: row.preferredName ?? "", business: row.business, whatsapp: row.whatsapp ?? "", email: row.email ?? "", document: row.document ?? "",
  birthday: row.birthDay && row.birthMonth ? { day: row.birthDay, month: row.birthMonth, year: row.birthYear } : null, origin: row.origin ?? "", preferredSource: row.preferredSource, preferredMethod: row.preferredMethod, status: row.status,
  phones: row.phones.map(p => ({ phone: p.phone, label: p.label })), addresses: row.addresses as Address[], preferences: row.preferences as Preference[], tagIds: row.tags.map(t => t.tagId) })
export const readFull = (tx: Tx | typeof db, id: number) => tx.customer.findUnique({ where: { id }, include: full })

export async function profile(id: number, access: Access): Promise<Profile | null> {
  const row = await readFull(db, id)
  if (!row) return null
  const ids = await family(db, id)
  const credit = access["credit.view"] || access["credit.manage"] ? await db.creditAccount.findUnique({ where: { customerId: id }, include: { entries: { select: { amount: true } } } }) : null
  const notes = await db.customerNote.findMany({ where: { customerId: { in: ids }, removedAt: null, ...(access["customers.notes"] ? {} : { restricted: false }) }, orderBy: { id: "desc" }, take: 50 })
  const deliveries = await db.$queryRaw<{ address: string; orders: number; lastOn: string }[]>`SELECT d.address, count(*)::int AS orders, to_char(max(o."createdAt" AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM-DD') AS "lastOn" FROM "Delivery" d JOIN "Order" o ON o.id = d."orderId" WHERE o."customerId" = ANY(${ids}) AND o."canceledAt" IS NULL GROUP BY 1 ORDER BY 3 DESC LIMIT 200`
  const addresses = row.addresses as Address[]
  const merges = await db.customerMerge.findMany({ where: { targetId: id, undoneAt: null }, orderBy: { id: "desc" } }), names = new Map((await db.customer.findMany({ where: { id: { in: merges.map(m => m.sourceId) } }, select: { id: true, name: true } })).map(c => [c.id, c.name]))
  const { document, ...fields } = fieldsOf(row)
  return { ...fields, document: access["customers.edit"] ? document : "", id, version: row.version, registeredOn: row.registeredAt ? new Date(+row.registeredAt - 3 * 3_600_000).toISOString().slice(0, 10) : null, anonymized: !!row.anonymizedAt, mergedInto: row.mergedIntoId,
    merged: merges.map(m => ({ id: m.sourceId, name: names.get(m.sourceId) ?? "", mergeId: m.id, at: m.createdAt.toISOString() })), loyalty: await loyaltyOf(db, id), consents: await consentsOf(db, id), coupons: (await couponPage({ customerId: id }, 0, 30)).rows,
    notes: notes.map(n => ({ id: n.id, body: n.body, restricted: n.restricted, actor: n.actor, at: n.createdAt.toISOString() })),
    credit: credit && { balance: credit.entries.reduce((sum, e) => sum.plus(e.amount), new Prisma.Decimal(0)).times(100).toNumber(), limit: credit.limit.times(100).toNumber(), blocked: credit.blocked },
    addressUse: addresses.flatMap(a => { const same = deliveries.filter(d => sameAddress(d.address, a.address)); return same.length ? [{ address: a.address, orders: same.reduce((n, d) => n + d.orders, 0), lastOn: same.map(d => d.lastOn).sort().at(-1)! }] : [] }),
    duplicates: access["customers.merge"] ? await duplicatesOf(id) : [] }
}

/** Check digits only. Whether the number belongs to someone is not known here. */
export function validDocument(value: string) {
  const d = digits(value)
  if (/^(\d)\1+$/.test(d)) return false
  const digit = (count: number, weights: (i: number) => number) => { const rest = [...d.slice(0, count)].reduce((sum, c, i) => sum + Number(c) * weights(i), 0) % 11; return rest < 2 ? 0 : 11 - rest }
  if (d.length === 11) return digit(9, i => 10 - i) === Number(d[9]) && digit(10, i => 11 - i) === Number(d[10])
  if (d.length === 14) return digit(12, i => i < 4 ? 5 - i : 13 - i) === Number(d[12]) && digit(13, i => i < 5 ? 6 - i : 14 - i) === Number(d[13])
  return false
}
export function fieldsIssue(f: ProfileFields) {
  const base = profileIssue({ name: f.name, phone: f.phone, addresses: f.addresses })
  if (base) return base
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) return "Confira o e-mail."
  if (f.document && !validDocument(f.document)) return "Confira o CPF ou CNPJ."
  if (f.whatsapp && !/^\d{10,11}$/.test(phoneKey(f.whatsapp))) return "Confira o WhatsApp com DDD."
  if (f.phones.some(p => !/^\d{8,11}$/.test(phoneKey(p.phone)))) return "Confira os outros telefones."
  const b = f.birthday
  if (b && new Date(Date.UTC(b.year ?? 2024, b.month - 1, b.day)).getUTCMonth() !== b.month - 1) return "Confira a data de aniversário."
  return ""
}
const labels: Partial<Record<keyof ProfileFields, string>> = { name: "nome", phone: "telefone", preferredName: "como chamar", business: "tipo", whatsapp: "WhatsApp", email: "e-mail", document: "CPF ou CNPJ", birthday: "aniversário", origin: "como conheceu", preferredSource: "canal preferido", preferredMethod: "pagamento preferido", status: "situação", phones: "outros telefones", addresses: "endereços", preferences: "preferências", tagIds: "etiquetas" }

export async function saveProfile(tx: Tx, who: Operator, body: { id?: number; version?: number; fields: ProfileFields }) {
  const f = body.fields, issue = fieldsIssue(f)
  check(!issue, issue)
  const phone = phoneKey(f.phone)
  const data = { name: f.name.trim(), searchName: normalize(f.name), phone, shared: f.shared, preferredName: text(f.preferredName) || null, business: f.business, whatsapp: phoneKey(f.whatsapp) || null, email: f.email.trim().toLowerCase() || null, document: digits(f.document) || null,
    birthDay: f.birthday?.day ?? null, birthMonth: f.birthday?.month ?? null, birthYear: f.birthday?.year ?? null, origin: text(f.origin) || null, preferredSource: f.preferredSource, preferredMethod: f.preferredMethod, status: f.status,
    addresses: f.addresses.map(stored) as unknown as Prisma.InputJsonArray, preferences: f.preferences.map(p => ({ kind: p.kind, text: text(p.text) })).filter(p => p.text), actor: who.actor }
  const phones = [...new Map(f.phones.map(p => [phoneKey(p.phone), text(p.label)])).entries()].filter(([p]) => p !== phone).map(([phone, label]) => ({ phone, label }))
  const tags = (await tx.tag.findMany({ where: { id: { in: f.tagIds } }, select: { id: true } })).map(t => ({ tagId: t.id }))
  try {
    if (body.id === undefined) {
      const { id } = await tx.customer.create({ data: { ...data, phones: { create: phones }, tags: { create: tags } }, select: { id: true } })
      await record(tx, who, "Cliente cadastrado", "Cliente #" + id, "", { customerId: id })
      return id
    }
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${body.id} FOR NO KEY UPDATE`
    const old = await readFull(tx, body.id)
    check(old && old.version === body.version && old.mergedIntoId === null && !old.anonymizedAt, "Cadastro alterado em outra tela. Reabra o cliente.")
    const before = fieldsOf(old)
    // Someone who cannot see the document sends it empty; that never erases it.
    await tx.customer.update({ where: { id: body.id }, data: { ...data, version: { increment: 1 }, phones: { deleteMany: {}, create: phones }, tags: { deleteMany: {}, create: tags } } })
    const changed = (Object.keys(labels) as (keyof ProfileFields)[]).filter(k => JSON.stringify(k === "tagIds" ? [...before.tagIds].sort() : before[k]) !== JSON.stringify(k === "tagIds" ? tags.map(t => t.tagId).sort() : k === "phone" ? phone : k === "addresses" ? f.addresses.map(stored) : f[k]))
    // Which fields changed, never their values: the log is read by people who may not see them.
    await record(tx, who, "Cadastro alterado", "Cliente #" + body.id, changed.map(k => labels[k]).join(", "), { customerId: body.id })
    return body.id
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new CrmError("Este telefone já tem cadastro. Se for outra pessoa, marque que o número é compartilhado.")
    throw error
  }
}

export async function addNote(tx: Tx, who: Operator, body: { customerId: number; body: string; restricted: boolean }) {
  check(body.body.trim(), "Escreva a observação.")
  check(!body.restricted || who.access["customers.notes"], "Sua função não permite observações restritas.")
  await tx.customerNote.create({ data: { customerId: body.customerId, body: body.body.trim(), restricted: body.restricted, actor: who.actor } })
}
export async function removeNote(tx: Tx, who: Operator, body: { id: number }) {
  const { count } = await tx.customerNote.updateMany({ where: { id: body.id, removedAt: null, ...(who.access["customers.notes"] ? {} : { restricted: false }) }, data: { removedAt: new Date(), removedBy: who.actor } })
  check(count, "Observação não encontrada.")
}
export async function setConsent(tx: Tx, who: By, body: { customerId: number; channels: { channel: Channel; granted: boolean }[]; source: ConsentSource; policy?: string }) {
  await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${body.customerId} FOR NO KEY UPDATE`
  const now = new Map((await consentsOf(tx, body.customerId)).map(c => [c.channel, c.granted])), { policy } = await config(tx)
  const changes = body.channels.filter(c => channelList.includes(c.channel) && (now.get(c.channel) ?? false) !== c.granted || (!now.has(c.channel) && !c.granted))
  if (!changes.length) return
  check(!changes.some(c => c.granted) || policy.trim(), "Escreva o texto de permissão em Preferências antes de registrar um sim.")
  await tx.consent.createMany({ data: changes.map(c => ({ customerId: body.customerId, channel: c.channel, granted: c.granted, source: body.source, policy: body.policy ?? policy.trim().slice(0, 500), actor: who.actor })) })
  await record(tx, who, "Permissões de contato", "Cliente #" + body.customerId, changes.map(c => channels[c.channel] + ": " + (c.granted ? "sim" : "não")).join(", "), { customerId: body.customerId })
}

// ---- Loyalty, by hand

export async function enroll(tx: Tx, who: Operator, body: { customerId: number; enrolled: boolean }) {
  await lockCrm(tx)
  const { count } = await tx.customer.updateMany({ where: { id: body.customerId, mergedIntoId: null, anonymizedAt: null, enrolledAt: body.enrolled ? null : { not: null } }, data: { enrolledAt: body.enrolled ? new Date() : null } })
  if (!count) return
  await record(tx, who, body.enrolled ? "Entrou na fidelidade" : "Saiu da fidelidade", "Cliente #" + body.customerId, "", { customerId: body.customerId })
  const [points] = await liveOffers(tx, ["points"])
  if (body.enrolled && points?.definition.welcome) await welcome(tx, body.customerId, points, points.definition.welcome, points.definition.validDays, who)
}
type Adjustment = { customerId: number; currency: "points" | "cashback" | "stamps"; amount: number; reason: string; cardId?: number; opening?: boolean; requestId?: string }
export async function adjust(tx: Tx, who: Operator, body: Adjustment) {
  check(who.access[body.currency === "cashback" ? "cashback.adjust" : "loyalty.adjust"], "Sua função não permite este ajuste.")
  check(body.reason.trim(), "Informe o motivo.")
  check(body.amount !== 0, "Informe a quantidade.")
  await lockCrm(tx)
  const live = (await liveOffers(tx, [body.currency === "stamps" ? "card" : body.currency])).find(o => body.currency !== "stamps" || o.id === body.cardId)
  check(live, "Ative o programa antes de ajustar saldos.")
  const valid = "validDays" in live.definition ? live.definition.validDays : undefined, n = await tx.walletEntry.count({ where: { customerId: body.customerId, kind: { in: ["adjustment", "opening"] } } })
  const base = { customerId: body.customerId, currency: body.currency, offerId: live.id, offerVersion: live.version, reason: body.reason.trim(), key: `adjust:${body.requestId ?? body.customerId + ":" + n}` }
  if (body.amount > 0) await give(tx, { ...base, kind: body.opening ? "opening" : "adjustment", amount: body.amount, expiresOn: valid ? plusDays(today(), valid) : null }, who)
  else await take(tx, { ...base, kind: "adjustment", amount: -body.amount }, who)
  if (body.currency === "stamps") await checkCard(tx, body.customerId, live.id, who)
  const today0 = new Date(today() + "T00:00:00-03:00"), many = await tx.walletEntry.count({ where: { actor: who.actor, kind: "adjustment", createdAt: { gte: today0 } } })
  if (many === 10) await tx.reviewItem.createMany({ data: [{ key: `adjust:${who.actor}:${today()}`, kind: "Ajustes", detail: `${who.actor} fez 10 ajustes de saldo hoje` }], skipDuplicates: true })
  await record(tx, who, body.opening ? "Saldo inicial lançado" : "Saldo ajustado", "Cliente #" + body.customerId, `${body.amount > 0 ? "+" : ""}${body.currency === "cashback" ? (body.amount / 100).toFixed(2).replace(".", ",") + " de cashback" : body.amount + (body.currency === "stamps" ? " selos" : " pontos")} · ${body.reason.trim()}`, { customerId: body.customerId })
}
export async function issueReward(tx: Tx, who: Operator, body: { customerId: number; offerId: number; reason: string; expiresOn: string | null; requestId?: string }) {
  check(body.reason.trim(), "Informe o motivo.")
  check(!body.expiresOn || body.expiresOn >= today(), "Escolha uma data futura.")
  const reward = await tx.offer.findUnique({ where: { id: body.offerId } })
  check(reward?.kind === "reward" && reward.status === "active", "Esta recompensa não está ativa.")
  check(await tx.customer.count({ where: { id: body.customerId, mergedIntoId: null, anonymizedAt: null } }), "Cliente não encontrado.")
  await grantReward(tx, { customerId: body.customerId, offerId: reward.id, version: reward.version, source: "Entregue pela equipe", reason: body.reason.trim(), key: "manual:" + (body.requestId ?? randomCode("", 16)), ...(body.expiresOn ? { expiresOn: body.expiresOn } : {}) }, who)
  await record(tx, who, "Recompensa entregue", reward.name, body.reason.trim(), { customerId: body.customerId })
}
export async function cancelReward(tx: Tx, who: Operator, body: { id: number; reason: string }) {
  await lockCrm(tx)
  check(body.reason.trim(), "Informe o motivo.")
  const row = await tx.rewardGrant.findUnique({ where: { id: body.id }, include: { offer: { select: { name: true } }, uses: { where: { state: { not: "released" } } } } })
  check(row && !row.canceledAt && !row.uses.length, "Esta recompensa já foi usada ou cancelada.")
  await tx.rewardGrant.update({ where: { id: row.id }, data: { canceledAt: new Date(), canceledBy: who.actor } })
  await record(tx, who, "Recompensa cancelada", row.offer.name, body.reason.trim(), { customerId: row.customerId })
}
export async function referralCode(tx: Tx, who: Operator, body: { customerId: number }) {
  const row = await tx.customer.findUnique({ where: { id: body.customerId, mergedIntoId: null }, select: { referralCode: true } })
  check(row, "Cliente não encontrado.")
  if (row.referralCode) return row.referralCode
  const code = randomCode("I", 7)
  await tx.customer.update({ where: { id: body.customerId }, data: { referralCode: code } })
  await record(tx, who, "Código de indicação criado", "Cliente #" + body.customerId, "", { customerId: body.customerId })
  return code
}
/** Who brought this customer, before the first purchase. The other person's details are never returned. */
export async function setReferrer(tx: Tx, who: Operator, body: { customerId: number; code: string }) {
  const referrer = await tx.customer.findUnique({ where: { referralCode: body.code.trim().toUpperCase().replace(/[\s-]+/g, "") }, select: { id: true, mergedIntoId: true } })
  check(referrer, "Código de indicação inválido.")
  const root = referrer.mergedIntoId ?? referrer.id
  check(root !== body.customerId, "O cliente não pode indicar a si mesmo.")
  const [seen] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "Order" WHERE "customerId" = ANY(${await family(tx, body.customerId)}) AND "canceledAt" IS NULL AND status = 'completed'`
  check(!seen.n, "Só vale para quem ainda não comprou.")
  check(!await tx.referral.count({ where: { referredId: body.customerId } }), "Este cliente já tem uma indicação registrada.")
  check(!await tx.referral.count({ where: { referrerId: body.customerId, referredId: root } }), "Estes clientes já indicaram um ao outro.")
  await tx.referral.create({ data: { referrerId: root, referredId: body.customerId, actor: who.actor } })
  await record(tx, who, "Indicação registrada", "Cliente #" + body.customerId, "", { customerId: body.customerId })
}

// ---- Tags

export async function tagList(): Promise<Tag[]> {
  const rows = await db.tag.findMany({ orderBy: { nameKey: "asc" }, include: { _count: { select: { customers: true } } } })
  return rows.map(t => ({ id: t.id, name: t.name, tone: t.tone as Tone, archived: !!t.archivedAt, version: t.version, customers: t._count.customers }))
}
export async function saveTag(tx: Tx, who: Operator, body: { id?: number; version?: number; name: string; tone: Tone; archived: boolean }) {
  const name = text(body.name), nameKey = normalize(name), data = { name, nameKey, tone: body.tone, archivedAt: body.archived ? new Date() : null }
  check(name, "Dê um nome à etiqueta.")
  check(!await tx.tag.count({ where: { nameKey, id: { not: body.id } } }), "Já existe uma etiqueta com este nome.")
  if (body.id === undefined) return (await tx.tag.create({ data })).id
  const { count } = await tx.tag.updateMany({ where: { id: body.id, version: body.version }, data: { ...data, version: { increment: 1 } } })
  check(count, "A etiqueta mudou em outra tela. Reabra.")
  await record(tx, who, body.archived ? "Etiqueta arquivada" : "Etiqueta alterada", name)
  return body.id
}
/** The same tag on many customers. The count the manager saw must still be right. */
export async function tagMany(tx: Tx, who: Operator, body: { tagId: number; segmentId: number; remove: boolean; expected: number }) {
  const ids = await segmentMembers(tx, body.segmentId), tag = await tx.tag.findUnique({ where: { id: body.tagId } })
  check(tag && !tag.archivedAt, "Etiqueta não encontrada.")
  check(ids.length === body.expected, `O segmento agora tem ${ids.length} clientes. Confira antes de aplicar.`)
  if (body.remove) await tx.customerTag.deleteMany({ where: { tagId: tag.id, customerId: { in: ids } } })
  else await tx.customerTag.createMany({ data: ids.map(customerId => ({ customerId, tagId: tag.id })), skipDuplicates: true })
  await record(tx, who, body.remove ? "Etiqueta retirada em lote" : "Etiqueta aplicada em lote", tag.name, ids.length + " clientes")
}
