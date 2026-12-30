import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import writeExcelFile from "write-excel-file/node"
import type { SheetPreview } from "../src/crm/sheets.ts"
import { parseCsv } from "../src/csv.ts"
import { permissionList, type Permission } from "../src/permissions.ts"

const home = process.env.PRIMOS_HOME = mkdtempSync(join(tmpdir(), "primos-crm-"))
const { cashback, crm, points, promotion, today } = await import("./crm-tools.ts")
const { enroll, isolated } = await import("./operations.ts")
const { db } = await import("../server/db.ts")
const { everyItem } = await import("../src/crm/offers.ts")
const { createBackup } = await import("../server/backups.ts")
const { restoreBackup } = await import("../server/restore.ts")
const { importFrom } = await import("../server/partial.ts")
const { stationQueue } = await import("../server/orders.ts")
const { dispatch, manageCourier } = await import("../server/delivery.ts")
const { manage } = await import("../server/manager.ts")

const all: Permission[] = ["customers.view", "customers.edit", "customers.insights", "customers.notes", "customers.consent", "customers.merge", "customers.export", "loyalty.manage", "loyalty.adjust", "cashback.adjust", "rewards.issue", "promotions.view", "promotions.edit", "promotions.publish", "promotions.pause", "promotions.override", "coupons.manage", "campaigns.manage", "promotions.results", "crm.review", "crm.audit",
  "orders.discount", "orders.create", "orders.view", "orders.editOpen", "orders.editAny", "cash.operate", "cash.allShifts", "finance.results", "delivery.own", "kitchen.view"]
const offers: Permission[] = ["promotions.view", "customers.view", "coupons.manage", "campaigns.manage"], span = "from=2026-12-01&to=2026-12-02"
const cashier: Permission[] = ["cash.operate", "cash.allShifts", "orders.editOpen", "orders.editAny"]
/** What each address needs, written here on its own. Any one opens it. */
const reads: Record<string, Permission[]> = {
  lists: ["customers.view", "promotions.view", "promotions.results", "coupons.manage", "campaigns.manage"], overview: ["customers.view", "promotions.view"], "customers/1": ["customers.view"], "customers/1/stats": ["customers.view"], "customers/1/anonymize": ["customers.consent"], "customers/1/copy": ["customers.consent"], tags: ["customers.view"], segments: ["customers.view", "campaigns.manage"],
  duplicates: ["customers.merge"], "merge?target=1&source=2": ["customers.merge"], ["insights?" + span]: ["customers.insights"], rfm: ["customers.insights"], groups: ["customers.insights"], ["second?" + span]: ["customers.insights"], ["value?" + span]: ["customers.insights"], ["loyalty?" + span]: ["customers.insights"], opportunities: ["customers.insights"], audiences: ["campaigns.manage"], suggestions: ["orders.create"], referrals: ["customers.view"], "offers?kinds=promotion": offers, "offers/1/history": offers, "offers/1/image": [...offers, "orders.create"], coupons: ["coupons.manage", "promotions.view"], "coupons/1/uses": ["coupons.manage"], campaigns: ["promotions.view", "campaigns.manage"], ["calendar?" + span]: ["promotions.view"],
  ["results?" + span]: ["promotions.results"], promise: ["promotions.results", "finance.results"], templates: ["campaigns.manage", "customers.consent"], "audience?segment=1&channel=whatsapp": ["campaigns.manage"], "orders/1": cashier, reviews: ["crm.review"], events: ["crm.audit"], "export/customers?format=csv": ["customers.export"], "export/coupons?format=csv": ["coupons.manage"], ["export/results?format=csv&" + span]: ["promotions.results"],
}
const members: Permission[] = ["customers.edit", "campaigns.manage"]
// totem: only the Totem itself, whatever the role.
const posts: Record<string, Permission[]> = { totem: [], quote: ["orders.create"], "suggestions/avoid": ["orders.create"], orders: cashier, "preview-edit": ["orders.editOpen", "orders.editAny"], customers: ["customers.view"], "customers/1/timeline": ["customers.view"], "segments/preview": ["customers.view", "campaigns.manage"], "offers/check": ["promotions.view", "promotions.edit", "loyalty.manage"], simulate: ["promotions.view", "loyalty.manage"], sheet: ["customers.export"] }
const actions: Record<string, Permission[]> = { suggestions: ["promotions.override"], saveProfile: ["customers.edit"], addNote: ["customers.edit"], removeNote: ["customers.edit"], consent: ["customers.consent"], enroll: ["customers.edit"], referralCode: ["customers.edit"], setReferrer: ["customers.edit"], adjust: ["loyalty.adjust", "cashback.adjust"], setTier: ["loyalty.adjust"], issueReward: ["rewards.issue"], cancelReward: ["rewards.issue"], saveTag: ["customers.edit"], tagMany: ["customers.edit"], saveSegment: members, archiveSegment: members, setMembers: members,
  merge: ["customers.merge"], undoMerge: ["customers.merge"], anonymize: ["customers.consent"], saveOffer: ["promotions.edit", "loyalty.manage"], publishOffer: ["promotions.publish", "loyalty.manage"], setOffer: ["promotions.publish", "promotions.pause", "loyalty.manage"], duplicateOffer: ["promotions.edit", "loyalty.manage"], createCoupons: ["coupons.manage"], setCoupon: ["coupons.manage"], saveCampaign: ["campaigns.manage"], setCampaign: ["campaigns.manage"], duplicateCampaign: ["campaigns.manage"], decideReferral: ["crm.review"], closeReview: ["crm.review"], settings: ["promotions.override"], saveTemplate: ["campaigns.manage"] }

test("who may read and change what, spreadsheets, copies and the doors that stay shut", { skip: !isolated, timeout: 170_000 }, async t => {
  const x = await crm(), { app, call, boss, run, refused, offer, person, profile, employee } = x
  const raw = (path: string, headers: Record<string, string>, body?: BodyInit, method = body === undefined ? "GET" : "POST") => app.request("/api/crm/" + path, { method, headers, body })
  try {
    const first = await person("Primeira Pessoa", { document: "529.982.247-25" }), second = await person("Segunda Pessoa")
    assert.deepEqual([first, second], [1, 2])
    const auto = await offer("promotion", "Um", promotion({ kind: "amount", cents: 100, of: everyItem }, { trigger: "code" }))
    // One employee whose role is changed: each request reads the permissions again.
    const solo = await employee("solo", ["orders.view"]), only = async (...permissions: Permission[]) => { await db.role.updateMany({ where: { name: "Função solo" }, data: { permissions } }); return solo }

    await t.test("each address and each change against each permission alone", async () => {
      const known = app.routes.filter(r => r.path.startsWith("/api/crm") && r.method !== "ALL").map(r => r.method + " " + r.path)
      const named = (keys: string[], method: string) => keys.map(k => method + " /api/crm/" + k.split("?")[0].replace(/\/1(?=\/|$)/g, "/:id"))
      assert.deepEqual([...new Set(known)].sort(), ["POST /api/crm", "PUT /api/crm/offers/:id/image", ...named(Object.keys(reads), "GET"), ...named(Object.keys(posts), "POST")].sort(), "every route is listed in this test")
      const wrong: string[] = []
      for (const p of all) { const headers = await only(p); await Promise.all([
        ...Object.entries(reads).map(async ([path, needs]) => { const { status } = await call("GET", "crm/" + path, headers); if ((status === 403) === needs.includes(p) || status >= 500) wrong.push(`GET ${path} ${p} ${status}`) }),
        ...Object.entries(posts).map(async ([path, needs]) => { const { status } = await call("POST", "crm/" + path, headers, {}); if ((status === 403) === needs.includes(p) || status >= 500) wrong.push(`POST ${path} ${p} ${status}`) }),
        ...Object.entries(actions).map(async ([action, needs]) => { const { status } = await call("POST", "crm", headers, { action, requestId: randomUUID() }); if (status !== (needs.includes(p) ? 400 : 403)) wrong.push(`${action} ${p} ${status}`) }),
        raw("offers/1/image", headers, "x", "PUT").then(r => { if ((r.status === 403) === (p === "loyalty.manage")) wrong.push(`image ${p} ${r.status}`) }),
      ]) }
      assert.deepEqual(wrong, [])
      assert.equal((await call("POST", "crm", boss, { action: "constructor", requestId: randomUUID() })).status, 400)
      const none = permissionList.filter(p => !all.includes(p)), others = await employee("os-outros", none)
      for (const path of Object.keys(reads)) assert.equal((await call("GET", "crm/" + path, others)).status, 403, path)
    })

    await t.test("a permission that opens a command still limits what it may do", async () => {
      const kind = (kind: string, definition: unknown) => ({ kind, name: "Teste", campaignId: null, definition })
      await refused("saveOffer", kind("points", points()), /não permite/, await only("promotions.edit"))
      await refused("saveOffer", kind("promotion", promotion({ kind: "amount", cents: 1, of: everyItem })), /não permite/, await only("loyalty.manage"))
      const id = await run("saveOffer", kind("promotion", promotion({ kind: "amount", cents: 1, of: everyItem })), await only("promotions.edit"))
      await refused("publishOffer", { id, revision: 0 }, /não permite publicar/, await only("loyalty.manage"))
      await run("publishOffer", { id, revision: 0 }, await only("promotions.publish"))
      await refused("setOffer", { id, revision: 1, status: "archived" }, /não permite/, await only("promotions.pause"))
      await run("setOffer", { id, revision: 1, status: "paused" }, await only("promotions.pause"))
      await refused("setOffer", { id, revision: 2, status: "active" }, /não permite/, await only("promotions.pause"))
      const program = await offer("points", "Pontos", points())
      const back = await offer("cashback", "Cashback", cashback())
      await refused("adjust", { customerId: 1, currency: "cashback", amount: 5, reason: "x" }, /não permite/, await only("loyalty.adjust"))
      await refused("adjust", { customerId: 1, currency: "points", amount: 5, reason: "x" }, /não permite/, await only("cashback.adjust"))
      await refused("addNote", { customerId: 1, body: "x", restricted: true }, /restritas/, await only("customers.edit"))
      await x.status(program, "paused"); await x.status(back, "paused")
      // Definitions are data: unknown kinds, extra fields and text where numbers go are refused.
      for (const benefits of [[{ kind: "script", code: "process.exit()" }], [{ kind: "amount", cents: "1; DROP TABLE", of: everyItem }], [{ kind: "percent", percent: 10_001, of: everyItem }], [{ kind: "amount", cents: 1, of: everyItem, extra: 1 }]])
        assert.equal((await x.send("saveOffer", kind("promotion", { ...promotion([]), benefits }))).status, 400)
    })

    await t.test("dedicated screens, ended sessions and the Totem", async () => {
      const secret = x.secret, screen = async (terminal: "Cashier" | "Delivery") => x.signIn("gerente", secret)
        .then(async () => { const device = await enroll({ terminal }); const s = await call<{ token: string }>("POST", "session", device, { login: "gerente", secret }); return { ...device, "x-staff-session": s.data.token } })
      for (const terminal of ["Cashier", "Delivery"] as const) {
        const headers = await screen(terminal)
        for (const path of ["lists", "customers/1", "coupons", "rfm"]) assert.equal((await call("GET", "crm/" + path, headers)).status, 403, terminal + " " + path)
        assert.equal((await x.quote({ headers: headers as typeof boss })).status, 200, "selling still works there")
      }
      const totem = await enroll({ terminal: "Kiosk" }), kitchen = await enroll({ station: "Grill" })
      for (const headers of [totem, kitchen]) for (const [method, path] of [["GET", "crm/lists"], ["POST", "crm/quote"], ["POST", "crm"]] as const) assert.ok([401, 403, 404, 428].includes((await call(method, path, headers, method === "POST" ? {} : undefined)).status), path)
      const gone = await employee("saiu", ["customers.view"])
      assert.equal((await call("GET", "crm/customers/1", gone)).status, 200)
      await db.staffSession.deleteMany({ where: { login: "saiu" } })
      assert.equal((await call("GET", "crm/customers/1", gone)).status, 428)
      const changed = await employee("mudou", ["customers.view"])
      await db.role.updateMany({ where: { name: "Função mudou" }, data: { permissions: ["orders.view"] } })
      assert.equal((await call("GET", "crm/customers/1", changed)).status, 403, "a role change counts at once")
      for (const path of ["lists", "customers/1", "coupons"]) assert.ok([401, 428].includes((await call("GET", "crm/" + path, {})).status))
    })

    await t.test("wrong codes stop a screen, not the others", async () => {
      await run("createCoupons", { offerId: auto, code: "CERTO1", count: 1, prefix: "", batch: "" })
      const [a, b] = [await employee("tenta", ["orders.create"]), await employee("vende", ["orders.create"])]
      const tries: number[] = []
      for (let i = 0; i < 22; i++) tries.push((await x.quote({ ask: { codes: ["ERRADO" + i] }, headers: a })).status)
      assert.ok(tries.every(s => s === 409))
      assert.match((await x.quote({ ask: { codes: ["CERTO1"] }, headers: a })).error!, /Muitos cupons errados/)
      assert.equal((await x.quote({ ask: { codes: ["CERTO1"] }, headers: b })).status, 200)
      assert.equal((await x.quote({ headers: a })).status, 200, "orders without a code go on")
    })

    await t.test("kitchen and couriers never receive benefits or who the customer is", async () => {
      const { phone } = await profile(1), plan = await db.deliveryPlan.findFirst({ orderBy: { version: "desc" } })
      const part = { orderType: "Delivery", source: "Phone", delivery: { phone, address: "Rua Fictícia, 1", reference: "", fee: "5.00", manualFee: true, areaId: "default", areaVersion: plan?.version ?? 0, minutes: 30, collection: "cash", tendered: "" } }
      const o = await x.sold({ customerId: 1, part, ask: { codes: ["CERTO1"] } })
      const grill = await stationQueue("Grill"), kitchen = await call<{ orders: object[] }>("GET", "queue", await only("kitchen.view"))
      for (const text of [JSON.stringify(grill), JSON.stringify(kitchen.data.orders)]) assert.ok(text.includes(o.id) && !/benefits|customerId|Primeira|CERTO1|Um"/.test(text))
      await x.cook(o.id)
      await manageCourier({ action: "add", name: "Entregador Fictício" }, { actor: "teste", deviceId: "teste" })
      const courier = await db.courier.findFirstOrThrow({ where: { name: "Entregador Fictício" } })
      await db.courier.update({ where: { id: courier.id }, data: { login: "solo" } })
      for (const action of ["assign", "depart"]) await dispatch({ action, orderId: o.id, courierId: courier.id, version: (await db.delivery.findUniqueOrThrow({ where: { orderId: o.id } })).version }, { actor: "teste", deviceId: "teste" })
      const road = await call<{ orders: { id: string; total: number }[] }>("GET", "queue", await only("delivery.own")), text = JSON.stringify(road.data.orders)
      assert.deepEqual([road.data.orders[0].id, road.data.orders[0].total], [o.id, o.total])
      assert.ok(!/benefits|customerId|CERTO1/.test(text))
      const [slip] = await db.printJob.findMany({ where: { orderId: o.id, kind: "kitchen" } })
      assert.ok(!slip || !/desconto|cupom|Um|Primeira/i.test(slip.content))
      const { subscribe, ordersChanged } = await import("../server/live.ts"), sent: string[] = []
      const { EventEmitter } = await import("node:events")
      const out = Object.assign(new EventEmitter(), { writeHead: () => out, write: (s: string) => { sent.push(s); return true }, end: () => out, flushHeaders: () => {}, setHeader: () => {}, writableNeedDrain: false, destroyed: false, socket: { setKeepAlive() {}, setNoDelay() {}, setTimeout() {} } })
      subscribe(out as never, "teste")
      ordersChanged(); await new Promise(done => setTimeout(done, 100))
      out.emit("close")
      assert.ok(sent.length && !/Primeira|CERTO1|\d{8}/.test(sent.join("")), sent.join(""))
    })

    await t.test("a spreadsheet only adds people and fills blanks, whatever its columns say", async () => {
      const { phone } = await profile(2), sheet = (body: BodyInit, more = "") => raw("sheet?" + more, boss, body).then(async r => { const data = await r.json() as SheetPreview & { error?: string }; assert.equal(r.status, 200, data.error); return data })
      const file = ["Nome;Telefone;E-mail;Aniversário;Etiquetas;Endereço;Pontos;Cashback;Permissão WhatsApp;Fiado", `Segunda Outra;${phone};segunda@exemplo.com;10/03;VIP;Rua Fictícia, 40;999;50,00;sim;-100`,
        "Nova Pessoa;(21) 96666-0001;;29/02;VIP, Empresa;Rua Fictícia, 41;999;50;sim;", "Nova Pessoa;21966660001;;;;Rua Fictícia, 42;;;;", "Sem Número;123;;;;;;;;", "Data Errada;21966660002;;31/02;;;;;;", "=cmd|' /C calc'!A0;21966660003;;;;;;;;"].join("\r\n")
      const look = await sheet(file)
      assert.deepEqual([look.ready, look.added, look.filled, look.problems.map(p => p.line), look.conflicts.map(c => c.fields)], [true, 2, 1, [5, 6], [["nome"]]])
      assert.equal(await db.customer.count({ where: { phone: "21966660001" } }), 0, "a review writes nothing")
      const done = await sheet(file, "save=1&fill=1")
      assert.equal(done.added, 2)
      const nova = await profile((await db.customer.findFirstOrThrow({ where: { phone: "21966660001" } })).id), kept = await profile(2)
      assert.deepEqual([nova.addresses.length, nova.tagIds.length, nova.birthday, nova.consents, nova.loyalty.points.available, nova.loyalty.cashback.available, nova.credit], [2, 2, { day: 29, month: 2, year: null }, [], 0, 0, null])
      assert.deepEqual([kept.name, kept.email, kept.birthday, kept.addresses.length, kept.consents, kept.loyalty.points.available], ["Segunda Pessoa", "segunda@exemplo.com", { day: 10, month: 3, year: null }, 1, [], 0])
      assert.deepEqual((await sheet(file, "save=1&fill=1")).added, 0, "again changes nothing")
      const unmapped = await sheet("Quem;Número\r\nZeca;21966660009")
      assert.equal(unmapped.ready, false)
      assert.equal((await sheet("Quem;Número\r\nZeca Teste;21966660009", "map=" + encodeURIComponent(JSON.stringify({ name: 0, phone: 1 })) + "&save=1")).added, 1)
      const book = await writeExcelFile([["Nome", "Telefone"], ["Da Planilha", "21966660010"]].map(r => r.map(value => ({ type: String, value }))) as never).toBuffer()
      assert.equal((await sheet(new Uint8Array(book))).added, 1)
      assert.equal((await raw("sheet", boss, new Uint8Array([0x50, 0x4b, 3, 4, 9, 9]))).status, 409)
      // What leaves for Excel cannot run there.
      const csv = await (await raw("export/customers?format=csv", boss)).text(), row = csv.split("\r\n").find(l => l.includes("calc"))!
      assert.ok(row.startsWith("'=cmd"), row)
      assert.ok(parseCsv(csv).some(r => r.cells[0].startsWith("=cmd")), "and comes back as it was")
      await run("settings", { version: (await db.crmSettings.findUniqueOrThrow({ where: { id: 1 } })).version, guard: {}, marginPercent: null, marginHard: false, dailyBudget: null, manualPercent: 1_000, policy: "Aceito. v1", printOffers: true, printPoints: false, activeDays: 30, recoveredDays: 60, maxMessagesPerMonth: 4, rfm: { days: 180, recent: 30, stale: 90, often: 4, spentCents: 30_000, minimum: 20 } })
      await run("consent", { customerId: 1, source: "counter", channels: [{ channel: "whatsapp", granted: true }] })
      const allowed = await (await raw("export/customers?format=csv&channel=whatsapp", boss)).text()
      assert.ok(allowed.includes("Primeira") && !allowed.includes("Segunda"))
      assert.ok(!csv.includes("52998224725"), "documents stay here")
      assert.equal(new Uint8Array(await (await raw("export/customers?format=xlsx", boss)).arrayBuffer())[0], 0x50)
    })

    await t.test("copies: parts bring no permission or balance, and a full one keeps withdrawals", async () => {
      const program = await db.offer.findFirstOrThrow({ where: { kind: "points" } })
      await run("setOffer", { id: program.id, revision: program.revision, status: "active" })
      await run("adjust", { customerId: 1, currency: "points", amount: 50, reason: "Teste" })
      await db.serviceState.updateMany({ data: { origin: "demo" } })
      const gone = await person("Vai Embora"), copy = await createBackup("manual"), by = { actor: "gerente", deviceId: "teste" }
      await run("consent", { customerId: 1, source: "request", channels: [{ channel: "whatsapp", granted: false }] })
      await run("anonymize", { customerId: gone, version: (await profile(gone)).version, reason: "Pedido" })
      const { phone } = await db.customer.findUniqueOrThrow({ where: { id: 2 } })
      await db.customer.update({ where: { id: 2 }, data: { phone: "21911110000" } })
      const before = [await db.walletEntry.count(), await db.consent.count(), await db.customer.count()]
      await importFrom(copy.name, ["customers"], by, true)
      const added = await db.customer.findMany({ where: { id: { gt: gone } }, include: { consents: true, wallet: true } })
      assert.deepEqual([await db.walletEntry.count(), await db.consent.count(), await db.customer.count()], [before[0], before[1], before[2] + added.length])
      assert.ok(added.some(c => c.phone === phone) && added.every(c => !c.consents.length && !c.wallet.length))
      await restoreBackup(copy.name, by, true, { start() {}, stop() {} })
      const last = await db.consent.findFirstOrThrow({ where: { customerId: 1, channel: "whatsapp" }, orderBy: { id: "desc" } })
      assert.deepEqual([last.granted, last.source], [false, "request"])
      assert.equal((await db.walletEntry.aggregate({ where: { customerId: 1, currency: "points" }, _sum: { amount: true } }))._sum.amount, 50)
      const [flagged] = await db.reviewItem.findMany({ where: { kind: "Dados restaurados" } })
      assert.equal(flagged.customerId, gone, "someone removed came back with the copy, so a manager is told")
    })
    assert.ok(today() && manage)
  } finally { await x.close(); rmSync(home, { recursive: true, force: true }) }
})
