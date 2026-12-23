// Sign-in by a code sent to the customer's e-mail. Nothing leaves this computer: a stand-in answers for the provider.
import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import test from "node:test"
import { audit, isolated } from "./operations.ts"
import { store } from "./store-tools.ts"
import { createBackup } from "../server/backups.ts"
import { db } from "../server/db.ts"
import { restoreBackup } from "../server/restore.ts"
import { saveSettings } from "../server/settings.ts"
import * as accounts from "../server/store/accounts.ts"
import { addressLimit, askCode, clearCodes, hourShare, tryLimit, confirmCode, visitorLimit } from "../server/store/emailCodes.ts"
import { MailError, resend, setSender, type Mail } from "../server/store/mail.ts"
import type { EmailAttempt, StoreAccountView, StoreView } from "../src/store/model.ts"

const day = 86_400_000, key = "re_ficticia_123456789"
test("customers sign in with a code by e-mail", { skip: !isolated, timeout: 110_000 }, async t => {
  const s = await store(), { ok } = s, logged: string[] = [], log = console.error
  console.error = (...parts: unknown[]) => { logged.push(parts.join(" ")) }
  const box: Mail[] = [], arrive = () => setSender(async mail => { box.push(mail) })
  arrive()
  t.after(async () => { console.error = log; setSender(); await s.close() })
  const codeFor = (email: string) => /\b\d{6}\b/.exec(box.filter(m => m.to === email).at(-1)!.text)![0], wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0")
  type Who = ReturnType<typeof s.browser>
  /** Only the minute between two codes. The other limits stay. */
  const later = (email = "") => db.$executeRaw`UPDATE "StoreEmailCode" SET "createdAt" = "createdAt" - interval '61 seconds' WHERE ${email} = '' OR email = ${email} OR email IS NULL`
  const ask = async (who: Who, email: string, path = "account/email") => { const reply = await who.send<EmailAttempt>("POST", path, { email }); assert.equal(reply.status, 200, reply.data.error); return reply.data.attempt }
  const finish = (who: Who, attempt: string, code: string, more: object = {}) => who.send<{ ok?: true; need?: string }>("POST", "account/email/finish", { attempt, code, ...more })
  const view = async (who: Who) => (await who.send<StoreAccountView | null>("GET", "account")).data
  const enter = async (email: string, name = "Cliente Fictício") => { const who = s.browser(), attempt = await ask(who, email), reply = await finish(who, attempt, codeFor(email), { name }); assert.deepEqual(reply.data, { ok: true }); await later(email); return { who, id: (await db.storeAccount.findUniqueOrThrow({ where: { email } })).id } }
  const passkey = (accountId: number, id: string) => db.storePasskey.create({ data: { id, accountId, publicKey: new Uint8Array(4), counter: 0, transports: [] } })

  await t.test("hidden and refused until it is set up, and the key is never shown", async () => {
    assert.equal((await s.menu()).emailCodes, false)
    const refused = await s.guest.send("POST", "account/email", { email: "ana@exemplo.test" }); assert.equal(refused.status, 409); assert.match(refused.data.error!, /não está disponível/); assert.equal(await db.storeEmailCode.count(), 0)
    for (const values of [{ RESEND_API_KEY: "chave" }, { STORE_EMAIL_FROM: "Loja <loja@exemplo.test>" }, { STORE_EMAIL_FROM: "loja@exemplo" }, { STORE_EMAIL_DAILY_LIMIT: "0" }]) await assert.rejects(ok("POST", "settings", { values }))
    await saveSettings({ RESEND_API_KEY: key, STORE_EMAIL_FROM: "loja@exemplo.test" }, audit)
    const settings = await s.call<{ fields: Record<string, { state: string; value?: string }> }>("GET", "settings", s.boss); assert.equal(settings.data.fields.RESEND_API_KEY.state, "saved"); assert.ok(!JSON.stringify(settings.data).includes(key)); assert.ok(!JSON.stringify(await db.setting.findMany()).includes(key))
    await new Promise(done => setTimeout(done, 3_100)); assert.equal((await s.guest.send<StoreView>("GET", "menu")).data.emailCodes, true); assert.ok(!JSON.stringify(await s.menu()).includes("loja@exemplo.test"))
  })
  await t.test("creates an account, then signs in on another device", async () => {
    const who = s.browser(), attempt = await ask(who, "  Ana@Exemplo.TEST "), code = codeFor("ana@exemplo.test"), row = await db.storeEmailCode.findFirstOrThrow()
    assert.ok(!JSON.stringify(row).includes(code)); assert.ok(!JSON.stringify(row).includes(attempt)); assert.match(box[0].text, /Vale 10 minutos/)
    assert.deepEqual((await finish(who, attempt, code)).data, { need: "name" }); assert.equal(await db.storeAccount.count(), 0); assert.equal(await view(who), null)
    assert.deepEqual((await finish(who, attempt, code, { name: "Ana", phone: "(21) 97777-0000" })).data, { ok: true })
    const mine = (await view(who))!; assert.deepEqual([mine.name, mine.email, mine.phone, mine.linked, mine.passkeys.length], ["Ana", "ana@exemplo.test", "21977770000", false, 0])
    assert.equal((await finish(s.browser(), attempt, code)).data.code, "expired", "used once"); assert.equal((await db.storeEmailCode.findFirstOrThrow()).email, null, "the address leaves with the code")
    await later(); const other = await enter("ana@exemplo.test", "Outro Nome"); assert.equal((await view(other.who))!.name, "Ana"); assert.equal(await db.storeAccount.count(), 1)
  })
  await t.test("the answer to asking tells nothing about accounts", async () => {
    const known = await s.browser().send<EmailAttempt>("POST", "account/email", { email: "ana@exemplo.test" }), unknown = await s.browser().send<EmailAttempt>("POST", "account/email", { email: "ninguem@exemplo.test" })
    const shape = (r: typeof known) => [r.status, Object.keys(r.data).sort(), r.data.minutes, r.data.again]; assert.deepEqual(shape(known), shape(unknown))
    const again = await Promise.all(["ana@exemplo.test", "ninguem@exemplo.test"].map(email => s.browser().send("POST", "account/email", { email }))); assert.deepEqual(again[0], again[1]); assert.equal(again[0].data.code, "slow")
    assert.equal(box.at(-1)!.text.replace(/\d{6}/, ""), box.at(-2)!.text.replace(/\d{6}/, "")); await later()
    for (const email of ["", "ana", "ana@", "a b@exemplo.test", "ana@exemplo.test\nbcc: x@exemplo.test", "x".repeat(250) + "@exemplo.test"]) assert.equal((await s.guest.send("POST", "account/email", { email })).status, 400, email)
  })
  await t.test("a code belongs to the browser that asked, and guesses run out", async () => {
    const email = "bia@exemplo.test", attempt = await ask(s.browser(), email), code = codeFor(email); await later()
    const thief = await ask(s.browser(), email), second = codeFor(email); if (second !== code) assert.equal((await finish(s.browser(), thief, code)).data.code, "code")
    // Sent together, no more than the limit are looked at.
    const replies = await Promise.all(Array.from({ length: 12 }, () => finish(s.browser(), attempt, wrong(code), { name: "Bia" })))
    assert.equal(replies.filter(r => r.data.error!.startsWith("Código incorreto")).length, tryLimit); assert.equal((await db.storeEmailCode.findMany({ where: { tries: { gt: tryLimit } } })).length, 0)
    assert.equal((await finish(s.browser(), attempt, code, { name: "Bia" })).data.code, "expired", "also the right one"); assert.equal(await db.storeAccount.count({ where: { email } }), 0)
    // The right code sent twice at once opens one account.
    const both = await Promise.all([1, 2].map(() => finish(s.browser(), thief, second, { name: "Bia" }))); assert.deepEqual(both.map(r => r.status).sort(), [200, 409]); assert.equal(await db.storeAccount.count({ where: { email } }), 1)
    await later(); const late = await ask(s.browser(), email); await db.storeEmailCode.updateMany({ where: { usedAt: null }, data: { expiresAt: new Date(Date.now() - 1) } }); assert.equal((await finish(s.browser(), late, codeFor(email))).data.code, "expired")
    for (const bad of [{ code: "12345" }, { code: "abcdef" }, { attempt: "x" }, { extra: 1 }]) assert.equal((await s.guest.send("POST", "account/email/finish", { attempt: late, code: "123456", ...bad })).status, 400)
    await later()
  })
  await t.test("one address, one account, whichever confirms first", async () => {
    const one = s.browser(), a = await ask(one, "duo@exemplo.test"), first = codeFor("duo@exemplo.test"); await later(); const b = await ask(s.browser(), "duo@exemplo.test"), second = codeFor("duo@exemplo.test")
    const replies = await Promise.all([finish(one, a, first, { name: "Duo" }), finish(s.browser(), b, second, { name: "Duo" })]); assert.deepEqual(replies.map(r => r.status), [200, 200]); assert.equal(await db.storeAccount.count({ where: { email: "duo@exemplo.test" } }), 1); await later()
  })
  await t.test("adds, changes and removes the address, and the last way in stays", async () => {
    const { id } = await db.storeAccount.create({ data: { name: "Caio" } }), who = s.browser(); who.cookie = "primos_loja=" + await accounts.openSession(id, "Test"); await passkey(id, "caio")
    assert.equal((await who.send("POST", "account/passkey/remove", { id: "caio" })).status, 409, "no e-mail yet"); assert.equal((await s.guest.send("POST", "account/email/change", { email: "caio@exemplo.test" })).status, 409)
    const attempt = await ask(who, "caio@exemplo.test", "account/email/change"), code = codeFor("caio@exemplo.test"); assert.match(box.at(-1)!.text, /para confirmar este e-mail/)
    assert.equal((await view(who))!.email, null, "only after the code")
    // Neither a guest nor another account can use it.
    assert.equal((await finish(s.browser(), attempt, code, { name: "X" })).data.code, "signin"); const other = await enter("dani@exemplo.test", "Dani"); assert.equal((await finish(other.who, attempt, code)).data.code, "signin")
    assert.equal((await finish(who, attempt, code)).status, 200); assert.equal((await view(who))!.email, "caio@exemplo.test"); await later()
    // An address of someone else: said only to whoever reads that mailbox.
    const taken = await ask(who, "dani@exemplo.test", "account/email/change"); assert.equal((await finish(who, taken, codeFor("dani@exemplo.test"))).data.code, "used"); assert.equal((await view(who))!.email, "caio@exemplo.test"); await later()
    const next = await ask(who, "caio.novo@exemplo.test", "account/email/change"); assert.equal((await finish(who, next, codeFor("caio.novo@exemplo.test"))).status, 200); await later()
    const old = s.browser(), lost = await ask(old, "caio@exemplo.test"); assert.deepEqual((await finish(old, lost, codeFor("caio@exemplo.test"))).data, { need: "name" }, "the address before opens nothing"); await later()
    // The key may go while the e-mail stays, and the reverse, never both, not even together.
    const together = await Promise.all([who.send("POST", "account/passkey/remove", { id: "caio" }), who.send("POST", "account/email/remove", {})]); assert.deepEqual(together.map(r => r.status).sort(), [200, 409])
    const left = (await view(who))!; assert.equal(left.passkeys.length + (left.email ? 1 : 0), 1)
    assert.equal((await other.who.send("POST", "account/email/remove", {})).status, 409, "the only way in")
    await passkey(other.id, "dani"); const pending = await ask(other.who, "dani2@exemplo.test", "account/email/change"); assert.equal((await other.who.send<StoreAccountView>("POST", "account/email/remove", {})).data.email, null)
    assert.equal((await finish(other.who, pending, codeFor("dani2@exemplo.test"))).data.code, "expired", "a change on its way ends too"); await later()
    // While no code can be sent, the e-mail is no way in.
    const eva = await enter("eva@exemplo.test", "Eva"); await passkey(eva.id, "eva"); await saveSettings({ STORE_EMAIL_FROM: null }, audit); assert.equal((await eva.who.send("POST", "account/passkey/remove", { id: "eva" })).status, 409); await saveSettings({ STORE_EMAIL_FROM: "loja@exemplo.test" }, audit)
  })
  await t.test("an address never links a profile, and the counter's code frees the one before", async () => {
    const customerId = await s.person("Fabi Cadastrada", { email: "fabi@exemplo.test", phone: "21966660001" }), old = await enter("fabi@exemplo.test", "Fabi"); assert.equal((await view(old.who))!.linked, false)
    const counter = async () => (await ok<{ code: string }>("POST", "online/customers/code", { customerId })).code
    assert.equal((await old.who.send("POST", "account/link", { code: await counter() })).status, 200)
    const waiting = await ask(s.browser(), "fabi@exemplo.test"), code = codeFor("fabi@exemplo.test"); await later()
    const fresh = await enter("fabi.nova@exemplo.test", "Fabi"); assert.equal((await fresh.who.send("POST", "account/link", { code: await counter() })).status, 200)
    assert.equal(await view(old.who), null); const now = (await view(fresh.who))!; assert.deepEqual([now.linked, now.email], [true, "fabi.nova@exemplo.test"]); assert.equal(await db.storeAccount.count({ where: { email: "fabi@exemplo.test" } }), 0)
    assert.equal((await finish(s.browser(), waiting, code, { name: "Fabi" })).data.code, "expired")
    const copy = await fresh.who.send<{ conta: { email: string } }>("GET", "account/copy"); assert.equal(copy.data.conta.email, "fabi.nova@exemplo.test")
    await s.run("anonymize", { customerId, version: (await db.customer.findUniqueOrThrow({ where: { id: customerId } })).version, reason: "Pedido do titular" }); assert.equal(await db.storeAccount.count({ where: { email: { startsWith: "fabi" } } }), 0); assert.doesNotMatch(JSON.stringify(await db.storeEmailCode.findMany()), /fabi/)
  })
  await t.test("erasing the account takes the address along", async () => {
    const gone = await enter("gil@exemplo.test", "Gil"), sent = await db.storeEmailCode.count(), waiting = await ask(s.browser(), "gil@exemplo.test")
    assert.equal((await gone.who.send("POST", "account/close", { confirm: true })).status, 200); assert.equal(await db.storeAccount.count({ where: { email: "gil@exemplo.test" } }), 0)
    assert.doesNotMatch(JSON.stringify(await db.storeEmailCode.findMany()), /gil@/); assert.equal(await db.storeEmailCode.count(), sent + 1, "still counted"); assert.equal((await finish(s.browser(), waiting, codeFor("gil@exemplo.test"), { name: "Gil" })).data.code, "expired")
    // Opening and erasing accounts gives nobody more messages to someone else's address.
    await later(); const { id } = await db.storeAccount.create({ data: { name: "Insistente" } }), who = s.browser(); who.cookie = "primos_loja=" + await accounts.openSession(id, "Test"); await ask(who, "vitima@exemplo.test", "account/email/change")
    assert.equal((await who.send("POST", "account/close", { confirm: true })).status, 200); assert.equal((await s.guest.send("POST", "account/email", { email: "vitima@exemplo.test" })).data.code, "slow"); await later()
  })
  await t.test("sessions last from the last visit, and an ended one never returns", async () => {
    const { who, id } = await enter("hugo@exemplo.test", "Hugo"), sessions = { where: { accountId: id } }, end = async () => +(await db.storeSession.findFirstOrThrow(sessions)).expiresAt, put = (ms: number) => db.storeSession.updateMany({ ...sessions, data: { expiresAt: new Date(Date.now() + ms) } })
    const visit = (path = "account", method = "GET") => fetch(s.origin + "/api/store/" + path, { method, headers: { cookie: who.cookie, ...(method === "GET" ? {} : { origin: s.origin, "content-type": "application/json" }) }, body: method === "GET" ? undefined : "{}" })
    const fresh = await end(); assert.equal((await visit()).headers.get("set-cookie"), null); assert.equal(await end(), fresh, "at most once a day")
    await put(59 * day + 60_000); assert.equal((await visit()).headers.get("set-cookie"), null)
    await put(10 * day); const replies = await Promise.all(Array.from({ length: 6 }, () => visit())), set = replies.flatMap(r => r.headers.getSetCookie()); assert.equal(set.length, 1, "one write for many requests"); assert.match(set[0], /Max-Age=5184000/); assert.match(set[0], /HttpOnly/); assert.ok(set[0].startsWith(who.cookie + ";")); assert.ok(await end() > Date.now() + 59 * day)
    await put(-1); const dead = await end(), over = await visit(); assert.equal(await over.json(), null); assert.equal(over.headers.get("set-cookie"), null); assert.equal(await end(), dead)
    await put(10 * day); const out = (await visit("account/signout", "POST")).headers.getSetCookie(); assert.equal(out.length, 1); assert.match(out[0], /Max-Age=0/); assert.equal(await (await visit()).json(), null); assert.equal(await db.storeSession.count(sessions), 0)
  })
  await t.test("limits for an address, a visitor and everyone", async () => {
    await db.storeEmailCode.deleteMany()
    for (let i = 0; i < addressLimit[0]; i++) { await askCode("inunda@exemplo.test", "198.51.100." + i); await later() }
    await assert.rejects(askCode("inunda@exemplo.test", "198.51.100.99"), /Muitos códigos para este e-mail/)
    // Two at the same moment: one message.
    const pair = await Promise.allSettled([1, 2, 3].map(n => askCode("junto@exemplo.test", "198.51.100." + n))); assert.equal(pair.filter(p => p.status === "fulfilled").length, 1)
    delete process.env.PRIMOS_STORE_UNLIMITED
    try {
      await db.storeEmailCode.deleteMany(); await saveSettings({ STORE_EMAIL_DAILY_LIMIT: "300" }, audit)
      // Neighbours of one IPv6 network are one visitor.
      const tries = await Promise.allSettled(Array.from({ length: visitorLimit[0] + 3 }, (_, i) => askCode(`v${i}@exemplo.test`, "2001:db8:1:2::" + i))); assert.equal(tries.filter(r => r.status === "fulfilled").length, visitorLimit[0])
      await askCode("outra@exemplo.test", "2001:db8:1:3::1"); await askCode("quatro@exemplo.test", "::ffff:198.51.100.7")
    } finally { process.env.PRIMOS_STORE_UNLIMITED = "1" }
    await db.storeEmailCode.deleteMany(); await saveSettings({ STORE_EMAIL_DAILY_LIMIT: "12" }, audit)
    const all = await Promise.allSettled(Array.from({ length: 14 }, (_, i) => askCode(`t${i}@exemplo.test`, "x" + i))); assert.equal(all.filter(r => r.status === "fulfilled").length, hourShare(12))
    await db.$executeRaw`UPDATE "StoreEmailCode" SET "createdAt" = now() - interval '2 hours'`; await askCode("t20@exemplo.test", "x"); await askCode("t21@exemplo.test", "x"); await assert.rejects(askCode("t22@exemplo.test", "x"), /Tente mais tarde ou peça sem conta/)
    await clearCodes(db, new Date(Date.now() + day + 1_000)); assert.equal(await db.storeEmailCode.count(), 0); await saveSettings({ STORE_EMAIL_DAILY_LIMIT: null }, audit)
  })
  await t.test("a failed sending says so, in Portuguese and without the address in the log", async () => {
    logged.length = 0
    setSender(async () => { throw new MailError("422 invalid_parameter") }); const refused = await s.guest.send("POST", "account/email", { email: "falha@exemplo.test" }); assert.equal(refused.status, 409); assert.equal(refused.data.code, "mail"); assert.match(refused.data.error!, /Não foi possível enviar o código/)
    arrive(); await ask(s.browser(), "falha@exemplo.test"); await later()
    setSender(async () => { throw new MailError("no answer", { sent: true }) }); assert.match((await s.guest.send("POST", "account/email", { email: "falha@exemplo.test" })).data.error!, /em um minuto/); arrive(); assert.equal((await s.guest.send("POST", "account/email", { email: "falha@exemplo.test" })).data.code, "slow", "it may have arrived")
    setSender(async () => { throw new MailError("403 invalid_api_key") }); assert.match((await s.guest.send("POST", "account/email", { email: "chave@exemplo.test" })).data.error!, /problema no restaurante/)
    setSender(async () => { throw new MailError("429 daily_quota_exceeded", { quota: true }) }); assert.match((await s.guest.send("POST", "account/email", { email: "cota@exemplo.test" })).data.error!, /limite de e-mails de hoje/)
    setSender(async () => { throw new Error("falha@exemplo.test 123456") }); await s.guest.send("POST", "account/email", { email: "outrafalha@exemplo.test" }); arrive()
    assert.equal(logged.length, 5); assert.doesNotMatch(logged.join("\n"), /@|\d{6}/)
  })
  await t.test("speaks to the provider as its documentation asks", async () => {
    type Seen = { method?: string; headers: Record<string, unknown>; body: Record<string, unknown> }
    const seen: Seen[] = [], answers: [number, object][] = []
    const provider = createServer(async (request, response) => { let text = ""; for await (const chunk of request) text += chunk; seen.push({ method: request.method, headers: request.headers, body: JSON.parse(text) }); const [status, body] = answers.shift() ?? [200, { id: "x" }]; if (!status) return void request.socket.destroy(); response.writeHead(status, { "content-type": "application/json", ...(status === 302 ? { location: "http://127.0.0.1:9/" } : {}) }).end(JSON.stringify(body)) })
    await new Promise<void>(done => provider.listen(0, "127.0.0.1", done)); process.env.PRIMOS_RESEND_URL = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/emails`
    const mail = { to: "ana@exemplo.test", subject: "x", text: "y" }, setup = { key, from: "loja@exemplo.test", limit: 90 }, send = () => resend(mail, setup, 'Primos "Lanches" <x>\r\n& Cia', "id-1"), fails = (check: Partial<MailError>) => assert.rejects(send(), error => { assert.ok(error instanceof MailError); for (const [k, v] of Object.entries(check)) assert.equal(error[k as "sent"], v, k); assert.doesNotMatch(error.message, /@/); return true })
    try {
      await send(); assert.equal(seen[0].method, "POST"); assert.equal(seen[0].headers.authorization, "Bearer " + key); assert.equal(seen[0].headers["idempotency-key"], "id-1"); assert.ok(seen[0].headers["user-agent"]); assert.deepEqual(seen[0].body, { from: '"Primos Lanches x & Cia" <loja@exemplo.test>', to: ["ana@exemplo.test"], subject: "x", text: "y" })
      seen.length = 0; answers.push([403, { statusCode: 403, name: "invalid_api_key", message: "ana@exemplo.test" }]); await fails({ sent: false, message: "403 invalid_api_key" }); assert.equal(seen.length, 1)
      seen.length = 0; answers.push([429, { name: "daily_quota_exceeded" }]); await fails({ sent: false, quota: true }); assert.equal(seen.length, 1, "no use insisting")
      seen.length = 0; answers.push([500, {}]); await send(); assert.equal(seen.length, 2); assert.equal(seen[1].headers["idempotency-key"], "id-1", "the same message")
      answers.push([0, {}], [422, { name: "invalid_parameter" }]); await fails({ sent: true }); answers.push([429, { name: "rate_limit_exceeded" }]); await send(); answers.push([302, {}], [302, {}]); await fails({ sent: true })
      // The whole way, from the customer's page to the provider.
      setSender(); seen.length = 0; const who = s.browser(), attempt = await ask(who, "inteiro@exemplo.test"), code = /\d{6}/.exec(String(seen[0].body.text))![0]; assert.match(String(seen[0].body.from), /^"Primos Teste" </); assert.deepEqual((await finish(who, attempt, code, { name: "Inteiro" })).data, { ok: true })
    } finally { delete process.env.PRIMOS_RESEND_URL; provider.close(); arrive() }
  })
  await t.test("a restored copy brings back no address removed or changed since, and no code", async () => {
    await db.storeEmailCode.deleteMany()
    const kept = await enter("fica@exemplo.test"), removed = await enter("sai@exemplo.test"), changed = await enter("antes@exemplo.test"), closed = await enter("fecha@exemplo.test"), giver = await enter("passa@exemplo.test"), stranger = await enter("estranho@exemplo.test")
    await passkey(removed.id, "sai"); const pending = await ask(s.browser(), "fica@exemplo.test"), code = codeFor("fica@exemplo.test"), copy = await createBackup("email")
    assert.equal((await removed.who.send("POST", "account/email/remove", {})).status, 200); await accounts.closeAccount(closed.id); await later()
    // One address goes from an account to another; both changed since the copy.
    const swap = async (one: typeof giver, email: string) => { const attempt = await ask(one.who, email, "account/email/change"); assert.equal((await finish(one.who, attempt, codeFor(email))).status, 200); await later() }
    await swap(giver, "depois@exemplo.test"); await swap(changed, "passa@exemplo.test")
    // As on another computer, where the same number is another person.
    await db.storeAccount.update({ where: { id: stranger.id }, data: { email: "outrapessoa@exemplo.test", createdAt: new Date(0) } })
    await restoreBackup(copy.name, audit, true, { start() {}, stop() {} })
    const emails = new Map((await db.storeAccount.findMany()).map(a => [a.id, a.email]))
    assert.deepEqual([kept, removed, changed, closed, giver, stranger].map(a => emails.get(a.id)), ["fica@exemplo.test", null, "passa@exemplo.test", undefined, "depois@exemplo.test", null])
    assert.equal(await db.storeEmailCode.count(), 0); assert.equal(await db.storeSession.count(), 0); await assert.rejects(confirmCode(pending, code, { name: "Fica", phone: "" }), /vencido/)
  })
})
