import { orderKinds, type Correction, type CorrectionSummary, type MistakeKind } from "./model.ts"

/** An item as the team reads it, with the options that come by themselves and the names of those counted by unit. */
export type ShownLine = { name: string; quantity: number; parts: string[] }
export type Shown = { lines: ShownLine[]; type: "Delivery" | "Pickup" | null; method: string | null }
/** One thing the agent wrote and what the team left in its place. Empty when there was nothing on that side. */
export type Difference = { aspect: "product" | "quantity" | "parts" | "type" | "method"; subject: string; was: string; now: string }

export const shownText = ({ name, quantity, parts }: ShownLine) => [quantity + "× " + name, ...parts].join(" · ")
const typeText = (type: Shown["type"]) => type ? type === "Delivery" ? "Entrega" : "Retirada" : ""

/** What is different between two orders. The same items in another order, or split in two lines, are the same. */
export function differences(before: Shown, after: Shown): Difference[] {
  const found: Difference[] = [], of = (s: Shown, name: string) => s.lines.filter(l => l.name === name), units = (lines: ShownLine[]) => lines.reduce((sum, l) => sum + l.quantity, 0)
  for (const name of new Set([...before.lines, ...after.lines].map(l => l.name))) {
    const was = of(before, name), now = of(after, name), a = units(was), b = units(now)
    if (!a || !b) { found.push({ aspect: "product", subject: name, was: a ? a + "×" : "", now: b ? b + "×" : "" }); continue }
    if (a !== b) found.push({ aspect: "quantity", subject: name, was: a + "×", now: b + "×" })
    // Only the units without an equal on the other side.
    const key = (l: ShownLine) => JSON.stringify(l.parts.toSorted()), count = (lines: ShownLine[]) => lines.reduce((all, l) => all.set(key(l), (all.get(key(l)) ?? 0) + l.quantity), new Map<string, number>())
    const counts = [count(was), count(now)], left = (lines: ShownLine[], i: number) => lines.filter(l => counts[i].get(key(l))! > (counts[1 - i].get(key(l)) ?? 0)), x = left(was, 0), y = left(now, 1)
    if (!x.length || !y.length) continue
    const parts = (lines: ShownLine[]) => [...new Set(lines.flatMap(l => l.parts))], gone = parts(x).filter(p => !parts(y).includes(p)), come = parts(y).filter(p => !parts(x).includes(p))
    found.push({ aspect: "parts", subject: name, was: (gone.length || come.length ? gone : x.map(shownText)).join(", "), now: (gone.length || come.length ? come : y.map(shownText)).join(", ") })
  }
  if (before.type !== after.type) found.push({ aspect: "type", subject: "Entrega ou retirada", was: typeText(before.type), now: typeText(after.type) })
  if (before.method !== after.method) found.push({ aspect: "method", subject: "Pagamento", was: before.method ?? "", now: after.method ?? "" })
  return found
}

const aspects: Partial<Record<MistakeKind, Difference["aspect"]>> = { product: "product", quantity: "quantity", detail: "parts", removal: "parts", pizza: "parts", type: "type", method: "method" }
/** What a mistake was about: the item, or what one thing was taken for. */
function subjectOf({ kind, sent, before, after }: Pick<Correction, "kind" | "sent" | "before" | "after">) {
  if (sent === "marked" || !aspects[kind]) return ""
  const all = differences(before, after).filter(d => d.aspect === aspects[kind]), [first] = all
  if (!first) return ""
  if (kind === "product") { const gone = all.filter(d => d.was).map(d => d.subject), come = all.filter(d => d.now).map(d => d.subject); return gone.length && come.length ? gone.join(", ") + " → " + come.join(", ") : gone.length ? "Sobrou " + gone.join(", ") : "Faltou " + come.join(", ") }
  return kind === "type" || kind === "method" ? (first.was || "Nada") + " → " + (first.now || "nada") : all.map(d => d.subject).join(", ")
}

export function summaryOf(row: Omit<Correction, "actor" | "chatId" | "source" | "example">): CorrectionSummary {
  const { id, at, sent, verdict, kind, fixed } = row
  return { id, at, sent, verdict, kind, ...(fixed ? { fixed } : {}), subject: verdict === "agent" ? subjectOf(row) : "" }
}

export type Improvement = { kind: MistakeKind; subject: string; rows: CorrectionSummary[]; /** The version that fixed the same mistake before, and it came back. */ back?: string }
/** What to improve first: the mistakes said to be of the agent, by how often each happened and without those already fixed. On a tie, those of the order itself, then the latest. */
export function ranking(corrections: CorrectionSummary[]): Improvement[] {
  const groups = new Map<string, Improvement>()
  const before = new Map(corrections.filter(r => r.verdict === "agent" && r.fixed).map(r => [r.kind + "|" + r.subject, r.fixed!]))
  for (const row of corrections) {
    if (row.verdict !== "agent" || row.fixed) continue
    const { kind, subject } = row, key = kind + "|" + subject, back = before.get(key), group = groups.get(key) ?? { kind, subject, rows: [], ...(back ? { back } : {}) }
    group.rows.push(row); groups.set(key, group)
  }
  const last = (g: Improvement) => g.rows.reduce((at, r) => r.at > at ? r.at : at, ""), order = (g: Improvement) => Number(g.kind === "address" || orderKinds.includes(g.kind))
  return [...groups.values()].sort((a, b) => b.rows.length - a.rows.length || order(b) - order(a) || last(b).localeCompare(last(a)))
}
