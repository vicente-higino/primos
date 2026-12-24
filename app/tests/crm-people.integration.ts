import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { cashback, crm, points, promotion, reward, today } from "./crm-tools.ts"
import { audit, isolated } from "./operations.ts"
import { findByPhone, findCustomers, saveCustomer } from "../server/customers.ts"
import { db } from "../server/db.ts"
import { importCustomers } from "../server/exports.ts"
import { saveOrder } from "../server/orders.ts"
import { membersOf } from "../server/crm/segments.ts"
import type { CustomerPage, CustomerStats, DuplicatePair, MergePreview, Profile, SegmentRow, Timeline, TimelineKind } from "../src/crm/model.ts"
import { suggestions, type SegmentRules, type Test } from "../src/crm/segments.ts"
import { everyItem } from "../src/crm/offers.ts"
import type { CreditStatement } from "../src/credit.ts"
import type { Permission } from "../src/permissions.ts"

test("customers: identity, addresses, joining, history, segments, consent and removal", { skip: !isolated }, async t => {
  const x = await crm(), { run, refused, get, call, boss, person, profile, fields, finish, sold, settle, cook, correct, subtotal } = x
  const edit = async (id: number, part: Partial<Profile>) => { const p = await profile(id); return run("saveProfile", { id, version: p.version, fields: { ...x.fields(p.name), ...pick(p), ...part } }) }
  const pick = (p: Profile) => Object.fromEntries(Object.keys(fields("x")).map(k => [k, p[k as keyof Profile]]))
  const search = async (body: object, headers = boss) => (await call<CustomerPage>("POST", "crm/customers", headers, body)).data
  const story = async (id: number, body: object = {}, headers = boss) => { const r = await call<Timeline>("POST", `crm/customers/${id}/timeline`, headers, body); assert.equal(r.status, 200, r.error); return r.data }
  const home = (n: number, more = {}) => ({ label: "Casa " + n, address: "Rua Fictícia, " + n, reference: "", ...more })
  const staff = (login: string, ...permissions: Permission[]) => x.employee(login, ["orders.view", "orders.create", ...permissions])
  try {
    await t.test("registration, numbers in every format and people who share one", async () => {
      const ana = await person("  Ana   Conceição ", { phone: "+55 (21) 98888-0001", email: "ANA@Exemplo.com", document: "529.982.247-25", birthday: { day: 29, month: 2, year: null }, phones: [{ phone: "(11) 97777-0002", label: "Trabalho" }] })
      const p = await profile(ana)
      assert.deepEqual([p.phone, p.email, p.document, p.birthday, p.phones, p.registeredOn], ["21988880001", "ana@exemplo.com", "52998224725", { day: 29, month: 2, year: null }, [{ phone: "11977770002", label: "Trabalho" }], today()])
      await refused("saveProfile", { fields: fields("Outra", { phone: "21 98888 0001" }) }, /já tem cadastro/)
      await refused("saveProfile", { fields: fields("Outra", { document: "111.111.111-11" }) }, /CPF/)
      await refused("saveProfile", { fields: fields("Outra", { birthday: { day: 30, month: 2, year: null } }) }, /aniversário/)
      await refused("saveProfile", { fields: fields("Outra", { phone: "123" }) }, /telefone/)
      const joao = await person("João Conceição", { phone: "21988880001", shared: true })
      const match = await findByPhone("+5521988880001")
      assert.deepEqual([match.customer?.id, match.others.map(o => o.id)], [ana, [joao]])
      assert.equal((await findByPhone("11 97777-0002")).customer?.id, ana, "a second number finds the person too")
      const race = await Promise.allSettled([1, 2].map(() => saveCustomer({ name: "Corrida", phone: "21988880009", addresses: [] }, audit.actor)))
      assert.equal(race.filter(r => r.status === "fulfilled").length, 1)
      // Names: accents, parts and order do not matter.
      for (const text of ["conceicao ana", "CONCEIÇÃO", "ana conc"]) assert.ok((await search({ search: text })).rows.some(r => r.id === ana), text)
      assert.ok((await findCustomers("conceicao ana", 0)).customers.some(c => c.id === ana))
      assert.ok((await search({ search: "8888-0001" })).rows.length === 2)
      assert.equal((await search({ search: "52998224725" })).rows[0]?.id, ana)
      const reader = await staff("leitora", "customers.view")
      assert.equal((await search({ search: "52998224725" }, reader)).rows.length, 0, "the document is searched only by who may edit")
      assert.equal((await get<Profile>("customers/" + ana, reader)).document, "")
      assert.equal((await search({ search: "ana@exemplo" })).rows[0].id, ana)
      assert.equal((await search({ search: "%" })).total, 0, "wildcards are text")
      const stale = await profile(ana)
      await edit(ana, { preferredName: "Aninha" })
      await refused("saveProfile", { id: ana, version: stale.version, fields: { ...fields("x"), ...pick(stale) } }, /outra tela/)
    })

    await t.test("many addresses, archived ones out of the order form, past orders as they were", async () => {
      const id = await person("Bruno Endereços", { addresses: Array.from({ length: 30 }, (_, i) => home(i + 1, i === 3 ? { archived: true, instructions: "Portão azul" } : { complement: "Ap " + i })) })
      const [seen] = (await findCustomers("bruno enderecos", 0)).customers
      assert.deepEqual([seen.addresses.length, seen.addresses.some(a => a.label === "Casa 4")], [29, false])
      const part = { orderType: "Delivery", source: "Phone", delivery: { phone: seen.phone, address: "Rua Fictícia, 2", reference: "Fundos", fee: "5.00", manualFee: true, areaId: "default", areaVersion: (await db.deliveryPlan.findFirst({ orderBy: { version: "desc" } }))?.version ?? 0, minutes: 30, collection: "cash", tendered: "" } }
      const o = await sold({ customerId: id, part, ask: null })
      // Saving from the order form keeps the details and the archived address it never received.
      await saveCustomer({ id, version: seen.version, name: seen.name, phone: seen.phone, addresses: seen.addresses.slice(1) }, audit.actor)
      const after = await profile(id)
      assert.equal(after.addresses.length, 29)
      assert.deepEqual([after.addresses.find(a => a.label === "Casa 4")?.archived, after.addresses.find(a => a.label === "Casa 2")?.complement], [true, "Ap 1"])
      assert.deepEqual(after.addressUse.map(a => [a.address, a.orders]), [["Rua Fictícia, 2", 1]])
      await edit(id, { addresses: [home(99)] })
      assert.equal((await db.delivery.findUniqueOrThrow({ where: { orderId: o.id } })).address, "Rua Fictícia, 2")
    })

    await t.test("duplicates are suggested, never joined alone", async () => {
      const a = await person("Carla Souza Lima", { email: "carla@exemplo.com" }), b = await person("Carla Souza Lima", { email: "carla@exemplo.com" })
      const pairs = await get<DuplicatePair[]>("duplicates"), found = pairs.find(p => p.a.id === a && p.b.id === b)!
      assert.deepEqual(found.reasons, ["mesmo e-mail", "mesmo nome"])
      assert.ok(pairs.some(p => p.reasons.includes("mesmo telefone")), "the household from before")
      assert.equal((await profile(a)).mergedInto, null)
    })

    const program = await x.offer("points", "Pontos", points()), back = await x.offer("cashback", "Cashback", cashback())
    const gift = await x.offer("reward", "Mimo", reward({ kind: "amount", cents: 100, of: everyItem })), codes = await x.offer("promotion", "Código", promotion({ kind: "amount", cents: 200, of: everyItem }, { trigger: "code" }))
    await x.set({ action: "methodState", id: "fiado", version: 0, state: "active" })
    const credit = async (id: number) => (await call<{ account: CreditStatement | null }>("GET", "credit/" + id, boss)).data.account
    await t.test("joining conserves money, points, orders and the stricter permission, and can be undone", async () => {
      await run("settings", { version: 0 + (await db.crmSettings.findUniqueOrThrow({ where: { id: 1 } })).version, ...config })
      const a = await person("Dora Principal", { preferences: [{ kind: "favorite", text: "X-Tudo" }], phones: [{ phone: "21955550001", label: "" }] }), b = await person("Dora Repetida", { addresses: [home(7)], email: "dora@exemplo.com" })
      const oldOrder = await finish({ customerId: b, items: [[0, 2]] })
      const ownOrder = await finish({ customerId: a, items: [[0, 2]] })
      for (const id of [a, b]) assert.equal((await call("POST", "credit", boss, { customerId: id, action: "terms", limit: "500", dueDays: 30 })).status, 200)
      const owed = await sold({ customerId: b })
      await settle(owed, "fiado")
      await run("issueReward", { customerId: b, offerId: gift, reason: "Teste", expiresOn: null })
      await run("createCoupons", { offerId: codes, code: "DORA1", count: 1, prefix: "", batch: "", customerId: b, maxUses: 1 })
      await run("consent", { customerId: a, source: "counter", channels: [{ channel: "whatsapp", granted: true }, { channel: "email", granted: true }] })
      await run("consent", { customerId: b, source: "counter", channels: [{ channel: "whatsapp", granted: false }] })
      const before = [await profile(a), await profile(b)], preview = await get<MergePreview>(`merge?target=${a}&source=${b}`)
      const sum = (f: (p: Profile) => number) => f(before[0]) + f(before[1])
      assert.deepEqual([preview.result.points, preview.result.cashback, preview.result.debt, preview.result.orders], [sum(p => p.loyalty.points.available), sum(p => p.loyalty.cashback.available), Math.round(owed.total * 100), 2])
      assert.deepEqual(preview.result.consents, [{ channel: "whatsapp", granted: false }, { channel: "email", granted: true }])
      const body = { targetId: a, sourceId: b, targetVersion: preview.target.version, sourceVersion: preview.source.version, fields: preview.target.fields, expected: { points: preview.result.points, cashback: preview.result.cashback, debt: preview.result.debt } }
      await refused("merge", { ...body, expected: { ...body.expected, points: 1 } }, /Confira a prévia/)
      await refused("merge", { ...body, targetVersion: 0 }, /Confira a prévia/)
      const race = await Promise.all([x.send("merge", body), x.send("merge", { ...body, targetId: b, sourceId: a, targetVersion: body.sourceVersion, sourceVersion: body.targetVersion, fields: preview.source.fields })])
      assert.equal(race.filter(r => r.status === 200).length, 1, JSON.stringify(race.map(r => r.error)))
      const kept = race[0].status === 200 ? a : b, gone = kept === a ? b : a, now = await profile(kept)
      assert.deepEqual([now.loyalty.points.available, now.loyalty.cashback.available, now.credit!.balance], [body.expected.points, body.expected.cashback, body.expected.debt])
      assert.ok(now.phones.length >= 1 && now.addresses.some(a => a.address === home(7).address) || kept === b)
      assert.deepEqual([now.loyalty.grants.length, now.coupons.length, now.consents.find(c => c.channel === "whatsapp")!.granted], [1, 1, false])
      assert.equal((await db.order.findUniqueOrThrow({ where: { id: oldOrder.id } })).customerId, b, "the order keeps the profile it was made with")
      assert.equal((await get<CustomerStats>(`customers/${kept}/stats`)).orders, 2)
      assert.equal((await search({ search: "dora" })).total, 1)
      assert.equal((await call("GET", `crm/merge?target=${kept}&source=${gone}`, boss)).status, 404)
      // Old records of the joined profile still settle on the one that stayed.
      // Either profile may win the race above, so the order refunded is the one of whoever lost it.
      const lost = gone === b ? oldOrder : ownOrder, half = (lost.total / 2).toFixed(2), beforeRefund = now.loyalty.points.available
      assert.equal((await correct(lost.id, { action: "refund", amount: half })).status, 200)
      const refunded = await profile(kept)
      assert.ok(refunded.loyalty.points.available < beforeRefund)
      const receipt = await db.payment.findFirstOrThrow({ where: { orderId: owed.id } }), shift = await x.shift()
      assert.equal((await x.cash({ action: "reverse", paymentId: receipt.id, completed: false, reason: "Teste", correctionCount: shift.correctionCount })).status, 200)
      assert.equal((await credit(kept))!.balance, 0)
      const [totals] = await db.$queryRaw<{ debt: number }[]>`SELECT coalesce(sum(amount), 0)::float8 AS debt FROM "CreditEntry"`
      assert.equal(totals.debt, 0, "nothing was created or lost")
      const [merge] = now.merged
      await refused("undoMerge", { id: merge.mergeId }, /mudaram depois da união/)
      await x.reconcile()
    })
    await t.test("undoing returns both profiles, and keeps later edits", async () => {
      const a = await person("Elza Um"), b = await person("Elza Dois", { addresses: [home(8)] })
      await finish({ customerId: b, items: [[0, 2]] })
      const [pa, pb] = [await profile(a), await profile(b)], preview = await get<MergePreview>(`merge?target=${a}&source=${b}`)
      const join = async () => { const p = await get<MergePreview>(`merge?target=${a}&source=${b}`); return run("merge", { targetId: a, sourceId: b, targetVersion: p.target.version, sourceVersion: p.source.version, fields: { ...p.target.fields, email: "elza@exemplo.com", phone: p.source.fields.phone }, expected: { points: p.result.points, cashback: p.result.cashback, debt: p.result.debt } }) }
      assert.equal(preview.problem, null)
      await join()
      assert.equal((await profile(a)).loyalty.points.available, pb.loyalty.points.available)
      const [open] = [await sold({ customerId: a, ask: { rewards: [] , cashback: 10 } })]
      await refused("undoMerge", { id: (await profile(a)).merged[0].mergeId }, /pedido em aberto/)
      assert.equal((await correct(open.id, { action: "cancel", shiftId: undefined, confirmed: undefined })).status, 200)
      await run("undoMerge", { id: (await profile(a)).merged[0].mergeId })
      const [ra, rb] = [await profile(a), await profile(b)]
      assert.deepEqual([pick(ra), pick(rb)], [pick(pa), pick(pb)])
      assert.deepEqual([ra.loyalty.points.available, rb.loyalty.points.available, rb.loyalty.cashback.available], [0, pb.loyalty.points.available, pb.loyalty.cashback.available])
      await join()
      await edit(a, { origin: "Google" })
      await run("undoMerge", { id: (await profile(a)).merged[0].mergeId })
      assert.deepEqual([(await profile(a)).origin, (await profile(b)).name, (await profile(b)).mergedInto], ["Google", "Elza Dois", null])
      await refused("undoMerge", { id: 999_999 }, /já foi desfeita/)
      await x.reconcile()
    })

    await t.test("a long history in pages, and only what each role may read", async () => {
      const id = await person("Fábio História")
      const first = await finish({ customerId: id })
      for (let i = 0; i < 24; i++) await sold({ customerId: id })
      await run("addNote", { customerId: id, body: "Gosta de janela", restricted: false })
      await run("addNote", { customerId: id, body: "Reservado à gerência", restricted: true })
      await run("consent", { customerId: id, source: "phone", channels: [{ channel: "sms", granted: true }] })
      const all: Timeline["rows"] = []
      for (let next: string | null | undefined; next !== null;) { const page = await story(id, next ? { before: next } : {}); all.push(...page.rows); next = page.next }
      assert.equal(new Set(all.map(r => r.key)).size, all.length)
      assert.deepEqual(all.map(r => r.at), all.map(r => r.at).sort().reverse())
      assert.equal(all.filter(r => r.kind === "orders").length, 25)
      const kinds = (rows: Timeline["rows"]) => [...new Set(rows.map(r => r.kind))].sort()
      assert.deepEqual(kinds(all), ["cashback", "consent", "notes", "orders", "payments", "points", "profile"] satisfies TimelineKind[])
      const low = await staff("balcao", "customers.view"), page = await story(id, {}, low)
      assert.deepEqual(kinds((await story(id, { kinds: ["payments", "credit", "profile", "consent"] }, low)).rows), [])
      assert.ok(!page.rows.some(r => /Reservado/.test(r.detail)))
      assert.ok(!(await get<Profile>("customers/" + id, low)).notes.some(n => n.restricted))
      assert.equal((await get<Profile>("customers/" + id, low)).credit, null)
      assert.equal((await story(id, { search: "janela" })).rows.length, 1)
      assert.equal((await story(id, { search: first.number, kinds: ["orders"] })).rows[0].orderId, first.id)
      assert.equal((await story(id, { to: "2026-01-01" })).rows.length, 0)
      // Figures: enough data or nothing, and money only for who may see it.
      const stats = await get<CustomerStats>(`customers/${id}/stats`), hidden = await get<CustomerStats>(`customers/${id}/stats`, low)
      assert.deepEqual([stats.orders, stats.netCents, stats.ticketCents, stats.daysBetween, stats.pickup], [1, subtotal(), subtotal(), null, 1])
      assert.deepEqual([hidden.orders, hidden.netCents, hidden.ticketCents, hidden.contributionCents], [1, null, null, null])
      const nobody = await get<CustomerStats>(`customers/${await person("Sem Compras")}/stats`)
      assert.deepEqual([nobody.orders, nobody.ticketCents, nobody.lastOn, nobody.products], [0, null, null, []])
    })

    await t.test("tags one by one and in bulk, fixed lists and every rule", async () => {
      const g = await person("Gil Etiqueta"), h = await person("Hugo Etiqueta"), tag = await run("saveTag", { name: "Cliente frequente", tone: "ok", archived: false })
      await refused("saveTag", { name: "cliente FREQUENTE", tone: "ok", archived: false }, /Já existe/)
      await edit(g, { tagIds: [tag] })
      const fixed = await run("saveSegment", { name: "Lista da festa", rules: null })
      await run("setMembers", { id: fixed, add: [g, h], remove: [] })
      await refused("tagMany", { tagId: tag, segmentId: fixed, remove: false, expected: 5 }, /agora tem 2/)
      await run("tagMany", { tagId: tag, segmentId: fixed, remove: false, expected: 2 })
      assert.equal((await search({ tag })).total, 2)
      const ids = (tests: Test[], all = true) => membersOf(db, { all: true, groups: [{ all, items: tests }] })
      for (const s of suggestions) assert.ok(Array.isArray(await membersOf(db, s.rules)), s.name)
      const [f] = (await search({ search: "fabio historia" })).rows, product = x.plain[0]
      const cases: [Test, boolean][] = [[{ field: "registered", days: 1 }, true], [{ field: "purchases", min: 1, max: 1 }, true], [{ field: "purchases", min: 1, days: 1 }, true], [{ field: "purchases", max: 0 }, false], [{ field: "purchases", max: 0, days: 5 }, false], [{ field: "spent", min: subtotal() }, true], [{ field: "spent", min: subtotal() + 1, days: 9 }, false], [{ field: "ticket", max: subtotal() }, true],
        [{ field: "last", max: 0 }, true], [{ field: "last", min: 1 }, false], [{ field: "recovered", gap: 1, days: 1 }, false], [{ field: "product", in: [product.id] }, true], [{ field: "category", in: [product.category], days: 1 }, true], [{ field: "category", in: ["Nenhuma"] }, false], [{ field: "source", in: ["Counter"] }, true], [{ field: "type", in: ["Delivery"] }, false], [{ field: "method", in: ["pix"] }, true], [{ field: "method", in: ["credit"] }, false],
        [{ field: "area", in: ["default"] }, false], [{ field: "tier", in: ["ouro"] }, false], [{ field: "tag", in: [tag] }, false], [{ field: "consent", in: ["sms"] }, true], [{ field: "consent", in: ["whatsapp"] }, false], [{ field: "birthday" }, false], [{ field: "points", min: 1 }, true], [{ field: "points", min: 1, expiring: 3 }, false], [{ field: "cashback", min: 1 }, true], [{ field: "reward" }, false], [{ field: "coupon" }, false], [{ field: "enrolled" }, false]]
      for (const [rule, inside] of cases) {
        assert.equal((await ids([rule])).includes(f.id), inside, JSON.stringify(rule))
        assert.equal((await ids([{ ...rule, not: true }])).includes(f.id), !inside, "not " + JSON.stringify(rule))
        assert.deepEqual((await membersOf(db, { all: true, groups: [{ all: true, items: [rule] }] }, f.id)).length, inside ? 1 : 0, "one person " + rule.field)
      }
      const yes: Test = { field: "purchases", min: 1 }, no: Test = { field: "tag", in: [tag] }
      assert.deepEqual([(await ids([yes, no])).includes(f.id), (await ids([yes, no], false)).includes(f.id), (await ids([yes, no], false)).includes(g)], [false, true, true])
      const rules: SegmentRules = { all: false, groups: [{ all: true, items: [yes, { field: "consent", in: ["sms"] }] }, { all: true, items: [no] }] }
      assert.deepEqual((await membersOf(db, rules)).filter(id => [f.id, g, h].includes(id)).sort((a, b) => a - b), [f.id, g, h].sort((a, b) => a - b))
      const dynamic = await run("saveSegment", { name: "Festa ou SMS", rules }), list = await get<SegmentRow[]>("segments")
      assert.deepEqual([list.find(s => s.id === dynamic)!.dynamic, list.find(s => s.id === fixed)!.count], [true, 2])
      await refused("setMembers", { id: dynamic, add: [g], remove: [] }, /listas fixas/)
      await refused("saveSegment", { name: "Vazio", rules: { all: true, groups: [{ all: true, items: [{ field: "area", in: [] }] }] } }, /Complete/)
      await x.offer("promotion", "Do segmento", promotion({ kind: "amount", cents: 100, of: everyItem }, { trigger: "choice", rules: { all: true, groups: [{ all: true, items: [{ kind: "segment", in: [dynamic] }] }] } }))
      await refused("archiveSegment", { id: dynamic, version: 0, archived: true }, /usa este segmento/)
    })

    await t.test("permission is only what the customer said, and a withdrawal outlives imports", async () => {
      const id = await person("Iara Permissão")
      await finish({ customerId: id })
      await run("enroll", { customerId: id, enrolled: true })
      assert.deepEqual((await profile(id)).consents, [])
      await run("consent", { customerId: id, source: "counter", channels: [{ channel: "marketing", granted: true }] })
      await run("consent", { customerId: id, source: "message", channels: [{ channel: "marketing", granted: false }] })
      const { phone, consents } = await profile(id)
      assert.deepEqual([consents.length, consents[0].granted, consents[0].source], [1, false, "message"])
      assert.equal(await db.consent.count({ where: { customerId: id } }), 2, "both statements are kept")
      await importCustomers(Buffer.from(`Nome;Telefone\r\nIara Permissão;${phone}\r\nNova Importada;21944440001\r\n`), audit.actor, true)
      assert.equal((await profile(id)).consents[0].granted, false)
      const fresh = (await search({ search: "nova importada" })).rows[0]
      assert.deepEqual((await profile(fresh.id)).consents, [])
    })

    await t.test("a copy for the person, and removal that keeps the accounts", async () => {
      const id = await person("Júlia Remover", { email: "julia@exemplo.com", addresses: [home(5)] }), o = await finish({ customerId: id, part: { notes: "Entregar para Júlia" } })
      await run("addNote", { customerId: id, body: "Prefere Pix", restricted: false })
      const copy = await get<{ cadastro: { name: string }; pedidos: unknown[]; saldos: unknown[] }>(`customers/${id}/copy`)
      assert.deepEqual([copy.cadastro.name, copy.pedidos.length, copy.saldos.length > 0], ["Júlia Remover", 1, true])
      const open = await sold({ customerId: id })
      await refused("anonymize", { customerId: id, version: (await profile(id)).version, reason: "Pedido da titular" }, /pedidos em andamento/)
      assert.equal((await correct(open.id, { action: "cancel", shiftId: undefined, confirmed: undefined })).status, 200)
      const money = await db.payment.aggregate({ _sum: { amount: true } }), was = await profile(id)
      await refused("anonymize", { customerId: id, version: 0, reason: "Pedido da titular" }, /outra tela/)
      await run("anonymize", { customerId: id, version: (await profile(id)).version, reason: "Pedido da titular" })
      const left: string[] = []
      for (const { name } of await db.$queryRaw<{ name: string }[]>`SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'`)
        for (const { row } of await db.$queryRawUnsafe<{ row: string }[]>(`SELECT t::text AS row FROM "${name}" t WHERE t::text ILIKE ANY(ARRAY['%júlia%', '%julia%', '%${was.phone}%', '%Rua Fictícia, 5%'])`)) left.push(name + ": " + row.slice(0, 300))
      assert.deepEqual(left, [], "nothing in any table names the person")
      assert.deepEqual((await db.payment.aggregate({ _sum: { amount: true } }))._sum.amount, money._sum.amount)
      assert.equal((await db.order.findUniqueOrThrow({ where: { id: o.id }, include: { lines: true } })).lines.length, 1)
      assert.equal((await search({ search: "removido" })).total, 0)
      await refused("anonymize", { customerId: id, version: (await db.customer.findUniqueOrThrow({ where: { id } })).version, reason: "De novo" }, /outra tela/)
      const owing = await person("Kátia Devedora")
      await call("POST", "credit", boss, { customerId: owing, action: "terms", limit: "500", dueDays: 30 })
      await finish({ customerId: owing }, "fiado")
      await refused("anonymize", { customerId: owing, version: (await profile(owing)).version, reason: "Pedido" }, /fiado em aberto/)
    })
    assert.ok(program && back && randomUUID())
  } finally { await x.close() }
})
const config = { guard: {}, marginPercent: null, marginHard: false, dailyBudget: null, manualPercent: 1_000, policy: "Aceito receber ofertas do Primos. v1", printOffers: true, printPoints: false, activeDays: 30, recoveredDays: 60, maxMessagesPerMonth: 4, rfm: { days: 180, recent: 30, stale: 90, often: 4, spentCents: 30_000, minimum: 20 } }
