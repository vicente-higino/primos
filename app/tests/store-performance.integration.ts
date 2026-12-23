// The store with 600 products, 300 of them with photos, and many visitors at once.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { get } from "node:http"
import test from "node:test"
import { isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { db } from "../server/db.ts"
import { currentMenu } from "../server/menu.ts"

test("a large menu and a busy hour", { skip: !isolated, timeout: 100_000 }, async t => {
  const s = await store(); t.after(s.close)
  const { items, version } = await currentMenu(), many = Array.from({ length: 600 }, (_, i) => { const from = items[i % items.length]; return { ...from, id: "p" + i, name: from.name + " " + i, category: "Categoria " + i % 24, components: undefined, availability: "active" as const } })
  await db.menuRevision.create({ data: { version: version + 1, deviceId: "test", items: JSON.parse(JSON.stringify(many)) } })
  const image = await db.storeImage.create({ data: { id: randomUUID(), name: "x", width: 320, height: 240, size: 30_000, actor: "t", files: { create: { width: 320, type: "image/webp", data: new Uint8Array(30_000) } } } })
  await s.set({ products: Object.fromEntries(many.slice(0, 300).map(p => [p.id, { description: "Descrição de teste do produto, com duas linhas.", pictures: [{ id: image.id, alt: "Teste", x: 50, y: 50 }] }])), categories: [] })
  const timed = async (count: number, work: (i: number) => Promise<unknown>) => { const list = await Promise.all(Array.from({ length: count }, async (_, i) => { const at = performance.now(); await work(i); return performance.now() - at })); list.sort((a, b) => a - b); return { middle: Math.round(list[count >> 1]), most: Math.round(list[Math.floor(count * .95)]) } }
  const report = (name: string, r: { middle: number; most: number }) => t.diagnostic(`${name}: mediana ${r.middle} ms, 95% ${r.most} ms`)
  const raw = () => new Promise<number>((done, fail) => { get(s.origin + "/api/store/menu", { headers: { "accept-encoding": "gzip" } }, r => { let size = 0; assert.equal(r.headers["content-encoding"], "gzip"); r.on("data", (d: Buffer) => { size += d.length }).once("end", () => done(size)) }).once("error", fail) })
  const response = await fetch(s.origin + "/api/store/menu"), body = await response.text(); assert.equal(JSON.parse(body).items.length, 600); t.diagnostic(`cardápio: ${Math.round(body.length / 1024)} kB, ${Math.round((await raw()) / 1024)} kB na rede`)
  const menus = await timed(100, () => fetch(s.origin + "/api/store/menu").then(r => r.arrayBuffer())); report("100 cardápios juntos", menus)
  const same = await timed(100, () => fetch(s.origin + "/api/store/menu", { headers: { "if-none-match": response.headers.get("etag")! } }).then(r => assert.equal(r.status, 304))); report("100 sem mudança", same)
  const line = s.line({ id: "p" + many.findIndex(i => !i.groups.length) }), checks = await timed(40, () => s.check({ lines: [{ ...line, id: randomUUID() }] })); report("40 conferências juntas", checks)
  const photos = await timed(100, () => fetch(`${s.origin}/api/store/images/${image.id}?w=320`).then(r => r.arrayBuffer())); report("100 fotos juntas", photos)
  // The counter keeps working while customers check their carts.
  const busy = timed(40, () => s.check({ lines: [{ ...line, id: randomUUID() }] })), counter = await timed(5, () => s.ok("GET", "queue")); await busy; report("fila do restaurante durante 40 conferências", counter)
  assert.ok(menus.most < 3_000 && checks.most < 3_000 && counter.most < 3_000)
})
