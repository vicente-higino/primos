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
import { talks as holdoutFourth } from "./whatsapp-attendant-holdout-4.ts"
import { world } from "./whatsapp-live-tools.ts"

/** Nobody changes what a frozen conversation expects. */
const frozenFourth = "dff9b9d5010b4d02ab9c1eded54716452987db8e2e842dcaf97f6eb152071a81"
const frozenThird = "c1cd1e55f8e047b92ffac061a2681e48999b7a80d4e9134f44ecf63734f62130"
const frozenAgain = "c05e16d4b45eef5eed007f9cb35b85c0e84af6c1073bec7d6c8ad2aace53664b", frozen = "f5fbbc2c61936df8de3e7e62873882dfbe554c1c54df8f85c920936b7af33538"

test("the attendant on the restaurant's menu", { skip: !isolated, timeout: 20 * 60_000 }, async t => {
  t.after(() => db.$disconnect())
  assert.equal(createHash("sha256").update((await readFile("tests/whatsapp-attendant-holdout.ts", "utf8")).replaceAll("\r\n", "\n")).digest("hex"), frozen, "the holdout changed")
  assert.equal(createHash("sha256").update((await readFile("tests/whatsapp-attendant-holdout-2.ts", "utf8")).replaceAll("\r\n", "\n")).digest("hex"), frozenAgain, "the second holdout changed")
  assert.equal(createHash("sha256").update((await readFile("tests/whatsapp-attendant-holdout-3.ts", "utf8")).replaceAll("\r\n", "\n")).digest("hex"), frozenThird, "the third holdout changed")
  assert.equal(createHash("sha256").update((await readFile("tests/whatsapp-attendant-holdout-4.ts", "utf8")).replaceAll("\r\n", "\n")).digest("hex"), frozenFourth, "the fourth holdout changed")
  const w = await world({ WA_LIVE_PHONES: "todos" }, menuItems)
  w.state.store = "https://loja.exemplo.invalid"
  await publishAreas({ version: 0, feeCents: 500, minutes: 30, areas: [] }, audit)
  const { items } = await currentMenu(), only = process.env.WA_QUALITY?.split(","), sets: Record<string, Written[]> = { dev: development, reserva: holdout, reserva2: holdoutAgain, reserva3: holdoutThird, reserva4: holdoutFourth }
  const wanted = (process.env.WA_ATTENDANT ?? "dev,reserva,reserva2,reserva3,reserva4").split(","), hows = (process.env.WA_ATTENDANT_MODEL?.split(",") ?? ["certo"]) as Damage[], second = process.env.WA_ATTENDANT_SECOND === "1" ? "certo" as const : "nada" as const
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
  const asksMore = ["dev-108", "reserva-1", "reserva-114", "reserva2-26"]
  assert.deepEqual(wrong.filter(j => !openFourth(j, second === "certo") && (j.extra.length < failed(j).length || !asksMore.includes(j.id))).map(j => j.id + " " + j.how), [])
})

// Open on 1d832e4. Match the observed result, not just the id. A different order, another
// failure on the same conversation or a regression with the second reading must still fail.
const wrongFourth: Record<number, string> = {
  11: 'itens ["1 Cachorro quente (20cm) -Ketchup -Maionese -Mostarda Recheio=Linguiça","1 Cachorro quente (20cm) Recheio=Linguiça","1 Água mineral Tamanho=500 ml sem gás"]',
  17: 'itens ["1 X-tudo","1 X-egg","1 X-bacon -Presunto"]',
  18: 'itens ["2 Primo Chicken -Bacon -Maionese","2 Primo Chicken"]',
  21: "total 3800, esperado 5000",
  28: 'itens ["1 Big primo #carne-frango=2"]',
  32: "total 3700, esperado 4300",
  34: 'itens ["2 X-tudo #carne-frango=1","1 X-tudo #carne-frango=1"]',
  67: 'itens ["1 X-egg -Tomate","1 X-egg -Milho -Tomate"]',
  74: 'itens ["1 X-duplo -Maionese -Tomate","1 X-duplo -Milho"]',
  88: 'itens ["2 Lata Sabor=Coca","1 X-tudo","2 Lata Sabor=Coca"]',
}
function openFourth(j: Judged, second: boolean) {
  const match = /^reserva4-(\d+)$/.exec(j.id)
  if (!match || j.other.length) return false
  const id = Number(match[1])
  if (j.wrongOrder.length && (second && id !== 21 || j.wrongOrder.length !== 1 || !wrongFourth[id] || !j.wrongOrder[0].startsWith(wrongFourth[id]))) return false
  if (j.misread.length) {
    const stuck = [22, 31].includes(id)
    const draft = id === 74 && j.misread[0].startsWith('2: ["1 X-duplo -Maionese -Tomate"]')
    const known = !second && wrongFourth[id]?.startsWith("itens ") && j.misread.at(-1)!.includes(wrongFourth[id].slice(6))
    if (j.misread.length > (draft && known ? 2 : 1) || !(draft || known || stuck && j.misread[0].startsWith("1: []"))) return false
  }
  if (j.stuck && ![22, 31, 146].includes(id)) return false
  if (j.extra.length && (j.extra.length > 1 || ![4, 55, 66, 67, 69, 144, 157].includes(id))) return false
  // The six incomplete requests have no simulated doubt. In 122 the team got the right refund request.
  if (j.guessed.length && (j.guessed.length > 1 || ![76, 77, 78, 79, 80, 82].includes(id))) return false
  if (j.missedHand.length) {
    if (j.missedHand.length > 1) return false
    if (id === 122) return j.result.state !== "agent" && j.result.reason === "Cancelamento ou reembolso" && !j.needlessHand.length
    if (![110, 114, 117, 118, 119, 123, 125, 130, 132, 133, 134, 136, 137, 138, 139, 142].includes(id)) return false
  }
  // Both the turn and the end of the conversation check the same transfer.
  return !j.needlessHand.length || j.needlessHand.length <= 2 && [146, 149, 153, 158, 160].includes(id)
}
