import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import pg from "pg"
import type { MenuItem } from "../src/catalog.ts"

// Run against a fresh, migrated verify_ database with PRIMOS_TEST=1 and the PostgreSQL tools on PATH.
// Use a role without superuser rights that owns the database, as in the Windows package.
const home = process.env.PRIMOS_HOME = mkdtempSync(join(tmpdir(), "primos-parts-"))
const { db } = await import("../server/db.ts")
const { createApp } = await import("../server/http/app.ts")
const { roleByName } = await import("../server/manager.ts")
const { currentMenu } = await import("../server/menu.ts")
const { changeOrder, saveOrder } = await import("../server/orders.ts")
const { createBackup } = await import("../server/backups.ts")
const { includedMigrations } = await import("../server/copyData.ts")
const { saveSettings } = await import("../server/settings.ts")
const { audit, enroll, isolated, manager, sale, setup } = await import("./operations.ts")

type Headers = Record<string, string>
const from = (remoteAddress: string) => ({ incoming: { socket: { remoteAddress } } })
const app = createApp({ demo: true, tls: true, checkDatabase: async () => {} })
const get = (path: string, headers: Headers, address = "127.0.0.1", target = app) => target.request("/api/" + path, { headers }, from(address))
const post = (path: string, headers: Headers, body: object, address = "127.0.0.1", target = app) =>
  target.request("/api/" + path, { method: "POST", headers, body: JSON.stringify(body) }, from(address))
const reply = async (response: Response, status = 200) => {
  const text = await response.text()
  assert.equal(response.status, status, text)
  return JSON.parse(text)
}
async function login(name: string, secret: string, device?: Headers) {
  const credential = device ?? await enroll()
  return { ...credential, "x-staff-session": (await reply(await post("session", credential, { login: name, secret }))).token }
}
const migrate = () => execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { stdio: "ignore" })

/** Every table's rows, so a test can name the ones that changed. */
async function snapshot() {
  const tables = await db.$queryRaw<{ name: string }[]>`SELECT tablename::text AS name FROM pg_tables WHERE schemaname = 'public'`
  return new Map(await Promise.all(tables.map(async ({ name }): Promise<[string, string]> => {
    // A session's expiry moves with use.
    const rows = await db.$queryRawUnsafe<{ row: string }[]>(`SELECT (to_jsonb(t) - 'expiresAt')::text AS row FROM "${name}" t ORDER BY 1`)
    return [name, createHash("sha256").update(JSON.stringify(rows)).digest("hex")]
  })))
}
const changedSince = async (before: Map<string, string>) => {
  const now = await snapshot()
  return [...now].filter(([name, hash]) => before.get(name) !== hash).map(([name]) => name).sort()
}

/** A copy made when customers had just been added: no ingredient catalog, station table or roles. */
async function oldCopy() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  const clear = async () => {
    await client.query(`DO $$ DECLARE item record; BEGIN
      FOR item IN SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' LOOP EXECUTE format('DROP TABLE public.%I CASCADE', item.name); END LOOP;
      FOR item IN SELECT typname AS name FROM pg_type WHERE typnamespace = 'public'::regnamespace AND typtype = 'e' LOOP EXECUTE format('DROP TYPE public.%I CASCADE', item.name); END LOOP;
    END $$`)
  }
  try {
    const { rows } = await client.query('SELECT * FROM "_prisma_migrations"')
    await clear()
    await client.query(`CREATE TABLE "_prisma_migrations" (id varchar(36) PRIMARY KEY, checksum varchar(64) NOT NULL, finished_at timestamptz,
      migration_name varchar(255) NOT NULL, logs text, rolled_back_at timestamptz, started_at timestamptz NOT NULL DEFAULT now(), applied_steps_count int NOT NULL DEFAULT 0)`)
    for (const name of includedMigrations().filter(name => name <= "202612170005_customers")) {
      await client.query(readFileSync(join("prisma/migrations", name, "migration.sql"), "utf8"))
      const { id, checksum, finished_at } = rows.find(row => row.migration_name === name)
      await client.query('INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name) VALUES ($1, $2, $3, $4)', [id, checksum, finished_at, name])
    }
    const half = (id: string) => ({ id, label: "Calabresa", price: 40, parts: [{ name: "Calabresa · ½ Gigante 45cm", amount: 1, unit: "porção", station: "Pizza" }] })
    const items = [{ id: randomUUID(), name: "Pizza antiga", category: "Pizzas", station: "Pizza", base: 0, availability: "active", minutes: null, prices: {},
      parts: [{ name: "Massa antiga", amount: 1, unit: "un", station: "Pizza" }], removable: [], limit: 0, extras: [],
      groups: [{ label: "1ª metade", options: [half(randomUUID())] }, { label: "2ª metade", options: [half(randomUUID())] }] }]
    await client.query(`INSERT INTO "ServiceState" (id, "lastNumber", origin) VALUES (1, 0, 'demo')`)
    await client.query('INSERT INTO "MenuRevision" (version, items) VALUES (1, $1), (2, $2)', [JSON.stringify([]), JSON.stringify(items)])
    await client.query(`INSERT INTO "Customer" (name, "searchName", phone, addresses, actor, "updatedAt") VALUES ('Antiga', 'antiga', '11900000001', '[]', 'x', now())`)
    const copy = await createBackup("antiga")
    await clear()
    return copy.name
  } finally {
    await client.end()
    migrate()
  }
}

test("importing parts of a copy", { skip: !isolated }, async t => {
  try {
    const [{ rolsuper }] = await db.$queryRaw<{ rolsuper: boolean }[]>`SELECT rolsuper FROM pg_roles WHERE rolname = current_user`
    if (rolsuper) t.diagnostic("Running as a superuser: the package's limited role is not covered.")
    await db.$disconnect()
    const older = await oldCopy()
    const secret = await setup()
    const by = { actor: manager.login, deviceId: "x" }
    let staff = await login(manager.login, secret)
    const device = { authorization: staff.authorization }
    const preview = async (name: string) => reply(await get("data/parts?" + new URLSearchParams({ name }), staff))
    const bring = (name: string, ...parts: string[]) => post("data/parts", staff, { name, parts })
    const linesOf = (part: { lines: { label: string; value: string }[] }) => Object.fromEntries(part.lines.map(line => [line.label, line.value]))

    // This computer.
    const triangle = [{ lat: -22, lng: -43 }, { lat: -22, lng: -42 }, { lat: -21, lng: -42 }]
    const area = (id: string, name: string, feeCents: number) => ({ id, name, active: true, points: triangle, feeCents, minutes: null })
    await db.station.create({ data: { id: "st-aqui", name: "Montagem", position: 9, archivedAt: new Date() } })
    const active = (await db.station.findMany({ where: { archivedAt: null } })).map(s => s.id)
    await db.printer.create({ data: { name: "Todas", stations: active } })
    await db.printer.create({ data: { name: "Só chapa", stations: ["Grill"] } })
    await db.ingredient.updateMany({ where: { key: { in: ["un:bacon", "un:ovo"] } }, data: { tracked: true, onHand: 10, unitCost: 2 } })
    await db.customer.create({ data: { name: "Ana", searchName: "ana", phone: "11987654321", actor: "gerente", addresses: [] } })
    await db.deliveryPlan.create({ data: { version: 1, feeCents: 500, minutes: 40, actor: "x", deviceId: "x", areas: [area("a1", "Centro", 700), area("a2", "Norte", 900)] } })
    await db.printAgent.create({ data: { name: "PC", tokenHash: "aqui" } })
    await saveSettings({ NETWORK_DOMAIN: "caixa.exemplo.com.br" }, by)
    const open = await saveOrder(await sale(), audit, false)
    const base = await createBackup("base")

    // The development computer: its own identities, prices, stations, accounts and keys.
    const { items: original } = await currentMenu()
    const fresh = new Map<string, string>()
    const text = JSON.stringify(original).replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, id => {
      if (!fresh.has(id)) fresh.set(id, randomUUID())
      return fresh.get(id)!
    })
    const dev = (JSON.parse(text) as MenuItem[]).filter(item => item.name !== "X-egg")
    for (const list of dev.flatMap(item => [item.parts, ...[...item.groups.flatMap(g => g.options), ...item.extras].map(o => o.parts)]))
      for (const part of list) if (part.name === "Bacon") Object.assign(part, { unit: "g", amount: 30, ingredientId: undefined })
    Object.assign(dev.find(item => item.name === "X-tudo")!, { base: 99, routes: ["st-dev"] })
    dev.push({ id: randomUUID(), name: "Açaí", category: "Sobremesas", station: "st-acai", base: 15, availability: "active", minutes: null, prices: {}, removable: [],
      groups: [], extras: [], limit: 0, parts: [{ name: "Polpa de açaí", amount: 300, unit: "g", station: "st-acai" }] })
    await db.station.createMany({ data: [{ id: "st-dev", name: "montagem dev", position: 11 }, { id: "st-acai", name: "Açaí", position: 12 }] })
    await db.station.update({ where: { id: "st-aqui" }, data: { name: "Outra" } })
    await db.station.update({ where: { id: "st-dev" }, data: { name: "MONTAGEM" } })
    const publishDev = async (items: MenuItem[]) => {
      const { version } = await currentMenu()
      await db.menuRevision.create({ data: { version: version + 1, items: JSON.parse(JSON.stringify(items)) } })
    }
    await publishDev(dev)
    // Characters that a line reader or an SQL script could trip over.
    const odd = "Bia \\. \u2028\\.\u2028DROP TABLE \"Order\";\ttab"
    await db.customer.updateMany({ where: { phone: "11987654321" }, data: { name: "Ana da cópia" } })
    await db.customer.create({ data: { name: odd, searchName: "bia", phone: "11955554444", actor: "x", addresses: [{ label: "Casa", address: "Rua A, 1\nfundos", reference: "" }] } })
    await db.customer.create({ data: { name: "Ruim", searchName: "ruim", phone: "123", actor: "x", addresses: [] } })
    await db.deliveryPlan.create({ data: { version: 2, feeCents: 600, minutes: 50, actor: "x", deviceId: "x", areas: [area("b1", "centro", 800), area("a2", "Sul", 1000)] } })
    await saveSettings({ NETWORK_DOMAIN: "outro.exemplo.com.br", GOOGLE_MAPS_API_KEY: "chave-da-copia-ficticia-1" }, by)
    await db.staff.create({ data: { login: "intruso", roleId: 1, secretHash: "x" } })
    await db.printAgent.updateMany({ data: { tokenHash: "copia" } })
    const copy = await createBackup("dev")
    dev.find(item => item.name === "Açaí")!.base = -1
    await publishDev(dev)
    const broken = await createBackup("invalida")
    await db.$executeRaw`INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name) VALUES ('x', 'x', now(), '999999999999_future')`
    const newer = await createBackup("nova")

    await reply(await post("data/restore", staff, { name: base.name }))
    staff = await login(manager.login, secret, device)

    await t.test("only the data permission on the server computer, with copies this version accepts", async () => {
      const { secret: password } = await reply(await post("manager", staff, { action: "add", login: "caixa", roleId: await roleByName("Caixa") }))
      const cashier = await login("caixa", password)
      const query = "data/parts?" + new URLSearchParams({ name: copy.name })
      const body = { name: copy.name, parts: ["menu"] }
      const before = await snapshot()
      assert.equal((await get(query, cashier)).status, 403)
      assert.equal((await post("data/parts", cashier, body)).status, 403)
      assert.equal((await get(query, staff, "192.168.1.20")).status, 403)
      assert.equal((await post("data/parts", staff, body, "192.168.1.20")).status, 403)
      for (const parts of [[], ["settings"], ["staff"], ["menu", "devices"]]) assert.equal((await post("data/parts", staff, { ...body, parts })).status, 400)
      assert.match((await reply(await bring(newer.name, "menu"), 409)).error, /versão mais nova/)
      const real = createApp({ demo: false, tls: true, checkDatabase: async () => {} })
      assert.match((await reply(await post("data/parts", staff, body, "127.0.0.1", real), 409)).error, /demonstração/)
      assert.match((await reply(await get(query, staff, "127.0.0.1", real), 409)).error, /demonstração/)
      assert.deepEqual(await changedSince(before), [])
    })

    await t.test("the review tells what would change and changes nothing", async () => {
      const before = await snapshot()
      const { menu, customers, areas } = await preview(copy.name)
      assert.deepEqual(await changedSince(before), [])
      assert.deepEqual([menu.current, menu.copy, menu.changed], [original.length, original.length, true])
      assert.deepEqual(linesOf(menu), { "Produtos novos": "1", "Produtos alterados": menu.lines[1].value, "Só neste computador, serão arquivados": "X-egg", "Ingredientes novos": "2",
        "Estações criadas": "Açaí", "Estações reativadas": "Montagem", "Itens do estoque que saem das receitas": "Bacon" })
      // Those with bacon, and none of the others.
      const usesBacon = original.filter(item => item.name !== "X-egg" && JSON.stringify(item).includes('"Bacon"')).length
      assert.equal(linesOf(menu)["Produtos alterados"], String(usesBacon))
      assert.ok(usesBacon > 0 && usesBacon < original.length - 1)
      assert.deepEqual([customers.current, customers.copy], [1, 3])
      assert.deepEqual(linesOf(customers), { "Clientes novos": "1", "Já cadastrados, sem alteração": "1", "Com dados inválidos, fora da importação": "1" })
      assert.deepEqual([areas.current, areas.copy], [2, 2])
      // "a2" is Norte here and Sul in the copy: the same area, renamed.
      assert.deepEqual(linesOf(areas), { "Áreas alteradas": "centro, Sul", "Taxa ou prazo padrão": "Alterado" })
    })

    await t.test("a part that fails leaves every part as it was", async () => {
      const { menu, customers } = await preview(broken.name)
      assert.match(menu.problem, /^Açaí: /)
      assert.equal(customers.problem, undefined)
      const before = await snapshot()
      assert.match((await reply(await bring(broken.name, "customers", "menu"), 409)).error, /^Açaí: /)
      assert.deepEqual(await changedSince(before), [])
      await db.$executeRawUnsafe(`ALTER TABLE "DeliveryPlan" ADD CONSTRAINT refuse CHECK (version < 2)`)
      assert.match((await reply(await bring(copy.name, "menu", "customers", "areas"), 409)).error, /Nada foi alterado/)
      await db.$executeRawUnsafe('ALTER TABLE "DeliveryPlan" DROP CONSTRAINT refuse')
      assert.deepEqual(await changedSince(before), [])
    })

    await t.test("importing only the menu leaves orders, staff, screens and settings alone", async () => {
      const before = await snapshot()
      const revisions = await db.menuRevision.findMany({ orderBy: { version: "asc" } })
      const stock = await db.ingredient.findMany({ orderBy: { id: "asc" } })
      const view = await reply(await bring(copy.name, "menu"))
      assert.equal(view.copies[0].kind, "safety")
      assert.deepEqual(await changedSince(before), ["Ingredient", "ManagementEvent", "MenuRevision", "Printer", "ServiceState", "Station"])

      const now = await db.menuRevision.findMany({ orderBy: { version: "asc" } })
      assert.deepEqual(now.slice(0, -1), revisions, "earlier revisions stay as they were")
      const { version, items } = await currentMenu()
      assert.equal(version, revisions.at(-1)!.version + 1)
      const named = (name: string) => items.find(item => item.name === name)!
      for (const old of original) {
        const item = named(old.name)
        assert.equal(item.id, old.id, old.name)
        assert.equal(item.availability, old.name === "X-egg" ? "archived" : old.availability)
      }
      const [was, is] = [original.find(item => item.name === "X-tudo")!, named("X-tudo")]
      assert.deepEqual(is.extras.map(o => o.id), was.extras.map(o => o.id), "options keep their identity")
      assert.deepEqual([is.base, is.routes, named("Açaí").station], [99, ["st-aqui"], "st-acai"])

      assert.deepEqual((await db.ingredient.findMany({ orderBy: { id: "asc" } })).slice(0, stock.length), stock, "balances, costs and names stay")
      assert.equal(is.parts.find(p => p.name === "Ovo")!.ingredientId, stock.find(row => row.key === "un:ovo")!.id)
      const bacon = await db.ingredient.findUniqueOrThrow({ where: { key: "g:bacon" } })
      assert.deepEqual([bacon.tracked, is.parts.find(p => p.name === "Bacon")!.ingredientId], [false, bacon.id])
      assert.equal((await db.station.findUniqueOrThrow({ where: { id: "st-aqui" } })).archivedAt, null)
      assert.equal(await db.station.count({ where: { id: "st-dev" } }), 0)
      const printers = await db.printer.findMany({ orderBy: { id: "asc" } })
      assert.deepEqual(printers.find(p => p.name === "Todas")!.stations.sort(), [...active, "st-acai", "st-aqui"].sort())
      assert.deepEqual(printers.find(p => p.name === "Só chapa")!.stations, ["Grill"])

      const events = await db.managementEvent.findMany({ orderBy: { id: "desc" }, take: 1 })
      assert.deepEqual([events[0].actor, events[0].action, events[0].target], [manager.login, "Cardápio: importação de cópia", copy.name])
      assert.equal((await get("queue", staff)).status, 200, "the session goes on")
      assert.ok("order" in await changeOrder(open.id, { station: open.stationTasks[0].station, status: "preparing" }, audit), "open orders go on")
      await saveOrder(await sale(), audit, false)

      // The imported menu can still be edited, and importing it again has nothing to do.
      const edited = named("X-tudo")
      await reply(await post("menu", staff, { version, product: { ...edited, base: 98 } }))
      await reply(await post("menu", staff, { version: version + 1, product: { ...edited, base: 99 } }))
      assert.equal((await preview(copy.name)).menu.changed, false)
      const again = await snapshot()
      await reply(await bring(copy.name, "menu"))
      assert.deepEqual(await changedSince(again), ["ManagementEvent"])
    })

    await t.test("customers add new phones and areas become a new version", async () => {
      const before = await snapshot()
      await reply(await bring(copy.name, "customers", "areas"))
      assert.deepEqual(await changedSince(before), ["Customer", "DeliveryPlan", "ManagementEvent"])
      assert.equal((await db.customer.findFirstOrThrow({ where: { phone: "11987654321" } })).name, "Ana")
      const bia = await db.customer.findFirstOrThrow({ where: { phone: "11955554444" } })
      assert.deepEqual([bia.name, bia.addresses], [odd, [{ label: "Casa", address: "Rua A, 1\nfundos", reference: "" }]])
      const plans = await db.deliveryPlan.findMany({ orderBy: { version: "asc" } })
      assert.deepEqual(plans.map(plan => [plan.version, plan.feeCents]), [[1, 500], [2, 600]])
      const saved = plans[1].areas as { id: string; name: string; active: boolean; feeCents: number }[]
      // "a2" is Norte here and Sul in the copy: the same area, renamed.
      assert.deepEqual(saved.map(a => [a.id, a.name, a.active, a.feeCents]), [["a1", "centro", true, 800], ["a2", "Sul", true, 1000]])
    })

    await t.test("an older copy is updated before it is read", async () => {
      const { menu, customers, areas } = await preview(older)
      assert.deepEqual([menu.copy, customers.copy, areas.copy], [1, 1, 0])
      await reply(await bring(older, "menu", "customers"))
      const pizza = (await currentMenu()).items.find(item => item.name === "Pizza antiga")!
      assert.deepEqual(pizza.groups.map(g => [g.label, g.halves]), [["Sabores", true]])
      const [part] = pizza.groups[0].options[0].parts
      assert.equal(part.name, "Calabresa")
      assert.equal(part.ingredientId, (await db.ingredient.findUniqueOrThrow({ where: { key: "porção:calabresa" } })).id)
      assert.equal(await db.customer.count({ where: { phone: "11900000001" } }), 1)
    })

    await t.test("nothing temporary stays behind", async () => {
      const left = () => db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM pg_class WHERE relkind = 'r' AND relnamespace::regnamespace::text LIKE 'pg_temp%'`
      for (let i = 0; i < 40 && (await left())[0].total; i++) await new Promise(done => setTimeout(done, 100))
      assert.equal((await left())[0].total, 0)
      assert.ok(readdirSync(join(home, "backups")).every(name => name.endsWith(".dump") || name.endsWith("-situacao.json")))
    })
  } finally {
    await db.$disconnect()
    rmSync(home, { recursive: true, force: true })
  }
})
