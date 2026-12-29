import assert from "node:assert/strict"
import { randomBytes, randomUUID } from "node:crypto"
import { crm } from "./crm-tools.ts"
import { audit } from "./operations.ts"
import { publishAreas } from "../server/areas.ts"
import { db } from "../server/db.ts"
import { closeStoreDoor, openStoreDoor } from "../server/store/door.ts"
import type { MenuItem } from "../src/catalog.ts"
import { defaultConfig, type StoreConfig } from "../src/store/config.ts"
import { unfold } from "../src/store/fold.ts"
import type { Check, CheckInput, StoreView, SubmitInput, Track } from "../src/store/model.ts"
import type { OnlineInbox, StoreAdmin } from "../src/store/admin.ts"
import { initialChoices } from "../src/recipes.ts"

process.env.PRIMOS_STORE_UNLIMITED ??= "1"
export const always = [{ days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "00:00" }]
const square = (lat: number, lng: number, size: number) => [{ lat, lng }, { lat, lng: lng + size }, { lat: lat + size, lng: lng + size }, { lat: lat + size, lng }]
export const near = { lat: -22.805, lng: -43.315 }, far = { lat: -22.755, lng: -43.315 }, nowhere = { lat: -22.5, lng: -43 }
export const place = { street: "Rua Fictícia", number: "10", district: "Centro", city: "Nova Iguaçu", complement: "", cep: "", reference: "Portão azul", instructions: "", point: near }

/** The restaurant with a published, open store and its real listener on a free port. */
export async function store(part: Partial<StoreConfig> = {}, open = true) {
  const base = await crm(), { call, boss } = base
  await publishAreas({ version: 0, feeCents: 900, minutes: 40, areas: [{ id: "perto", name: "Perto", active: true, feeCents: 500, minutes: 20, points: square(-22.82, -43.33, 0.03) }, { id: "longe", name: "Longe", active: true, feeCents: 1200, minutes: 45, points: square(-22.77, -43.33, 0.03) }] }, audit)
  const ok = async <T>(method: string, path: string, body?: unknown, headers = boss) => { const reply = await call<T>(method, path, headers, body); assert.ok(reply.status < 300, `${path}: ${reply.status} ${reply.error}`); return reply.data }
  const admin = () => ok<StoreAdmin>("GET", "online/store")
  const sections: Record<string, (keyof StoreConfig)[]> = { identity: ["name", "phone", "address", "color"], content: ["texts", "faq", "feedback", "announcement", "indexed"], hours: ["hours", "pickupHours", "special", "cutoffMinutes", "schedule"], products: ["products", "categories", "recommend"], delivery: ["areas", "minimumCents"], sales: ["kinds", "payments", "acceptance", "limits", "prepMinutes"], pix: ["pix"], slips: ["slips"] }
  const set = async (values: Partial<StoreConfig>) => {
    for (const [section, keys] of Object.entries(sections)) { const own = Object.fromEntries(keys.filter(k => k in values).map(k => [k, values[k]])); if (Object.keys(own).length) await ok("POST", "online/store/draft", { section, values: own, draftVersion: (await admin()).draftVersion }) }
    return ok<StoreAdmin>("POST", "online/store/publish", { draftVersion: (await admin()).draftVersion, note: "" })
  }
  const methods = ["cash", "pix", "credit", "debit"]
  await set({ name: "Primos Teste", phone: "(21) 3333-0000", address: "Rua do Teste, 1", hours: always, cutoffMinutes: 0, kinds: { delivery: true, pickup: true, table: false }, payments: { delivery: methods, pickup: methods, table: methods }, ...part })
  if (open) await ok("POST", "online/store/open", { accepting: true })
  const port = await openStoreDoor(0), origin = "http://localhost:" + port
  /** A browser: its own cookie, and the headers a page sends. */
  function browser() {
    let cookie = ""
    const send = async <T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const response = await fetch(origin + "/api/store/" + path, { method, headers: { ...(method === "GET" ? {} : { origin, "content-type": "application/json" }), ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
      const set = response.headers.get("set-cookie"); if (set) cookie = set.split(";")[0]
      const text = await response.text()
      return { status: response.status, data: (text ? JSON.parse(text) : null) as T & { error?: string; code?: string } }
    }
    return { send, get cookie() { return cookie }, set cookie(value: string) { cookie = value } }
  }
  const guest = browser(), menu = async () => { const reply = await guest.send<StoreView>("GET", "menu"); assert.equal(reply.status, 200, reply.data.error); return unfold(reply.data) }
  /** With the meat of a burger already chosen, as the page does. */
  const line = (item: Pick<MenuItem, "id"> & Partial<MenuItem>, quantity = 1, changes: Record<string, string> = {}, notes = "") => {
    const known = item.groups ? item as MenuItem : base.menu.items.find(i => i.id === item.id)
    return { id: randomUUID(), productId: item.id, quantity, changes: { ...(known ? initialChoices(known, base.menu.items) : {}), ...changes }, notes }
  }
  const cart = (part: Partial<CheckInput> = {}): CheckInput => ({ kind: "pickup", lines: [line(base.plain[0])], codes: [], rewards: [], cashback: 0, point: part.kind === "delivery" ? near : null, method: "pix", slot: null, ...part })
  const check = async (part: Partial<CheckInput> = {}, who = guest) => { const reply = await who.send<Check>("POST", "check", cart(part)); assert.equal(reply.status, 200, reply.data.error); return reply.data }
  let phone = 21_990_000_000
  /** Checks the cart as the page does and prepares what would be sent. */
  const prepare = async (part: Partial<SubmitInput> = {}, who = guest): Promise<SubmitInput> => {
    const { id, token, name, phone: typed, place: where, notes, tenderedCents, expectedCents, menuVersion, link, again, ...rest } = part, input = cart(rest), seen = await check(input, who)
    return { ...input, id: id ?? randomUUID(), token: token ?? randomBytes(32).toString("base64url"), name: name ?? "Cliente Fictício", phone: typed ?? String(++phone), place: where ?? (input.kind === "delivery" ? { ...place, point: input.point } : null), notes: notes ?? "", tenderedCents: tenderedCents ?? null, expectedCents: expectedCents ?? seen.totalCents, menuVersion: menuVersion ?? seen.menuVersion, link: link ?? "", ...(again ? { again } : {}) }
  }
  const post = (input: SubmitInput, who = guest) => who.send<Track>("POST", "orders", input)
  const sent = async (part: Partial<SubmitInput> = {}, who = guest) => { const input = await prepare(part, who), reply = await post(input, who); assert.equal(reply.status, 201, reply.data.error); return { input, track: reply.data } }
  const track = async (token: string) => { const reply = await guest.send<Track>("GET", "track", undefined, { "x-order-token": token }); assert.equal(reply.status, 200, reply.data.error); return reply.data }
  const inbox = () => ok<OnlineInbox>("GET", "online")
  const accept = (id: string, more: object = {}, headers = boss) => call<{ number: string; orderId: string }>("POST", "online/accept", headers, { id, ...more })
  const accepted = async (part: Partial<SubmitInput> = {}, who = guest) => { const { input } = await sent(part, who), reply = await accept(input.id); assert.equal(reply.status, 200, reply.error); return { input, ...reply.data } }
  return { ...base, ok, admin, set, origin, browser, guest, menu, line, cart, check, prepare, post, sent, track, inbox, accept, accepted, defaults: defaultConfig, close: async () => { closeStoreDoor(); await db.$disconnect() } }
}
