import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

// Run against a fresh, migrated verify_ database with PRIMOS_TEST=1 and the PostgreSQL tools on PATH.
// Copies go to a temporary folder instead of data/backups.
const home = process.env.PRIMOS_HOME = mkdtempSync(join(tmpdir(), "primos-data-"))
const { db } = await import("../server/db.ts")
const { createApp } = await import("../server/http/app.ts")
const { roleByName } = await import("../server/manager.ts")
const { clearInterrupted, copyRecord, createBackup, inspectBackup, listBackups } = await import("../server/backups.ts")
const { checkBackups, dailyBackup, dailyFailed, replaceData, undoInterrupted } = await import("../server/restore.ts")
const { saveSettings, settingValues } = await import("../server/settings.ts")
const { outsideStatus, removeOutside, sendOutside, setOutside } = await import("../server/outside.ts")
const { checkout, enroll, isolated, manager, setup } = await import("./operations.ts")

type Headers = Record<string, string>
const from = (remoteAddress: string) => ({ incoming: { socket: { remoteAddress } } })
const app = createApp({ demo: true, tls: true, checkDatabase: async () => {} })
const get = (path: string, headers: Headers, address = "127.0.0.1") => app.request("/api/" + path, { headers }, from(address))
const post = (path: string, headers: Headers, body?: BodyInit, address = "127.0.0.1", target = app) =>
  target.request("/api/" + path, { method: "POST", headers, body }, from(address))
async function login(name: string, secret: string, device?: Headers) {
  const credential = device ?? await enroll()
  const response = await post("session", credential, JSON.stringify({ login: name, secret }))
  assert.equal(response.status, 200)
  return { ...credential, "x-staff-session": (await response.json()).token }
}
const sql = (text: string) => db.$executeRawUnsafe(text)
const reply = async (response: Response, status: number) => {
  const text = await response.text()
  assert.equal(response.status, status, text)
  return JSON.parse(text)
}

test("copies, restore, exports and customer import", { skip: !isolated }, async t => {
  const secret = await setup()
  let staff = await login(manager.login, secret)
  const device = { authorization: staff.authorization }
  const restore = (name: string) => post("data/restore", staff, JSON.stringify({ name }))
  try {
    await t.test("only the data permission on the server computer can use it", async () => {
      const account = await reply(await post("manager", staff, JSON.stringify({ action: "add", login: "caixa", roleId: await roleByName("Caixa") })), 200)
      const cashier = await login("caixa", account.secret)
      assert.equal((await get("data", cashier)).status, 403)
      assert.equal((await post("data/backup", cashier)).status, 403)
      assert.equal((await post("data/backup/schedule", cashier, '{"mode":"daily"}')).status, 403)
      assert.equal((await post("data/backup/rehearse", cashier, "{}")).status, 403)
      assert.equal((await post("data/backup/rehearse", staff, '{"name":"other.dump"}')).status, 400)
      assert.equal((await (await get("data", staff, "192.168.1.20")).json()).local, false)
      for (const path of ["data/backup", "data/backup/schedule", "data/backup/rehearse", "data/outside", "data/outside/send", "data/outside/remove", "data/backup/import", "data/restore", "data/customers"])
        assert.equal((await post(path, staff, "{}", "192.168.1.20")).status, 403, path)
      for (const path of ["data/backup/file?name=x", "data/restore?name=x", "data/export?name=menu&from=2026-01-01&to=2026-01-01"])
        assert.equal((await get(path, staff, "192.168.1.20")).status, 403, path)
      for (const name of ["../settings.key", "C:\\x.dump", "nada.dump"])
        assert.equal((await get("data/backup/file?" + new URLSearchParams({ name }), staff)).status, 409, name)
    })

    await t.test("automatic schedule is strict, local to this computer and never activates a demo", async () => {
      const save = (value: object) => post("data/backup/schedule", staff, JSON.stringify(value))
      const view = async () => reply(await get("data", staff), 200)
      const window = { mode: "window", start: "18:30", end: "01:15" }
      assert.deepEqual((await view()).schedule, { mode: "hourly" })
      for (const bad of [{}, { mode: "off" }, { mode: "daily", folder: "x" }, { ...window, end: "24:00" },
        { ...window, start: "9:00" }, { ...window, start: window.end }, { ...window, end: "03:00:30" }])
        assert.equal((await save(bad)).status, 400)
      assert.equal((await reply(await save(window), 200)).daily, false)
      assert.deepEqual((await view()).schedule, window)
      const file = readdirSync(home).find(name => name.endsWith("-horarios.json"))!
      writeFileSync(join(home, file), "{")
      const damaged = await view()
      assert.deepEqual(damaged.schedule, { mode: "daily" })
      assert.equal(damaged.health.scheduleDamaged, true)
      assert.equal((await reply(await save({ mode: "hourly" }), 200)).health.scheduleDamaged, undefined)
    })

    const sold = await checkout()
    await db.customer.create({ data: { name: "Ana", searchName: "ana", phone: "11987654321", actor: "gerente", addresses: [] } })
    const revoked = await enroll()
    await db.printer.create({ data: { id: 900, name: "Teste" } })
    for (const status of ["pending", "sending", "sent"])
      await db.printJob.create({ data: { event: status, kind: "test", label: status, content: "x", printerId: 900, target: "virtual", status } })
    const agent = await db.printAgent.create({ data: { name: "PC", tokenHash: "old" } })
    const [copy] = (await reply(await post("data/backup", staff), 200)).copies
    const orders = await db.order.count()
    const by = { actor: "gerente", deviceId: "x" }

    await t.test("a rehearsal verifies a fresh copy and never replaces live orders, sessions or print jobs", async () => {
      const before = await db.printJob.findMany({ orderBy: { id: "asc" } })
      const view = await reply(await post("data/backup/rehearse", staff, "{}"), 200)
      assert.equal(view.rehearsal.result, "passed")
      assert.equal(view.rehearsal.lastSuccess, view.rehearsal.at)
      assert.equal((await reply(await get("data", staff), 200)).rehearsal.lastSuccess, view.rehearsal.at)
      assert.equal(await db.order.count(), orders)
      assert.deepEqual(await db.printJob.findMany({ orderBy: { id: "asc" } }), before)
      assert.ok(!readdirSync(join(home, "backups")).some(name => name.startsWith("ensaio-")))
      const { rehearsalDue, rehearsalStatus, rehearse, clearRehearsals } = await import("../server/rehearsal.ts")
      assert.equal(rehearsalDue(Date.now()), false)
      assert.equal(rehearsalDue(Date.now() + 8 * 86_400_000), true)
      await rehearse(join(home, "missing.dump"))
      assert.equal(rehearsalStatus()?.result, "failed")
      assert.equal(rehearsalStatus()?.lastSuccess, view.rehearsal.at)
      assert.equal(rehearsalDue(Date.now()), true)
      const prefix = join(home, "backups", "ensaio-" + copy.name.replace(/\d{8}-\d{6}\.dump$/, ""))
      const interrupted = mkdtempSync(prefix), unrelated = mkdtempSync(prefix)
      writeFileSync(join(interrupted, ".primos-rehearsal"), "")
      writeFileSync(join(interrupted, "password"), "teste")
      await clearRehearsals()
      assert.equal(existsSync(interrupted), false)
      assert.equal(existsSync(unrelated), true)
      rmdirSync(unrelated)
    })

    await t.test("a restore keeps this computer's address and keys, and never takes an address from the copy", async () => {
      const again = async (name: string) => {
        await reply(await restore(name), 200)
        staff = await login(manager.login, secret, device)
        return settingValues()
      }
      const address = { NETWORK_DOMAIN: "caixa.exemplo.com.br", NETWORK_ADAPTER: "Ethernet", CLOUDFLARE_TOKEN: "token-ficticio-deste-computador-1", COURIER_DOMAIN: "entregas.exemplo.com.br" }
      await saveSettings(address, by)
      assert.deepEqual(await again(copy.name), address, "a copy without settings")

      await saveSettings({ NETWORK_DOMAIN: "outro.exemplo.com.br", COURIER_DOMAIN: null, GOOGLE_MAPS_API_KEY: "chave-da-copia-ficticia-1", GOOGLE_GEOCODER_DAILY_LIMIT: "50" }, by)
      const other = await createBackup("outra")
      await saveSettings({ ...address, GOOGLE_MAPS_API_KEY: "chave-deste-computador-1", GOOGLE_GEOCODER_DAILY_LIMIT: null }, by)
      assert.deepEqual(await again(other.name), { ...address, GOOGLE_MAPS_API_KEY: "chave-deste-computador-1", GOOGLE_GEOCODER_DAILY_LIMIT: "50" })

      await db.setting.deleteMany()
      assert.deepEqual(await again(other.name), { GOOGLE_MAPS_API_KEY: "chave-da-copia-ficticia-1", GOOGLE_GEOCODER_DAILY_LIMIT: "50" }, "a computer with no address stays without one")
      await db.setting.deleteMany()
    })

    await t.test("a restore replaces the data, keeps current devices and revocations, and saves the previous data", async () => {
      assert.deepEqual((await inspectBackup(join(home, "backups", copy.name))).logins.sort(), ["caixa", "gerente"])
      await checkout()
      await db.customer.deleteMany()
      await db.device.deleteMany({ where: { tokenHash: { notIn: (await db.device.findMany()).map(d => d.tokenHash).slice(0, -1) } } })
      await db.printAgent.update({ where: { id: agent.id }, data: { tokenHash: "replaced" } })
      const later = await enroll({ station: "Grill" })
      await db.station.create({ data: { id: "st-novo", name: "Montagem", position: 9 } })
      const orphan = await enroll({ station: "st-novo" })
      const mixed = await enroll({ station: "st-novo", otherStations: ["Grill", "Fryer"] })
      const preview = await reply(await get("data/restore?" + new URLSearchParams({ name: copy.name }), staff), 200)
      assert.deepEqual([preview.copy.orders, preview.current.orders, preview.copy.customers, preview.current.customers], [orders, orders + 1, 1, 0])

      const running = restore(copy.name)
      let refused = 0
      const probe = setInterval(async () => { if ((await get("health", {})).status === 503) refused++ }, 20)
      const result = await running
      clearInterval(probe)
      await reply(result, 200)
      assert.ok(refused > 0, "other requests are refused meanwhile")

      assert.equal(await db.order.count(), orders)
      assert.equal((await db.order.findUniqueOrThrow({ where: { id: sold.id } })).status, "completed")
      assert.equal(await db.customer.count(), 1)
      assert.equal(await db.staffSession.count(), 0)
      assert.equal((await get("queue", staff)).status, 428, "everyone signs in again")
      assert.equal((await get("queue", revoked)).status, 401, "a revoked device stays out")
      assert.equal((await get("queue", later)).status, 200, "a screen registered after the copy still works")
      assert.equal((await get("queue", orphan)).status, 401, "a screen of a station missing in the copy is set up again")
      const kept = await (await get("queue", mixed)).json()
      assert.deepEqual([kept.station, kept.otherStations], ["Grill", ["Fryer"]], "a screen keeps the stations the copy has")
      assert.equal((await db.printAgent.findUniqueOrThrow({ where: { id: agent.id } })).tokenHash, "replaced")
      assert.deepEqual((await db.printJob.findMany({ where: { printerId: 900 }, orderBy: { id: "asc" } })).map(j => j.status), ["uncertain", "uncertain", "sent"])
      assert.equal((await db.managementEvent.findFirstOrThrow({ orderBy: { id: "desc" } })).action, "Dados restaurados")
      const safety = listBackups().find(item => item.kind === "safety")!
      assert.equal((await inspectBackup(join(home, "backups", safety.name))).orders, orders + 1)
      staff = await login(manager.login, secret, device)
      await checkout()
    })

    await t.test("a restore opens no link to the store again, and keeps which order came from which chat", async () => {
      const at = new Date(), expiresAt = new Date(+at + 7_200_000), chats = await Promise.all(["1", "2", "3", "4"].map(n => db.waChat.create({ data: { account: "conta", phone: "+551190000030" + n } })))
      const online = await db.onlineOrder.create({ data: { id: "pedido-da-loja", tokenHash: "pedido", digest: "", code: "ABCDE", state: "rejected", startedInWhatsApp: true, orderType: "Pickup", details: {}, totalCents: 100, menuVersion: 1, storeVersion: 1, promisedAt: at, deadline: at } })
      const base = { cart: [], cartRevision: "x", createdAt: at, expiresAt }, opened = { browserHash: "navegador", claimedAt: at }
      await db.waStoreSession.createMany({ data: [
        { ...base, id: "convite", chatId: chats[0].id, tokenHash: "a" }, { ...base, ...opened, id: "aberto", chatId: chats[1].id, tokenHash: "b", state: "claimed" },
        { ...base, ...opened, id: "devolvido", chatId: chats[2].id, tokenHash: "c", state: "returned", returned: [], returnKey: "chave", returnDigest: "y", continueAt: at },
        { ...base, ...opened, id: "enviado", chatId: chats[3].id, tokenHash: "d", state: "submitted", onlineId: online.id }] })
      await reply(await restore((await createBackup("convites")).name), 200)
      assert.deepEqual((await db.waStoreSession.findMany()).map(s => [s.id, s.browserHash, s.cart, s.continueAt, s.onlineId]), [["enviado", null, null, null, online.id]])
      assert.equal((await db.onlineOrder.findUniqueOrThrow({ where: { id: online.id } })).startedInWhatsApp, true)
      await db.waChat.deleteMany({ where: { account: "conta" } }); await db.onlineOrder.delete({ where: { id: online.id } })
      staff = await login(manager.login, secret, device)
    })

    await t.test("a copy downloads, imports back and unknown files are refused", async () => {
      const file = await get("data/backup/file?" + new URLSearchParams({ name: copy.name }), staff)
      const bytes = Buffer.from(await file.arrayBuffer())
      assert.deepEqual(bytes, readFileSync(join(home, "backups", copy.name)))
      const saved = await inspectBackup(join(home, "backups", copy.name))
      assert.ok(saved.savedAt, "read pg_restore's archive timestamp instead of dating the backup at import time")
      const imported = await reply(await post("data/backup/import", staff, bytes), 200)
      const entry = imported.copies.find((item: { name: string }) => item.name === imported.name)
      assert.equal(entry.kind, "imported")
      assert.ok(Math.abs(Date.parse(entry.createdAt) - Date.parse(copy.createdAt)) < 60_000)
      for (const bad of [Buffer.from("não é uma cópia"), bytes.subarray(0, bytes.length / 2)])
        assert.equal((await post("data/backup/import", staff, bad)).status, 409)
      assert.ok(!readdirSync(join(home, "backups")).some(name => name.endsWith(".part")))
    })

    await t.test("copies with functions, from newer versions or of another kind of base are refused", async () => {
      await sql("CREATE FUNCTION public.surprise() RETURNS int LANGUAGE sql AS 'SELECT 1'")
      const withFunction = await createBackup("funcao")
      await sql("DROP FUNCTION public.surprise()")
      assert.equal((await restore(withFunction.name)).status, 409)
      await sql(`INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name) VALUES ('x', 'x', now(), '999999999999_future')`)
      const newer = await createBackup("nova")
      await sql(`DELETE FROM "_prisma_migrations" WHERE id = 'x'`)
      assert.match((await reply(await restore(newer.name), 409)).error, /versão mais nova/)
      const real = createApp({ demo: false, tls: true, checkDatabase: async () => {} })
      assert.match((await reply(await post("data/restore", staff, JSON.stringify({ name: copy.name }), "127.0.0.1", real), 409)).error, /demonstração/)
      assert.equal((await get("data", staff)).status, 200, "the service keeps running")
    })

    await t.test("an older copy is migrated, and one that cannot be migrated leaves the data as it was", async () => {
      // One that creates tables, so it cannot run twice.
      const last = "202612220040_payment_methods"
      const undo = `DELETE FROM "_prisma_migrations" WHERE migration_name = '${last}'`
      const [saved] = await db.$queryRaw<object[]>`SELECT row_to_json(m) AS row FROM "_prisma_migrations" m WHERE migration_name = ${last}`
      // Recorded as missing while its tables exist, so applying it again fails.
      await sql(undo)
      const broken = await createBackup("quebrada")
      await db.$executeRaw`INSERT INTO "_prisma_migrations" SELECT * FROM jsonb_populate_record(NULL::"_prisma_migrations", ${JSON.stringify((saved as { row: object }).row)}::jsonb)`
      const before = await db.order.count()
      assert.match((await reply(await restore(broken.name), 409)).error, /anteriores foram mantidos/)
      assert.equal(await db.order.count(), before)
      assert.equal((await get("data", staff)).status, 200, "the session survives a refused restore")

      // Back to the station enum, as in copies made before stations became rows. Undoes that migration and the later ones.
      await sql(`DELETE FROM "_prisma_migrations" WHERE migration_name >= '202612210023_stations'`)
      // The online store out. Its channel stays in the type, which PostgreSQL cannot shrink.
      await sql(`DO $$ BEGIN
        DROP TABLE "StoreState", "StoreVersion", "StoreImage", "StoreImageFile", "OnlineOrder", "OnlineEvent", "StoreAccount", "StorePasskey", "StoreSession", "StoreEmailCode", "StoreLinkCode", "StoreTable", "TableVisit", "TableCall", "StoreLink", "StoreCount", "OrderFeedback", "StorePush" CASCADE;
        DROP TYPE "OnlineState";
        DROP TABLE "WaStoreSession", "WaAnswer", "WaText", "WaCorrection", "WaDay", "WaAudit", "WaReceipt", "WaUsage", "WaOutbound", "WaQuote", "WaMessage", "WaChat", "WaState"; DROP TYPE "WaChatState", "WaStoreSessionState";
        ALTER TABLE "Order" DROP COLUMN "awaitingPix";
      END $$`)
      // Customers and promotions out, with the one phone per profile there was.
      await sql(`DO $$ BEGIN
        DROP TABLE "WalletSplit", "WalletEntry", "BenefitUse", "RewardGrant", "Coupon", "OrderPricing", "OfferImage", "OfferVersion", "Offer", "Campaign", "SegmentMember", "Segment",
          "CustomerTag", "Tag", "CustomerPhone", "CustomerNote", "Consent", "TierEntry", "Referral", "CustomerMerge", "ReviewItem", "MessageTemplate", "CrmSettings", "CrmEvent" CASCADE;
        ALTER TABLE "Order" DROP COLUMN "discount", DROP COLUMN "feeDiscount", DROP COLUMN "cashback";
        DROP INDEX "one_profile_per_phone", "Customer_phone_idx";
        ALTER TABLE "Customer" DROP COLUMN "shared", DROP COLUMN "registeredAt", DROP COLUMN "business", DROP COLUMN "status", DROP COLUMN "preferredName", DROP COLUMN "whatsapp", DROP COLUMN "email",
          DROP COLUMN "birthDay", DROP COLUMN "birthMonth", DROP COLUMN "birthYear", DROP COLUMN "document", DROP COLUMN "origin", DROP COLUMN "preferredSource", DROP COLUMN "preferredMethod",
          DROP COLUMN "preferences", DROP COLUMN "referralCode", DROP COLUMN "enrolledAt", DROP COLUMN "mergedIntoId", DROP COLUMN "anonymizedAt";
        CREATE UNIQUE INDEX "Customer_phone_key" ON "Customer"("phone");
        DROP TYPE "CustomerStatus", "OfferKind", "OfferStatus", "CouponStatus", "UseState", "Currency", "ReferralState";
      END $$`)
      // The financial system out, with what it added to older tables.
      await sql(`DO $$ BEGIN
        DROP TABLE "FinanceCategory", "CostCenter", "FinanceEntry", "Bill", "BillSplit", "BillInstallment", "BillPayment", "BillRefund", 
          "BillSeries", "SupplierItem", "PurchaseOrder", "PurchaseOrderLine", "PurchaseReceipt", "PurchaseReceiptItem", 
          "SupplierReturn", "SupplierCredit", "Loan", "BankStatement", "StatementLine", "Reconciliation", "ReconciliationItem", 
          "BudgetTarget", "FinanceClosing", "FinanceSettings", "FinanceEvent", "FinanceFile" CASCADE;
        ALTER TABLE "Ingredient" DROP COLUMN "categoryId";
        ALTER TABLE "Purchase" DROP COLUMN billed;
        ALTER TABLE "PaymentAccount" DROP COLUMN kind;
        ALTER TABLE "Supplier" DROP COLUMN "address", DROP COLUMN "document", DROP COLUMN "email", DROP COLUMN "leadDays", DROP COLUMN "legalName", 
          DROP COLUMN "minimumOrder", DROP COLUMN "notes", DROP COLUMN "phone", DROP COLUMN "termDays", DROP COLUMN "whatsapp";
        DROP TYPE "AccountKind", "ResultLine", "CashClass", "EntryKind", "Frequency", "DayAdjust", "PurchaseStatus", "TargetKind";
      END $$`)
      // Payment methods back to the two enums, with only the three methods there were.
      await sql(`DO $$ BEGIN
        ALTER TABLE "Payment" DROP CONSTRAINT "valid_payment", DROP CONSTRAINT "payment_target", DROP CONSTRAINT "payment_fee";
        ALTER TABLE "Delivery" DROP CONSTRAINT "delivery_amounts";
        DROP TABLE "SettlementItem", "SettlementAdjustment", "Settlement", "CreditEntry", "CreditAccount", "Courtesy", "PaymentFee", "ChannelFee",
          "PaymentTerminalMethod", "PaymentTerminal", "PaymentPolicy", "PaymentMethod", "PaymentAccount" CASCADE;
        DROP INDEX "Payment_method_idx", "OrderCorrection_method_idx", "Order_preferredMethod_idx";
        CREATE TYPE "Method" AS ENUM ('cash', 'pix', 'card');
        CREATE TYPE "Collection" AS ENUM ('prepaid', 'cash', 'pix', 'card');
        ALTER TABLE "Payment" DROP COLUMN category, DROP COLUMN "methodName", DROP COLUMN "terminalId", DROP COLUMN "terminalName", DROP COLUMN "accountId",
          DROP COLUMN "accountName", DROP COLUMN "feePercent", DROP COLUMN "feeFixed", DROP COLUMN "feeRefundable", DROP COLUMN fee, DROP COLUMN net,
          DROP COLUMN "settlesOn", DROP COLUMN "customerId", ALTER COLUMN "orderId" SET NOT NULL, ALTER COLUMN method TYPE "Method" USING method::"Method";
        ALTER TABLE "OrderCorrection" DROP COLUMN "feeRefund", ALTER COLUMN method TYPE "Method" USING method::"Method";
        ALTER TABLE "Order" ALTER COLUMN "preferredMethod" TYPE "Method" USING "preferredMethod"::"Method";
        ALTER TABLE "Delivery" ALTER COLUMN collection TYPE "Collection" USING collection::"Collection";
        ALTER TABLE "CashShift" DROP COLUMN summary, DROP COLUMN kept, DROP COLUMN "keptBy", DROP COLUMN "differenceReason", DROP COLUMN "differenceBy";
        DROP TYPE "PaymentCategory"; DROP TYPE "CreditKind";
        ALTER TABLE "Payment" ADD CONSTRAINT "valid_payment" CHECK (amount >= 0 AND tendered >= amount AND (method = 'cash' OR tendered = amount));
        ALTER TABLE "Delivery" ADD CONSTRAINT "delivery_amounts" CHECK (fee >= 0 AND (tendered IS NULL OR (collection = 'cash' AND tendered >= 0)));
      END $$`)
      const money = () => db.$queryRaw`SELECT method::text, count(*)::int AS n, sum(amount)::text AS total FROM "Payment" GROUP BY 1 ORDER BY 1`
      const paid = await money()
      await sql('DROP TABLE "CashRequest"')
      await sql('ALTER TABLE "Payment" DROP COLUMN "replacesId"')
      await sql('DROP TABLE "CourierAction", "OrderDraft", "MenuShortcut"')
      await sql('ALTER TABLE "Device" DROP COLUMN "otherStations", DROP COLUMN "outside", DROP COLUMN "outsideLogin", DROP COLUMN "lastSeenAt"')
      await sql('ALTER TABLE "PrintAgent" DROP COLUMN "lastSeenAt"')
      await sql('ALTER TABLE "ServiceState" DROP COLUMN "stockCoverage"')
      await sql('ALTER TABLE "Ingredient" DROP COLUMN "coverageDays"')
      await sql('ALTER TABLE "Ingredient" DROP COLUMN "recipeYield"')
      await sql('ALTER TABLE "StockMovement" DROP COLUMN "productionId", DROP COLUMN value')
      await sql('DROP TABLE "RecipePart", "Production"')
      await sql('DROP TABLE "PixRefund", "PixCharge", "MachineCharge"')
      await sql('DROP TYPE "MachineChargeState"')
      await sql('DROP TYPE "PixRefundState"')
      await sql('ALTER TABLE "ServiceState" DROP COLUMN "paperKitchen"')
      await sql('DROP TYPE "PixChargeState"')
      await sql('DROP TABLE "StockCountLine", "StockCount"')
      await sql('ALTER TABLE "StockMovement" DROP COLUMN "expiresOn"')
      await sql('DROP INDEX "StockMovement_createdAt_idx"')
      await sql('ALTER TABLE "Printer" DROP COLUMN "orderTypes", DROP COLUMN joined')
      await sql('ALTER TABLE "PrintJob" DROP COLUMN stations, DROP COLUMN revision')
      await sql(`DO $$ BEGIN
        ALTER TABLE "StationTaskEvent" DROP CONSTRAINT "StationTaskEvent_orderId_station_fkey";
        ALTER TABLE "Ingredient" ALTER COLUMN "highlightStations" DROP DEFAULT;
        DROP TABLE "Station" CASCADE;
        CREATE TYPE "Station" AS ENUM ('Grill', 'Fryer', 'Drinks', 'HotDog', 'Pizza', 'Packing');
        ALTER TABLE "Device" ALTER COLUMN station TYPE "Station" USING station::"Station";
        ALTER TABLE "OrderLine" ALTER COLUMN stations TYPE "Station"[] USING stations::"Station"[];
        ALTER TABLE "StationTask" ALTER COLUMN station TYPE "Station" USING station::"Station";
        ALTER TABLE "StationTaskEvent" ALTER COLUMN station TYPE "Station" USING station::"Station";
        ALTER TABLE "Ingredient" ALTER COLUMN "highlightStations" TYPE "Station"[] USING "highlightStations"::"Station"[];
        ALTER TABLE "Ingredient" ALTER COLUMN "highlightStations" SET DEFAULT ARRAY[]::"Station"[];
        ALTER TABLE "Printer" ALTER COLUMN stations TYPE "Station"[] USING stations::"Station"[];
        ALTER TABLE "PrintJob" ALTER COLUMN station TYPE "Station" USING station::"Station", DROP COLUMN qr;
        ALTER TABLE "StationTaskEvent" ADD CONSTRAINT "StationTaskEvent_orderId_station_fkey" FOREIGN KEY ("orderId", station)
          REFERENCES "StationTask"("orderId", station) ON DELETE CASCADE ON UPDATE CASCADE;
      END $$`)
      const older = await createBackup("antiga")
      // Only the copy is old. The running base goes back to the current version.
      execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { stdio: "ignore" })
      await db.$disconnect()
      await reply(await restore(older.name), 200)
      assert.equal(await db.station.count(), 6, "the missing table was created")
      assert.deepEqual(await money(), paid, "the copy's payments keep their methods and totals")
      assert.deepEqual((await db.paymentMethod.findMany({ where: { active: true }, orderBy: { position: "asc" } })).map(m => m.id), ["cash", "pix", "credit", "debit"])
      staff = await login(manager.login, secret, device)
    })

    await t.test("customers import new phones only and export back unchanged", async () => {
      const text = "Nome;Telefone;Endereço;Referência\r\nAna Outra;(11) 98765-4321;Rua A, 1;\r\nBeto;11 3333-4444;Rua B, 2;portão\r\nBeto;1133334444;Rua C, 3;\r\nSem DDD;99999999;;\r\n;11955554444;;"
      // Excel's plain CSV uses the Windows encoding.
      const file = Buffer.from(text, "latin1")
      const found = await reply(await post("data/customers", staff, file), 200)
      assert.deepEqual([found.added, found.existing, found.problems.map((p: { line: number }) => p.line)], [1, 1, [5, 6]])
      assert.equal(await db.customer.count(), 1, "checking saves nothing")
      assert.equal((await reply(await post("data/customers?save=1", staff, file), 200)).added, 1)
      const beto = await db.customer.findFirstOrThrow({ where: { phone: "1133334444" } })
      assert.deepEqual((beto.addresses as { label: string }[]).map(a => a.label), ["Casa", "Trabalho"])
      assert.equal((await db.customer.findFirstOrThrow({ where: { phone: "11987654321" } })).name, "Ana")
      assert.equal((await post("data/customers", staff, "a;b\n1;2")).status, 409)

      const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format()
      const csv = async (name: string) => Buffer.from(await (await get(`data/export?name=${name}&from=${day}&to=${day}`, staff)).arrayBuffer())
      const exported = await csv("customers")
      await db.customer.deleteMany({ where: { phone: "1133334444" } })
      await post("data/customers?save=1", staff, exported)
      assert.deepEqual((await db.customer.findFirstOrThrow({ where: { phone: "1133334444" } })).addresses, beto.addresses)
      assert.match((await csv("orders")).toString(), new RegExp(`${sold.number};.*Balcão;Levar;Concluído;Teste`))
      assert.match((await csv("payments")).toString(), new RegExp(`;${sold.number};Pix;`))
      assert.match((await csv("menu")).toString(), /Categoria;Produto/)
      assert.match((await csv("stock")).toString(), /Ingrediente;Unidade/)
      assert.equal((await get("data/export?name=orders&from=2026-02-01&to=2026-01-01", staff)).status, 400)
    })

    await t.test("encrypted copies outside open on a new computer with the password alone", async () => {
      const folder = join(home, "pendrive"), password = "café com açúcar"
      const outside = (path: string, body: object = {}) => post("data/outside" + path, staff, JSON.stringify(body))
      await saveSettings({ GOOGLE_MAPS_API_KEY: "chave-ficticia-de-teste-123", NETWORK_DOMAIN: "caixa.exemplo.com.br", CLOUDFLARE_TOKEN: "token-ficticio-do-outro-computador" }, by)
      await reply(await post("data/backup", staff), 200)
      assert.equal((await outside("", { folder, password: "curta" })).status, 400)
      assert.equal((await outside("", { folder })).status, 409, "the first time needs a password")
      assert.equal((await outside("", { folder: "relativa", password })).status, 409)
      const set = await reply(await outside("", { folder, password }), 200)
      assert.deepEqual([set.outside.folder, set.outside.failed, set.outside.sameDisk], [undefined, false, true])
      assert.equal(await db.managementEvent.count({ where: { OR: [{ target: folder }, { detail: { contains: folder } }] } }), 0)
      assert.ok(set.outside.sentAt)
      assert.ok(!JSON.stringify(set).includes(password) && !readFileSync(join(home, "outside.json"), "utf8").includes(password))
      const [sent, ...others] = readdirSync(folder)
      assert.match(sent, /^primos-[0-9a-f]{8}-verify_.*\.primos$/)
      assert.equal(others.length, 0)
      const bytes = readFileSync(join(folder, sent))
      assert.ok(!bytes.includes("PGDMP"))

      // A drive that is away is reported, never recreated, and catches up later.
      renameSync(folder, folder + "-fora")
      // Copies are named by the second. The next one needs a name of its own.
      await new Promise(done => setTimeout(done, 1000))
      const away = await reply(await post("data/backup", staff), 200)
      assert.equal(away.outside.failed, true)
      assert.equal(existsSync(folder), false)
      assert.equal((await outside("/send")).status, 409)
      renameSync(folder + "-fora", folder)
      const foreign = ["primos-00000000-verify-20200101-000000.primos", "notas.txt"]
      for (const name of foreign) writeFileSync(join(folder, name), "")
      const id = sent.slice(0, 16)
      for (let i = 10; i < 45; i++) writeFileSync(join(folder, `${id}verify-20200101-0000${i}.primos`), "")
      for (let i = 10; i < 45; i++) writeFileSync(join(folder, `${id}verify-20200101-0000${i}-hora.primos`), "")
      assert.equal((await reply(await outside("/send"), 200)).outside.failed, false)
      const now = readdirSync(folder)
      assert.equal(now.filter(name => name.startsWith(id) && !name.endsWith("-hora.primos")).length, 30)
      assert.equal(now.filter(name => name.endsWith("-hora.primos")).length, 24)
      assert.ok(foreign.every(name => now.includes(name)))
      await sendOutside()

      // An older copy held open by the program that syncs the folder must not turn a delivered copy into a failure.
      const stuck = join(folder, `${id}verify-20190101-000000.primos`)
      mkdirSync(stuck)
      // Left by a power cut while an earlier copy was being written.
      writeFileSync(join(folder, `${id}verify-20190102-000000.primos.part`), "")
      writeFileSync(join(folder, "primos-00000000-verify-20190102-000000.primos.part"), "")
      await new Promise(done => setTimeout(done, 1000))
      assert.equal((await reply(await post("data/backup", staff), 200)).outside.failed, false, "the new copy arrived")
      assert.ok(existsSync(stuck))
      assert.deepEqual(readdirSync(folder).filter(name => name.endsWith(".part")), ["primos-00000000-verify-20190102-000000.primos.part"], "only this computer's leftovers go")
      rmdirSync(stuck)

      // Half a file, as after a power cut: said out loud, and fixed by choosing the folder again.
      const saved = readFileSync(join(home, "outside.json"))
      writeFileSync(join(home, "outside.json"), saved.subarray(0, 40))
      const damaged = await reply(await get("data", staff), 200)
      assert.deepEqual([damaged.outside.failed, damaged.outside.folder], [true, undefined])
      assert.equal(outsideStatus(Date.now())?.failed, true)
      assert.equal((await outside("", { folder })).status, 409, "the password is needed again")
      assert.equal((await reply(await outside("", { folder, password }), 200)).outside.failed, false)
      writeFileSync(join(home, "outside.json"), saved)

      const send = (file: Buffer, secret?: string) => post("data/backup/import", { ...staff, ...(secret ? { "x-copy-password": encodeURIComponent(secret) } : {}) }, new Uint8Array(file))
      const changed = Buffer.from(bytes)
      changed[changed.length >> 1] ^= 1
      for (const [file, secret] of [[bytes, undefined], [bytes, "senha errada aqui"], [changed, password], [bytes.subarray(0, -9), password]] as const)
        assert.equal((await send(file, secret)).status, 409)
      assert.ok(!readdirSync(join(home, "backups")).some(name => /part|aberta/.test(name)))

      // The password a person remembers opens it, and everything in it comes back. A wrong one says so.
      assert.equal((await outside("/test", { password: "senha errada aqui" })).status, 409)
      const checked = await reply(await outside("/test", { password }), 200)
      assert.equal(checked.test.result, "passed")
      assert.ok(checked.health.outside.testedAt)
      assert.ok(!readdirSync(join(home, "backups")).some(name => name.includes("aberta")), "the plain copy is gone")
      assert.ok(!JSON.stringify(checked).includes(password))

      // Another computer: its own settings key and no destination.
      const oldKey = readFileSync(join(home, "settings.key"))
      rmSync(join(home, "settings.key"))
      await reply(await outside("/remove"), 200)
      assert.ok(readdirSync(folder).includes(sent), "turning it off keeps the files")
      await db.setting.deleteMany()
      const { name } = await reply(await send(bytes, password), 200)
      const before = listBackups()
      await reply(await restore(name), 409)
      await reply(await post("data/restore", staff, JSON.stringify({ name, singleServer: "yes" })), 400)
      assert.deepEqual(listBackups(), before)
      await reply(await post("data/restore", staff, JSON.stringify({ name, singleServer: true })), 200)
      assert.deepEqual(await settingValues(), { GOOGLE_MAPS_API_KEY: "chave-ficticia-de-teste-123" }, "the other computer's address stays with it")
      assert.notDeepEqual(readFileSync(join(home, "settings.key")), oldKey)
      staff = await login(manager.login, secret, device)
    })

    await t.test("each failure outside keeps the copies there, says what to do and is remembered", async () => {
      const folder = join(home, "unidade"), password = "senha fictícia longa"
      mkdirSync(folder)
      await setOutside(folder, password)
      await sendOutside()
      assert.deepEqual(readdirSync(folder), [], "no older copy is sent after a restore")
      await createBackup()
      await sendOutside()
      const [good] = readdirSync(folder), bytes = readFileSync(join(folder, good)), status = () => outsideStatus(Date.now())!
      let day = 0
      /** A copy newer than the last, without waiting for the next second. */
      const next = () => copyFileSync(join(home, "backups", copy.name), join(home, "backups", copy.name.replace(/\d{8}-\d{6}/, `209901${String(++day).padStart(2, "0")}-000000`)))
      async function fails(problem: string, message: RegExp, options: Parameters<typeof sendOutside>[0] = {}) {
        next()
        await assert.rejects(sendOutside(options), (error: Error) => {
          assert.match(error.message, message)
          assert.match(error.message, /cópia neste computador está salva/)
          assert.ok(!error.message.includes(folder) && !error.message.includes(password))
          return true
        })
        assert.deepEqual([status().failed, status().problem], [true, problem])
      }
      const intact = () => { assert.deepEqual(readdirSync(folder), [good], "no half file, and the earlier one stays"); assert.deepEqual(readFileSync(join(folder, good)), bytes) }
      await fails("space", /Falta espaço/, { free: async () => 1000 })
      intact()
      await fails("damaged", /não conferiu/, { written: part => { const file = readFileSync(part); file[file.length >> 1] ^= 1; writeFileSync(part, file) } })
      intact()
      await fails("damaged", /não conferiu/, { written: part => writeFileSync(part, readFileSync(part).subarray(0, 500)) })
      intact()
      const account = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`
      execFileSync("icacls", [folder, "/deny", account + ":(WD,AD)"], { stdio: "ignore" })
      try { await fails("denied", /permissão/) } finally { execFileSync("icacls", [folder, "/remove:d", account], { stdio: "ignore" }) }
      intact()
      // Pulled out while the copy was being written.
      await fails("missing", /Conecte a unidade/, { written: part => { rmSync(part); renameSync(folder, folder + "-fora") } })
      assert.equal(existsSync(folder), false, "a missing folder is never made again")
      renameSync(folder + "-fora", folder)
      intact()
      assert.equal(JSON.parse(readFileSync(join(home, "outside.json"), "utf8")).failure.problem, "missing", "a restart still knows")
      await sendOutside()
      assert.deepEqual([status().failed, status().problem, readdirSync(folder).length], [false, null, 2])
      for (let n = 1; n <= day; n++) rmSync(join(home, "backups", copy.name.replace(/\d{8}-\d{6}/, `209901${String(n).padStart(2, "0")}-000000`)))
      // As written before failures and tests were kept.
      const { failure: _, tested: _t, ...older } = JSON.parse(readFileSync(join(home, "outside.json"), "utf8"))
      writeFileSync(join(home, "outside.json"), JSON.stringify(older))
      assert.equal(status().failed, false)
      removeOutside()
    })

    await t.test("without room no copy starts, the earlier ones stay, and a restart still knows", async () => {
      const before = listBackups().map(item => item.name)
      await assert.rejects(createBackup("auto", async () => 100_000_000), /Falta espaço no disco/)
      assert.deepEqual(listBackups().map(item => item.name), before)
      assert.deepEqual([copyRecord().last?.problem, dailyFailed()], ["space", true])
      await createBackup("")
      assert.deepEqual([copyRecord().last?.problem, dailyFailed()], [null, true], "the daily copy is still missing")
    })

    await t.test("what a power cut left half done is removed, and nothing else", async () => {
      const folder = join(home, "backups"), before = readdirSync(folder)
      const prefix = copy.name.replace(/\d{8}-\d{6}\.dump$/, "")
      for (const name of [prefix + "20250101-000000-auto.dump.part", "importada.part", "importada.part.aberta"]) writeFileSync(join(folder, name), "dados")
      mkdirSync(join(folder, "restaurar-aB3xYz"))
      writeFileSync(join(folder, "restaurar-aB3xYz", "data.sql"), "dados")
      mkdirSync(join(folder, "leitura-aB3xYz"))
      const foreign = ["minhas-notas.part", "outra_base-20250101-000000.dump.part"]
      for (const name of foreign) writeFileSync(join(folder, name), "")
      clearInterrupted()
      assert.deepEqual(readdirSync(folder).sort(), [...before, ...foreign].sort())
      for (const name of foreign) rmSync(join(folder, name))
    })

    await t.test("one daily copy, and daily and manual copies are pruned apart", async () => {
      await dailyBackup()
      await dailyBackup()
      assert.equal(listBackups().filter(item => item.kind === "automatic").length, 1)
      const prefix = copy.name.replace(/\d{8}-\d{6}\.dump$/, "")
      for (let day = 10; day < 45; day++) writeFileSync(join(home, "backups", `${prefix}202501${String(day % 30 + 1).padStart(2, "0")}-0000${day}-auto.dump`), "")
      await dailyBackup(Date.now() + 86_400_000)
      const copies = listBackups()
      assert.equal(copies.filter(item => item.kind === "automatic").length, 30)
      assert.ok(copies.some(item => item.name === copy.name))
    })

    await t.test("hourly copies preserve daily history, record failures and send encrypted files", async t => {
      const tomorrow = new Date(Date.now() + 86400_000)
      tomorrow.setUTCHours(12, 0, 0, 0)
      t.mock.timers.enable({ apis: ["Date"], now: tomorrow })
      await dailyBackup()
      const daily = listBackups().filter(item => item.kind === "automatic")
      const prefix = copy.name.replace(/\d{8}-\d{6}\.dump$/, "")
      for (let i = 10; i < 40; i++) writeFileSync(join(home, "backups", `${prefix}20250101-0000${i}-hora.dump`), "")
      t.mock.timers.setTime(tomorrow.getTime() + 3600_000)
      await assert.rejects(createBackup("hora", async () => 1), /Falta espaço/)
      assert.equal(copyRecord().hourly?.problem, "space")
      const folder = join(home, "hora")
      await setOutside(folder, "senha fictícia longa")
      await checkBackups()
      const [saved] = listBackups()
      assert.equal(saved.kind, "hourly")
      t.mock.timers.setTime(Date.now() + 60_000)
      await checkBackups()
      assert.deepEqual(listBackups()[0], saved)
      assert.equal(copyRecord().hourly?.problem, null)
      assert.equal(listBackups().filter(item => item.kind === "hourly").length, 24)
      assert.deepEqual(listBackups().filter(item => item.kind === "automatic"), daily)
      const [sent, ...others] = readdirSync(folder)
      assert.equal(others.length, 0)
      assert.ok(sent.endsWith(saved.name.replace(".dump", ".primos")))
      assert.ok(!readFileSync(join(folder, sent)).includes("PGDMP"))
      removeOutside()
    })

    await t.test("a restore cut between its two halves is undone at the next start", async () => {
      const older = await createBackup("antes")
      await checkout()
      const now = await db.order.count(), screens = await db.device.count(), safety = await createBackup("antes-de-restaurar")
      // Copies are named by the second, and going back saves one more.
      await new Promise(done => setTimeout(done, 1000))
      await replaceData(older.file, true, safety.name)
      assert.deepEqual([await db.order.count(), await db.device.count()], [now - 1, 0], "the copy is in place, without this computer's screens")
      const copies = listBackups().length
      assert.equal(await undoInterrupted(), true)
      assert.equal(listBackups().length, copies + 1, "what was there is kept as well")
      assert.deepEqual([await db.order.count(), await db.device.count()], [now, screens])
      assert.equal((await db.managementEvent.findFirstOrThrow({ orderBy: { id: "desc" } })).action, "Restauração interrompida")
      assert.equal(await undoInterrupted(), false, "only once, or it would take back newer orders")
      // A finished one leaves nothing to undo.
      await reply(await restore(older.name), 200)
      assert.equal(await undoInterrupted(), false)
      staff = await login(manager.login, secret, device)
    })

    // Last: it leaves the database as a power cut right after the data was replaced would.
    await t.test("a restore cut short brings no address, session or old slip from the copy", async () => {
      await saveSettings({ NETWORK_DOMAIN: "copia.exemplo.com.br", COURIER_DOMAIN: "motoboy.exemplo.com.br", CLOUDFLARE_TOKEN: "token-ficticio-da-copia-12345", GOOGLE_MAPS_API_KEY: "chave-da-copia-ficticia-1" }, by)
      await db.printJob.create({ data: { event: "cut", kind: "test", label: "x", content: "x", printerId: 900, target: "virtual" } })
      const other = await createBackup("cortada")
      await replaceData(join(home, "backups", other.name), true)
      assert.deepEqual(await settingValues(), { GOOGLE_MAPS_API_KEY: "chave-da-copia-ficticia-1" })
      assert.deepEqual([await db.device.count(), await db.staffSession.count(), await db.printJob.count({ where: { status: "pending" } })], [0, 0, 0])
    })
  } finally {
    await db.$disconnect()
    rmSync(home, { recursive: true, force: true })
  }
})
