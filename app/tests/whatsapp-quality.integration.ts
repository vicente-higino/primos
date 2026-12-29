import assert from "node:assert/strict"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import test from "node:test"
import { publishAreas } from "../server/areas.ts"
import { db } from "../server/db.ts"
import { cost, worstCost, type Decision } from "../server/messaging/live/model.ts"
import { audit, isolated } from "./operations.ts"
import { world } from "./whatsapp-live-tools.ts"
import { challenges } from "./whatsapp-challenges.ts"
import { converse, learnedTalks, queries, summary, type Conversation, type Result } from "./whatsapp-quality-tools.ts"

type Saved = { id: number; group: string; want: string; script: string[]; model: Record<string, Partial<Decision>>
  end: { state: string; reason?: string; withdrawn?: boolean; orders: { lines: [number, string, Record<string, string>, string?][]; type: string; total: number; address?: string; collection?: string; tendered?: number | null }[]; pay?: string; cart: { lines: [number, string, Record<string, string>][] } | null } }

test("conversations replayed", { skip: !isolated }, async t => {
  t.after(() => db.$disconnect())
  const w = await world({ WA_LIVE_PHONES: "todos" })
  w.state.store = "https://loja.exemplo.invalid"
  await publishAreas({ version: 0, feeCents: 500, minutes: 30, areas: [] }, audit)
  const saved = JSON.parse(await readFile("tests/whatsapp-baseline.json", "utf8")) as Saved[]
  const line = ([quantity, name, changes]: [number, string, Record<string, string>, string?]) => [quantity + " " + name, ...Object.entries(changes).map(([k, v]) => k.startsWith("-") ? k : k + "=" + v)].join(" ")
  const talks = saved.map((c): Conversation => ({ id: "base-" + c.id, group: c.group, ...(c.group === "Consentimento" ? { ask: true as const } : {}), steps: c.script.map((say, i) => ({ say, model: c.model[i] })),
    end: { made: !!c.end.orders.length, hand: c.end.state === "agent" ? false : new RegExp((c.end.reason ?? "").replace("#", "#\\d+")), ...(c.end.orders[0] ? { items: c.end.orders[0].lines.map(line), type: c.end.orders[0].type as "Pickup", total: c.end.orders[0].total, ...(c.end.orders[0].lines.some(l => l[3]) ? { notes: new RegExp(c.end.orders[0].lines.map(l => l[3] ?? "").filter(Boolean).join("|")) } : {}) } : c.end.cart ? { items: c.end.cart.lines.map(line) } : {}) } }))
  // Since f73e1f1 a fixed ingredient is asked about before anybody is called, so this one goes on without the team.
  const changed = talks.find(talk => talk.id === "base-74")!
  changed.steps.splice(1, 0, { say: "[Manter ingrediente]" })
  changed.end = { made: true, hand: false, items: ["1 Pizza Média 30cm 1ª metade=Calabresa 2ª metade=Calabresa"], total: 3850 }
  // Only scripts/whatsapp-quality.mjs --pay sets the key, with the owner's approval. Without it nothing leaves this process.
  const key = process.env.WA_QUALITY_KEY, limit = 500_000
  const measure = key && process.env.WA_QUALITY_MEASURE === "1"
  const usage = { calls: 0, second: 0, tools: 0, input: 0, cached: 0, writes: 0, output: 0, microUsd: 0, errors: 0 }
  let spent = 0
  const ask = key ? async (body: string) => {
    const reserved = worstCost(body)
    if (spent + reserved > limit) throw new Error("Passou do limite desta avaliação")
    spent += reserved
    usage.calls++
    if (JSON.parse(body).text.format.name === "conferencia") usage.second++
    const response = await fetch("https://api.openai.com/v1/responses", { method: "POST", redirect: "error", headers: { authorization: "Bearer " + key, "content-type": "application/json" }, body, signal: AbortSignal.timeout(20_000) })
      .catch(error => { usage.errors++; throw error })
    const data = await response.clone().json().catch(() => null), tokens = data?.usage
    if (tokens) {
      const amount = cost(tokens.input_tokens, tokens.output_tokens, tokens.input_tokens_details)
      spent += amount - reserved
      usage.microUsd += amount
      usage.input += tokens.input_tokens
      usage.output += tokens.output_tokens
      usage.cached += tokens.input_tokens_details?.cached_tokens ?? 0
      usage.writes += tokens.input_tokens_details?.cache_write_tokens ?? 0
    }
    if (data?.output?.some((o: { type: string }) => o.type === "function_call")) usage.tools++
    if (!tokens || data?.status !== "completed") usage.errors++
    return response
  } : undefined
  const wanted = process.env.WA_QUALITY?.split(","), failures: Result[] = [], report: Record<string, ReturnType<typeof summary>> = {}, all: Result[] = []
  // What managers called a mistake of the agent, downloaded from WhatsApp → Desempenho.
  const learned = learnedTalks(JSON.parse(await readFile("tests/whatsapp-learned.json", "utf8")))
  for (const [name, set] of [["base", talks], ["novas", challenges], ["aprendidas", learned]] as const) {
    const results: Result[] = [], waiting = set.filter(talk => !wanted || wanted.some(id => talk.id === id || talk.group === id || name === id))
    if (!waiting.length) continue
    queries.count = 0
    await Promise.all(Array.from({ length: 4 }, async () => { for (let talk = waiting.shift(); talk; talk = waiting.shift()) results.push(await converse(w, talk, ask, undefined, undefined, measure ? ask : undefined)) }))
    report[name] = summary(results, queries.count)
    t.diagnostic(name + " " + JSON.stringify(report[name]))
    // Without the real model, one the server does not read by itself proves nothing.
    const unread = name === "aprendidas" && !key ? results.filter(r => r.turns.some(x => x.missing)) : []
    if (unread.length) t.diagnostic("Só o modelo real responde: " + unread.map(r => r.id).join(", "))
    failures.push(...results.filter(r => r.wrong.length && !unread.includes(r)))
    all.push(...results)
  }
  await mkdir("node_modules/.tmp", { recursive: true })
  if (key) t.diagnostic("OpenAI " + JSON.stringify(usage))
  await writeFile(process.env.WA_QUALITY_OUT ?? "node_modules/.tmp/whatsapp-quality.json", JSON.stringify({ report, results: all, usage: key ? usage : undefined }, null, 1))
  for (const r of failures) t.diagnostic(`${r.id} ${r.wrong.join(" · ")}\n` + r.turns.map(x => `   > ${x.say}\n   < ${x.reply.replace(/\]\([^)]*\)/g, "]").replaceAll("\n", " / ").slice(0, 260)}${x.missing ? " (modelo sem resposta preparada)" : ""}`).join("\n"))
  if (failures.length) t.diagnostic("Para repetir uma: WA_QUALITY=" + failures[0].id)
  // The real model is measured. The stand-in has to be right every time.
  if (!key) assert.deepEqual(failures.map(r => r.id), [])
})
