import { pathToFileURL } from "node:url"
import { db } from "../server/db.ts"
import { currentMenu } from "../server/menu.ts"
import { packagingFor, prepare } from "../src/recipes.ts"
import { standardChoices } from "../src/stock.ts"
import { isolated } from "./operations.ts"

// A fictional past on the restaurant's menu: customers with habits of their own, baskets where some things do go together, and the stock
// each order took. The same numbers every time. For the tests of size and speed, and to look at the screens. Never on a real database.

/** Mulberry32: small, quick and always the same. */
function dice(seed: number) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
const names = [["Ana", "Bruno", "Carla", "Davi", "Elisa", "Fábio", "Gabriela", "Heitor", "Inês", "João", "Karen", "Lucas", "Marina", "Nelson", "Olívia", "Paulo"], ["Souza", "Lima", "Alves", "Pereira", "Rocha", "Costa", "Dias", "Nunes", "Freitas", "Barros", "Teixeira"]] as const

export async function seedHistory({ customers, orders, days = 540, revisions = 1, seed = 7 }: { customers: number; orders: number; days?: number; revisions?: number; seed?: number }) {
  if (!isolated) throw new Error("Use a disposable verify_ database")
  const roll = dice(seed), pick = <T>(list: readonly T[]) => list[Math.floor(roll() * list.length)], sql = (text: string, ...values: unknown[]) => db.$executeRawUnsafe(text, ...values)
  const menu = await currentMenu()
  for (let i = 1; i < revisions; i++) await db.menuRevision.create({ data: { version: menu.version + i, items: menu.items as never } })
  // Known costs, apart from one drink nobody registered.
  await sql(`UPDATE "Ingredient" SET "unitCost" = CASE unit WHEN 'g' THEN 0.02 WHEN 'ml' THEN 0.008 ELSE 0.9 END, tracked = true, "onHand" = 1000000`)
  const variants = menu.items.filter(i => i.availability === "active").flatMap(item => {
    const base = standardChoices(item, menu.items), extra = item.extras[0], all = [base, ...(extra && !item.groups.some(g => g.halves) ? [{ ...base, ["+" + extra.label]: "1" }] : [])]
    return all.flatMap((choices, extras) => { try { const made = prepare(item, choices, false, menu.items); return [{ item, extras, choices, price: made.price, parts: [...made.parts, ...packagingFor(item, menu.items)] }] } catch { return [] } })
  })
  const inside = (category: string, extras = 0) => variants.flatMap((v, i) => v.item.category === category && v.extras === extras ? [i] : [])
  const food = inside("Sanduíches"), dressed = inside("Sanduíches", 1), pizzas = inside("Pizzas"), sides = inside("Batata frita"), drinks = inside("Bebidas"), sweets = inside("Doces"), large = drinks.filter(i => /2l/i.test(variants[i].item.name))

  const [{ low }] = await db.$queryRaw<{ low: number }[]>`SELECT nextval(pg_get_serial_sequence('"Customer"', 'id'))::int AS low`
  await sql(`INSERT INTO "Customer"(id,name,"searchName",phone,addresses,actor,"updatedAt","registeredAt","birthMonth","birthDay") SELECT $1::int+n,name,lower(name),'2197'||lpad(n::text,7,'0'),'[]','x',now(),now()-interval '3 years',1+n%12,1+n%28 FROM unnest($2::text[]) WITH ORDINALITY x(name,n)`, low, Array.from({ length: customers }, () => `${pick(names[0])} ${pick(names[1])} ${pick(names[1])}`))
  await sql(`SELECT setval(pg_get_serial_sequence('"Customer"', 'id'), $1::int)`, low + customers + 1)

  // Who buys, and how many days ago. A third of them stop at some point, as people do.
  const sales: { customer: number | null; ago: number }[] = [], known = Math.round(orders * .7)
  for (let c = 1; c <= customers && sales.length < known; c++) {
    const kind = roll(), start = Math.floor(roll() * days), every = kind < .18 ? 7 : kind < .33 ? 14 : kind < .5 ? 30 : 0, stops = roll() < .35 ? start * roll() : 0
    let ago = start
    for (let n = 0; ago >= stops && n < (every ? 400 : kind < .8 ? 1 : 3) && sales.length < known; n++) { sales.push({ customer: low + c, ago: Math.floor(ago) }); ago -= every ? Math.max(1, every * (.6 + .8 * roll())) : 5 + roll() * 60 }
  }
  while (sales.length < orders) sales.push({ customer: null, ago: Math.floor(roll() * days) })
  const rows = { customer: [] as (number | null)[], at: [] as string[], source: [] as string[], type: [] as string[], total: [] as number[], version: [] as number[], order: [] as number[], position: [] as number[], variant: [] as number[] }, noon = Date.parse(new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10) + "T15:00:00Z")
  sales.sort((a, b) => b.ago - a.ago)
  for (const [i, s] of sales.entries()) {
    const pizza = roll() < .3, first = pizza ? pick(pizzas) : roll() < .2 && dressed.length ? pick(dressed) : pick(food), taken = new Set([first])
    // Fries go with a sandwich, and a large bottle with a pizza. The rest falls anywhere.
    if (roll() < (pizza ? .06 : .55)) taken.add(pick(sides))
    if (roll() < .6) taken.add(pizza && large.length && roll() < .7 ? pick(large) : pick(drinks))
    if (roll() < .15) taken.add(pick(sweets))
    if (!pizza && roll() < .3) taken.add(pick(food))
    if (roll() < .2) taken.add(pick(sweets))
    rows.customer.push(s.customer); rows.at.push(new Date(Math.min(Date.now() - 60_000, noon - s.ago * 86_400_000 + Math.floor(roll() * 10 * 3_600_000))).toISOString()); rows.source.push(pick(["Counter", "Counter", "Phone", "WhatsApp", "Online", "Kiosk"])); rows.type.push(pick(["Pickup", "Dine in", "Delivery"]))
    rows.total.push([...taken].reduce((sum, v) => sum + Math.round(variants[v].price * 100), 0) / 100); rows.version.push(menu.version + Math.floor(i / orders * revisions))
    for (const [n, v] of [...taken].entries()) { rows.order.push(i + 1); rows.position.push(n + 1); rows.variant.push(v) }
  }
  await sql(`CREATE TABLE seed_variant AS SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(n int, id text, name text, choices jsonb, parts jsonb, station text)`, JSON.stringify(variants.map((v, n) => ({ n, id: v.item.id, name: v.item.name, choices: v.choices, parts: v.parts, station: v.item.station }))))
  await sql(`INSERT INTO "Order"(id,number,source,customer,"customerId","orderType",status,"createdAt","promisedAt",total,"menuVersion","updatedAt") SELECT 'h'||n,'H'||n,s::"Source",'x',c,t,'completed',a::timestamptz,a::timestamptz,v,m,a::timestamptz FROM unnest($1::int[],$2::text[],$3::text[],$4::text[],$5::numeric[],$6::int[]) WITH ORDINALITY x(c,a,s,t,v,m,n)`, rows.customer, rows.at, rows.source, rows.type, rows.total, rows.version)
  await sql(`INSERT INTO "OrderLine"(id,"orderId",position,"productId",name,quantity,choices,parts,stations) SELECT 'h'||o||'-'||p,'h'||o,p,v.id,v.name,1,v.choices,v.parts,ARRAY[v.station] FROM unnest($1::int[],$2::int[],$3::int[]) x(o,p,n) JOIN seed_variant v USING (n)`, rows.order, rows.position, rows.variant)
  await sql(`INSERT INTO "Payment"("orderId","shiftId",method,category,"methodName",amount,tendered,fee,net,"paidAt","deviceId","recordedBy") SELECT id,(SELECT min(id) FROM "CashShift"),'pix','pix','Pix',total,total,0,total,"createdAt",'d','gerente' FROM "Order" WHERE id ~ '^h[0-9]+$'`)
  await sql(`INSERT INTO "StockMovement"("ingredientId","orderId",kind,delta,"reservedDelta",before,"unitCost",reason,"deviceId","createdAt") SELECT i.id,l."orderId",'consume',-sum((p->>'amount')::numeric),0,100000,max(i."unitCost"),'','d',max(o."createdAt") FROM "OrderLine" l JOIN "Order" o ON o.id=l."orderId" CROSS JOIN LATERAL jsonb_array_elements(l.parts) p JOIN "Ingredient" i ON i.id=(p->>'ingredientId')::int WHERE l.id LIKE 'h%-%' AND (p->>'amount')::numeric>0 GROUP BY 1,2`)
  await sql(`DROP TABLE seed_variant`)
  await sql("ANALYZE")
  return { orders: sales.length, lines: rows.order.length, first: low + 1 }
}

// The browser tests start it as a program, on the database of their own server.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await seedHistory({ customers: Number(process.argv[2] ?? 160), orders: Number(process.argv[3] ?? 1600), days: 400 })))
  await db.$disconnect()
}
