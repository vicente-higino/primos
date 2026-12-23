import type { OrderSource, RestaurantOrder } from "../domain.ts"
import { money, sourceLabels, typeLabels } from "../ticketLabels.ts"

/*
 * What a manager can configure, as plain data. Nothing here is ever executed: the engine reads a fixed list of
 * conditions and benefits. Money is whole centavos, percentages are hundredths (1500 is 15%), days are São Paulo dates.
 */

export type OrderType = RestaurantOrder["orderType"]
/** Which items count. Empty lists mean every item. Options are matched by name, across products. */
export type Selector = { products: string[]; categories: string[]; options: string[]; notProducts: string[]; notCategories: string[] }
export const everyItem: Selector = { products: [], categories: [], options: [], notProducts: [], notCategories: [] }
export const wholeOrder = (of: Selector) => !of.products.length && !of.categories.length && !of.options.length && !of.notProducts.length && !of.notCategories.length

export type Condition = { not?: boolean } & (
  | { kind: "subtotal"; min?: number; max?: number }
  | { kind: "items"; of: Selector; units?: number; cents?: number }
  | { kind: "source"; in: OrderSource[] }
  | { kind: "type"; in: OrderType[] }
  | { kind: "method"; in: string[] }
  | { kind: "area"; in: string[] }
  | { kind: "weekday"; in: number[] }
  | { kind: "hours"; from: string; to: string }
  | { kind: "identified" }
  | { kind: "tag"; in: number[] }
  | { kind: "segment"; in: number[] }
  | { kind: "tier"; in: string[] }
  | { kind: "first" }
  | { kind: "purchases"; min?: number; max?: number }
  | { kind: "spent"; min?: number; max?: number }
  | { kind: "away"; days: number }
  | { kind: "birthday"; before: number; after: number }
  | { kind: "anniversary"; of: "registration" | "purchase"; before: number; after: number })
export type ConditionKind = Condition["kind"]
/** Groups of conditions. `all` joins the groups with "e"; each group joins its own conditions the same way. */
export type Rules = { all: boolean; groups: { all: boolean; items: Condition[] }[] }
export const always: Rules = { all: true, groups: [] }
export const conditionsOf = (rules: Rules) => rules.groups.flatMap(g => g.items)

export type Benefit =
  | { kind: "percent"; percent: number; of: Selector; minUnits?: number }
  | { kind: "amount"; cents: number; of: Selector; each?: boolean }
  /** A fixed unit price, never above the menu's. */
  | { kind: "price"; cents: number; of: Selector }
  /** Buy some, and others cost less. The cheapest eligible units receive it. */
  | { kind: "buyGet"; buy: Selector; units: number; get: Selector; gets: number; percent: number; sets?: number }
  | { kind: "bundle"; parts: { of: Selector; units: number }[]; cents: number; sets?: number }
  | { kind: "steps"; of: Selector; by: "cents" | "units"; steps: { from: number; percent: number }[] }
  /** What a chosen add-on or size costs over the cheapest choice. */
  | { kind: "option"; options: string[]; of: Selector; units: number; percent: number }
  | { kind: "delivery"; mode: "free" | "percent" | "amount" | "fixed"; value: number }
  | { kind: "points"; factor: number; bonus: number }
  | { kind: "cashback"; percent: number; cents: number }
  /** A personal code for another day, issued when this order is finished. */
  | { kind: "coupon"; offerId: number; days: number }
export type BenefitKind = Benefit["kind"]

export type Limits = { total?: number; perCustomer?: number; perDay?: number; perYear?: number; budget?: number }
type Period = { startsOn?: string; endsOn?: string }
/** alone: with no other promotion. group: only the best one of its group. together: with any other. */
export type Combine = "alone" | "group" | "together"
export type Promotion = Period & {
  text: string; internal: string
  /** auto applies by itself, code needs a coupon, choice waits for the operator. */
  trigger: "auto" | "code" | "choice"
  priority: number; combine: Combine; group: string
  rules: Rules; benefits: Benefit[]; maxCents?: number; limits: Limits
}
export type Reward = Period & {
  text: string; instructions: string
  /** Cost in points. Zero for rewards that are only given. */
  points: number
  combine: Combine; rules: Rules; benefits: Benefit[]; maxCents?: number; limits: Limits
  /** Days a given reward stays valid. */
  validDays?: number
}
export type Rounding = "down" | "nearest" | "up"
type Earning = Period & {
  rules: Rules; of: Selector; minCents: number
  includeFee: boolean
  /** Whether items sold at a discount count. */
  includeDiscounted: boolean
  includeCashback: boolean
  /** Whether an order that uses a reward or cashback still earns. */
  whenRedeeming: boolean
  /** Payment methods that count. Empty: every one except Fiado. */
  methods: string[]
  rounding: Rounding
  /** Days until it can be used, and days it lasts after that. */
  holdDays: number; validDays?: number
  enrolled: boolean
}
export type PointsProgram = Earning & {
  term: string
  earn: { mode: "amount"; cents: number; points: number } | { mode: "order"; points: number } | { mode: "items"; points: number }
  maxPerOrder?: number; maxPerDay?: number; welcome: number
}
export type CashbackProgram = Earning & {
  percent: number; cents: number; maxPerOrder?: number; maxPerMonth?: number; first: number
  use: { minCents: number; percent: number; withOffers: boolean; methods: string[] }
}
export type StampCard = Period & {
  text: string; of: Selector; rules: Rules; needed: number
  /** One stamp for each eligible unit, or one for the order. */
  perUnit: boolean
  minCents: number; maxPerOrder?: number; maxPerDay?: number; validDays?: number
  rewardId: number; repeat: boolean; carry: boolean; enrolled: boolean
}
export type Tier = { id: string; name: string; tone: string; spentCents: number; orders: number
  /** Points factor in hundredths: 150 is 1,5×. */
  points: number
  /** Added to the cashback percentage. */
  cashback: number; benefits: string }
export type TierProgram = Period & { period: "always" | "days" | "month" | "year"; days: number; graceDays: number; levels: Tier[] }
export type Gift = { kind: "points"; amount: number; days?: number } | { kind: "cashback"; amount: number; days?: number } | { kind: "coupon"; offerId: number; days: number } | { kind: "none" }
export type ReferralProgram = Period & { minCents: number; referrer: Gift; referred: Gift; holdDays: number; perMonth?: number; total?: number }

export type Definitions = { promotion: Promotion; reward: Reward; points: PointsProgram; cashback: CashbackProgram; card: StampCard; tiers: TierProgram; referral: ReferralProgram }
export type OfferKind = keyof Definitions
export type Status = "draft" | "active" | "paused" | "archived"
/** With the dates taken into account. */
export type Standing = Status | "scheduled" | "expired"
export const standings: Record<Standing, string> = { draft: "Rascunho", scheduled: "Agendada", active: "Ativa", paused: "Pausada", expired: "Encerrada", archived: "Arquivada" }

export function standing(status: Status, period: Period | null, today: string): Standing {
  if (status !== "active" || !period) return status
  return period.startsOn && period.startsOn > today ? "scheduled" : period.endsOn && period.endsOn < today ? "expired" : "active"
}

// ---- Plain Portuguese

export type Names = { product: (id: string) => string; method: (id: string) => string; area: (id: string) => string; tag: (id: number) => string; segment: (id: number) => string; tier: (id: string) => string; offer: (id: number) => string }
export const weekdayNames = ["", "segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"]
export const percentText = (value: number) => (value / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%"
export const factorText = (value: number) => (value / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "×"
const reais = (value: number) => money(value / 100)
const list = (items: string[], word = "ou") => items.length < 2 ? items.join("") : items.slice(0, -1).join(", ") + " " + word + " " + items.at(-1)
const dayText = (day: string) => day.split("-").reverse().join("/")
const count = (n: number, one: string, many: string) => n.toLocaleString("pt-BR") + " " + (n === 1 ? one : many)

function weekdays(days: number[]) {
  const sorted = [...days].sort((a, b) => a - b)
  if (sorted.length > 2 && sorted.at(-1)! - sorted[0] === sorted.length - 1) return `de ${weekdayNames[sorted[0]]} a ${weekdayNames[sorted.at(-1)!]}`
  return "em " + list(sorted.map(d => weekdayNames[d]))
}
export function describeItems(of: Selector, names: Names, all = "itens") {
  const chosen = [...of.products.map(names.product), ...of.categories]
  const base = chosen.length ? list(chosen) : all
  const without = [...of.notProducts.map(names.product), ...of.notCategories]
  return base + (of.options.length ? " com " + list(of.options) : "") + (without.length ? " (menos " + list(without, "e") + ")" : "")
}
const range = (min: number | undefined, max: number | undefined, text: (n: number) => string) =>
  min !== undefined && max !== undefined ? `de ${text(min)} a ${text(max)}` : min !== undefined ? `a partir de ${text(min)}` : max !== undefined ? `até ${text(max)}` : "de qualquer valor"
const around = (before: number, after: number) => before || after ? ` (${[before && count(before, "dia antes", "dias antes"), after && count(after, "dia depois", "dias depois")].filter(Boolean).join(" e ")})` : ""

export function describeCondition(c: Condition, names: Names): string {
  const text = () => {
    switch (c.kind) {
      case "subtotal": return "pedidos " + range(c.min, c.max, reais)
      case "items": return [c.units ? count(c.units, "unidade", "unidades") + " de" : "", describeItems(c.of, names), c.cents ? "somando " + reais(c.cents) : ""].filter(Boolean).join(" ")
      case "source": return "pedidos por " + list(c.in.map(s => sourceLabels[s]))
      case "type": return "pedidos para " + list(c.in.map(t => typeLabels[t].toLowerCase()))
      case "method": return "pagamento em " + list(c.in.map(names.method))
      case "area": return "entrega em " + list(c.in.map(names.area))
      case "weekday": return weekdays(c.in)
      case "hours": return `das ${c.from} às ${c.to}`
      case "identified": return "cliente cadastrado"
      case "tag": return "cliente com a etiqueta " + list(c.in.map(names.tag))
      case "segment": return "cliente do segmento " + list(c.in.map(names.segment))
      case "tier": return "cliente " + list(c.in.map(names.tier))
      case "first": return "primeira compra do cliente"
      case "purchases": return "cliente com compras " + range(c.min, c.max, String)
      case "spent": return "cliente que já gastou " + range(c.min, c.max, reais)
      case "away": return "cliente sem comprar há " + count(c.days, "dia", "dias") + " ou mais"
      case "birthday": return "aniversário do cliente" + around(c.before, c.after)
      case "anniversary": return (c.of === "registration" ? "aniversário do cadastro" : "aniversário da primeira compra") + around(c.before, c.after)
    }
  }
  return (c.not ? "exceto " : "") + text()
}
export function describeRules(rules: Rules, names: Names) {
  const groups = rules.groups.filter(g => g.items.length).map(g => ({ text: list(g.items.map(c => describeCondition(c, names)), g.all ? "e" : "ou"), wrap: g.items.length > 1 && g.all !== rules.all }))
  return list(groups.map(g => g.wrap && groups.length > 1 ? `(${g.text})` : g.text), rules.all ? "e" : "ou")
}
export function describeBenefit(b: Benefit, names: Names): string {
  const off = (percent: number) => percent >= 10_000 ? "grátis" : "com " + percentText(percent) + " de desconto"
  switch (b.kind) {
    case "percent": return percentText(b.percent) + " de desconto " + (wholeOrder(b.of) ? "no pedido" : "em " + describeItems(b.of, names)) + (b.minUnits ? ` a partir de ${count(b.minUnits, "unidade", "unidades")}` : "")
    case "amount": return reais(b.cents) + " de desconto " + (wholeOrder(b.of) ? b.each ? "por item" : "no pedido" : (b.each ? "em cada unidade de " : "em ") + describeItems(b.of, names))
    case "price": return describeItems(b.of, names, "cada item") + " por " + reais(b.cents)
    case "buyGet": return `na compra de ${b.units} ${describeItems(b.buy, names)}, ${b.gets} ${describeItems(b.get, names)} ${off(b.percent)}`
    case "bundle": return b.parts.map(p => p.units + " " + describeItems(p.of, names)).join(" + ") + " por " + reais(b.cents)
    case "steps": return b.steps.map(s => `${percentText(s.percent)} a partir de ${b.by === "cents" ? reais(s.from) : count(s.from, "unidade", "unidades")}`).join(", ") + (wholeOrder(b.of) ? "" : " em " + describeItems(b.of, names))
    case "option": return `${b.units > 1 ? "até " + b.units + " " : ""}${list(b.options)} ${off(b.percent)}` + (wholeOrder(b.of) ? "" : " em " + describeItems(b.of, names))
    case "delivery": return b.mode === "free" ? "entrega grátis" : b.mode === "fixed" ? "entrega por " + reais(b.value) : (b.mode === "percent" ? percentText(b.value) : reais(b.value)) + " de desconto na entrega"
    case "points": return [b.factor !== 100 && factorText(b.factor) + " pontos", b.bonus && "+" + count(b.bonus, "ponto", "pontos")].filter(Boolean).join(" e ") || "pontos sem alteração"
    case "cashback": return [b.percent && "+" + percentText(b.percent), b.cents && "+" + reais(b.cents)].filter(Boolean).join(" e ") + " de cashback"
    case "coupon": return `cupom “${names.offer(b.offerId)}” para usar em até ${count(b.days, "dia", "dias")}`
  }
}
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const periodText = ({ startsOn, endsOn }: Period) => startsOn && endsOn ? `de ${dayText(startsOn)} a ${dayText(endsOn)}` : startsOn ? "a partir de " + dayText(startsOn) : endsOn ? "até " + dayText(endsOn) : ""
export function describeLimits(l: Limits) {
  return [l.perCustomer && count(l.perCustomer, "uso", "usos") + " por cliente", l.perYear && count(l.perYear, "uso", "usos") + " por cliente por ano", l.perDay && count(l.perDay, "uso", "usos") + " por dia",
    l.total && count(l.total, "uso", "usos") + " no total", l.budget && "até " + reais(l.budget) + " em descontos"].filter(Boolean).join(", ")
}

/** One sentence a manager can check before publishing. */
export function describe<K extends OfferKind>(kind: K, definition: Definitions[K], names: Names): string {
  const sentence = (...parts: (string | false | undefined | 0)[]) => upper(parts.filter(Boolean).join(", ")) + "."
  if (kind === "promotion" || kind === "reward") {
    const d = definition as Promotion & Reward
    const rules = describeRules(d.rules, names)
    return sentence(rules && rules + ":", list(d.benefits.map(b => describeBenefit(b, names)), "e"), d.maxCents && "limitado a " + reais(d.maxCents) + " por pedido", describeLimits(d.limits), periodText(d),
      kind === "reward" && d.points > 0 && "por " + count(d.points, "ponto", "pontos"), kind === "promotion" && d.trigger === "code" && "com cupom",
      d.combine === "alone" ? "não combina com outras ofertas" : d.combine === "group" && kind === "promotion" && `só a melhor do grupo ${d.group}`).replace(":,", ":")
  }
  if (kind === "points" || kind === "cashback") {
    const d = definition as PointsProgram & CashbackProgram
    const rules = describeRules(d.rules, names)
    const earned = kind === "points" ? d.earn.mode === "amount" ? `${count(d.earn.points, "ponto", "pontos")} a cada ${reais(d.earn.cents)}` : count(d.earn.points, "ponto", "pontos") + (d.earn.mode === "order" ? " por pedido finalizado" : " por unidade")
      : [d.percent && percentText(d.percent), d.cents && reais(d.cents) + " por pedido"].filter(Boolean).join(" e ") + " de cashback"
    const top = (n: number) => kind === "points" ? count(n, "ponto", "pontos") : reais(n)
    return sentence(rules && rules + ":", earned + (wholeOrder(d.of) ? "" : " em " + describeItems(d.of, names)), d.minCents > 0 && "em pedidos a partir de " + reais(d.minCents), d.maxPerOrder && "até " + top(d.maxPerOrder) + " por pedido",
      kind === "points" && d.maxPerDay && "até " + top(d.maxPerDay) + " por dia", d.holdDays > 0 && "liberado após " + count(d.holdDays, "dia", "dias"), d.validDays ? "válido por " + count(d.validDays, "dia", "dias") : "sem vencimento",
      kind === "cashback" && `uso de até ${percentText(d.use.percent)} dos itens` + (d.use.minCents ? " em pedidos a partir de " + reais(d.use.minCents) : ""), !d.includeFee && "sem contar a taxa de entrega", periodText(d)).replace(":,", ":")
  }
  if (kind === "card") {
    const d = definition as StampCard
    return sentence(`${count(d.needed, "selo", "selos")} e o cliente ganha “${names.offer(d.rewardId)}”`, (d.perUnit ? "1 selo por unidade de " : "1 selo por pedido com ") + describeItems(d.of, names, "qualquer item"), d.minCents > 0 && "em pedidos a partir de " + reais(d.minCents), describeRules(d.rules, names),
      d.maxPerDay && "até " + count(d.maxPerDay, "selo", "selos") + " por dia", d.validDays && "selos valem " + count(d.validDays, "dia", "dias"), d.repeat ? "recomeça depois de completo" : "uma vez por cliente", periodText(d))
  }
  if (kind === "tiers") {
    const d = definition as TierProgram
    const period = { always: "desde o cadastro", days: "nos últimos " + count(d.days, "dia", "dias"), month: "no mês", year: "no ano" }[d.period]
    return sentence(d.levels.map(l => `${l.name}: ${[l.spentCents && reais(l.spentCents), l.orders && count(l.orders, "pedido", "pedidos")].filter(Boolean).join(" e ") || "todos"}`).join("; ") + " " + period, d.graceDays > 0 && count(d.graceDays, "dia", "dias") + " de prazo antes de baixar")
  }
  const d = definition as ReferralProgram
  const gift = (g: Gift) => g.kind === "points" ? count(g.amount, "ponto", "pontos") : g.kind === "cashback" ? reais(g.amount) + " de cashback" : g.kind === "coupon" ? `cupom “${names.offer(g.offerId)}”` : "nada"
  return sentence(`quem indica ganha ${gift(d.referrer)}`, `quem chega ganha ${gift(d.referred)}`, "depois da primeira compra finalizada" + (d.minCents ? " a partir de " + reais(d.minCents) : ""), d.holdDays > 0 && "liberado após " + count(d.holdDays, "dia", "dias"), d.perMonth && `até ${count(d.perMonth, "indicação", "indicações")} por mês`, periodText(d))
}
