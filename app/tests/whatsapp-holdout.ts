// A sample of the real model on a copy of the restaurant's menu, in data/wa-holdout/menu.json, which stays out of Git.
// Everything else is a stand-in in a disposable database. Without WA_QUALITY_KEY it replays what was recorded, for free.
// With it, only conversations not recorded yet are asked, up to WA_HOLDOUT_LIMIT millionths of a dollar in all.
import assert from "node:assert/strict"
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import test from "node:test"
import type { MenuItem, Option } from "../src/catalog.ts"
import { publishAreas } from "../server/areas.ts"
import { db } from "../server/db.ts"
import { currentMenu, resolveIngredients } from "../server/menu.ts"
import { cost, worstCost } from "../server/messaging/live/model.ts"
import { audit, isolated } from "./operations.ts"
import * as first from "./whatsapp-holdout-cases.ts"
import * as second from "./whatsapp-holdout-cases-2.ts"
import { world } from "./whatsapp-live-tools.ts"
import { converse, queries, summary, type Conversation, type Result } from "./whatsapp-quality-tools.ts"

/** WA_HOLDOUT_SET=2 is the second sample, in data/wa-holdout-2. */
const again = process.env.WA_HOLDOUT_SET === "2", { cases, none } = again ? second : first
const dir = again ? "data/wa-holdout-2/" : "data/wa-holdout/", codes: Record<string, string> = { T: "X-tudo", B: "X-bacon", E: "X-egg", D: "X-duplo", G: "Big primo", Q: "X-burguer", C: "Duplo cheddar", H: "Hambúrguer", M: "Pizza Média 30cm", F: "Pizza Família 40cm", GG: "Pizza Gigante 45cm",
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
function customer(i: number, order: string, delivery: boolean) {
  let nudges = 0
  const has = (word: string) => order.toLowerCase().includes(word.toLowerCase())
  return (reply: string, count: number): string | undefined => {
    if (!reply || count > 9) return
    if (/entrega ou retirada\?/.test(reply)) return delivery ? "entrega" : types[i % 4]
    if (/endereço da entrega/.test(reply)) return `Rua Teste ${20 + i}, Centro`
    if (/Como vai pagar/.test(reply)) return pays[i % 4][0]
    if (/Precisa de troco/.test(reply)) return "sem troco"
    if (/falta escolher refrigerante/i.test(reply)) return order.includes("+g") ? "com o guaraná" : "sem refri"
    if (/falta escolher carne/i.test(reply)) return /@Fr$|@Fr /.test(order) ? "de frango" : /@Pi/.test(order) ? "de picanha" : "a normal"
    if (/Qual deles: .*Pizza/.test(reply)) return /GG:/.test(order) ? "a gigante" : /F:/.test(order) ? "família" : "média"
    const flavours = /você prefere\?\n1\. (.+)\n2\. (.+)/.exec(reply)
    if (flavours) return has(flavours[1].replace(" e ", "/")) ? "Primeira opção" : has(flavours[2].replace(" e ", "/")) ? "Segunda opção" : undefined
    const units = /Quantas unidades de (.+?) você quer ao todo/.exec(reply)
    if (units) { const code = Object.entries(codes).find(([, name]) => name === units[1])?.[0]; return String([...order.matchAll(/(\d+)(GG|dog|[a-z]{2}|[A-Z])/g)].filter(m => m[2] === code).reduce((sum, m) => sum + Number(m[1]), 0)) }
    const with_ = /com ou sem (.+?)\?/.exec(reply)
    if (with_) return (has("-" + with_[1]) ? "sem " : "com ") + with_[1]
    if (/só com .* ou completo\?/.test(reply)) return "completo"
    if (/^É .+ que você quer\?/m.test(reply)) return "isso"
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

test("new conversations on the restaurant's menu", { timeout: 15 * 60_000 }, async t => {
  assert.ok(isolated)
  t.after(() => db.$disconnect())
  const key = process.env.WA_QUALITY_KEY, limit = Number(process.env.WA_HOLDOUT_LIMIT ?? 200_000), only = process.env.WA_QUALITY?.split(",")
  const copy = JSON.parse(readFileSync(dir + "menu.json", "utf8"), (name, value) => name === "ingredientId" ? undefined : value) as { version: number; items: MenuItem[] }
  const talks: { talk: Conversation; follow: ReturnType<typeof customer> }[] = [
    ...cases.map(([group, said, order], i) => {
      const delivery = !!order && i % 6 === 5, { items, total } = expected(order, copy.items)
      return { follow: customer(i, order, delivery), talk: { id: "nov-" + (i + 1), group, steps: [...said.split(" > ").filter(s => s.trim()).map(say => ({ say: say.trim() })), ...(order ? [{ say: "@confirm" }] : [])],
        end: { made: !!order, hand: false as const, items, ...(order ? { total: total + (delivery ? 500 : 0), type: delivery ? "Delivery" as const : "Pickup" as const, pay: pays[i % 4][1] } : {}) } } }
    }),
    ...none.map(([group, say, hand], i) => ({ follow: () => undefined, talk: { id: "sem-" + (i + 1), group, steps: [{ say }], end: { made: false, items: [], hand: hand ? /./ : false as const } } })),
  ]
  const file = dir + "paid.jsonl", rows = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line) as Result) : [], recorded = new Map(rows.map(r => [r.id, r]))
  const w = await world({ WA_LIVE_PHONES: "todos" })
  w.state.store = "https://loja.exemplo.invalid"
  await db.$transaction(async tx => { await tx.menuRevision.create({ data: { version: (await currentMenu(tx)).version + 1, items: await resolveIngredients(tx, copy.items) } }) })
  await publishAreas({ version: 0, feeCents: 500, minutes: 30, areas: [] }, audit)
  let spent = rows.reduce((sum, r) => sum + r.microUsd, 0), stop = ""
  const ask = async (body: string) => {
    const most = worstCost(body)
    if (stop || spent + most > limit) { stop ||= "limite"; throw new Error(stop) }
    spent += most
    const answer = await fetch("https://api.openai.com/v1/responses", { method: "POST", redirect: "error", headers: { authorization: "Bearer " + key, "content-type": "application/json" }, body, signal: AbortSignal.timeout(20_000) })
    const usage = (await answer.clone().json().catch(() => null))?.usage
    if (usage) spent += cost(usage.input_tokens, usage.output_tokens) - most
    if ([401, 403].includes(answer.status)) stop = "chave recusada"
    return answer
  }
  const results: Result[] = [], waiting = talks.filter(({ talk }) => (!only || only.includes(talk.id) || only.includes(talk.group)) && (process.env.WA_HOLDOUT_DRY || !!key !== recorded.has(talk.id)))
  queries.count = 0
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let next = waiting.shift(); next && !stop; next = waiting.shift()) {
      const { talk, follow } = next, old = recorded.get(talk.id)
      // A replay answers each message with the form the model gave to the same words then.
      const forms = new Map(old?.turns.flatMap(turn => turn.form.length ? [[turn.say, turn.form.at(-1)!] as const] : []))
      const result = await converse(w, talk, key ? ask : undefined, follow, say => forms.get(say))
      if (stop) return
      if (key) appendFileSync(file, JSON.stringify(result) + "\n")
      results.push(result)
    }
  }))
  if (!key) writeFileSync(dir + "replay.json", JSON.stringify(results))
  t.diagnostic(JSON.stringify({ ...summary(results, queries.count), gastoTotalUsd: spent / 1e6, ...(stop ? { stop } : {}) }))
  for (const r of results.filter(r => r.wrong.length)) t.diagnostic(`${r.id} ${r.group} · ${r.wrong.join(" · ")}\n` + r.turns.map(x => `   > ${x.say}\n   < ${x.reply.replace(/\]\([^)]*\)/g, "]").replaceAll("\n", " / ").slice(0, 300)}`).join("\n"))
})
