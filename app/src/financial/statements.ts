import { parseCsv } from "../csv.ts"
import { normalize } from "../search.ts"
import { daysBetween } from "./model.ts"
import type { ColumnMap, MatchRow, StatementLineView, Suggestion } from "./reports.ts"

// Reading bank statements and proposing matches. Pure, so every rule here has a unit test. Amounts are centavos.

/** "1.234,56", "-1234.56", "(12,00)", "12,00-", "R$ 5" and "12,00 D". Null when it is not an amount. */
export function amountOf(text: string): number | null {
  let value = text.replace(/R\$|\s|\u00a0/gi, "").replace(/−/g, "-")
  let sign = 1
  const mark = /[CD]$/i.exec(value)
  if (mark) { if (mark[0].toUpperCase() === "D") sign = -1; value = value.slice(0, -1) }
  if (/^\(.*\)$/.test(value)) { sign = -1; value = value.slice(1, -1) }
  if (/-$/.test(value)) { sign = -1; value = value.slice(0, -1) }
  if (/^[+-]/.test(value)) { if (value[0] === "-") sign = -1; value = value.slice(1) }
  if (!/^\d[\d.,]*$/.test(value)) return null
  const comma = value.lastIndexOf(","), dot = value.lastIndexOf(".")
  // The last separator is the decimal one, except a lone dot before three digits, which is a Brazilian thousands mark.
  const at = comma > dot ? comma : dot > comma && !(comma < 0 && /\.\d{3}$/.test(value)) ? dot : -1
  const whole = (at < 0 ? value : value.slice(0, at)).replace(/[.,]/g, ""), fraction = at < 0 ? "" : value.slice(at + 1)
  if (!/^\d{1,12}$/.test(whole) || !/^\d{0,2}$/.test(fraction)) return null
  return sign * (Number(whole) * 100 + Number(fraction.padEnd(2, "0")))
}

/** DD/MM/AAAA, DD/MM/AA, DD-MM-AAAA or AAAA-MM-DD, always day first. */
export function dateOf(text: string): string | null {
  const iso = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(text.trim()), br = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/.exec(text.trim())
  const parts = br ? [br[3].length === 2 ? "20" + br[3] : br[3], br[2].padStart(2, "0"), br[1].padStart(2, "0")] : iso ? iso.slice(1, 4) : null
  if (!parts) return null
  const day = parts.join("-"), date = new Date(day + "T00:00:00Z")
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day && day >= "2000-01-01" ? day : null
}

export type RawLine = { on: string; amount: number; description: string; id: string }
export type Parsed = { lines: RawLine[]; problems: { line: number; reason: string }[]; closing: number | null }

const heads = { date: ["data", "date", "dt"], description: ["descricao", "historico", "lancamento", "description", "memo", "detalhe", "titulo"], amount: ["valor", "amount", "quantia", "montante"], credit: ["credito", "entrada", "entradas", "credit"], debit: ["debito", "saida", "saidas", "debit"] }
/** A first guess the person confirms. Null when date, text or amount cannot be told. */
export function guessColumns(cells: string[], sample: string[][]): ColumnMap | null {
  const names = cells.map(normalize), header = cells.every(c => dateOf(c) === null) && !cells.every(c => amountOf(c) !== null)
  const named = (key: keyof typeof heads) => header ? names.findIndex(n => heads[key].some(h => n === h || n.startsWith(h + " ") || n.startsWith(h + "("))) : -1
  const rows = header ? sample.slice(1) : sample, most = (test: (cell: string) => boolean, skip: number[] = []) => {
    const score = cells.map((_, i) => skip.includes(i) ? -1 : rows.filter(r => test(r[i] ?? "")).length), best = Math.max(...score)
    return best > 0 ? score.indexOf(best) : -1
  }
  const date = named("date") >= 0 ? named("date") : most(c => dateOf(c) !== null)
  const credit = named("credit"), debit = named("debit"), both = credit >= 0 && debit >= 0
  const amount = both ? -1 : named("amount") >= 0 ? named("amount") : most(c => amountOf(c) !== null && /[.,]\d{2}\D*$/.test(c), [date])
  const description = named("description") >= 0 ? named("description") : most(c => /[a-z]{3}/i.test(c) && amountOf(c) === null, [date, amount])
  if (date < 0 || description < 0 || (amount < 0 && !both)) return null
  return { date, description, amount: both ? null : amount, credit: both ? credit : null, debit: both ? debit : null, header }
}

export function readCsv(text: string, map: ColumnMap): Parsed {
  const lines: RawLine[] = [], problems: Parsed["problems"] = []
  for (const { line, cells } of parseCsv(text).slice(map.header ? 1 : 0)) {
    const on = dateOf(cells[map.date] ?? "")
    const part = (index: number | null) => index === null ? 0 : (cells[index] ?? "").trim() ? amountOf(cells[index]) : 0
    const credit = part(map.credit), debit = part(map.debit)
    const amount = map.amount !== null ? amountOf(cells[map.amount] ?? "") : credit === null || debit === null ? null : Math.abs(credit) - Math.abs(debit)
    // Balance rows have a date and no movement.
    if (!on && amount === null) continue
    if (!on) problems.push({ line, reason: "Data não reconhecida." })
    else if (amount === null) problems.push({ line, reason: "Valor não reconhecido." })
    else if (amount && !/^saldo( |$)/.test(normalize(cells[map.description] ?? ""))) lines.push({ on, amount, description: (cells[map.description] ?? "").trim().slice(0, 200) || "Sem descrição", id: "" })
  }
  return { lines, problems, closing: null }
}

const entities: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'", "&apos;": "'", "&nbsp;": " " }
/** Only the fields needed, from OFX 1 (SGML, tags left open) and OFX 2 (XML). Nothing else in the file is interpreted. */
export function readOfx(text: string): Parsed {
  const lines: RawLine[] = [], problems: Parsed["problems"] = []
  const field = (block: string, name: string) => (new RegExp(`<${name}>([^<\\r\\n]*)`, "i").exec(block)?.[1] ?? "").trim().replace(/&\w+;|&#39;/g, e => entities[e] ?? e)
  // A decimal point is the format's rule. Some Brazilian banks write a comma.
  const value = (raw: string) => /^[+-]?\d+([.,]\d{1,3})?$/.test(raw) ? Math.round(Number(raw.replace(",", ".")) * 100) : amountOf(raw)
  for (const [i, block] of text.split(/<STMTTRN>/i).slice(1).entries()) {
    const body = block.split(/<\/STMTTRN>|<\/BANKTRANLIST>|<LEDGERBAL>/i)[0], on = dateOf(field(body, "DTPOSTED").slice(0, 8)), amount = value(field(body, "TRNAMT"))
    if (!on || amount === null) problems.push({ line: i + 1, reason: "Lançamento não reconhecido." })
    else if (amount) lines.push({ on, amount, description: (field(body, "MEMO") || field(body, "NAME") || "Sem descrição").slice(0, 200), id: field(body, "FITID").slice(0, 100) })
  }
  const ledger = /<LEDGERBAL>([\s\S]*?)(<\/LEDGERBAL>|<AVAILBAL>|<\/STMTRS>|$)/i.exec(text)
  return { lines, problems, closing: ledger ? value(field(ledger[1], "BALAMT")) : null }
}

/** Equal lines on one day are told apart by their order, so the same file, or one that overlaps it, gives the same marks. */
export function fingerprints(lines: RawLine[]) {
  const seen = new Map<string, number>()
  return lines.map(line => {
    // Banks reuse an ID across days or amounts, so it never stands alone.
    const base = [line.on, line.amount, line.id || normalize(line.description)].join("|"), n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return base + "|" + n
  })
}

const words = (text: string) => new Set(normalize(text).split(/[^a-z0-9]+/).filter(w => w.length > 3))
const near = 5
/**
 * Proposals only: a person confirms each one. An exact amount within five days is a candidate, and it is sure when it is the
 * only one on both sides. Then the movements or lines of one day that add up to the other side.
 */
export function suggest(lines: Pick<StatementLineView, "id" | "on" | "amount" | "description">[], movements: MatchRow[]): Suggestion[] {
  const result: Suggestion[] = [], lineUsed = new Set<number>(), refUsed = new Set<string>()
  const byAmount = new Map<number, MatchRow[]>()
  for (const m of movements) byAmount.set(m.amount, [...byAmount.get(m.amount) ?? [], m])
  const pairs = lines.flatMap(line => (byAmount.get(line.amount) ?? []).flatMap(m => {
    const days = Math.abs(daysBetween(line.on, m.on))
    if (days > near) return []
    const own = words(line.description), shared = [...words(m.description)].filter(w => own.has(w)).length
    return [{ line, m, score: days - shared * 3 }]
  }))
  for (const { line, m } of [...pairs].sort((a, b) => a.score - b.score)) {
    if (lineUsed.has(line.id) || refUsed.has(m.ref)) continue
    lineUsed.add(line.id)
    refUsed.add(m.ref)
    result.push({ lineIds: [line.id], refs: [m.ref], sure: pairs.filter(p => p.line.id === line.id).length === 1 && pairs.filter(p => p.m.ref === m.ref).length === 1 })
  }
  const total = (list: { amount: number }[]) => list.reduce((sum, r) => sum + r.amount, 0)
  const kindOf = (ref: string) => ref.split(":")[0]
  for (const line of lines) {
    if (lineUsed.has(line.id)) continue
    const free = movements.filter(m => !refUsed.has(m.ref) && Math.sign(m.amount) === Math.sign(line.amount) && Math.abs(daysBetween(line.on, m.on)) <= near)
    const group = [...new Set(free.map(m => m.on + kindOf(m.ref)))].map(key => free.filter(m => m.on + kindOf(m.ref) === key)).find(list => list.length > 1 && total(list) === line.amount)
    if (!group) continue
    lineUsed.add(line.id)
    for (const m of group) refUsed.add(m.ref)
    result.push({ lineIds: [line.id], refs: group.map(m => m.ref), sure: false })
  }
  for (const m of movements) {
    if (refUsed.has(m.ref)) continue
    const free = lines.filter(l => !lineUsed.has(l.id) && Math.sign(m.amount) === Math.sign(l.amount) && Math.abs(daysBetween(l.on, m.on)) <= near)
    const group = [...new Set(free.map(l => l.on))].map(day => free.filter(l => l.on === day)).find(list => list.length > 1 && total(list) === m.amount)
    if (!group) continue
    refUsed.add(m.ref)
    for (const l of group) lineUsed.add(l.id)
    result.push({ lineIds: group.map(l => l.id), refs: [m.ref], sure: false })
  }
  return result
}
