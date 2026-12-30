// A sample of the real model on a copy of the restaurant's menu, in data/wa-holdout/menu.json, which stays out of Git.
// Everything else is a stand-in in a disposable database. Without WA_QUALITY_KEY it replays what was recorded, for free.
// With it, only conversations not recorded yet are asked, up to WA_HOLDOUT_LIMIT millionths of a dollar in all.
import assert from "node:assert/strict"
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import test from "node:test"
import type { MenuItem, Option } from "../src/catalog.ts"
import { publishAreas } from "../server/areas.ts"
import { db } from "../server/db.ts"
import { currentMenu, resolveIngredients } from "../server/menu.ts"
import { callApart } from "../server/messaging/live/apart.ts"
import { cost, sellable, worstCost, type Decision } from "../server/messaging/live/model.ts"
import { brief } from "../server/messaging/live/second.ts"
import { audit, isolated } from "./operations.ts"
import * as first from "./whatsapp-holdout-cases.ts"
import * as second from "./whatsapp-holdout-cases-2.ts"
import * as third from "./whatsapp-holdout-cases-3.ts"
import * as fourth from "./whatsapp-holdout-cases-4.ts"
import * as fifth from "./whatsapp-holdout-cases-5.ts"
import * as sixth from "./whatsapp-holdout-cases-6.ts"
import * as seventh from "./whatsapp-holdout-cases-7.ts"
import * as eighth from "./whatsapp-holdout-cases-8.ts"
import * as ninth from "./whatsapp-holdout-cases-9.ts"
import * as tenth from "./whatsapp-holdout-cases-10.ts"
import * as eleventh from "./whatsapp-holdout-cases-11.ts"
import * as twelfth from "./whatsapp-holdout-cases-12.ts"
import * as thirteenth from "./whatsapp-holdout-cases-13.ts"
import * as fourteenth from "./whatsapp-holdout-cases-14.ts"
import * as fifteenth from "./whatsapp-holdout-cases-15.ts"
import * as sixteenth from "./whatsapp-holdout-cases-16.ts"
import * as seventeenth from "./whatsapp-holdout-cases-17.ts"
import * as practice from "./whatsapp-practice-cases.ts"
import { world } from "./whatsapp-live-tools.ts"
import { bill, dress, isVariant, most as mostOf } from "./whatsapp-variants.ts"
import { converse, queries, summary, type Conversation, type Result } from "./whatsapp-quality-tools.ts"

/** WA_HOLDOUT_SET is 2 or 3 for the later samples, in data/wa-holdout-2 and -3, and "treino" for the practice ones, which ask no model. */
const again = process.env.WA_HOLDOUT_SET === "2", { cases, none } = again ? second : process.env.WA_HOLDOUT_SET === "3" ? third : process.env.WA_HOLDOUT_SET === "4" ? fourth : process.env.WA_HOLDOUT_SET === "5" ? fifth : process.env.WA_HOLDOUT_SET === "6" ? sixth : process.env.WA_HOLDOUT_SET === "7" ? seventh : process.env.WA_HOLDOUT_SET === "8" ? eighth : process.env.WA_HOLDOUT_SET === "9" ? ninth : process.env.WA_HOLDOUT_SET === "10" ? tenth : process.env.WA_HOLDOUT_SET === "11" ? eleventh : process.env.WA_HOLDOUT_SET === "12" ? twelfth : process.env.WA_HOLDOUT_SET === "13" ? thirteenth : process.env.WA_HOLDOUT_SET === "14" ? fourteenth : process.env.WA_HOLDOUT_SET === "15" ? fifteenth : process.env.WA_HOLDOUT_SET === "16" ? sixteenth : process.env.WA_HOLDOUT_SET === "17" ? seventeenth : process.env.WA_HOLDOUT_SET === "treino" ? { cases: [...practice.cases, ...practice.later, ...practice.third, ...practice.fourth, ...practice.fifth], none: practice.none } : first
const dir = process.env.WA_HOLDOUT_SET === "treino" ? "data/wa-treino/" : /^\d+$/.test(process.env.WA_HOLDOUT_SET ?? "") ? `data/wa-holdout-${process.env.WA_HOLDOUT_SET}/` : "data/wa-holdout/", codes: Record<string, string> = { T: "X-tudo", B: "X-bacon", E: "X-egg", D: "X-duplo", G: "Big primo", Q: "X-burguer", C: "Duplo cheddar", H: "Hambúrguer", M: "Pizza Média 30cm", F: "Pizza Família 40cm", GG: "Pizza Gigante 45cm",
  ga: "Guaravita", gt: "Guaraviton", lc: "Lata", ag: "Água mineral", rf: "Refrigerante 2l ou 1,5l", bp: "Batata pequena 145g", bm: "Batata média 210g", bg: "Batata grande 460g", dog: "Cachorro quente (20cm)", mq: "Misto quente", pc: "Primo Chicken", it: "Ice Tea 300ml", bb: "Big Batata Primo 660g", S: "Pizza doce Média 30cm" }
const meats: Record<string, string> = { H: "Hambúrguer", Fr: "Hambúrguer de frango", Pi: "Hambúrguer de picanha" }
const price = (o: Option) => Math.round((o.prices?.WhatsApp ?? o.price) * 100), counted = (g: MenuItem["groups"][number]) => !g.halves && (g.max ?? 1) > 1 && !!g.defaultLabel

/** The order as the kitchen should get it, and what it costs, worked out here and not by the agent. */
export function expected(order: string, menu: MenuItem[]) {
  let total = 0
  const items = (order.match(/\d+(?:GG|dog|[a-z]{2}|[A-Z]).*?(?= \d+(?:GG|dog|ga|gt|lc|ag|rf|bp|bm|bg|mq|pc|it|bb|[TBEDGQCHMFS])|$)/g) ?? []).map(part => {
    const [, count, code, rest] = /^(\d+)(GG|dog|[a-z]{2}|[A-Z])(.*)$/.exec(part)!, name = codes[code], p = menu.find(i => i.name === name)
    assert.ok(p, "not on the menu: " + name)
    const chosen = /^:([^+@-]+)/.exec(rest)?.[1].trim().replace("~", "-"), off = [...rest.matchAll(/-([^-+@:]+)/g)].map(m => m[1].trim()), plus = [...rest.matchAll(/\+([^-+@:]+)/g)].map(m => m[1].trim()), meat = /@(\w+)/.exec(rest)?.[1]
    let cents = Math.round((p.prices.WhatsApp ?? p.base) * 100), line = count + " " + p.name
    for (const n of off) { const known = p.removable.find(r => r === n || r.startsWith(n + " ")) ?? p.groups.flatMap(g => g.options.flatMap(o => o.parts)).find(x => x.removable && x.name === n)?.name; assert.ok(known, name + " has no " + n); line += " -" + known }
    for (const n of plus.filter(n => n !== "g")) { const e = p.extras.find(x => x.label === n); assert.ok(e, name + " has no add-on " + n); const pizza = p.groups.some(g => g.halves); cents += price(e) * (pizza ? 2 : 1); line += ` +${n}=${pizza ? "inteira" : 1}` }
    for (const g of p.groups) {
      const find = (label: string) => { const o = g.options.find(x => x.label === label); assert.ok(o, `${name} · ${g.label} has no ${label}`); return o }
      if (g.halves) { const [a, b = a] = chosen!.split("/"); cents += price(find(a)) + price(find(b)); line += ` 1ª metade=${a} 2ª metade=${b}` }
      else if (g.min === 0) { if (plus.includes("g")) { cents += price(g.options[0]); line += ` #${g.options[0].id}=1` } }
      else if (counted(g)) {
        const min = g.min ?? 1, soda = /^sem /i.test(g.defaultLabel!)
        const want: [Option, number][] = soda ? plus.includes("g") ? [[g.options.find(o => o.label !== g.defaultLabel)!, 1]] : [[find(g.defaultLabel!), min]]
          : !meat ? [[find(g.defaultLabel!), min]] : /\d/.test(meat) ? [...meat.matchAll(/([A-Z][a-z]?)(\d)/g)].map(m => [find(meats[m[1]]), Number(m[2])]) : [[find(meats[meat]), min]]
        for (const [o, n] of want) { cents += price(o) * n; line += ` #${o.id}=${n}` }
        cents += Math.max(0, want.reduce((sum, [, n]) => sum + n, 0) - min) * Math.round((g.extraPrice ?? 0) * 100)
      } else if (chosen) { cents += price(find(chosen)); line += ` ${g.label}=${chosen}` }
      else if (g.options.length === 1) { cents += price(g.options[0]); line += ` ${g.label}=${g.options[0].label}` }
      else assert.fail(`${name} needs ${g.label}`)
    }
    total += cents * Number(count)
    return line
  })
  assert.ok(items.length || !order, order)
  return { items, total }
}

const types = ["retirada", "vou buscar", "eu passo aí pra pegar", "retiro no balcão"], pays: [string, string][] = [["no pix", "pix"], ["débito", "debit"], ["cartão de crédito", "credit"], ["pix", "pix"]]
/** Somebody who knows what they want and answers what is asked. They confirm whatever summary they get, so a mistake shows. */
function customer(i: number, order: string, delivery: boolean, items: string[] = [], menu: MenuItem[] = []) {
  const parts = (l: string) => l.split(" · ").map(x => x.trim().toLowerCase()), sum = (all: string[][]) => { const n = new Map<string, number>(); for (const [first, ...more] of all) { const [, count, name] = /^(\d+)× (.*)$/.exec(first)!, key = [name, ...more.sort()].join("|"); n.set(key, (n.get(key) ?? 0) + Number(count)) } return JSON.stringify([...n].sort()) }
  const wanted = sum(items.map(line => { const [, count, rest] = /^(\d+) (.*)$/.exec(line)!, p = menu.filter(x => rest.startsWith(x.name)).sort((x, y) => y.name.length - x.name.length)[0], changes: Record<string, string> = {}, tail = rest.slice(p.name.length)
    for (const m of tail.matchAll(/ -(.+?)(?= [-+#]| [12]ª metade=| [^ =]+=|$)/g)) changes["-" + m[1]] = "remove"
    for (const m of tail.matchAll(/ (\+[^=]+|#[^ =]+)=(\w+)/g)) changes[m[1]] = m[2]
    for (const g of p.groups) if (g.halves) { changes["1ª metade"] = /1ª metade=(.+?) 2ª metade=/.exec(tail)![1]; changes["2ª metade"] = /2ª metade=(.+?)(?= #|$)/.exec(tail)![1] } else { const o = g.options.find(x => tail.includes(" " + g.label + "=" + x.label)); if (o) changes[g.label] = o.label }
    return parts(brief({ id: "", productId: p.id, name: p.name, quantity: Number(count), changes }, menu)) }))
  let nudges = 0
  const has = (word: string) => order.toLowerCase().includes(word.toLowerCase())
  return (reply: string, count: number, last?: string): string | undefined => {
    if (!reply || count > 9) return
    // Asked to send it again, a person does, once.
    if (/Pode mandar de novo/.test(reply)) return nudges++ < 1 ? last : undefined
    const pair = /\*Opção 1\*\n([\s\S]+?)\n\n\*Opção 2\*\n([\s\S]+?)(?:\n\[|$)/.exec(reply)
    if (pair) { const at = [pair[1], pair[2]].findIndex(block => sum(block.split("\n").filter(l => l.startsWith("• ")).map(l => parts(l.slice(2)))) === wanted); return at < 0 ? "Nenhuma das duas" : "Opção " + (at + 1) }
    const guess = /Entendi assim:\n([\s\S]+?)\n\nEstá certo\?/.exec(reply)
    if (guess) return sum(guess[1].split("\n").map(l => parts(l.slice(2)))) === wanted ? "Isso mesmo" : "Não é isso"
    if (/entrega ou retirada\?/.test(reply)) return delivery ? "entrega" : types[i % 4]
    if (/endereço da entrega/.test(reply)) return `Rua Teste ${20 + i}, Centro`
    if (/Como vai pagar/.test(reply)) return pays[i % 4][0]
    if (/Precisa de troco/.test(reply)) return "sem troco"
    if (/falta escolher (sabor|recheio|tamanho|cobertura)\./i.test(reply)) { const wanted = [...order.matchAll(/(?:lc|rf|dog|ag|bg):([^+@-]+?)(?= \d|[+@-]|$)/g)].map(m => m[1].trim().replace("~", "-")).filter(o => reply.includes(o)); if (wanted.length) return wanted.at(-1)!.toLowerCase() }
    if (/falta escolher refrigerante/i.test(reply)) return order.includes("+g") ? "com o guaraná" : "sem refri"
    if (/falta escolher carne/i.test(reply)) return /@Fr$|@Fr /.test(order) ? "de frango" : /@Pi/.test(order) ? "de picanha" : "a normal"
    if (/Qual deles: .*Pizza/.test(reply)) return /GG:/.test(order) ? "a gigante" : /F:/.test(order) ? "família" : "média"
    const flavours = /você prefere\?\n1\. (.+)\n2\. (.+)/.exec(reply)
    if (flavours) return has(flavours[1].replace(" e ", "/")) ? "Primeira opção" : has(flavours[2].replace(" e ", "/")) ? "Segunda opção" : undefined
    const units = /Quantas unidades de (.+?) você quer ao todo/.exec(reply)
    if (units) { const code = Object.entries(codes).find(([, name]) => name === units[1])?.[0]; return String([...order.matchAll(/(\d+)(GG|dog|[a-z]{2}|[A-Z])/g)].filter(m => m[2] === code).reduce((sum, m) => sum + Number(m[1]), 0)) }
    const with_ = /com ou sem (.+?)\?/.exec(reply)
    if (with_) return (has("-" + with_[1]) ? "sem " : "com ") + with_[1]
    if (/só com .* ou completo\?/.test(reply)) return order.split("-").length > 5 ? "só com isso" : "completo"
    if (/^É .+ que você quer\?/m.test(reply)) return "isso"
    const readings = /você quer\?\n1\. (.+)\n2\. (.+)/.exec(reply)
    if (readings) { const wants = (title: string) => /frango/.test(title) ? /@\w*Fr/.test(order) : /picanha/.test(title) ? /@\w*Pi/.test(order) : /^\d× Hamb/.test(title) ? order.includes("@H" + title[0]) : /^Hamb/.test(title) ? !order.includes("@") : has(title); return wants(readings[1]) ? "Primeira opção" : wants(readings[2]) ? "Segunda opção" : undefined }
    if (/^Faltou incluir/.test(reply)) return "Não incluir"
    const extra_ = /prefere incluir \d+× (.+?) extra/.exec(reply)
    if (extra_) return has("+" + extra_[1]) ? "Incluir adicional" : "Sem adicional"
    if (/^Não encontrei .*Quer (escolher outra opção|algum)\?/ms.test(reply)) return "só isso mesmo"
    const kept = /\[(Manter \d+)\]/.exec(reply)
    if (kept) return kept[1]
    const which = /Qual deles: (.+)\?/.exec(reply)?.[1].split(/, | ou /).find(name => [...order.matchAll(/\d+(GG|dog|[a-z]{2}|[A-Z])/g)].some(m => codes[m[1]] === name))
    if (which) return which
    if (/dá para acrescentar/.test(reply)) return [...order.matchAll(/\+([^-+@: ]+)/g)].map(m => m[1].toLowerCase()).join(" e ") || "nada"
    if (/dá para tirar/.test(reply)) return [...order.matchAll(/-([^-+@:]+?)(?= \d|[-+@]|$)/g)].map(m => m[1].toLowerCase()).join(" e ") || "nada"
    // An answer that asks nothing back leaves the summary open.
    if (!reply.includes("?") && nudges++ < 1) return "pode confirmar"
  }
}

/** What a model would answer that understood everything, or that lost or misplaced one thing. The server must get it right, or ask. */
const harms = ["certo", "sem retirada", "sem adicional", "adicional trocado", "sem carne", "retirada a mais"] as const
type Harm = typeof harms[number]
function formOf(items: string[], menu: MenuItem[], harm: Harm): Partial<Decision> | null {
  let harmed = harm === "certo"
  const edits = items.map(line => {
    const p = menu.filter(i => line.replace(/^\d+ /, "").startsWith(i.name)).sort((x, y) => y.name.length - x.name.length)[0], rest = line.slice(line.indexOf(p.name) + p.name.length)
    let without = [...rest.matchAll(/ -(.+?)(?= [-+#]| [^ ]+ metade=| [^ =]+=|$)/g)].map(m => m[1]), extras = [...rest.matchAll(/ \+(.+?)=(\w+)/g)].map(m => ({ extra: p.extras.findIndex(e => e.label === m[1]) + 1, quantity: 1, half: "both" as const }))
    let choices = p.groups.flatMap((g, i) => {
      const one = (label: string, half: "both" | "first" | "second" = "both", quantity = 1) => ({ group: i + 1, option: g.options.findIndex(o => o.label === label) + 1, quantity, half })
      if (g.halves) { const [x, y] = [/1ª metade=(.+?) 2ª metade=/.exec(rest)![1], /2ª metade=(.+?)(?= #|$)/.exec(rest)![1]]; return x === y ? [one(x)] : [one(x, "first"), one(y, "second")] }
      if ((g.max ?? 1) > 1) return g.options.flatMap(o => { const n = new RegExp("#" + o.id + "=(\\d+)").exec(rest); return n ? [one(o.label, "both", Number(n[1]))] : [] })
      const chosen = g.options.find(o => rest.includes(" " + g.label + "=" + o.label)); return chosen ? [one(chosen.label)] : []
    })
    if (harm === "sem retirada" && without.length) { without = without.slice(1); harmed = true }
    if (harm === "sem adicional" && extras.length) { extras = extras.slice(1); harmed = true }
    if (harm === "adicional trocado" && extras.length) { extras = extras.map(e => ({ ...e, extra: e.extra % p.extras.length + 1 })); harmed = true }
    if (harm === "sem carne") { const left = choices.filter(c => !counted(p.groups[c.group - 1]) || p.groups[c.group - 1].options[c.option - 1].label === p.groups[c.group - 1].defaultLabel); if (left.length < choices.length) harmed = true; choices = left }
    if (harm === "retirada a mais" && p.removable.length && !without.includes("Milho") && p.removable.includes("Milho")) { without = [...without, "Milho"]; harmed = true }
    return { op: "add" as const, line: null, product: sellable(menu).findIndex(i => i.id === p.id) + 1, quantity: Number(/^\d+/.exec(line)![0]), without, choices, extras, note: null }
  })
  return harmed ? { edits } : null
}

/** The plainest way to order a line, so the correction after it is what is measured. */
function saidOf(line: string, menu: MenuItem[]) {
  const p = menu.filter(i => line.replace(/^\d+ /, "").startsWith(i.name)).sort((x, y) => y.name.length - x.name.length)[0], { quantity, choices, without, extras } = formOf([line], menu, "certo")!.edits![0]
  const chosen = choices.filter(c => p.groups[c.group - 1].options[c.option - 1].label !== p.groups[c.group - 1].defaultLabel).map(c => { const g = p.groups[c.group - 1], label = g.options[c.option - 1].label.replace("Hambúrguer de ", ""); return (c.half === "both" ? "de " : c.half === "first" ? "metade " : "metade ") + label })
  return [quantity, p.name.replace(/ \(?\d+ ?(cm|g|ml)\)?$/, ""), ...chosen, ...without.map(n => "sem " + n), ...extras.map(x => "com " + p.extras[x.extra - 1].label + " extra")].join(" ")
}

/** An address the recorded run never got to. The model reads these well, and nothing here is about them. */
const place = (say: string) => { const found = /^(Rua Teste) (\d+), (Centro)$/.exec(say); return found ? { address: { street: found[1], number: found[2], district: found[3], complement: null, reference: null } } : undefined }

test("new conversations on the restaurant's menu", { timeout: 45 * 60_000 }, async t => {
  assert.ok(isolated)
  t.after(() => db.$disconnect())
  const key = process.env.WA_QUALITY_KEY, limit = Number(process.env.WA_HOLDOUT_LIMIT ?? 200_000), only = process.env.WA_QUALITY?.split(",")
  const copy = JSON.parse(readFileSync(dir + "menu.json", "utf8"), (name, value) => name === "ingredientId" ? undefined : value) as { version: number; items: MenuItem[] }
  const talks: { talk: Conversation; follow: ReturnType<typeof customer> }[] = [
    ...cases.map(([group, said, order], i) => {
      const delivery = !!order && i % 6 === 5 && !/passo a[ií]|pra retirar/.test(said), { items, total } = expected(order, copy.items)
      return { follow: customer(i, order, delivery, items, copy.items), talk: { id: "nov-" + (i + 1), group, steps: [...said.split(" > ").filter(s => s.trim()).map(say => ({ say: say.trim() })), ...(order ? [{ say: "@confirm" }] : [])],
        end: { made: !!order, hand: false as const, items, ...(order ? { total: total + (delivery ? 500 : 0), type: delivery ? "Delivery" as const : "Pickup" as const, pay: pays[i % 4][1] } : {}) } } }
    }),
    ...none.map(([group, say, hand], i) => ({ follow: () => undefined, talk: { id: "sem-" + (i + 1), group, steps: [{ say }], end: { made: false, items: [], hand: hand ? /./ : false as const } } })),
  ]
  if (process.env.WA_HOLDOUT_SET === "treino") {
    const all = talks.splice(0)
    for (const [i, [was, said, now]] of [...practice.changes, ...practice.thirdChanges, ...practice.fourthChanges, ...practice.fifthChanges].entries()) {
      const from = expected(was, copy.items).items, to = expected(now, copy.items).items, read = (items: string[]) => items.length ? formOf(items, copy.items, "certo")!.edits! : [], left = [...to]
      const kept = from.map(line => { const at = left.indexOf(line); return at >= 0 && left.splice(at, 1).length > 0 }), edits: NonNullable<Partial<Decision>["edits"]> = [], same = (line: string) => read([line])[0].product
      from.forEach((line, n) => {
        if (kept[n]) return
        const twin = left.findIndex(x => same(x) === same(line)), at = twin < 0 && kept.filter(k => !k).length <= left.length ? 0 : twin
        edits.push(at < 0 ? { op: "remove", line: n + 1, product: null, quantity: null, without: [], choices: [], extras: [], note: null } : { ...read(left.splice(at, 1))[0], op: "set", line: n + 1 })
      })
      edits.push(...read(left))
      talks.push({ follow: customer(i, now, false), talk: { id: "muda-" + (i + 1), group: "mudança", steps: [{ say: from.map(l => saidOf(l, copy.items)).join(" e "), model: { edits: read(from) } }, { say: said, model: { edits } }, { say: "@confirm" }], end: { made: true, hand: false, items: to, type: "Pickup" } } })
    }
    for (const harm of harms) for (const { talk } of all) {
      const i = Number(talk.id.slice(4)) - 1, form = formOf(talk.end.items ?? [], copy.items, harm)
      if (form) talks.push({ follow: customer(i, cases[i][2], false), talk: { ...talk, id: talk.id + " " + harm, group: harm, steps: talk.steps.map(s => s.say === "@confirm" ? s : { ...s, model: form }), end: { ...talk.end, total: undefined, type: "Pickup" } } })
    }
  }
  // WA_HOLDOUT_SECOND=1 keeps the first forms as recorded and pays only for the second reading.
  const only2 = !!process.env.WA_HOLDOUT_SECOND
  // WA_HOLDOUT_MODEL asks another model the same things, for scripts/whatsapp-compare.mjs, and keeps its answers apart.
  const variant = process.env.WA_HOLDOUT_MODEL || undefined, ledger = "data/wa-compare/spent.jsonl"
  assert.ok(!variant || (isVariant(variant) && !only2))
  const out = variant ? `data/wa-compare/${variant}/${process.env.WA_HOLDOUT_SET}/` : dir
  if (variant) mkdirSync(out, { recursive: true })
  const file = out + "paid.jsonl", rows = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line) as Result) : [], recorded = new Map(rows.map(r => [r.id, r]))
  const w = await world({ WA_LIVE_PHONES: "todos" })
  w.state.store = "https://loja.exemplo.invalid"
  await db.$transaction(async tx => { await tx.menuRevision.create({ data: { version: (await currentMenu(tx)).version + 1, items: await resolveIngredients(tx, copy.items) } }) })
  await publishAreas({ version: 0, feeCents: 500, minutes: 30, areas: [] }, audit)
  // One limit for all the models. What was set aside for a call whose answer never came stays counted.
  let spent = variant ? existsSync(ledger) ? readFileSync(ledger, "utf8").trim().split("\n").filter(Boolean).reduce((sum, line) => sum + JSON.parse(line).microUsd, 0) : 0 : only2 ? 0 : rows.reduce((sum, r) => sum + r.microUsd, 0), stop = ""
  const ask = async (body: string) => {
    const most = worstCost(body)
    if (stop || spent + most > limit) { stop ||= "limite"; throw new Error(stop) }
    spent += most
    const answer = await callApart()("https://api.openai.com/v1/responses", { method: "POST", redirect: "error", headers: { authorization: "Bearer " + key, "content-type": "application/json" }, body, signal: AbortSignal.timeout(20_000) })
    const said = await answer.clone().json().catch(() => null), usage = said?.usage
    // Whatever is not one plain form is kept as it came, so a failure never has to be guessed.
    if (said?.status !== "completed" || said.output?.length !== 1 || said.output[0].type !== "message") appendFileSync(dir + "raw.jsonl", JSON.stringify({ http: answer.status, form: JSON.parse(body).text.format.name, status: said?.status, error: said?.error, output: said?.output }) + "\n")
    if (usage) spent += cost(usage.input_tokens, usage.output_tokens, usage.input_tokens_details) - most
    if ([401, 403].includes(answer.status)) stop = "chave recusada"
    return answer
  }
  const askVariant = async (body: string, paid: { microUsd: number }) => {
    assert.ok(variant && isVariant(variant))
    const sent = dress(body, variant), most = mostOf(variant, sent), form = JSON.parse(body).text.format.name, count = (microUsd: number) => { spent += microUsd; paid.microUsd += microUsd; appendFileSync(ledger, JSON.stringify({ variant, microUsd }) + "\n") }
    if (stop || spent + most > limit) { stop ||= "limite"; throw new Error(stop) }
    count(most)
    const start = performance.now()
    const answer = await callApart()("https://api.openai.com/v1/responses", { method: "POST", redirect: "error", headers: { authorization: "Bearer " + key, "content-type": "application/json" }, body: sent, signal: AbortSignal.timeout(20_000) })
      .catch(error => { appendFileSync(out + "calls.jsonl", JSON.stringify({ form, ms: Math.round(performance.now() - start), http: 0 }) + "\n"); throw error })
    const said = await answer.clone().json().catch(() => null), ms = Math.round(performance.now() - start)
    // A refused call is not charged.
    if (said?.usage) count(bill(variant, said.usage) - most)
    else if (answer.status >= 400 && answer.status < 500) count(-most)
    appendFileSync(out + "calls.jsonl", JSON.stringify({ form, ms, http: answer.status, usage: said?.usage }) + "\n")
    if (said?.status !== "completed") appendFileSync(out + "raw.jsonl", JSON.stringify({ http: answer.status, form, status: said?.status, error: said?.error, output: said?.output }) + "\n")
    // Any other refusal would repeat for every conversation, and be taken for the model's mistakes.
    if (answer.status >= 400 && answer.status < 500 && ![408, 409, 429].includes(answer.status)) stop = `recusada ${answer.status}: ${said?.error?.message ?? ""}`
    return answer
  }
  const results: Result[] = [], waiting = talks.filter(({ talk }) => (!only || only.includes(talk.id) || only.includes(talk.group)) && (process.env.WA_HOLDOUT_DRY || process.env.WA_HOLDOUT_SET === "treino" || (only2 ? recorded.has(talk.id) : !!key !== recorded.has(talk.id))))
  queries.count = 0
  await Promise.all(Array.from({ length: ["treino", "14", "15", "16", "17"].includes(process.env.WA_HOLDOUT_SET ?? "") ? 8 : 5 }, async () => {
    for (let next = waiting.shift(); next && !stop; next = waiting.shift()) {
      const { talk, follow } = next, old = recorded.get(talk.id)
      // A replay answers each message with the form the model gave to the same words then.
      const forms = new Map<string, Partial<Decision>[]>()
      for (const turn of old?.turns ?? []) if (turn.form.length) forms.set(turn.say, [...forms.get(turn.say) ?? [], turn.form.at(-1)!])
      const formFor = (say: string) => { const all = forms.get(say); return all && all.length > 1 ? all.shift() : all?.[0] }
      const paid = { microUsd: 0 }, asking = variant ? (body: string) => askVariant(body, paid) : ask
      const result = await converse(w, talk, key && !only2 ? asking : undefined, follow, say => formFor(say) ?? place(say), key && process.env.WA_HOLDOUT_SECOND !== "0" ? asking : old?.second)
      if (variant && key) result.microUsd = paid.microUsd
      if (stop) return
      if (key) appendFileSync(only2 ? dir + "second.jsonl" : file, JSON.stringify(result) + "\n")
      results.push(result)
    }
  }))
  if (!key) writeFileSync(out + "replay.json", JSON.stringify(results))
  t.diagnostic(JSON.stringify({ ...summary(results, queries.count), gastoTotalUsd: spent / 1e6, ...(stop ? { stop } : {}) }))
  if (variant) assert.equal(stop, "")
  for (const r of results.filter(r => r.wrong.length)) t.diagnostic(`${r.id} ${r.group} · ${r.wrong.join(" · ")}\n` + r.turns.map(x => `   > ${x.say}\n   < ${x.reply.replace(/\]\([^)]*\)/g, "]").replaceAll("\n", " / ").slice(0, 300)}`).join("\n"))
})
