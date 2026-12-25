// Notices of an online order to the customer's browser, against a stand-in for the push services.
import assert from "node:assert/strict"
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto"
import { createServer, type IncomingHttpHeaders } from "node:http"
import type { AddressInfo } from "node:net"
import test from "node:test"
import { audit, isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { createBackup } from "../server/backups.ts"
import { db } from "../server/db.ts"
import { restoreBackup } from "../server/restore.ts"
import { saveSettings } from "../server/settings.ts"
import { clearPushes, noticeStep, stageOf } from "../server/store/notices.ts"
import { encrypt, pushAddress } from "../server/store/push.ts"

const b64 = (b: Buffer) => b.toString("base64url"), from = (t: string) => Buffer.from(t, "base64url")
/** What a browser does with a message, written apart from the code that makes it. */
function decrypt(body: Buffer, browser: ReturnType<typeof createECDH>, auth: Buffer) {
  const salt = body.subarray(0, 16), sender = body.subarray(21, 21 + body[20]), data = body.subarray(21 + body[20]), derive = (key: Buffer, salted: Buffer, info: Buffer, size: number) => Buffer.from(hkdfSync("sha256", key, salted, info, size))
  const key = derive(browser.computeSecret(sender), auth, Buffer.concat([Buffer.from("WebPush: info\0"), browser.getPublicKey(), sender]), 32)
  const open = createDecipheriv("aes-128-gcm", derive(key, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16), derive(key, salt, Buffer.from("Content-Encoding: nonce\0"), 12))
  open.setAuthTag(data.subarray(-16))
  const plain = Buffer.concat([open.update(data.subarray(0, -16)), open.final()]); assert.equal(plain.at(-1), 2)
  return plain.subarray(0, -1).toString()
}

test("encrypts as the example of RFC 8291", () => {
  const out = encrypt("When I grow up, I want to be a watermelon", { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" }, from("DGv6ra1nlYgDCS1FRnbzlw"), from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"))
  assert.equal(b64(out), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN")
})
test("sends only to the push services of the browsers", () => {
  for (const good of ["https://fcm.googleapis.com/fcm/send/a:b", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/Qx", "https://wns2-by3p.notify.windows.com/w/?token=x"]) assert.equal(pushAddress(good), good)
  for (const bad of ["http://fcm.googleapis.com/x", "https://127.0.0.1/x", "https://localhost/x", "https://fcm.googleapis.com.exemplo.com/x", "https://exemplo.com/fcm.googleapis.com", "https://exemplo.com#fcm.googleapis.com", "https://exemplo.com?.push.apple.com", "https://fcm.googleapis.com@exemplo.com/x", "https://exemplo.com\\.push.apple.com/", "https://fcm.googleapis.com:8443/x", "https://a@web.push.apple.com/x", "https://push.apple.com.br/x", "https://evilpush.services.mozilla.com/x", "file:///x", "x"]) assert.equal(pushAddress(bad), null, bad)
})

test("notices of an order", { skip: !isolated, timeout: 110_000 }, async t => {
  type Seen = { path: string; headers: IncomingHttpHeaders; body: Buffer }
  const seen: Seen[] = [], answers: number[] = []
  const service = createServer(async (request, response) => { const parts: Buffer[] = []; for await (const part of request) parts.push(part); seen.push({ path: request.url!, headers: request.headers, body: Buffer.concat(parts) }); response.writeHead(answers.shift() ?? 201).end() })
  await new Promise<void>(done => service.listen(0, "127.0.0.1", done))
  process.env.PRIMOS_PUSH_URL = "http://127.0.0.1:" + (service.address() as AddressInfo).port
  const s = await store({ kinds: { delivery: true, pickup: true, table: false } })
  t.after(async () => { service.close(); await s.close() })
  let n = 0
  function browser() { const pair = createECDH("prime256v1"), auth = randomBytes(16); pair.generateKeys(); const path = "/fcm/send/" + ++n; return { path, own: { endpoint: "https://fcm.googleapis.com" + path, p256dh: b64(pair.getPublicKey()), auth: b64(auth) }, read: (one: Seen) => JSON.parse(decrypt(one.body, pair, auth)) as { title: string; body: string; code: string } } }
  const ask = (token: string, body: object, path = "track/notify") => s.guest.send("POST", path, body, { "x-order-token": token })
  const status = async (orderId: string, to: string) => { await db.order.update({ where: { id: orderId }, data: { status: to as never } }); await db.orderEvent.create({ data: { orderId, fromStatus: "new", toStatus: to as never } }) }

  await t.test("there is a key only while this computer keeps settings, and it is always the same", async () => {
    await saveSettings({ STORE_LISTENER: "on" }, audit)
    const [one, two] = [await s.guest.send<{ key: string }>("GET", "push"), await s.guest.send<{ key: string }>("GET", "push")]
    assert.equal(from(one.data.key).length, 65); assert.equal(one.data.key, two.data.key)
  })
  await t.test("tells each change once, signed, encrypted and without personal data", async () => {
    const { input, track } = await s.sent({ name: "Fulana Particular", phone: "21977776666" }), phone = browser()
    assert.equal((await ask(input.token, phone.own)).status, 200); assert.equal((await ask(input.token, phone.own)).status, 200); assert.equal(await db.storePush.count(), 1)
    await noticeStep(); assert.equal(seen.length, 0, "waiting for the restaurant is on the screen already")
    const { data } = await s.accept(input.id); await noticeStep(); await noticeStep(); assert.equal(seen.length, 1)
    const [first] = seen; assert.equal(first.path, phone.path); assert.equal(first.headers["content-encoding"], "aes128gcm"); assert.equal(first.headers.ttl, "3600"); assert.match(String(first.headers.topic), /^[\w-]{32}$/)
    const text = phone.read(first); assert.equal(text.title, "Pedido confirmado"); assert.equal(text.code, track.code); assert.match(text.body, new RegExp("Previsão às .*Pedido " + track.code)); assert.doesNotMatch(JSON.stringify(text) + first.body.toString("latin1"), /Fulana|97777|Particular/); assert.ok(!JSON.stringify(text).includes(input.token))
    const [, jwt, key] = /^vapid t=([^,]+), k=(.+)$/.exec(String(first.headers.authorization))!, [head, claims, signature] = jwt.split("."), raw = from(key)
    assert.ok(verify("sha256", Buffer.from(head + "." + claims), { key: createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: b64(raw.subarray(1, 33)), y: b64(raw.subarray(33)) } }), dsaEncoding: "ieee-p1363" }, from(signature)))
    const said = JSON.parse(from(claims).toString()); assert.equal(said.aud, "https://fcm.googleapis.com"); assert.match(said.sub, /^https:/); assert.ok(said.exp > Date.now() / 1000 && said.exp < Date.now() / 1000 + 86_400)
    // Preparing is no news; ready for pickup is; handing it over ends the notices.
    await status(data.orderId, "preparing"); await noticeStep(); assert.equal(seen.length, 1)
    await status(data.orderId, "ready"); await noticeStep(); assert.equal(phone.read(seen[1]).title, "Pronto para retirada")
    await status(data.orderId, "preparing"); await noticeStep(); await status(data.orderId, "ready"); await noticeStep(); assert.equal(seen.length, 2, "reopened by the restaurant, told once")
    await status(data.orderId, "completed"); await noticeStep(); assert.equal(seen.length, 2); assert.equal(await db.storePush.count(), 0)
    assert.equal((await ask(input.token, phone.own)).status, 200); assert.equal(await db.storePush.count(), 0, "nothing more to tell")
  })
  await t.test("a refusal is told, and then the browser is forgotten", async () => {
    seen.length = 0; const { input } = await s.sent(), phone = browser(); await ask(input.token, phone.own)
    await db.onlineOrder.update({ where: { id: input.id }, data: { state: "rejected", message: "Acabou o pão.", decidedAt: new Date() } })
    await noticeStep(); const text = phone.read(seen[0]); assert.equal(text.title, "Pedido recusado"); assert.match(text.body, /Acabou o pão\./); assert.equal(await db.storePush.count(), 0)
  })
  await t.test("tries again when the service fails, and forgets addresses that ended", async () => {
    seen.length = 0; const { input } = await s.sent(), [one, two] = [browser(), browser()]; await ask(input.token, one.own); await s.accept(input.id)
    const now = Date.now(); answers.push(503); await noticeStep(new Date(now)); assert.equal(seen.length, 1); await noticeStep(new Date(now + 1_000)); assert.equal(seen.length, 1, "not at once")
    await noticeStep(new Date(now + 16_000)); assert.equal(seen.length, 2); assert.equal(one.read(seen[1]).title, "Pedido confirmado"); await noticeStep(new Date(now + 90_000)); assert.equal(seen.length, 2)
    const other = await s.sent(); await ask(other.input.token, two.own); await s.accept(other.input.id); answers.push(410); await noticeStep(new Date(now)); assert.equal(await db.storePush.count({ where: { onlineId: other.input.id } }), 0)
    // Without an answer for long, it gives up on this change.
    await ask(other.input.token, two.own); await db.storePush.updateMany({ where: { onlineId: other.input.id }, data: { stage: "" } }); seen.length = 0; answers.push(500, 500, 500, 500)
    for (let i = 0; i < 6; i++) await noticeStep(new Date(now + i * 3_600_000)); assert.equal(seen.length, 4)
  })
  await t.test("only for who holds the order's secret, with valid data, and until told to stop", async () => {
    await db.storePush.deleteMany(); const { input } = await s.sent(), phone = browser()
    assert.equal((await ask("x".repeat(43), phone.own)).status, 409)
    for (const bad of [{ ...phone.own, endpoint: "https://127.0.0.1:8787/api" }, { ...phone.own, endpoint: "http://fcm.googleapis.com/x" }, { ...phone.own, p256dh: "A".repeat(87) }]) assert.equal((await ask(input.token, bad)).status, 409, JSON.stringify(bad))
    for (const bad of [{ ...phone.own, auth: "curto" }, { ...phone.own, more: 1 }, { endpoint: phone.own.endpoint }]) assert.equal((await ask(input.token, bad)).status, 400)
    assert.equal(await db.storePush.count(), 0)
    for (let i = 0; i < 7; i++) await ask(input.token, browser().own); assert.equal(await db.storePush.count(), 5)
    const second = await s.sent(); await ask(input.token, phone.own); await ask(second.input.token, phone.own); assert.equal((await ask(input.token, { endpoint: phone.own.endpoint }, "track/quiet")).status, 200)
    assert.equal(await db.storePush.count({ where: { endpoint: phone.own.endpoint } }), 0, "about every order"); assert.ok(await db.storePush.count())
    await clearPushes(new Date(Date.now() + 31 * 86_400_000)); assert.equal(await db.storePush.count(), 0)
  })
  await t.test("a restored copy tells nobody anything", async () => {
    const { input } = await s.sent(); await ask(input.token, browser().own); const copy = await createBackup("avisos"); assert.equal(await db.storePush.count(), 1)
    await restoreBackup(copy.name, audit, true, { start() {}, stop() {} }); assert.equal(await db.storePush.count(), 0)
  })
})

test("what is worth a notice", () => {
  const step = (key: string, done: boolean) => ({ key, label: "", at: null, done }) as never, pix = { code: "x", cents: 1, name: "", payBy: "", said: false, automatic: false, preparing: false }
  const at = (kind: "delivery" | "pickup", keys: string[], more: object = {}) => stageOf({ kind, state: "accepted", pix: null, steps: ["confirmed", "ready", "dispatched", "done"].map(k => step(k, keys.includes(k))), ...more })
  assert.equal(at("delivery", ["confirmed"]), "confirmed"); assert.equal(at("delivery", ["confirmed", "ready"]), "confirmed", "still in the restaurant"); assert.equal(at("delivery", ["ready", "dispatched"]), "dispatched"); assert.equal(at("delivery", ["ready", "dispatched", "done"]), null)
  assert.equal(at("pickup", ["ready"]), "ready"); assert.equal(at("pickup", [], { pix }), "pay"); assert.equal(at("pickup", [], { pix: { ...pix, code: null } }), "late"); assert.equal(at("pickup", [], { pix: { ...pix, said: true } }), null)
  for (const state of ["paying", "submitted"]) assert.equal(at("pickup", [], { state }), null)
  for (const state of ["rejected", "expired", "canceled", "failed", "returned"]) assert.equal(at("delivery", [], { state }), state)
})
