// A sample of the real model on a copy of the restaurant's menu, in data/wa-holdout/menu.json, which stays out of Git.
// Everything else is a stand-in in a disposable database. Without WA_QUALITY_KEY it replays what was recorded, for free.
// With it, only conversations not recorded yet are asked, up to WA_HOLDOUT_LIMIT millionths of a dollar in all.
import assert from "node:assert/strict"
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import test from "node:test"
import type { MenuItem } from "../src/catalog.ts"
import { publishAreas } from "../server/areas.ts"
import { db } from "../server/db.ts"
import { currentMenu, resolveIngredients } from "../server/menu.ts"
import { callApart } from "../server/messaging/live/apart.ts"
import { cost, worstCost, type Decision } from "../server/messaging/live/model.ts"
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
import { customer, expected, formOf, harms, pays } from "./whatsapp-notation.ts"
import { converse, queries, summary, type Conversation, type Result } from "./whatsapp-quality-tools.ts"

/** WA_HOLDOUT_SET is 2 or 3 for the later samples, in data/wa-holdout-2 and -3, and "treino" for the practice ones, which ask no model. */
const again = process.env.WA_HOLDOUT_SET === "2", { cases, none } = again ? second : process.env.WA_HOLDOUT_SET === "3" ? third : process.env.WA_HOLDOUT_SET === "4" ? fourth : process.env.WA_HOLDOUT_SET === "5" ? fifth : process.env.WA_HOLDOUT_SET === "6" ? sixth : process.env.WA_HOLDOUT_SET === "7" ? seventh : process.env.WA_HOLDOUT_SET === "8" ? eighth : process.env.WA_HOLDOUT_SET === "9" ? ninth : process.env.WA_HOLDOUT_SET === "10" ? tenth : process.env.WA_HOLDOUT_SET === "11" ? eleventh : process.env.WA_HOLDOUT_SET === "12" ? twelfth : process.env.WA_HOLDOUT_SET === "13" ? thirteenth : process.env.WA_HOLDOUT_SET === "14" ? fourteenth : process.env.WA_HOLDOUT_SET === "15" ? fifteenth : process.env.WA_HOLDOUT_SET === "16" ? sixteenth : process.env.WA_HOLDOUT_SET === "17" ? seventeenth : process.env.WA_HOLDOUT_SET === "treino" ? { cases: [...practice.cases, ...practice.later, ...practice.third, ...practice.fourth, ...practice.fifth], none: practice.none } : first
const dir = process.env.WA_HOLDOUT_SET === "treino" ? "data/wa-treino/" : /^\d+$/.test(process.env.WA_HOLDOUT_SET ?? "") ? `data/wa-holdout-${process.env.WA_HOLDOUT_SET}/` : "data/wa-holdout/"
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
