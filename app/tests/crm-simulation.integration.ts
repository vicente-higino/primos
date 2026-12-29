import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { card, cashback, crm, points, promotion, reward, when } from "./crm-tools.ts"
import { audit, filled, isolated } from "./operations.ts"
import { lineOf } from "./financial-tools.ts"
import { db } from "../server/db.ts"
import { prepare } from "../src/recipes.ts"
import { dispatch, manageCourier } from "../server/delivery.ts"
import { changeInventory, inventory } from "../server/inventory.ts"
import { dailyCrm } from "../server/crm/worker.ts"
import type { CustomerStats, MergePreview } from "../src/crm/model.ts"
import { everyItem } from "../src/crm/offers.ts"
import type { Insights, Results } from "../src/crm/reports.ts"
import { addMonths, monthEnd } from "../src/financial/model.ts"
import type { ClosingView, ResultReport } from "../src/financial/reports.ts"
import { addDays } from "../src/payments.ts"

/*
 * 184 fictional days, 1 October 2027 to 1 April 2028: a year end and a 29 February. Sales, payments, refunds and joins go
 * through the same routes the screens use. What each order should cost, earn and leave is worked out here again, from the
 * scenario alone and without the product's engine or ledger. The server refuses an order whose total differs from ours.
 */
const first = "2027-10-01", length = 184
type Lot = { left: number; from: string; until: string | null; own: string }
/** A balance as a person would keep it on paper: the earliest expiry goes first, and a debt is paid by the next gain. */
class Purse {
  lots: Lot[] = []; debt = 0; day = first
  live() { this.lots = this.lots.filter(l => l.left > 0 && (!l.until || l.until >= this.day)).sort((a, b) => (a.until ?? "9").localeCompare(b.until ?? "9")); return this.lots }
  get ready() { return this.live().filter(l => l.from <= this.day).reduce((s, l) => s + l.left, 0) }
  get total() { return this.live().reduce((s, l) => s + l.left, 0) - this.debt }
  gain(n: number, own: string, from = this.day, until: string | null = null) { const paid = Math.min(this.debt, n); this.debt -= paid; if (n > paid) this.lots.push({ left: n - paid, from, until, own }) }
  spend(n: number) { const used: Lot[] = []; for (const l of this.live().filter(l => l.from <= this.day)) { const part = Math.min(n, l.left); if (part) { l.left -= part; n -= part; used.push({ ...l, left: part }) } } assert.equal(n, 0); return used }
  /** What a sale undone had used comes back with its own expiry, or a week when that has passed. */
  back(lots: Lot[], own: string) { for (const l of lots) this.gain(l.left, own, this.day, l.until && l.until < this.day ? addDays(this.day, 7) : l.until) }
  /** Back out of a refunded sale: its own first, then the rest, then a debt. */
  undo(n: number, own: string) { for (const l of [...this.live().filter(l => l.own === own), ...this.live().filter(l => l.own !== own)]) { const part = Math.min(n, l.left); l.left -= part; n -= part } this.debt += n }
}
type Person = { id: number; phone: string; points: Purse; cash: Purse; stamps: number; grants: number; gold: boolean; lapsed: string | null; buys: { day: string; order: string }[]; welcome: number; birthday: boolean; spent: number; name: string }
type Kept = { id: string; person: Person | null; total: number; base: number; factor: number; rate: number; earned: number; back: number; stamps: number; net: number; method: string; benefits: number; parts: Record<string, number>; paidPoints: Lot[]; paidCash: Lot[] }

test("a hundred and eighty days of offers and loyalty agree with independent accounts", { skip: !isolated, timeout: 280_000 }, async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(first + "T15:00:00Z") })
  await db.$executeRaw`UPDATE "PaymentAccount" SET "openingOn" = ${first}::date WHERE id = 'drawer'`
  const x = await crm(), { run, offer, call, boss, plain, cash, shift, cook } = x
  let day = first, hour = 12
  const at = (local: number, minute = 0) => { hour = local; t.mock.timers.setTime(Date.parse(`${day}T00:00:00-03:00`) + (local * 60 + minute) * 60_000) }
  const money = async (action: string, body: object) => { const r = await call("POST", "financial", boss, { action, requestId: randomUUID(), ...body }); assert.equal(r.status, 200, r.error) }
  try {
    // ---- The restaurant's offers
    const [P0, P1] = [x.subtotal([[0, 1]]), x.subtotal([[1, 1]])], only = (i: number) => ({ ...everyItem, products: [plain[i].id] })
    const pointsId = await offer("points", "Pontos", points({ validDays: 60 }))
    await offer("cashback", "Cashback", cashback({ percent: 500, holdDays: 1, validDays: 45, use: { minCents: 0, percent: 5_000, withOffers: false, methods: [] } }))
    const freeItem = await offer("reward", "Lanche do cartão", reward({ kind: "percent", percent: 10_000, of: only(0) }, { maxCents: P0 }))
    const cardId = await offer("card", "Cartão", card(freeItem, { of: only(0), needed: 10 }))
    const five = await offer("reward", "Cinco reais", reward({ kind: "amount", cents: 500, of: everyItem }, { points: 100 }))
    await offer("tiers", "Níveis", { period: "days", days: 60, graceDays: 10, levels: [{ id: "ouro", name: "Ouro", tone: "warning", spentCents: 0, orders: 8, points: 150, cashback: 0, benefits: "" }] })
    await offer("referral", "Indique", { minCents: 0, referrer: { kind: "points", amount: 50 }, referred: { kind: "points", amount: 30 }, holdDays: 0 })
    const happyId = await offer("promotion", "Happy hour", promotion({ kind: "percent", percent: 1_000, of: everyItem }, { priority: 10, combine: "group", group: "dia", rules: when({ kind: "weekday", in: [1, 2, 3, 4] }, { kind: "hours", from: "18:00", to: "20:00" }) }))
    await offer("promotion", "Retirada", promotion({ kind: "amount", cents: 300, of: everyItem }, { priority: 5, rules: when({ kind: "type", in: ["Pickup"] }, { kind: "subtotal", min: 4_000 }) }))
    const three = await offer("promotion", "Leve 3 pague 2", promotion({ kind: "buyGet", buy: only(1), units: 2, get: only(1), gets: 1, percent: 10_000 }, { combine: "alone" }))
    await offer("promotion", "Entrega grátis", promotion({ kind: "delivery", mode: "free", value: 0 }, { rules: when({ kind: "subtotal", min: 6_000 }) }))
    const party = await offer("promotion", "Aniversário", promotion({ kind: "amount", cents: 700, of: everyItem }, { priority: 4, trigger: "choice", rules: when({ kind: "birthday", before: 3, after: 3 }), limits: { perYear: 1 } }))
    const codes = await offer("promotion", "Cupom", promotion({ kind: "amount", cents: 400, of: everyItem }, { priority: 3, trigger: "code" }))
    await run("createCoupons", { offerId: codes, code: "PUBLICO", count: 1, prefix: "", batch: "", maxUses: 40, perCustomer: 3 })
    const campaign = await run("saveCampaign", { fields: { name: "Verão", description: "", objective: "ticket", segmentId: null, startsOn: addDays(first, 60), endsOn: addDays(first, 120), budget: 5_000, maxUses: 30, perCustomer: null, owner: "gerente", notes: "" } })
    const summer = await offer("promotion", "Verão", promotion({ kind: "amount", cents: 350, of: everyItem }, { priority: 2, trigger: "choice" }), { campaignId: campaign })
    await run("setCampaign", { id: campaign, revision: 0, status: "active" })
    await x.set({ action: "methodState", id: "fiado", version: 0, state: "active" })
    const fee = { percent: 30_000 }
    await x.set({ action: "addFee", methodId: "credit", terminalId: null, effectiveFrom: first, rule: { percent: "3", fixed: "0", settlementDays: 30, businessDays: false, refundable: false } })
    await manageCourier({ action: "add", name: "Entregador Fictício" }, audit)
    const courier = await db.courier.findFirstOrThrow(), need = new Map<number, number>()
    const recipe = (i: number) => prepare(plain[i], filled(plain[i])).parts.filter(p => p.amount && p.ingredientId).map(p => [p.ingredientId!, Math.round(p.amount * 1000)] as const)
    for (const id of new Set([...recipe(0), ...recipe(1)].map(([id]) => id))) await changeInventory({ action: "opening", id, quantity: "900000", minimum: "0", cost: "0.01" }, audit)

    // ---- People
    const make = async (name: string, more = {}): Promise<Person> => { const id = await x.person(name, more), { phone } = await db.customer.findUniqueOrThrow({ where: { id } }); return { id, phone, name, points: new Purse(), cash: new Purse(), stamps: 0, grants: 0, gold: false, lapsed: null, buys: [], welcome: 0, birthday: false, spent: 0 } }
    const people = await Promise.all(Array.from({ length: 12 }, (_, i) => make("Cliente " + String.fromCharCode(65 + i), { addresses: [{ label: "Casa", address: `Rua Fictícia, ${i}`, reference: "" }, { label: "Trabalho", address: `Avenida Fictícia, ${i}`, reference: "" }], ...(i === 3 ? { birthday: { day: 29, month: 2, year: null } } : i === 4 ? { birthday: { day: 20, month: 11, year: 1990 } } : {}) })))
    const debtor = people[5], leap = people[3]
    await call("POST", "credit", boss, { customerId: debtor.id, action: "terms", limit: "50000", dueDays: 30 })

    // ---- Our own books
    const months = new Map<string, { gross: number; given: number; refunds: number; fees: number }>(), book = (d = day) => { const k = d.slice(0, 7) + "-01"; if (!months.has(k)) months.set(k, { gross: 0, given: 0, refunds: 0, fees: 0 }); return months.get(k)! }
    const closed = new Map<string, ClosingView["totals"]>(), done: Kept[] = [], count = { orders: 0, canceled: 0, refunds: 0, races: 0, free: 0, expired: 0, joined: 0, alone: 0, down: 0, up: 0 }, uses = { code: 0, summer: 0, summerCents: 0, party: 0, five: 0 }, codeBy = new Map<number, number>()
    let drawer = 10_000, happy = 1_000, rate = 1, fiado = 0, wasted = 0
    const forget = (p: Person) => { for (const purse of [p.points, p.cash]) { purse.day = day; count.expired += purse.lots.filter(l => l.until && l.until < day).reduce((s, l) => s + l.left, 0); purse.live() } }
    /** Up at once, down after ten days without the eight purchases. */
    const level = (p: Person) => {
      const enough = p.buys.filter(b => b.day > addDays(day, -60)).length >= 8
      if (enough) { if (!p.gold) count.up++; p.gold = true; p.lapsed = null }
      else if (p.gold && !p.lapsed) p.lapsed = day
      else if (p.gold && addDays(p.lapsed!, 10) <= day) { p.gold = false; p.lapsed = null; count.down++ }
    }
    const fillCard = (p: Person) => { while (p.stamps >= 10) { p.stamps -= 10; p.grants++ } while (p.stamps < 0 && p.grants) { p.stamps += 10; p.grants-- } }
    /** The promotions above, by hand. Null when no single answer is asked for. */
    function price(q0: number, q1: number, type: "Pickup" | "Delivery", ask: { free?: boolean; five?: boolean; party?: boolean; code?: boolean; summer?: number; cashback?: number }) {
      const S = q0 * P0 + q1 * P1, fee = type === "Delivery" ? 600 : 0, weekday = new Date(day + "T12:00:00Z").getUTCDay()
      let left = S
      const parts: Record<string, number> = {}, take = (name: string, cents: number) => { const got = Math.min(left, cents); if (got > 0) { parts[name] = got; left -= got } }
      if (ask.free && q0) take("free", P0)
      if (weekday >= 1 && weekday <= 4 && hour >= 18 && hour < 20) take("happy", Math.floor((left * happy + 5_000) / 10_000))
      if (type === "Pickup" && S >= 4_000) take("pickup", 300)
      if (ask.party) take("party", 700)
      if (ask.code) take("code", 400)
      if (ask.summer) take("summer", ask.summer)
      if (ask.five) take("five", 500)
      let feeOff = S >= 6_000 ? fee : 0
      const single = Math.floor(q1 / 3) * P1
      if (single > S - left + feeOff) { for (const k of Object.keys(parts)) delete parts[k]; parts.three = single; left = S - single; feeOff = 0 }
      let back = 0
      if (ask.cashback && left === S && !feeOff) { back = Math.min(ask.cashback, Math.floor((left * 5_000 + 5_000) / 10_000)); left -= back }
      return { S, fee, feeOff, parts, back, items: left, total: left + fee - feeOff, off: S - left + feeOff }
    }

    async function order(p: Person | null, q0: number, q1: number, { type = "Pickup" as "Pickup" | "Delivery", method = "pix", cancel = false } = {}) {
      count.orders++
      const ask = { free: !!p?.grants && q0 > 0, five: !!p && !p.grants && p.points.ready >= 100, party: false, code: count.orders % 9 === 4 && uses.code < 40 && (p ? (codeBy.get(p.id) ?? 0) < 3 : false), summer: day >= addDays(first, 60) && day <= addDays(first, 120) && count.orders % 4 === 1 && uses.summer < 30 ? Math.min(350, 5_000 - uses.summerCents) : 0, cashback: p?.cash.ready ?? 0 }
      const birth = p?.name === "Cliente D" ? [day >= "2028-02-26" && day <= "2028-03-03"] : p?.name === "Cliente E" ? [day >= "2027-11-17" && day <= "2027-11-23"] : [false]
      ask.party = birth[0] && !p!.birthday
      const e = price(q0, q1, type, ask), used = (name: string) => name in e.parts
      const grant = ask.free ? await db.rewardGrant.findFirstOrThrow({ where: { customerId: p!.id, canceledAt: null, uses: { none: { state: { not: "released" } } } } }) : null
      // Reads the cart the way the screen does, but the total is ours.
      const reply = await x.place({ customerId: p?.id, items: [[0, q0], [1, q1]].filter(([, q]) => q) as [number, number][], ask: { codes: ask.code ? ["PUBLICO"] : [], choices: [...(ask.party ? [party] : []), ...(ask.summer ? [summer] : [])], rewards: [...(grant ? [{ offerId: freeItem, grantId: grant.id }] : []), ...(ask.five ? [{ offerId: five }] : [])], cashback: ask.cashback, expectedCents: e.total },
        part: type === "Delivery" ? { orderType: "Delivery", source: "Phone", delivery: { phone: p?.phone ?? "21900000000", address: "Rua Fictícia, 1", reference: "", fee: "6.00", manualFee: true, areaId: "default", areaVersion: 0, minutes: 30, collection: method === "cash" ? "cash" : "prepaid", tendered: "" } } : {} })
      assert.equal(reply.status, 201, `${day} ${hour}h #${count.orders}: ours ${e.total} ${JSON.stringify(e.parts)} · ${reply.error}`)
      const o = reply.data
      if (cancel) {
        assert.equal((await x.correct(o.id, { action: "cancel", shiftId: undefined, confirmed: undefined })).status, 200)
        count.canceled++
        return
      }
      if (used("free")) { p!.grants--; count.free++ }
      let paidPoints: Lot[] = [], paidCash: Lot[] = []
      if (used("five")) { paidPoints = p!.points.spend(100); uses.five++ }
      if (used("code")) { uses.code++; codeBy.set(p!.id, (codeBy.get(p!.id) ?? 0) + 1) }
      if (used("summer")) { uses.summer++; uses.summerCents += e.parts.summer }
      if (used("party")) { p!.birthday = true; uses.party++ }
      if (used("three")) count.alone++
      if (e.back) paidCash = p!.cash.spend(e.back)
      // ---- Money
      const m = book(), rowOf = async () => db.order.findUniqueOrThrow({ where: { id: o.id } }), s = await shift()
      m.gross += e.total; m.given += e.off
      if (type === "Delivery" && method === "cash") {
        await cook(o.id)
        for (const [version, action] of ["assign", "depart", "deliver"].entries()) await dispatch({ action, orderId: o.id, version, courierId: courier.id, ...(action === "deliver" ? { tendered: (e.total / 100).toFixed(2) } : {}) }, audit)
        assert.equal((await cash({ action: "settle", shiftId: s.id, courierId: courier.id, orders: [{ orderId: o.id, revision: 0 }] })).status, 200)
      } else {
        const pay = async (how: string, cents: number, due: number) => { const r = await cash({ action: "pay", shiftId: s.id, orderId: o.id, method: how, expectedDueCents: due, ...(cents < due ? { amountCents: cents } : {}), ...(how === "cash" ? { tendered: "9000" } : {}) }); assert.equal(r.status, 200, r.error); if (how === "credit") m.fees += Math.floor((cents * fee.percent + 500_000) / 1_000_000) }
        const half = Math.floor(e.total / 2)
        if (method === "split" && half) { await pay("cash", half, e.total); await pay("credit", e.total - half, e.total - half) }
        else await pay(method === "split" ? "pix" : method, e.total, e.total)
        await cook(o.id)
        if (type === "Delivery") { for (const [version, action] of ["assign", "depart", "deliver"].entries()) await dispatch({ action, orderId: o.id, version, courierId: courier.id }, audit) }
        else assert.equal((await call("PATCH", `orders/${o.id}/status`, boss, { status: "completed", revision: (await rowOf()).revision })).status, 200)
      }
      if (method === "cash") drawer += e.total
      if (method === "split" && e.total > 1) drawer += Math.floor(e.total / 2)
      if (method === "fiado") fiado += e.total
      for (const [i, q] of [[0, q0], [1, q1]] as const) for (const [id, amount] of recipe(i)) need.set(id, (need.get(id) ?? 0) + amount * q)
      // ---- What it earns: the items' money really received, never the fee or cashback.
      if (!p) return
      const base = e.items, counts = method !== "fiado" && e.total > 0, factor = p.gold ? 150 : 100
      const earned = counts ? Math.floor(base * rate * factor / 10_000) : 0, back = counts ? Math.floor(base * 500 / 10_000) : 0
      const paidUnits = q0 ? Math.min(q0, Math.ceil((q0 * P0 - share0(e, q0)) / P0)) : 0
      const stamps = counts ? paidUnits : 0
      if (earned) p.points.gain(earned, o.id, day, addDays(day, 60))
      if (back) p.cash.gain(back, o.id, addDays(day, 1), addDays(day, 46))
      p.stamps += stamps; fillCard(p)
      p.buys.push({ day, order: o.id }); p.spent += e.total
      if (p.welcome) { p.points.gain(30, "ref" + p.id); people[0].points.gain(50, "ref" + p.id); p.welcome = 0 }
      level(p)
      done.push({ id: o.id, person: p, total: e.total, base, factor, rate, earned, back, stamps, net: e.total, method, benefits: e.off, parts: e.parts, paidPoints, paidCash })
    }
    /** What the discounts left on the first product, spread by value as printed on the receipt: whole-order ones in proportion, in order. */
    function share0(e: ReturnType<typeof price>, q0: number) {
      const v0 = q0 * P0, v1 = e.S - v0
      let l0 = v0, l1 = v1
      if (e.parts.three) return 0
      if (e.parts.free) l0 -= e.parts.free
      for (const name of ["happy", "pickup", "party", "code", "summer", "five"]) if (e.parts[name]) { const cut = l1 ? Math.round(e.parts[name] * l0 / (l0 + l1)) : e.parts[name]; l0 -= cut; l1 -= e.parts[name] - cut }
      return v0 - l0
    }
    async function refund(k: Kept, cents: number) {
      const r = await x.correct(k.id, { action: "refund", amount: (cents / 100).toFixed(2), shiftId: (await shift()).id })
      assert.equal(r.status, 200, r.error)
      count.refunds++
      k.net -= cents
      const p = k.person!, m = book()
      m.refunds += cents
      if (k.method === "cash") drawer -= cents
      if (!k.net) {
        // The whole sale is undone, so what it used is free again.
        p.points.back(k.paidPoints, k.id); p.cash.back(k.paidCash, k.id)
        if (k.parts.free) p.grants++
        if (k.parts.code) { uses.code--; codeBy.set(p.id, codeBy.get(p.id)! - 1) }
        if (k.parts.summer) { uses.summer--; uses.summerCents -= k.parts.summer }
        if (k.parts.party) { uses.party--; p.birthday = false }
      }
      const base = Math.floor(k.base * k.net / k.total), earned = Math.floor(base * k.rate * k.factor / 10_000), back = Math.floor(base * 500 / 10_000), stamps = Math.floor(k.stamps * k.net / k.total)
      p.points.undo(k.earned - earned, k.id); p.cash.undo(k.back - back, k.id); p.stamps -= k.stamps - stamps
      Object.assign(k, { earned, back, stamps }); fillCard(p)
      p.spent -= cents
      if (!k.net) { p.buys = p.buys.filter(b => b.order !== k.id) }
      level(p)
    }
    const compare = async (label: string) => {
      const held = await db.$queryRaw<{ id: number; currency: string; total: number }[]>`SELECT "customerId" AS id, currency::text, sum(amount)::int AS total FROM "WalletEntry" GROUP BY 1, 2`, find = (p: Person, c: string) => held.find(h => h.id === p.id && h.currency === c)?.total ?? 0
      const tiers = await db.$queryRaw<{ id: number; tier: string | null }[]>`SELECT DISTINCT ON (e."customerId") e."customerId" AS id, e.tier FROM "TierEntry" e ORDER BY e."customerId", e.id DESC`
      for (const p of people) { p.points.day = p.cash.day = day; assert.deepEqual({ points: find(p, "points"), cashback: find(p, "cashback"), stamps: find(p, "stamps"), gold: tiers.find(r => r.id === p.id)?.tier === "ouro" }, { points: p.points.total, cashback: p.cash.total, stamps: p.stamps, gold: p.gold }, `${label} ${p.name}`) }
    }

    // ---- The days
    for (let n = 0; n < length; n++) {
      day = addDays(first, n)
      at(5)
      await db.staffSession.updateMany({ data: { expiresAt: new Date(Date.now() + 86_400_000) } })
      people.forEach(forget)
      if (n) { await dailyCrm(); await dailyCrm(); for (const p of people) if (p.gold || p.buys.some(b => b.day > addDays(day, -60))) level(p); await cash({ action: "open", opening: "100" }) }
      if (n === 90) {
        // New terms from here on. Orders already sold keep theirs.
        for (const [id, kind, name, definition] of [[pointsId, "points", "Pontos", points({ validDays: 60, earn: { mode: "amount", cents: 100, points: 2 } })], [happyId, "promotion", "Happy hour", promotion({ kind: "percent", percent: 1_500, of: everyItem }, { priority: 10, combine: "group", group: "dia", rules: when({ kind: "weekday", in: [1, 2, 3, 4] }, { kind: "hours", from: "18:00", to: "20:00" }) })]] as const) {
          await run("saveOffer", { kind, id, name, campaignId: null, revision: (await db.offer.findUniqueOrThrow({ where: { id } })).revision, definition }); await x.publish(id) }
        rate = 2; happy = 1_500
      }
      at(12, 15)
      // Someone new now and then, sometimes brought by the first customer.
      if (n % 23 === 11) { const p = await make("Novo " + n); if (n % 46 === 11) { await run("setReferrer", { customerId: p.id, code: await run("referralCode", { customerId: people[0].id }) }); p.welcome = 1 } people.push(p) }
      // Regulars come often, two people stop for two months and return, others are rare.
      const who = n % 3 === 0 ? people[n % 2] : people[(n * 5) % people.length], away = (p: Person) => ["Cliente G", "Cliente H"].includes(p.name) && n > 40 && n < 105
      const come = (p: Person | null) => p && away(p) ? null : p
      await order(come(who), 1 + n % 3, n % 4 === 0 ? 3 : n % 2, { method: (["pix", "cash", "credit", "split"] as const)[n % 4] })
      if (n % 5 === 0) await order(debtor, 1, 1, { method: "fiado" })
      if (n % 6 === 3) await order(come(people[(n * 7) % people.length]), 2, 2, { type: "Delivery", method: n % 12 === 3 ? "cash" : "pix" })
      if (n % 10 === 7) await order(come(people[n % people.length]), 1, 0, { cancel: true })
      at(18, 40)
      await order(n % 2 ? come(people[(n * 3) % people.length]) : null, 1 + n % 2, 2, { method: n % 3 ? "pix" : "cash" })
      if (day === "2027-11-20") await order(people[4], 1, 1)
      if (day === "2028-02-28" || day === "2028-03-02") await order(leap, 1, 1)
      if (n % 8 === 6) { const k = done.findLast(k => k.method === "pix" && k.net > 900 && k.net === k.total && k.id !== done.at(-1)!.id && done.indexOf(k) > done.length - 12); if (k) await refund(k, n % 24 === 6 ? k.net : 500) }
      if (n % 30 === 20) {
        // The last use of a code, wanted by three screens at once.
        const code = "ULTIMO" + n; await run("createCoupons", { offerId: codes, code, count: 1, prefix: "", batch: "Últimos", maxUses: 1 })
        const e = price(1, 0, "Pickup", { code: true }), race = await Promise.all([1, 2, 3].map(() => x.place({ ask: { codes: [code], expectedCents: e.total } })))
        assert.deepEqual(race.map(r => r.status).sort(), [201, 400, 400])
        await x.correct(race.find(r => r.status === 201)!.data.id, { action: "cancel", shiftId: undefined, confirmed: undefined })
        count.races++; wasted += 3
      }
      if (n === 100 || n === 150) {
        const [a, b] = n === 100 ? [people[1], people[2]] : [people[6], people[7]], p = await x.get<MergePreview>(`merge?target=${a.id}&source=${b.id}`)
        assert.equal(p.problem, null)
        await run("merge", { targetId: a.id, sourceId: b.id, targetVersion: p.target.version, sourceVersion: p.source.version, fields: p.target.fields, expected: { points: p.result.points, cashback: p.result.cashback, debt: p.result.debt } })
        for (const key of ["points", "cash"] as const) { const [to, from] = [a[key], b[key]]; to.day = from.day = day; const debt = from.debt + to.debt; to.lots.push(...from.live().map(l => ({ ...l, own: "" }))); to.debt = 0; if (debt) to.undo(debt, "") }
        a.stamps += b.stamps; a.grants += b.grants; fillCard(a); a.buys.push(...b.buys); a.spent += b.spent; a.birthday ||= b.birthday
        for (const k of done) if (k.person === b) k.person = a
        codeBy.set(a.id, (codeBy.get(a.id) ?? 0) + (codeBy.get(b.id) ?? 0))
        people.splice(people.indexOf(b), 1); count.joined++
        // The next purchase, or tomorrow's review, looks at both histories.
      }
      if (n % 6 === 0 || n === length - 1) { await compare(day); await x.reconcile() }
      at(23, 30)
      const s = await shift()
      assert.equal(Math.round(s.expected! * 100), drawer, day + " drawer")
      assert.equal((await cash({ action: "close", shiftId: s.id, counted: (drawer / 100).toFixed(2), paymentCount: s.receipts.length, correctionCount: s.correctionCount })).status, 200)
      drawer = 10_000
      if (day.endsWith("-01") && n) {
        const month = addMonths(day, -1), view = (await call<ClosingView>("GET", "financial/closing?month=" + month, boss)).data
        await money("closeMonth", { month, notes: "Simulação", expectedCents: view.totals.result })
        closed.set(month, view.totals)
      }
    }
    assert.equal(closed.size, 6)

    // ---- Limits
    const coupon = await db.coupon.findUniqueOrThrow({ where: { code: "PUBLICO" }, include: { _count: { select: { uses: { where: { state: { not: "released" } } } } } } })
    assert.equal(coupon._count.uses, uses.code)
    const spent = await db.benefitUse.aggregate({ where: { campaignId: campaign, state: { not: "released" } }, _count: true, _sum: { itemCents: true } })
    assert.deepEqual([spent._count, spent._sum.itemCents], [uses.summer, uses.summerCents])
    assert.ok(uses.summerCents <= 5_000 && uses.summer <= 30 && uses.code <= 40)
    const twice = await db.$queryRaw<unknown[]>`SELECT "grantId" FROM "BenefitUse" WHERE "grantId" IS NOT NULL AND state <> 'released' GROUP BY 1 HAVING count(*) > 1`
    assert.equal(twice.length, 0)
    assert.equal(uses.party, 2)

    // The amount, not the rows: two lots that end on the same day may be used in either order.
    assert.equal(-(await db.walletEntry.aggregate({ where: { kind: "expire" }, _sum: { amount: true } }))._sum.amount!, count.expired)

    // ---- Stock: free items consumed theirs too.
    const moved = await db.stockMovement.groupBy({ by: ["ingredientId"], where: { kind: { in: ["consume", "return"] } }, _sum: { delta: true } })
    for (const [id, amount] of need) assert.equal(-moved.find(m => m.ingredientId === id)!._sum.delta!.times(1000).toNumber(), amount, "ingredient " + id)

    // ---- Each month, and the closed ones as they were
    for (const [month, e] of months) {
      const end = [monthEnd(month), day].sort()[0], { current: r } = (await call<ResultReport>("GET", `financial/result?from=${month}&to=${end}`, boss)).data
      assert.deepEqual({ gross: r.totals.gross, deductions: r.totals.deductions, net: r.totals.net, fees: 0 - lineOf(r.rows, "taxas-cartao") }, { gross: e.gross + e.given, deductions: e.given + e.refunds, net: e.gross - e.refunds, fees: e.fees }, month)
      if (closed.has(month)) assert.deepEqual((await call<ClosingView>("GET", "financial/closing?month=" + month, boss)).data.totals, closed.get(month), month + " after closing")
    }
    // ---- Reports about customers and offers against the same books
    for (const p of people.slice(0, 6)) { const s = await x.get<CustomerStats>(`customers/${p.id}/stats`); assert.deepEqual([s.orders, s.netCents], [p.buys.length, p.spent], p.name) }
    const all = await x.get<Insights>(`insights?from=${first}&to=${day}`)
    assert.deepEqual([all.current.orders, all.current.netCents], [people.reduce((s, p) => s + p.buys.length, 0), people.reduce((s, p) => s + p.spent, 0)])
    const r = await x.get<Results>(`results?from=${first}&to=${day}`), kept = done.filter(k => k.net > 0 || !k.total).reduce((s, k) => s + k.benefits, 0)
    const anonymous = await db.benefitUse.aggregate({ where: { state: "used", customerId: null }, _sum: { itemCents: true, feeCents: true } })
    assert.equal(r.total.discountCents + r.total.deliveryCents + r.total.cashbackUsed, kept + (anonymous._sum.itemCents ?? 0) + (anonymous._sum.feeCents ?? 0))
    assert.equal((await db.creditEntry.aggregate({ _sum: { amount: true } }))._sum.amount!.times(100).toNumber(), fiado)
    // Old sales still show the terms they were made under.
    const versions = await db.benefitUse.groupBy({ by: ["offerVersion"], where: { offerId: happyId, state: "used" }, _count: true })
    assert.deepEqual(versions.map(v => v.offerVersion).sort(), [1, 2])
    const total = [...months.values()].reduce((s, m) => ({ gross: s.gross + m.gross, given: s.given + m.given, refunds: s.refunds + m.refunds }), { gross: 0, given: 0, refunds: 0 })
    t.diagnostic(`${length} days, ${count.orders} orders (+${wasted} raced), ${people.length} customers · received ${total.gross / 100} · given ${total.given / 100} · refunds ${count.refunds}/${total.refunds / 100} · canceled ${count.canceled} · free items ${count.free} · point rewards ${uses.five} · public code ${uses.code} · campaign ${uses.summer}/${uses.summerCents / 100} · 3 for 2 ${count.alone} · tiers +${count.up} -${count.down} · points and centavos expired ${count.expired} · joins ${count.joined} · ${await db.walletEntry.count()} ledger rows`)
    assert.ok(count.free > 3 && uses.five > 3 && count.alone > 3 && count.expired > 0 && count.up > 0 && count.down > 0, JSON.stringify({ count, uses }))
    assert.ok(cardId && three)
  } finally { await x.close() }
})
