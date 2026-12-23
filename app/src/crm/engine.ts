import { share } from "../analysis.ts"
import type { OrderSource } from "../domain.ts"
import { conditionsOf, percentText, wholeOrder, type Benefit, type CashbackProgram, type Combine, type Condition, type OrderType, type PointsProgram, type Promotion, type Reward, type Rounding, type Rules, type Selector, type StampCard } from "./offers.ts"

/*
 * The only place where a discount is worked out: checkout, corrections, the simulator and receipts all use it.
 * Same input, same output: no clock, no database, no randomness. See docs/promotions.md for the order of operations.
 */

export type Line = {
  id: string; productId?: string; category: string; name: string; units: number; unitCents: number
  /** Chosen options and add-ons, with what one unit costs over the cheapest choice. */
  options: { label: string; cents: number }[]
}
export type Shopper = {
  id: number; tags: number[]; segments: number[]; tier: string | null; enrolled: boolean
  purchases: number; spentCents: number; firstOn: string | null; lastOn: string | null; registeredOn: string | null
  birthday: { day: number; month: number } | null
}
/** What the order was judged by. Saved with it, so a later correction reaches the same answer. */
export type Facts = {
  source: OrderSource; type: OrderType; method: string | null; areaId: string | null
  /** São Paulo day, weekday (1 Monday to 7 Sunday) and minute of the day. */
  day: string; weekday: number; minute: number
  customer: Shopper | null
}
export type OfferRef = { offerId: number; version: number; kind: "promotion" | "coupon" | "reward"; name: string; couponId?: number; code?: string; grantId?: number; campaignId?: number | null; points: number }
export type Candidate = OfferRef & {
  def: Promotion | Reward
  /** Asked for by the operator, so it is explained first when it does not apply. */
  chosen: boolean
  /** A limit the server found reached. */
  blocked?: string
  /** What is left of its budget, the coupon's own maximum or the campaign's, in centavos. */
  capCents?: number
  minCents?: number
}
export type Manual = { percent?: number; cents?: number; reason: string }
export type Guard = { maxPercent?: number; maxCents?: number; minCents?: number; exclude?: Selector }
export type CashbackUse = { offerId: number; version: number; name: string; available: number; asked: number; rules: CashbackProgram["use"] }

export type AppliedOffer = OfferRef & { itemCents: number; feeCents: number; lines: Record<string, number> }
export type PricedLine = { id: string; gross: number; discount: number; cashback: number }
export type Priced = {
  lines: PricedLine[]; itemsCents: number; discountCents: number; manualCents: number
  feeCents: number; feeDiscountCents: number; cashbackCents: number; totalCents: number
  applied: AppliedOffer[]
  excluded: { offerId: number; name: string; chosen: boolean; reason: string; kind: OfferRef["kind"] | "cashback"; code?: string; grantId?: number }[]
  notes: string[]
}

const has = (list: string[], value: string | undefined) => value !== undefined && list.includes(value)
const fold = (text: string) => text.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
export function matches(of: Selector, line: Line) {
  if (has(of.notProducts, line.productId) || of.notCategories.includes(line.category)) return false
  if ((of.products.length || of.categories.length) && !has(of.products, line.productId) && !of.categories.includes(line.category)) return false
  return !of.options.length || of.options.some(o => line.options.some(l => fold(l.label) === fold(o)))
}
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
/** Hundredths of a percent of some centavos, half up, exact for any amount an order can have. */
export const part = (cents: number, percent: number) => Math.floor((cents * percent + 5_000) / 10_000)

// ---- Days

const dayMs = 86_400_000
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / dayMs)
const leap = (year: number) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
/** 29 February is celebrated on the 28th in common years. */
const yearly = (year: number, month: number, day: number) => `${year}-${String(month).padStart(2, "0")}-${String(month === 2 && day === 29 && !leap(year) ? 28 : day).padStart(2, "0")}`
/** The date's yearly return whose window holds this day, across the turn of the year too. */
export function yearlyWindow(month: number, date: number, before: number, after: number, day: string): string | null {
  const year = Number(day.slice(0, 4))
  return [year - 1, year, year + 1].map(y => yearly(y, month, date)).find(on => { const distance = daysBetween(on, day); return distance >= -before && distance <= after }) ?? null
}
/** Minutes from "18:30". */
export const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

// ---- Conditions

function holds(c: Condition, facts: Facts, lines: Line[]): boolean {
  const customer = facts.customer
  const within = (value: number, min?: number, max?: number) => (min === undefined || value >= min) && (max === undefined || value <= max)
  switch (c.kind) {
    case "subtotal": return within(sum(lines.map(l => l.units * l.unitCents)), c.min, c.max)
    case "items": {
      const found = lines.filter(l => matches(c.of, l))
      return sum(found.map(l => l.units)) >= (c.units ?? 1) && sum(found.map(l => l.units * l.unitCents)) >= (c.cents ?? 0)
    }
    case "source": return c.in.includes(facts.source)
    case "type": return c.in.includes(facts.type)
    case "method": return facts.method !== null && c.in.includes(facts.method)
    case "area": return facts.type === "Delivery" && c.in.includes(facts.areaId ?? "default")
    case "weekday": return c.in.includes(facts.weekday)
    case "hours": {
      const from = minuteOf(c.from), to = minuteOf(c.to)
      return from <= to ? facts.minute >= from && facts.minute < to : facts.minute >= from || facts.minute < to
    }
    case "identified": return !!customer
    case "tag": return !!customer && c.in.some(id => customer.tags.includes(id))
    case "segment": return !!customer && c.in.some(id => customer.segments.includes(id))
    case "tier": return !!customer?.tier && c.in.includes(customer.tier)
    case "first": return !!customer && customer.purchases === 0
    case "purchases": return !!customer && within(customer.purchases, c.min, c.max)
    case "spent": return !!customer && within(customer.spentCents, c.min, c.max)
    case "away": return !!customer?.lastOn && daysBetween(customer.lastOn, facts.day) >= c.days
    case "birthday": return !!customer?.birthday && yearlyWindow(customer.birthday.month, customer.birthday.day, c.before, c.after, facts.day) !== null
    case "anniversary": {
      const on = c.of === "registration" ? customer?.registeredOn : customer?.firstOn
      if (!on) return false
      const found = yearlyWindow(Number(on.slice(5, 7)), Number(on.slice(8, 10)), c.before, c.after, facts.day)
      return found !== null && found > on
    }
  }
}
/** A window past midnight belongs to the day it opened: 1h of Saturday is still Friday's 18h to 2h. */
function lateNight(items: Condition[], facts: Facts): Facts {
  const late = items.some(c => c.kind === "hours" && !c.not && minuteOf(c.from) > minuteOf(c.to) && facts.minute < minuteOf(c.to))
  return late ? { ...facts, weekday: facts.weekday === 1 ? 7 : facts.weekday - 1 } : facts
}
/** The rules, and which of the conditions failed. */
export function judge(rules: Rules, facts: Facts, lines: Line[]): { ok: boolean; failed: Condition[] } {
  const groups = rules.groups.filter(g => g.items.length)
  const shifted = rules.all ? lateNight(conditionsOf(rules), facts) : facts
  const results = groups.map(g => {
    const own = rules.all ? shifted : lateNight(g.items, facts)
    const failed = g.items.filter(c => holds(c, own, lines) === !!c.not)
    return { ok: g.all ? !failed.length : failed.length < g.items.length, failed }
  })
  const ok = rules.all ? results.every(r => r.ok) : !results.length || results.some(r => r.ok)
  return { ok, failed: ok ? [] : results.filter(r => !r.ok).flatMap(r => r.failed) }
}
const failure: Record<Condition["kind"], string> = {
  subtotal: "Valor do pedido fora da regra", items: "Faltam itens da promoção", source: "Não vale para este canal", type: "Não vale para este tipo de pedido", method: "Vale para outra forma de pagamento", area: "Não vale para esta área",
  weekday: "Não vale hoje", hours: "Fora do horário", identified: "Identifique o cliente", tag: "Cliente fora do público", segment: "Cliente fora do público", tier: "Cliente de outro nível", first: "Só na primeira compra",
  purchases: "Quantidade de compras do cliente fora da regra", spent: "Gasto do cliente fora da regra", away: "Cliente comprou há pouco tempo", birthday: "Fora do período de aniversário", anniversary: "Fora do período de aniversário",
}
function explain(failed: Condition[], facts: Facts, lines: Line[]) {
  const [first] = failed
  if (!first) return "Não atende às regras"
  if (!facts.customer && ["tag", "segment", "tier", "first", "purchases", "spent", "away", "birthday", "anniversary"].includes(first.kind)) return "Identifique o cliente"
  if (first.kind === "subtotal" && !first.not && first.min !== undefined) {
    const missing = first.min - sum(lines.map(l => l.units * l.unitCents))
    if (missing > 0) return "Faltam R$ " + (missing / 100).toFixed(2).replace(".", ",") + " em itens"
  }
  return failure[first.kind]
}

// ---- Discounts

type Work = {
  /** Centavos already taken off each line, and units an item offer already used. */
  off: Map<string, number>; taken: Map<string, number>; fee: number; applied: AppliedOffer[]
}
const itemKinds = new Set<Benefit["kind"]>(["percent", "amount", "price", "buyGet", "bundle", "steps", "option"])
const orderWide = (b: Benefit) => (b.kind === "percent" || b.kind === "steps" || (b.kind === "amount" && !b.each)) && wholeOrder(b.of) && !(b.kind === "percent" && b.minUnits)
const phase = (b: Benefit) => !itemKinds.has(b.kind) ? b.kind === "delivery" ? 2 : 3 : orderWide(b) ? 1 : 0

type Portion = { line: Line; units: number }
/** Free units of the matching lines, cheapest or dearest first. Ties keep the order of the items. */
function units(lines: Line[], work: Work, of: Selector, cheapest: boolean): Portion[] {
  return lines.flatMap((line, i) => {
    const left = line.units - (work.taken.get(line.id) ?? 0)
    return left > 0 && matches(of, line) ? [{ line, units: left, i }] : []
  }).sort((a, b) => (cheapest ? 1 : -1) * (a.line.unitCents - b.line.unitCents) || a.i - b.i)
}
function takeUnits(picks: Portion[], wanted: number, used: Map<string, number>) {
  const result: Portion[] = []
  for (const { line, units } of picks) {
    const n = Math.min(wanted, units - (used.get(line.id) ?? 0))
    if (n <= 0) continue
    result.push({ line, units: n })
    used.set(line.id, (used.get(line.id) ?? 0) + n)
    wanted -= n
    if (!wanted) return result
  }
  return null
}

/** What one benefit takes off each line, and which units it used. Null when it does not reach any item. */
function itemDiscount(b: Benefit, lines: Line[], work: Work): { off: Map<string, number>; used: Map<string, number> } | null {
  const off = new Map<string, number>(), used = new Map<string, number>()
  const add = (line: Line, cents: number) => { if (cents > 0) off.set(line.id, (off.get(line.id) ?? 0) + cents) }
  const left = (line: Line) => line.units * line.unitCents - (work.off.get(line.id) ?? 0)
  switch (b.kind) {
    case "percent": case "steps": {
      if (orderWide(b)) {
        // Over what is left after the item offers.
        const values = lines.map(left), total = sum(values)
        const gross = sum(lines.map(l => l.units * l.unitCents)), units = sum(lines.map(l => l.units))
        const percent = b.kind === "percent" ? b.percent : b.steps.filter(s => (b.by === "cents" ? gross : units) >= s.from).reduce((best, s) => Math.max(best, s.percent), 0)
        share(part(total, percent), values).forEach((cents, i) => add(lines[i], cents))
        break
      }
      const picks = units(lines, work, b.of, false), count = sum(picks.map(p => p.units)), cents = sum(picks.map(p => p.units * p.line.unitCents))
      if (b.kind === "percent" && count < (b.minUnits ?? 1)) return null
      const percent = b.kind === "percent" ? b.percent : b.steps.filter(s => (b.by === "cents" ? cents : count) >= s.from).reduce((best, s) => Math.max(best, s.percent), 0)
      if (!percent) return null
      const total = part(cents, percent)
      share(total, picks.map(p => p.units * p.line.unitCents)).forEach((value, i) => { add(picks[i].line, value); used.set(picks[i].line.id, picks[i].units) })
      break
    }
    case "amount": {
      if (orderWide(b)) {
        const values = lines.map(left)
        share(Math.min(b.cents, sum(values)), values).forEach((cents, i) => add(lines[i], cents))
        break
      }
      const picks = units(lines, work, b.of, false)
      if (!picks.length) return null
      if (b.each) picks.forEach(p => { add(p.line, Math.min(b.cents, p.line.unitCents) * p.units) })
      else { const values = picks.map(p => p.units * p.line.unitCents); share(Math.min(b.cents, sum(values)), values).forEach((cents, i) => add(picks[i].line, cents)) }
      picks.forEach(p => used.set(p.line.id, p.units))
      break
    }
    case "price": {
      const picks = units(lines, work, b.of, false).filter(p => p.line.unitCents > b.cents)
      picks.forEach(p => { add(p.line, (p.line.unitCents - b.cents) * p.units); used.set(p.line.id, p.units) })
      break
    }
    case "buyGet": {
      // The dearest units count as bought and the cheapest go out at a discount, one set at a time.
      for (let set = 0; set < Math.min(b.sets ?? 1000, 1000); set++) {
        const trial = new Map(used)
        const got = takeUnits(units(lines, work, b.get, true), b.gets, trial)
        const bought = got && takeUnits(units(lines, work, b.buy, false), b.units, trial)
        if (!got || !bought) break
        for (const [id, n] of trial) used.set(id, n)
        for (const p of got) add(p.line, part(p.line.unitCents, b.percent) * p.units)
      }
      break
    }
    case "bundle": {
      for (let set = 0; set < Math.min(b.sets ?? 1000, 1000); set++) {
        const trial = new Map(used), picks: Portion[] = []
        // Dearest first, so the customer keeps the better price.
        if (!b.parts.every(p => { const found = takeUnits(units(lines, work, p.of, false), p.units, trial); if (found) picks.push(...found); return !!found })) break
        const values = picks.map(p => p.units * p.line.unitCents), saving = sum(values) - b.cents
        if (saving <= 0) break
        for (const [id, n] of trial) used.set(id, n)
        share(saving, values).forEach((cents, i) => add(picks[i].line, cents))
      }
      break
    }
    case "option": {
      const found = units(lines, work, b.of, false).flatMap(p => p.line.options.filter(o => o.cents > 0 && b.options.some(name => fold(name) === fold(o.label))).map(o => ({ ...p, cents: o.cents }))).sort((a, c) => c.cents - a.cents)
      let wanted = b.units
      for (const p of found) {
        const n = Math.min(wanted, p.units)
        if (!n) break
        add(p.line, part(p.cents, b.percent) * n)
        used.set(p.line.id, Math.max(used.get(p.line.id) ?? 0, n))
        wanted -= n
      }
      break
    }
    default: return null
  }
  return off.size ? { off, used } : null
}

/** Applies the offers in a fixed order: item offers, then whole-order ones, then delivery. */
function run(offers: Candidate[], lines: Line[], fee: number, guard: Guard): Work {
  const work: Work = { off: new Map(), taken: new Map(), fee: 0, applied: [] }
  const gross = sum(lines.map(l => l.units * l.unitCents))
  let guardLeft = Math.min(guard.maxCents ?? Infinity, guard.maxPercent === undefined ? Infinity : part(gross, guard.maxPercent))
  const open = guard.exclude && !wholeOrder(guard.exclude) ? lines.filter(l => !matches(guard.exclude!, l)) : lines
  const caps = new Map(offers.map(o => [o, Math.min(o.def.maxCents ?? Infinity, o.capCents ?? Infinity)]))
  const records = new Map(offers.map(o => { const { def: _d, chosen: _c, blocked: _b, capCents: _x, minCents: _m, ...ref } = o; return [o, { ...ref, itemCents: 0, feeCents: 0, lines: {} } as AppliedOffer] }))
  for (const step of [0, 1, 2]) for (const offer of offers) for (const benefit of offer.def.benefits) {
    if (phase(benefit) !== step) continue
    const record = records.get(offer)!, cap = Math.min(caps.get(offer)!, guardLeft)
    if (benefit.kind === "delivery") {
      if (!fee || work.fee) continue // Delivery is discounted once.
      const wanted = benefit.mode === "free" ? fee : benefit.mode === "fixed" ? fee - benefit.value : benefit.mode === "percent" ? part(fee, benefit.value) : benefit.value
      const cents = Math.max(0, Math.min(wanted, fee, cap))
      work.fee += cents; record.feeCents += cents; caps.set(offer, caps.get(offer)! - cents); guardLeft -= cents
      continue
    }
    const found = itemDiscount(benefit, open, work)
    if (!found) continue
    const ids = [...found.off.keys()]
    let values = ids.map(id => { const line = open.find(l => l.id === id)!; return Math.min(found.off.get(id)!, line.units * line.unitCents - (work.off.get(id) ?? 0)) })
    if (sum(values) > cap) values = share(cap, values)
    ids.forEach((id, i) => {
      if (!values[i]) return
      work.off.set(id, (work.off.get(id) ?? 0) + values[i])
      record.lines[id] = (record.lines[id] ?? 0) + values[i]
    })
    const cents = sum(values)
    if (cents) for (const [id, n] of found.used) work.taken.set(id, (work.taken.get(id) ?? 0) + n)
    record.itemCents += cents; caps.set(offer, caps.get(offer)! - cents); guardLeft -= cents
  }
  work.applied = offers.map(o => records.get(o)!)
  return work
}
const worth = (work: Work) => sum(work.applied.map(a => a.itemCents + a.feeCents))
/** Offers whose benefit is points, cashback or a coupon for later. They take nothing off this order. */
export const later = (def: Pick<Promotion, "benefits">) => def.benefits.some(b => phase(b) === 3)

const order = (a: Candidate, b: Candidate) => priority(b) - priority(a) || a.offerId - b.offerId || (a.couponId ?? 0) - (b.couponId ?? 0)
const priority = (c: Candidate) => "priority" in c.def ? c.def.priority : 0
const combineOf = (c: Candidate): Combine => c.def.combine

export function evaluate({ lines, feeCents, facts, candidates, manual, cashback, guard = {} }: {
  lines: Line[]; feeCents: number; facts: Facts; candidates: Candidate[]; manual?: Manual; cashback?: CashbackUse; guard?: Guard
}): Priced {
  const itemsCents = sum(lines.map(l => l.units * l.unitCents)), excluded: Priced["excluded"] = [], notes: string[] = []
  const drop = (c: Candidate, reason: string) => { excluded.push({ offerId: c.offerId, name: c.name, chosen: c.chosen, reason, kind: c.kind, ...(c.code ? { code: c.code } : {}), ...(c.grantId ? { grantId: c.grantId } : {}) }) }
  const eligible = [...candidates].sort(order).filter(c => {
    if (c.blocked) { drop(c, c.blocked); return false }
    const { startsOn, endsOn } = c.def
    if (startsOn && facts.day < startsOn) { drop(c, "Ainda não começou"); return false }
    if (endsOn && facts.day > endsOn) { drop(c, "Encerrada"); return false }
    if (guard.minCents && itemsCents < guard.minCents) { drop(c, "Pedido abaixo do mínimo para promoções"); return false }
    if (c.minCents && itemsCents < c.minCents) { drop(c, "Faltam R$ " + ((c.minCents - itemsCents) / 100).toFixed(2).replace(".", ",") + " em itens"); return false }
    const { ok, failed } = judge(c.def.rules, facts, lines)
    if (!ok) { drop(c, explain(failed, facts, lines)); return false }
    if (!later(c.def) && !worth(run([c], lines, feeCents, guard))) { drop(c, c.def.benefits.some(b => b.kind === "delivery") && facts.type !== "Delivery" ? "Só para entregas" : c.capCents !== undefined && c.capCents <= 0 ? "Orçamento esgotado" : "Nenhum item recebe o desconto"); return false }
    return true
  })
  // One per group: the largest discount by itself, then the priority.
  const alone = eligible.filter(c => combineOf(c) === "alone"), rest = eligible.filter(c => combineOf(c) !== "alone")
  const best = new Map<string, Candidate>()
  const groupOf = (c: Candidate) => combineOf(c) === "group" && "group" in c.def ? c.def.group : ""
  for (const c of rest) {
    const group = groupOf(c), held = best.get(group)
    if (group && (!held || worth(run([c], lines, feeCents, guard)) > worth(run([held], lines, feeCents, guard)))) best.set(group, c)
  }
  const together = rest.filter(c => !groupOf(c) || best.get(groupOf(c)) === c)
  for (const c of rest) if (!together.includes(c)) drop(c, "Outra oferta do mesmo grupo dá mais desconto: " + best.get(groupOf(c))!.name)
  // Either everything that combines, or a single offer that does not. The larger discount wins; a tie keeps the combination.
  let chosen = together, work = run(together, lines, feeCents, guard), value = worth(work)
  for (const c of alone) {
    const trial = run([c], lines, feeCents, guard), amount = worth(trial)
    if (amount > value || (amount === value && !chosen.length)) { chosen = [c]; work = trial; value = amount }
  }
  for (const c of [...together, ...alone]) if (!chosen.includes(c)) drop(c, `Não combina com ${chosen.length === 1 ? chosen[0].name : "as ofertas aplicadas"}, que ${chosen.length === 1 ? "dá" : "dão"} mais desconto`)
  const applied = work.applied.filter((a, i) => {
    if (a.itemCents || a.feeCents || later(chosen[i].def)) return true
    drop(chosen[i], "Os itens já receberam outra oferta")
    return false
  })
  const promised = sum(applied.map(a => a.itemCents + a.feeCents))
  if (guard.maxPercent !== undefined && promised >= part(itemsCents, guard.maxPercent) && promised > 0) notes.push("Desconto limitado a " + percentText(guard.maxPercent) + " do pedido.")
  else if (guard.maxCents !== undefined && promised >= guard.maxCents && promised > 0) notes.push("Desconto limitado ao máximo por pedido.")

  const left = () => lines.map(l => l.units * l.unitCents - (work.off.get(l.id) ?? 0))
  let manualCents = 0
  if (manual) {
    const values = left(), total = sum(values)
    manualCents = Math.min(total, manual.cents ?? part(total, manual.percent ?? 0))
    share(manualCents, values).forEach((cents, i) => { if (cents) work.off.set(lines[i].id, (work.off.get(lines[i].id) ?? 0) + cents) })
  }
  const paid = left(), paidTotal = sum(paid)
  let cashbackCents = 0
  if (cashback && cashback.asked > 0) {
    const { rules } = cashback
    const refuse = (reason: string) => { excluded.push({ offerId: cashback.offerId, name: cashback.name, chosen: true, reason, kind: "cashback" }) }
    if (!rules.withOffers && (applied.some(a => a.itemCents || a.feeCents) || manualCents)) refuse("Cashback não combina com outros descontos")
    else if (itemsCents < rules.minCents) refuse("Pedido abaixo do mínimo para usar cashback")
    else if (rules.methods.length && !(facts.method && rules.methods.includes(facts.method))) refuse("Cashback vale para outra forma de pagamento")
    else {
      // Items only: the fee is always paid.
      cashbackCents = Math.max(0, Math.min(cashback.asked, cashback.available, part(paidTotal, rules.percent)))
      if (!cashbackCents) refuse("Sem cashback disponível")
    }
  }
  const shares = share(cashbackCents, paid)
  const priced = lines.map((l, i) => ({ id: l.id, gross: l.units * l.unitCents, discount: work.off.get(l.id) ?? 0, cashback: shares[i] ?? 0 }))
  const discountCents = sum(priced.map(l => l.discount))
  return { lines: priced, itemsCents, discountCents, manualCents, feeCents, feeDiscountCents: work.fee, cashbackCents,
    totalCents: itemsCents - discountCents - cashbackCents + feeCents - work.fee, applied, excluded: excluded.sort((a, b) => Number(b.chosen) - Number(a.chosen)), notes }
}

/**
 * Centavos in items still missing for the offers to cover the whole fee. 0 when they already do, null when more items
 * alone would not. It prices the order again with the missing value added, so every rule, limit and combination counts.
 */
export function freeDeliveryGap(input: Pick<Parameters<typeof evaluate>[0], "lines" | "feeCents" | "facts" | "candidates" | "guard">): number | null {
  const { lines, feeCents, facts, candidates, guard } = input, itemsCents = sum(lines.map(l => l.units * l.unitCents))
  const free = (trial: Line[], offers: Candidate[]) => evaluate({ ...input, lines: trial, candidates: offers }).feeDiscountCents === feeCents
  if (free(lines, candidates)) return 0
  const values = candidates.filter(c => c.def.benefits.some(b => b.kind === "delivery")).flatMap(c => [c.minCents, ...conditionsOf(c.def.rules).flatMap(r => r.kind === "subtotal" ? [r.min, r.max === undefined ? undefined : r.max + 1] : r.kind === "items" && wholeOrder(r.of) ? [r.cents] : [])])
  for (const value of [...new Set([guard?.minCents, ...values])].filter(v => v !== undefined).sort((a, b) => a - b)) {
    if (value <= itemsCents) continue
    const trial = [...lines, { id: "missing", category: "", name: "", units: 1, unitCents: value - itemsCents, options: [] }]
    // Offers that ask for certain items are left out when the unknown item would decide them: it may be any product.
    const sure = candidates.filter(c => conditionsOf(c.def.rules).every(r => r.kind !== "items" || wholeOrder(r.of) || holds(r, facts, lines) === holds(r, facts, trial)))
    if (free(trial, sure)) return value - itemsCents
  }
  return null
}

// ---- What an order earns

export type Extra = { factor: number; bonus: number; percent: number; cents: number }
/** Points and cashback the applied promotions add. Factors do not multiply each other: the largest counts. */
export function extras(defs: Pick<Promotion, "benefits">[]): Extra {
  const extra: Extra = { factor: 100, bonus: 0, percent: 0, cents: 0 }
  for (const b of defs.flatMap(d => d.benefits)) {
    if (b.kind === "points") { extra.factor = Math.max(extra.factor, b.factor); extra.bonus += b.bonus }
    if (b.kind === "cashback") { extra.percent += b.percent; extra.cents += b.cents }
  }
  return extra
}
const rounded = (numerator: number, denominator: number, how: Rounding) =>
  how === "up" ? Math.ceil(numerator / denominator) : how === "nearest" ? Math.floor((2 * numerator + denominator) / (2 * denominator)) : Math.floor(numerator / denominator)

/** `paid` of `total` centavos came in through methods that count, after refunds. An unpaid preview passes the whole total. */
export type Money = { paid: number; total: number }
function base(program: PointsProgram | CashbackProgram, lines: Line[], priced: Priced, facts: Facts, money: Money) {
  if ((program.startsOn && facts.day < program.startsOn) || (program.endsOn && facts.day > program.endsOn)) return null
  if (!facts.customer || (program.enrolled && !facts.customer.enrolled) || money.paid <= 0 || money.total <= 0) return null
  if (!program.whenRedeeming && (priced.cashbackCents > 0 || priced.applied.some(a => a.kind === "reward"))) return null
  if (!judge(program.rules, facts, lines).ok) return null
  let cents = 0, units = 0
  for (const line of lines) {
    const row = priced.lines.find(l => l.id === line.id)
    if (!row || !matches(program.of, line) || (!program.includeDiscounted && row.discount > 0)) continue
    cents += row.gross - row.discount - (program.includeCashback ? 0 : row.cashback)
    if (row.gross > row.discount) units += line.units
  }
  if (program.includeFee) cents += priced.feeCents - priced.feeDiscountCents
  // The part really received. Multiplying first keeps two partial refunds equal to one.
  const ratio = Math.min(money.paid, money.total)
  cents = Math.floor(cents * ratio / money.total)
  units = Math.floor(units * ratio / money.total)
  return cents < program.minCents ? null : { cents, units, whole: ratio === money.total }
}
export function pointsFor(program: PointsProgram, lines: Line[], priced: Priced, facts: Facts, money: Money, extra: Extra, tierFactor = 100) {
  const found = base(program, lines, priced, facts, money)
  if (!found) return 0
  const { earn } = program, factor = Math.round(extra.factor * tierFactor / 100)
  const points = earn.mode === "amount" ? rounded(found.cents * earn.points * factor, earn.cents * 100, program.rounding)
    : rounded((earn.mode === "order" ? found.cents > 0 ? 1 : 0 : found.units) * earn.points * factor, 100, program.rounding)
  // A bonus is for the whole order, so a partial refund takes it back.
  return Math.min(points + (found.whole ? extra.bonus : 0), program.maxPerOrder ?? Infinity)
}
export function cashbackFor(program: CashbackProgram, lines: Line[], priced: Priced, facts: Facts, money: Money, extra: Extra, tierPercent = 0) {
  const found = base(program, lines, priced, facts, money)
  if (!found || !found.cents) return 0
  const percent = program.percent + extra.percent + tierPercent + (facts.customer!.purchases === 0 ? program.first : 0)
  const fixed = found.whole ? program.cents + extra.cents : 0
  return Math.min(rounded(found.cents * percent, 10_000, program.rounding) + fixed, program.maxPerOrder ?? Infinity, found.cents)
}
export function stampsFor(card: StampCard, lines: Line[], priced: Priced, facts: Facts, money: Money) {
  if ((card.startsOn && facts.day < card.startsOn) || (card.endsOn && facts.day > card.endsOn)) return 0
  if (!facts.customer || (card.enrolled && !facts.customer.enrolled) || money.paid <= 0 || !judge(card.rules, facts, lines).ok) return 0
  // Free units earn nothing, so a card can never feed itself.
  const eligible = lines.flatMap(l => { const row = priced.lines.find(p => p.id === l.id); return row && matches(card.of, l) ? [{ l, net: row.gross - row.discount }] : [] })
  const units = sum(eligible.map(({ l, net }) => l.unitCents > 0 ? Math.min(l.units, Math.ceil(net / l.unitCents)) : 0))
  const ratio = Math.min(money.paid, money.total)
  if (!units || Math.floor(sum(eligible.map(e => e.net)) * ratio / money.total) < card.minCents) return 0
  return Math.min(card.perUnit ? Math.floor(units * ratio / money.total) : ratio === money.total ? 1 : 0, card.maxPerOrder ?? Infinity)
}
