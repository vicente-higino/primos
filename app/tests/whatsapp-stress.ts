// Opt-in simulation with menu revision 108. All settings, WhatsApp and payments are local fakes.
// --stress --pay records each finished conversation separately. --stress replays the recorded forms offline.
import assert from "node:assert/strict"
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { publishAreas } from "../server/areas.ts"
import { db } from "../server/db.ts"
import { resolveIngredients } from "../server/menu.ts"
import { cost, worstCost } from "../server/messaging/live/model.ts"
import type { MenuItem } from "../src/catalog.ts"
import { audit, isolated } from "./operations.ts"
import { world } from "./whatsapp-live-tools.ts"
import { converse, queries, summary, type Conversation, type Result } from "./whatsapp-quality-tools.ts"
import { stress } from "./whatsapp-stress-cases.ts"
import { challenges } from "./whatsapp-challenges.ts"

const dir = "data/wa-stress-500"
const json = (x: unknown) => JSON.stringify(x, (_, v) => v instanceof RegExp ? v.toString() : v)
const readRows = <T>(file: string): T[] => existsSync(file)
  ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(s => JSON.parse(s) as T) : []

function checkScripts() {
  const normalize = (steps: string[]) => steps.join("|").toLowerCase().normalize("NFD").replace(/[^a-z0-9|]/g, "")
  const prior = JSON.parse(readFileSync("tests/whatsapp-baseline.json", "utf8")) as { script: string[] }[]
  const previous = new Set([...prior.map(c => normalize(c.script)), ...challenges.map(c => normalize(c.steps.map(s => s.say)))])
  const inputs = stress.map(c => normalize(c.steps.map(s => s.say)))
  assert.equal(new Set(inputs).size, 500)
  assert.equal(inputs.filter(text => previous.has(text)).length, 0)
}

// These groups store an option count per unit. Use the menu for option IDs, never the model's answers.
function expectDefaults(items: MenuItem[]) {
  for (const talk of stress) if (talk.end.made) talk.end.items = talk.end.items?.map(line => {
    const product = items.find(p => line.slice(2) === p.name || line.slice(2).startsWith(p.name + " "))
    const group = product?.groups.find(g => g.label === "Carne" || g.label === "Refrigerante")
    if (!group) return line
    const normal = group.options.find(o => o.label === group.defaultLabel)!
    return line + " #" + normal.id + "=" + group.min
  })
}

function customer(talk: Conversation, items: MenuItem[]) {
  return (reply: string, followups: number) => {
    if (followups >= 2) return
    if (/falta escolher refrigerante/i.test(reply)) return "sem refrigerante"
    const product = /No item (.+?), falta escolher carne\./i.exec(reply)?.[1]
    if (!product) return
    const count = items.find(p => p.name === product)?.groups.find(g => g.label === "Carne")?.min
    const variant = (Math.floor((Number(talk.id.slice(3)) - 1) / 20) + followups) % 5
    return count === 2 ? ["dois hambúrgueres normais", "2 de hambúrguer", "os dois de hambúrguer", "duas carnes normais", "hambúrguer, os dois"][variant]
      : ["hambúrguer normal", "hambúrguer", "o tradicional mesmo", "carne de hambúrguer", "pode ser o normal"][variant]
  }
}

function meter(key: string) {
  const ledger = join(dir, "cost.jsonl")
  let reserved = readRows<{ delta: number }>(ledger).reduce((n, e) => n + e.delta, 0)
  const stats = { calls: 0, errors: 0, stop: "" }
  const reserve = (delta: number, info: string) => {
    reserved += delta
    appendFileSync(ledger, json({ delta, info }) + "\n")
  }
  const ask = async (body: string) => {
    const bound = worstCost(body)
    if (reserved + bound > 500_000) stats.stop = "budget"
    if (stats.stop) throw Error(stats.stop)
    const req = JSON.parse(body)
    assert.equal(req.store, false)
    assert.equal(req.model, "gpt-6-luna")
    stats.calls++
    reserve(bound, "reserved")
    try {
      const res = await fetch("https://api.openai.com/v1/responses", {
        method: "POST", redirect: "error", headers: { authorization: "Bearer " + key, "content-type": "application/json" },
        body, signal: AbortSignal.timeout(20_000),
      })
      const data = await res.clone().json().catch(() => null)
      if (data?.usage) reserve(cost(data.usage.input_tokens, data.usage.output_tokens, data.usage.input_tokens_details) - bound, String(res.status))
      if (!res.ok) {
        stats.errors++
        console.warn("provider", res.status, data?.error?.code)
        if ([401, 403].includes(res.status) || stats.errors >= 5) stats.stop = "provider"
      }
      return res
    } catch (err) {
      stats.errors++
      if (stats.errors >= 5) stats.stop = "network"
      throw err
    }
  }
  return { ask, stats }
}

test("independent Brazilian Portuguese conversations", async t => {
  assert.ok(isolated)
  t.after(() => db.$disconnect())
  checkScripts()
  const key = process.env.WA_QUALITY_KEY
  const menu = JSON.parse(readFileSync(join(dir, "menu.json"), "utf8"), (name, value) =>
    name === "ingredientId" ? undefined : value) as { version: number; items: MenuItem[] }
  assert.equal(menu.version, 108)
  expectDefaults(menu.items)
  const paid = join(dir, "paid.jsonl"), snapshot = join(dir, "cases.json")
  const prior = readRows<Result>(paid)
  if (prior.length) assert.ok(readFileSync(snapshot, "utf8") === json(stress), "Changed test plan")
  else if (key) writeFileSync(snapshot, json(stress))
  else throw Error("First provide the recorded evaluation in data/wa-stress-500")
  const w = await world({ WA_LIVE_PHONES: "todos" })
  w.state.store = "https://loja.exemplo.invalid"
  await db.$transaction(async tx => {
    const items = await resolveIngredients(tx, menu.items)
    await tx.menuRevision.create({ data: { version: menu.version, items } })
  })
  await publishAreas({ version: 0, feeCents: 500, minutes: 30, areas: [] }, audit)
  const live = key ? meter(key) : undefined
  const results: Result[] = live ? [...prior] : []
  const recorded = new Map(prior.map(r => [r.id, r]))
  const waiting = stress.filter(talk => live ? !recorded.has(talk.id) : recorded.has(talk.id))
  const worker = async () => {
    while (waiting.length && !live?.stats.stop) {
      const talk = waiting.shift()!
      let result: Result
      if (live) {
        result = await converse(w, talk, live.ask, customer(talk, menu.items))
        if (!live.stats.stop) appendFileSync(paid, json(result) + "\n")
      } else {
        // Replay exactly the messages the test customer sent, including answers to option questions.
        const steps = recorded.get(talk.id)!.turns.map((turn, i) => ({
          ...(i === 0 ? talk.steps[0] : {}), say: turn.say, model: turn.form[0],
        }))
        result = await converse(w, { ...talk, steps }, undefined, () => undefined)
      }
      results.push(result)
      if (results.length % 25 === 0) t.diagnostic(String(results.length) + " processed")
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  if (!live) writeFileSync(join(dir, "replay.json"), json(results))
  // The frozen plan specified ingredients in unconfirmed drafts but omitted implicit menu defaults.
  // Report that narrow scoring correction separately. Never excuse a discrepancy in a placed order.
  const defaultDrafts = results.filter(result => {
    if (result.group !== "Confirmação" || result.orders.length || result.wrong.length !== 1 || !result.wrong[0].startsWith("itens ")) return false
    const expected = stress.find(c => c.id === result.id)!.end
    if (expected.made || !expected.items) return false
    const lines = expected.items.map(line => {
      const group = menu.items.find(p => p.name === line.slice(2))?.groups.find(g => g.label === "Carne")
      return group ? line + " #" + group.options.find(o => o.label === group.defaultLabel)!.id + "=" + group.min : line
    })
    return json([...result.draft].sort()) === json(lines.sort())
  }).length
  const raw = summary(results, queries.count)
  t.diagnostic(json({ ...raw, defaultDrafts, reviewed: raw.correct + defaultDrafts, ...live?.stats }))
  assert.ok(!live?.stats.stop, live?.stats.stop)
  assert.equal(results.length, live ? stress.length : prior.length)
})
