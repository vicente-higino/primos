import { z } from "zod"
import type { MenuItem } from "../src/catalog.ts"
import { fixedIn } from "../src/whatsapp/fixed.ts"
import { looksPersonal, type Answered, type CartState, type Example, type ExampleFile, type ExampleStep, type NamedForm } from "../src/whatsapp/examples.ts"
import { mistakeKinds, type MistakeKind, type Snapshot } from "../src/whatsapp/model.ts"

/** The file of WhatsApp → Desempenho → Baixar exemplos, read whatever its version. What cannot be used is said and left out, and never stops the rest. */
const snapshot = z.looseObject({ lines: z.array(z.looseObject({ name: z.string(), quantity: z.int().positive(), changes: z.record(z.string(), z.string()).default({}) })), type: z.enum(["Delivery", "Pickup"]).nullable().default(null), method: z.string().nullable().default(null), asked: z.string().optional() })
const text = z.string().nullable(), half = z.enum(["both", "first", "second"]).default("both"), count = z.int().positive()
const form = z.looseObject({ intent: z.string(), team: text.optional(), type: z.enum(["Delivery", "Pickup"]).nullable(), payment: text, change: text, name: text, category: text, address: z.record(z.string(), text).nullable(),
  doubt: z.looseObject({ about: z.string(), products: z.array(z.string()), text }).nullable(),
  edits: z.array(z.looseObject({ op: z.enum(["add", "set", "remove"]), line: count.nullable(), product: text, quantity: count.nullable(), without: z.array(z.string()), note: text, choices: z.array(z.looseObject({ group: z.string(), option: z.string(), quantity: count, half })), extras: z.array(z.looseObject({ extra: z.string(), quantity: count, half })) })) })
const reading = z.looseObject({ items: z.array(z.looseObject({ product: z.string(), quantity: count, without: z.array(z.string()), choices: z.array(z.looseObject({ group: z.string(), option: z.string(), quantity: count, half })), extras: z.array(z.looseObject({ extra: z.string(), half })) })) })
const step = z.looseObject({ say: z.array(z.string()).min(1), reply: z.string().optional(), model: z.array(z.union([z.strictObject({ failed: z.literal(true) }), form])).optional(), second: z.array(reading.nullable()).optional(), ended: z.string().optional(), order: snapshot.optional() })
const example = z.looseObject({ id: z.int(), at: z.iso.datetime().optional(), kind: z.string(), marked: z.boolean().default(false), fixed: z.literal(true).optional(), say: z.union([z.string().transform(s => s.split("\n")), z.array(z.string())]).transform(all => all.map(s => s.trim()).filter(Boolean)).refine(all => all.length > 0), order: snapshot, was: snapshot })
const turns = z.looseObject({ from: z.looseObject({ version: z.string(), menu: z.int(), pay: z.array(z.string()) }), start: snapshot.optional(), steps: z.array(step).min(1) })
const product = z.looseObject({ id: z.string(), name: z.string(), parts: z.array(z.unknown()), groups: z.array(z.looseObject({ label: z.string(), options: z.array(z.looseObject({ id: z.string(), label: z.string() })) })), extras: z.array(z.looseObject({ label: z.string() })), removable: z.array(z.string()) })

const why = (error: z.ZodError) => error.issues.slice(0, 2).map(i => (i.path.join(".") || "tudo") + ": " + i.message).join("; ")
export function readLearned(raw: unknown): { file: ExampleFile; problems: string[] } {
  const problems: string[] = [], whole = Array.isArray(raw) ? { examples: raw } : raw as Record<string, unknown> | null
  if (!whole || typeof whole !== "object" || !Array.isArray(whole.examples)) return { file: { menu: [], examples: [] }, problems: ["Este arquivo não é de Baixar exemplos."] }
  const sold = z.array(product).safeParse(whole.menu ?? []), examples: Example[] = [], seen = new Set<number>()
  // Without its menu, the examples are tried on the one of the tests.
  if (!sold.success) problems.push("Cardápio ignorado. " + why(sold.error))
  for (const [i, one] of whole.examples.entries()) {
    const read = example.safeParse(one), at = "Exemplo " + (typeof one?.id === "number" ? one.id : "na posição " + (i + 1))
    if (!read.success) { problems.push(at + " ignorado. " + why(read.error)); continue }
    if (seen.has(read.data.id)) { problems.push(at + " repetido: ficou o primeiro."); continue }
    seen.add(read.data.id)
    const { from, start, steps, kind, ...rest } = read.data as Record<string, unknown> & { kind: string }, whole_ = steps === undefined ? null : turns.safeParse({ from, start, steps })
    if (whole_ && !whole_.success) problems.push(at + " sem a repetição exata. " + why(whole_.error))
    if (!(kind in mistakeKinds)) problems.push(at + ` com um tipo desconhecido, "${kind}": só para ler.`)
    examples.push({ ...rest, kind: kind in mistakeKinds ? kind : "other", ...(whole_?.success ? whole_.data : {}) } as unknown as Example)
  }
  return { file: { ...(typeof whole.revision === "number" ? { revision: whole.revision } : {}), menu: sold.success ? sold.data as unknown as MenuItem[] : [], examples }, problems }
}

const sorted = (list: string[]) => [...list].sort().join("|")
const lineKey = (l: Snapshot["lines"][number]) => l.name + "=" + sorted(Object.entries(l.changes).map(e => e.join("=")))
/** The same order, whatever the order of its lines. */
const units = (s: Snapshot) => { const all = new Map<string, number>(); for (const l of s.lines) all.set(lineKey(l), (all.get(lineKey(l)) ?? 0) + l.quantity); return sorted([...all].map(e => e.join("×"))) }
const part = (kind: MistakeKind, s: Snapshot) => kind === "type" ? s.type ?? "" : kind === "method" ? s.method ?? "" : units(s)
/** The turn after which the order was first as wrong as the team found it. */
export function culprit({ kind, was, steps, start }: Example): { step: ExampleStep; at: number; before: CartState | undefined } | null {
  if (!steps) return null
  const wrong = part(kind, was)
  // The last time it became so, since a right order may have been changed back.
  let at = -1
  for (const [i, s] of steps.entries()) {
    const before = steps.slice(0, i).findLast(x => x.order)?.order ?? start
    if (s.order && part(kind, s.order) === wrong && (!before || part(kind, before) !== wrong)) at = i
  }
  return at < 0 ? null : { step: steps[at], at, before: steps.slice(0, at).findLast(x => x.order)?.order ?? start }
}

const usual = (product: MenuItem | undefined, group: string, option: string) => product?.groups.find(g => g.label === group)?.defaultLabel === option
/** What is different from how it comes, without how many of each. */
const detail = (l: Snapshot["lines"][number], menu: MenuItem[]) => {
  const product = menu.find(p => p.name === l.name)
  return sorted([...new Set(Object.entries(l.changes).flatMap(([k, v]) => { const counted = /^#(.+?): (.+)$/.exec(k); return counted ? usual(product, counted[1], counted[2]) ? [] : [counted[2]] : /^[-+]/.test(k) ? [k] : usual(product, k, v) ? [] : [v] }))])
}
const told = (e: NamedForm["edits"][number], menu: MenuItem[]) => sorted([...new Set([...e.without.map(n => "-" + n), ...e.extras.map(x => "+" + x.extra), ...e.choices.filter(c => !usual(menu.find(p => p.name === e.product), c.group, c.option)).map(c => c.option)])])
export const causes = { model: "o modelo já respondeu errado", server: "o modelo respondeu certo e o servidor mudou", failed: "o modelo não respondeu", alone: "lido pelo servidor, sem o modelo", unsure: "não dá para dizer sozinho", unknown: "o arquivo não diz em que mensagem" } as const
export type Cause = keyof typeof causes
/** A first guess at who made the mistake, from what the model wrote then. Somebody still has to read it. */
export function causeOf(one: Example, menu: MenuItem[]): Cause {
  const found = culprit(one)
  if (!found) return "unknown"
  const forms = found.step.model ?? [], form = forms.findLast((f): f is NamedForm => !("failed" in f))
  if (!forms.length) return "alone"
  if (!form) return "failed"
  const { kind, order, was } = one, is = (right: boolean, wrong: boolean): Cause => right === wrong ? "unsure" : right ? "server" : "model"
  if (kind === "type") return is(form.type === order.type, form.type === was.type)
  if (kind === "method") return is(form.payment === order.method, form.payment === was.method)
  const fits = (s: Snapshot) => form.edits.length > 0 && form.edits.every(e => e.op !== "remove" && s.lines.some(l => l.name === e.product && l.quantity === (e.quantity ?? 1) && detail(l, menu) === told(e, menu)))
  return is(fits(order), fits(was))
}

/** The version that fixed it, when the list or this computer says so. */
export const doneIn = (one: Example) => fixedIn(one.id, one.at) ?? (one.fixed ? "neste computador" : undefined)
/** What a mistake was about, to find the same one in another conversation. */
function shape({ kind, marked, was, order }: Example): string | null {
  if (marked) return null
  if (kind === "type" || kind === "method") return kind + "|" + was[kind] + "→" + order[kind]
  const parts = (s: Snapshot) => new Set(s.lines.flatMap(l => [l.name + "|×" + l.quantity, ...Object.entries(l.changes).map(([k, v]) => l.name + "|" + k + "=" + v)])), a = parts(was), b = parts(order), gone = [...a].filter(x => !b.has(x)), come = [...b].filter(x => !a.has(x))
  return gone.length || come.length ? kind + "|" + sorted(gone) + "→" + sorted(come) : null
}
/** One already fixed with the very same mistake: the fix may not have been enough. */
export const cameBack = (one: Example, fixed: Example[]) => { const own = shape(one); return own === null ? undefined : fixed.find(f => f.id !== one.id && shape(f) === own) }

const order = (s: Snapshot | undefined) => s?.lines.length ? [...s.lines.map(l => l.quantity + "× " + [l.name, ...Object.entries(l.changes).map(([k, v]) => k.startsWith("-") ? "sem " + k.slice(1) : k.startsWith("+") ? k + (v === "1" ? "" : " ×" + v) : k.startsWith("#") ? k.slice(1) + (v === "1" ? "" : " ×" + v) : k + ": " + v)].join(", ")), [s.type && { Delivery: "Entrega", Pickup: "Retirada" }[s.type], s.method].filter(Boolean).join(" · ")].filter(Boolean).join(" | ") : "vazio"
function answered(form: Answered): string {
  if ("failed" in form) return "não respondeu"
  const edits = form.edits.map(e => [e.op, e.line && "linha " + e.line, (e.quantity ?? "") + "× " + e.product, ...e.without.map(n => "sem " + n), ...e.choices.map(c => c.group + ": " + c.option + (c.half === "both" ? "" : " (" + (c.half === "first" ? "1ª" : "2ª") + " metade)") + (c.quantity > 1 ? " ×" + c.quantity : "")), ...e.extras.map(x => "+" + x.extra + (x.quantity > 1 ? " ×" + x.quantity : "")), e.note && "obs.: " + e.note].filter(Boolean).join(", "))
  return [form.intent + (form.team ? "/" + form.team : ""), ...edits, form.type, form.payment, form.address && "endereço", form.doubt && "dúvida " + form.doubt.about + " " + form.doubt.products.join(", ") + (form.doubt.text ? " “" + form.doubt.text + "”" : "")].filter(Boolean).join(" · ")
}
/** All the words in an example that came from a person, for a last look before it goes to Git. */
const written = ({ say, steps }: Example) => [...say, ...(steps ?? []).flatMap(s => [...s.say, s.reply ?? "", ...(s.model ?? []).flatMap(f => "failed" in f ? [] : [f.doubt?.text ?? "", ...f.edits.map(e => e.note ?? "")])])].filter(Boolean)
export const personalIn = (one: Example) => [...new Set(written(one).filter(looksPersonal))]

/** What somebody needs to start fixing it, in plain text. */
export function report({ menu, examples, revision }: ExampleFile, problems: string[] = [], /** Already fixed, to tell what came back. */ fixed: Example[] = []): string {
  const lines: string[] = [], groups = new Map<string, number[]>()
  for (const one of examples) {
    const found = culprit(one), cause = causeOf(one, menu), gone = [...new Set(one.order.lines.filter(l => menu.length && !menu.some(p => p.name === l.name)).map(l => l.name))], risky = personalIn(one), key = mistakeKinds[one.kind] + " · " + causes[cause]
    groups.set(key, [...groups.get(key) ?? [], one.id])
    lines.push("", `#${one.id} ${mistakeKinds[one.kind]}${one.marked ? " (apontado na conversa)" : ""}${doneIn(one) ? " · já corrigido: " + doneIn(one) : ""}`, `  Causa provável: ${causes[cause]}`)
    const again = doneIn(one) ? undefined : cameBack(one, fixed)
    if (again) lines.push(`  VOLTOU: é o mesmo erro do #${again.id}, já corrigido (${doneIn(again)}). A correção pode não ter bastado.`)
    if (one.from) lines.push(`  Primos ${one.from.version}, cardápio ${one.from.menu}${revision && revision !== one.from.menu ? " (o do arquivo é o " + revision + ")" : ""}${one.from.pay.length ? ", pagamentos: " + one.from.pay.join(", ") : ""}`)
    if (one.start) lines.push("  Antes: " + order(one.start) + (one.start.asked ? " (perguntou: " + one.start.asked + ")" : ""))
    for (const [i, s] of (one.steps ?? [{ say: one.say } as ExampleStep]).entries()) {
      for (const say of s.say) lines.push((found?.at === i ? "✗ " : "  ") + "Cliente: " + say)
      for (const f of s.model ?? []) lines.push("    Modelo: " + answered(f))
      for (const r of s.second ?? []) lines.push("    2ª leitura: " + (r ? r.items.map(x => x.quantity + "× " + [x.product, ...x.without.map(n => "sem " + n), ...x.choices.map(c => c.option + (c.quantity > 1 ? " ×" + c.quantity : "")), ...x.extras.map(e => "+" + e.extra)].join(", ")).join(" | ") : "não respondeu"))
      if (s.order) lines.push("    Pedido: " + order(s.order))
      if (s.reply) lines.push("    Atendente: " + s.reply)
      if (s.ended && s.ended !== "answered") lines.push("    Fim: " + s.ended)
    }
    if (!one.marked) lines.push("  Errado: " + order(one.was), "  Certo:  " + order(one.order))
    if (!one.steps) lines.push("  Sem as respostas do modelo: só um teste pago mostra se foi corrigido.")
    if (gone.length) lines.push("  Fora do cardápio: " + gone.join(", "))
    if (risky.length) lines.push("  CONFIRA, parece dado pessoal: " + risky.join(" / "))
  }
  const top = [...groups].sort((a, b) => b[1].length - a[1].length).map(([key, ids]) => `  ${ids.length}× ${key} (${ids.map(id => "#" + id).join(", ")})`)
  return [examples.length === 1 ? "1 exemplo" : examples.length + " exemplos", ...top, ...problems.map(p => "! " + p), ...lines].join("\n")
}

/** Puts the new ones with those of the tests. The same id is the same correction, so the newer file wins, unless it was already fixed here. */
export function merged(old: ExampleFile, next: ExampleFile): { file: ExampleFile; added: number; changed: number; refused: number[] } {
  const clean = next.examples.filter(e => !personalIn(e).length), refused = next.examples.filter(e => !clean.includes(e)).map(e => e.id), all = new Map(old.examples.map(e => [e.id, e]))
  let added = 0, changed = 0
  for (const one of clean) {
    const known = all.get(one.id)
    if (known?.fixed) continue
    if (!known) added++
    else if (JSON.stringify(known) !== JSON.stringify(one)) changed++
    all.set(one.id, one)
  }
  const newer = next.menu.length > 0 && (next.revision ?? Infinity) >= (old.revision ?? 0), { menu, revision } = newer ? next : old
  return { file: { ...(revision === undefined ? {} : { revision }), menu, examples: [...all.values()].sort((a, b) => a.id - b.id) }, added, changed, refused }
}
