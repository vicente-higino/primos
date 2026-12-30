import type { OrderSource } from "../domain.ts"
import { money, sourceLabels, typeLabels } from "../ticketLabels.ts"
import { channels, type Channel } from "./model.ts"
import type { Names, OrderType } from "./offers.ts"
import { rhythms, type Rhythm } from "./rhythm.ts"

/** Tests on what a customer did, chose or told the restaurant. Nothing about health, faith, origin or other sensitive traits. */
export type Test = { not?: boolean } & (
  | { field: "registered"; days: number }
  | { field: "purchases"; min?: number; max?: number; days?: number }
  | { field: "spent"; min?: number; max?: number; days?: number }
  | { field: "ticket"; min?: number; max?: number }
  /** Days since the last purchase. */
  | { field: "last"; min?: number; max?: number }
  /** Days since the first purchase on record. */
  | { field: "first"; min?: number; max?: number }
  /** Any purchase this many days ago. */
  | { field: "visited"; min?: number; max?: number }
  /** Against the customer's own usual interval. The rules are in rhythm.ts. */
  | { field: "rhythm"; in: Rhythm[] }
  | { field: "spendsLess" }
  /** Came back within `days` after at least `gap` days away. */
  | { field: "recovered"; gap: number; days: number }
  | { field: "product"; in: string[]; days?: number }
  | { field: "category"; in: string[]; days?: number }
  | { field: "source"; in: OrderSource[]; days?: number }
  | { field: "type"; in: OrderType[]; days?: number }
  | { field: "method"; in: string[]; days?: number }
  | { field: "area"; in: string[]; days?: number }
  | { field: "tier"; in: string[] }
  | { field: "tag"; in: number[] }
  | { field: "consent"; in: Channel[] }
  | { field: "birthday" }
  | { field: "points"; min?: number; expiring?: number }
  | { field: "cashback"; min?: number; expiring?: number }
  | { field: "reward"; expiring?: number } | { field: "coupon" } | { field: "enrolled" })
export type Field = Test["field"]
export type SegmentRules = { all: boolean; groups: { all: boolean; items: Test[] }[] }

export const fields: Record<Field, string> = {
  purchases: "Quantidade de compras", spent: "Valor gasto", ticket: "Ticket médio", last: "Dias desde a última compra", first: "Dias desde a primeira compra", visited: "Comprou neste intervalo de dias", rhythm: "Ritmo de compra", spendsLess: "Passou a gastar menos", recovered: "Voltou a comprar", registered: "Cadastro recente",
  product: "Comprou o produto", category: "Comprou da categoria", source: "Canal", type: "Tipo de pedido", method: "Forma de pagamento", area: "Área de entrega",
  tag: "Etiqueta", tier: "Nível", consent: "Permissão de contato", birthday: "Aniversário neste mês", points: "Pontos", cashback: "Cashback", reward: "Recompensa disponível", coupon: "Cupom disponível", enrolled: "Participa da fidelidade",
}
const one = (...items: Test[]): SegmentRules => ({ all: true, groups: [{ all: true, items }] })
/** Starting points. Every number can be changed before saving. */
export const suggestions: { name: string; rules: SegmentRules }[] = [
  { name: "Novos clientes", rules: one({ field: "registered", days: 30 }) },
  { name: "Primeira compra", rules: one({ field: "purchases", min: 1, max: 1 }) },
  { name: "Clientes recorrentes", rules: one({ field: "purchases", min: 2 }) },
  { name: "Clientes frequentes", rules: one({ field: "purchases", min: 4, days: 60 }) },
  { name: "Clientes VIP", rules: one({ field: "purchases", min: 10 }, { field: "spent", min: 100_000 }) },
  ...[15, 30, 60, 90].map(days => ({ name: `Clientes inativos há ${days} dias`, rules: one({ field: "last", min: days }) })),
  { name: "Frequentes demorando para voltar", rules: one({ field: "rhythm", in: ["late", "far"] }, { field: "last", max: 90 }) },
  { name: "Compraram uma vez e não voltaram", rules: one({ field: "purchases", min: 1, max: 1 }, { field: "last", min: 15, max: 90 }) },
  { name: "Clientes virando frequentes", rules: one({ field: "purchases", min: 2 }, { field: "first", max: 90 }, { field: "last", max: 30 }) },
  { name: "Clientes que reduziram a frequência", rules: one({ field: "rhythm", in: ["falling"] }) },
  { name: "Clientes que passaram a gastar menos", rules: one({ field: "spendsLess" }) },
  { name: "Clientes que compraram um produto", rules: one({ field: "product", in: [], days: 90 }) },
  { name: "Clientes recuperados", rules: one({ field: "recovered", gap: 60, days: 30 }) },
  { name: "Clientes com alto ticket médio", rules: one({ field: "ticket", min: 10_000 }) },
  { name: "Clientes com muitas compras", rules: one({ field: "purchases", min: 20 }) },
  { name: "Clientes de entrega", rules: one({ field: "type", in: ["Delivery"], days: 90 }) },
  { name: "Clientes de retirada", rules: one({ field: "type", in: ["Pickup"], days: 90 }) },
  { name: "Clientes de uma região", rules: one({ field: "area", in: [] }) },
  { name: "Clientes que compram de uma categoria", rules: one({ field: "category", in: [], days: 90 }) },
  { name: "Clientes com pontos próximos de vencer", rules: one({ field: "points", min: 1, expiring: 15 }) },
  { name: "Clientes com cashback disponível", rules: one({ field: "cashback", min: 1 }) },
  { name: "Aniversariantes do mês", rules: one({ field: "birthday" }) },
  { name: "Clientes com cupons disponíveis", rules: one({ field: "coupon" }) },
]
export const complete = (rules: SegmentRules) => rules.groups.some(g => g.items.length) && rules.groups.every(g => g.items.every(t => !("in" in t) || t.in.length > 0))

export function describeTest(t: Test, names: Names): string {
  const reais = (n: number) => money(n / 100)
  const range = (min: number | undefined, max: number | undefined, show: (n: number) => string) => min !== undefined && max !== undefined ? min === max ? show(min) : `de ${show(min)} a ${show(max)}` : min !== undefined ? `${show(min)} ou mais` : max !== undefined ? `até ${show(max)}` : "qualquer"
  const list = (items: string[]) => items.length ? items.join(" ou ") : "—"
  const recent = "days" in t && t.days ? ` nos últimos ${t.days} dias` : ""
  const text = () => {
    switch (t.field) {
      case "registered": return `cadastro nos últimos ${t.days} dias`
      case "purchases": return range(t.min, t.max, String) + " compras" + recent
      case "spent": return "gastou " + range(t.min, t.max, reais) + recent
      case "ticket": return "ticket médio de " + range(t.min, t.max, reais)
      case "last": return "última compra há " + range(t.min, t.max, String) + " dias"
      case "first": return "primeira compra há " + range(t.min, t.max, String) + " dias"
      case "visited": return "comprou há " + range(t.min, t.max, String) + " dias"
      case "rhythm": return "está " + list(t.in.map(r => rhythms[r].toLowerCase()))
      case "spendsLess": return "passou a gastar menos"
      case "recovered": return `voltou nos últimos ${t.days} dias depois de ${t.gap} dias ou mais`
      case "product": return "comprou " + list(t.in.map(names.product)) + recent
      case "category": return "comprou de " + list(t.in) + recent
      case "source": return "comprou por " + list(t.in.map(s => sourceLabels[s])) + recent
      case "type": return "comprou para " + list(t.in.map(s => typeLabels[s].toLowerCase())) + recent
      case "method": return "pagou em " + list(t.in.map(names.method)) + recent
      case "area": return "entrega em " + list(t.in.map(names.area)) + recent
      case "tier": return "nível " + list(t.in.map(names.tier))
      case "tag": return "etiqueta " + list(t.in.map(names.tag))
      case "consent": return "permitiu " + list(t.in.map(c => channels[c].toLowerCase()))
      case "birthday": return "faz aniversário neste mês"
      case "points": return (t.min ?? 1).toLocaleString("pt-BR") + " pontos ou mais" + (t.expiring ? ` vencendo em ${t.expiring} dias` : "")
      case "cashback": return reais(t.min ?? 1) + " ou mais de cashback" + (t.expiring ? ` vencendo em ${t.expiring} dias` : "")
      case "reward": return "tem recompensa disponível" + (t.expiring ? ` vencendo em ${t.expiring} dias` : "")
      case "coupon": return "tem cupom disponível"
      case "enrolled": return "participa da fidelidade"
    }
  }
  return (t.not ? "não " : "") + text()
}
export function describeSegment(rules: SegmentRules, names: Names) {
  const groups = rules.groups.filter(g => g.items.length).map(g => { const text = g.items.map(t => describeTest(t, names)).join(g.all ? " e " : " ou "); return g.items.length > 1 && rules.groups.length > 1 ? `(${text})` : text })
  return groups.join(rules.all ? " e " : " ou ")
}
/** PostgreSQL keeps the keys of a saved rule in its own order. */
export function sameRules(a: SegmentRules, b: SegmentRules) {
  const plain = (value: unknown): unknown => Array.isArray(value) ? value.map(plain) : value && typeof value === "object" ? Object.entries(value).filter(([, v]) => v !== undefined).sort(([x], [y]) => x < y ? -1 : 1).map(([k, v]) => [k, plain(v)]) : value
  return JSON.stringify(plain(a)) === JSON.stringify(plain(b))
}
