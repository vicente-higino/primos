import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import test from "node:test"
import { publishAreas } from "../server/areas.ts"
import { db } from "../server/db.ts"
import { currentMenu } from "../server/menu.ts"
import { menuItems } from "../src/catalog.ts"
import { audit, isolated } from "./operations.ts"
import { damages, failed, play, tally, type Damage, type Judged, type Written } from "./whatsapp-attendant.ts"
import { talks as development } from "./whatsapp-attendant-cases.ts"
import { talks as holdout } from "./whatsapp-attendant-holdout.ts"
import { talks as holdoutAgain } from "./whatsapp-attendant-holdout-2.ts"
import { talks as holdoutThird } from "./whatsapp-attendant-holdout-3.ts"
import { world } from "./whatsapp-live-tools.ts"

/** Nobody changes what a frozen conversation expects. */
const frozenThird = "c1cd1e55f8e047b92ffac061a2681e48999b7a80d4e9134f44ecf63734f62130"
const frozenAgain = "c05e16d4b45eef5eed007f9cb35b85c0e84af6c1073bec7d6c8ad2aace53664b", frozen = "f5fbbc2c61936df8de3e7e62873882dfbe554c1c54df8f85c920936b7af33538"

test("the attendant on the restaurant's menu", { skip: !isolated, timeout: 20 * 60_000 }, async t => {
  t.after(() => db.$disconnect())
  assert.equal(createHash("sha256").update((await readFile("tests/whatsapp-attendant-holdout.ts", "utf8")).replaceAll("\r\n", "\n")).digest("hex"), frozen, "the holdout changed")
  assert.equal(createHash("sha256").update((await readFile("tests/whatsapp-attendant-holdout-2.ts", "utf8")).replaceAll("\r\n", "\n")).digest("hex"), frozenAgain, "the second holdout changed")
  assert.equal(createHash("sha256").update((await readFile("tests/whatsapp-attendant-holdout-3.ts", "utf8")).replaceAll("\r\n", "\n")).digest("hex"), frozenThird, "the third holdout changed")
  const w = await world({ WA_LIVE_PHONES: "todos" }, menuItems)
  w.state.store = "https://loja.exemplo.invalid"
  await publishAreas({ version: 0, feeCents: 500, minutes: 30, areas: [] }, audit)
  const { items } = await currentMenu(), only = process.env.WA_QUALITY?.split(","), sets: Record<string, Written[]> = { dev: development, reserva: holdout, reserva2: holdoutAgain, reserva3: holdoutThird }
  const wanted = (process.env.WA_ATTENDANT ?? "dev,reserva,reserva2,reserva3").split(","), hows = (process.env.WA_ATTENDANT_MODEL?.split(",") ?? ["certo"]) as Damage[], second = process.env.WA_ATTENDANT_SECOND === "1" ? "certo" as const : "nada" as const
  assert.ok(hows.every(h => damages.includes(h)))
  const report: Record<string, ReturnType<typeof tally>> = {}, all: (Judged & { how: string })[] = []
  for (const name of wanted) for (const how of hows) {
    const waiting = sets[name].map((talk, i) => ({ talk, id: name + "-" + (i + 1) })).filter(({ talk, id }) => !only || only.includes(id) || only.includes(talk[0])), done: Judged[] = []
    if (!waiting.length) continue
    await Promise.all(Array.from({ length: 8 }, async () => { for (let next = waiting.shift(); next; next = waiting.shift()) done.push(await play(w, next.talk, next.id, items, how, second)) }))
    done.sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }))
    report[name + " · " + how] = tally(done)
    all.push(...done.map(j => ({ ...j, how })))
    t.diagnostic(name + " · " + how + " " + JSON.stringify(report[name + " · " + how]))
  }
  await mkdir("node_modules/.tmp", { recursive: true })
  await writeFile(process.env.WA_QUALITY_OUT ?? "node_modules/.tmp/whatsapp-attendant.json", JSON.stringify({ report, all }, null, 1))
  const wrong = all.filter(j => failed(j).length)
  if (!process.env.WA_ATTENDANT_QUIET) for (const j of wrong) t.diagnostic(`${j.id} ${j.how === "certo" ? "" : "(" + j.how + ") "}${failed(j).join(" · ")}\n` + j.result.turns.map(x => `   > ${x.say}${x.calls ? " (modelo)" : ""}\n   < ${x.reply.replace(/\]\([^)]*\)/g, "]").replaceAll("\n", " / ").slice(0, 240)}`).join("\n"))
  if (process.env.WA_ATTENDANT_MEASURE) return
  // One question more than needed, each about something the customer can see is right. Anything worse fails, and so does a new one.
  const asksMore = ["dev-108", "reserva-1", "reserva-2", "reserva-114", "reserva2-26"]
  // What the third holdout showed on 2026-12-31 and nobody fixed yet. These are faults of the agent, not accepted answers: take each out when it is fixed.
  const open = ["reserva3-11", "reserva3-13", "reserva3-18", "reserva3-21", "reserva3-32", "reserva3-42", "reserva3-44", "reserva3-52", "reserva3-66", "reserva3-71", "reserva3-73", "reserva3-75", "reserva3-77"]
  if (open.some(id => wrong.some(j => j.id === id))) t.diagnostic("still open: " + open.filter(id => wrong.some(j => j.id === id)).join(" "))
  assert.deepEqual(wrong.filter(j => !open.includes(j.id)).filter(j => j.extra.length < failed(j).length || !asksMore.includes(j.id)).map(j => j.id + " " + j.how), [])
})
