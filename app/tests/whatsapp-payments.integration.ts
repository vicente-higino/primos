// Pix and cards paid in a WhatsApp chat, against stand-ins of Action Connect, OpenAI and Mercado Pago. The order exists only
// once the provider confirms the money, and money for what cannot be made goes back by itself.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { promotion, when } from "./crm-tools.ts"
import { fakeMercadoPago, fakeSettings } from "./fake-mercado-pago.ts"
import { audit, isolated } from "./operations.ts"
import { ana, button, item, world } from "./whatsapp-live-tools.ts"
import { publishAreas } from "../server/areas.ts"
import { db } from "../server/db.ts"
import { command, setStopped } from "../server/messaging/live/inbox.ts"
import { tellPayments } from "../server/messaging/live/payments.ts"
import { sendDue } from "../server/messaging/live/send.ts"
import { answer } from "../server/messaging/live/worker.ts"
import { saveSettings } from "../server/settings.ts"
import { setIngredientAvailability } from "../server/stock.ts"
import { pixReturns, pixStep } from "../server/store/charges.ts"
import { inbox } from "../server/store/inbox.ts"
import { expireDue } from "../server/store/orders.ts"
import { everyItem } from "../src/crm/offers.ts"
import { defaultConfig, type StoreConfig } from "../src/store/config.ts"

const minute = 60_000
test("a WhatsApp customer pays by Pix or card before the kitchen starts", { skip: !isolated, timeout: 110_000 }, async t => {
  const bank = await fakeMercadoPago(); process.env.PRIMOS_MERCADO_PAGO_URL = bank.url
  t.after(async () => { bank.close(); await db.$disconnect() })
  const w = await world(), { state, deps } = w
  const pix: StoreConfig["pix"] = { on: true, key: "529.982.247-25", name: "Primos Teste", city: "Nova Iguaçu", method: "pix", minutes: 15 }, card: StoreConfig["card"] = { on: true, method: "credit", installments: 1, minutes: 30 }
  await db.storeVersion.create({ data: { version: 1, config: { ...defaultConfig, pix, card } as never, note: "", actor: "teste" } })
  await db.storeState.update({ where: { id: 1 }, data: { published: 1 } })
  await publishAreas({ version: 0, feeCents: 500, minutes: 30, areas: [] }, audit)
  const pickup: typeof state.script = (_, at) => ({ edits: [item(at("X-tudo"))], type: "Pickup" })
  state.script = pickup

  const last = () => state.phone.at(-1)!.body
  /** One round of the background work, and what reached the phone. */
  const round = async () => { const before = state.phone.length; await pixStep(state.now()); await expireDue(new Date(state.now())); await pixStep(state.now()); await tellPayments(deps); await sendDue(deps); return state.phone.slice(before).map(p => p.body) }
  const row = async () => db.onlineOrder.findFirstOrThrow({ where: { whatsapp: true }, orderBy: { createdAt: "desc" }, include: { charges: { orderBy: { createdAt: "desc" }, include: { refunds: true } }, order: { include: { payments: true, delivery: true, stationTasks: true, lines: true } } } })
  const refunded = async () => bank.of((await row()).charges[0].id).refunds.reduce((sum, r) => sum + r.amount, 0)
  /** The provider's notice only makes Primos ask at once. */
  const notice = async () => { await db.pixCharge.updateMany({ where: { id: (await row()).charges[0].id, checkAt: { not: null } }, data: { checkAt: new Date(0) } }) }
  const paid = async () => { bank.pay((await row()).charges[0].id); await notice() }
  /** Money that was on its way when the code was given up. The work in the background ends first, or it would undo this. */
  const paidLate = async () => {
    await pixStep(state.now())
    const { charges: [charge] } = await row()
    Object.assign(bank.of(charge.id), { status: "action_required", detail: "waiting_transfer" })
    await db.pixCharge.update({ where: { id: charge.id }, data: { state: "waiting", checkAt: new Date(0) } })
    await paid()
  }
  const fresh = async () => {
    state.script = pickup
    state.clock = 0; bank.will("ok"); await db.waQuote.updateMany({ where: { state: { in: ["open", "paying"] } }, data: { state: "void" } }); await db.onlineOrder.updateMany({ where: { state: "paying" }, data: { state: "canceled", decidedBy: "restauração" } })
    await db.order.updateMany({ data: { status: "completed" } }); await db.waOutbound.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 3_600_000) } }); await db.waUsage.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 3_600_000) } })
    await db.waChat.updateMany({ data: { state: "agent", reason: "", withdrawnAt: null, misses: 0, assignee: null } }); await db.$executeRaw`UPDATE "WaChat" SET cart = NULL`
  }
  /** Up to the code or the link. */
  const ask = async (how: "Pix agora" | "Cartão agora", order = "um x-tudo pra retirar", script = pickup) => { await fresh(); state.script = script; const ways = await w.say(order); const summary = await w.say(button(ways, how)); assert.equal(await w.say(button(summary, "Confirmar e pagar")), "", "nothing is promised before the provider answers"); return round() }
  const orders = async () => (await w.orders()).length

  await t.test("without a provider there is only paying at the door, as before", async () => {
    const ways = await w.say("um x-tudo pra retirar")
    assert.match(ways, /dinheiro, pix/); assert.doesNotMatch(ways, /agora|ao receber/)
    await saveSettings(fakeSettings, audit); await pixStep()
  })

  await t.test("Pix: the code comes alone, and the order only with the money", async () => {
    await fresh()
    const ways = await w.say("um x-tudo pra retirar")
    // Three buttons, as many as WhatsApp shows. How to pay at the counter is asked only of whoever wants to.
    assert.match(ways, /Como vai pagar: pix agora, cartão agora ou na retirada\?/)
    for (const title of ["Pix agora", "Cartão agora", "Na retirada"]) button(ways, title)
    assert.doesNotMatch(ways, /Dinheiro|ao receber/)
    for (const answer of [button(ways, "Na retirada"), "na retirada", "vou pagar quando buscar", "pago aí"]) {
      await fresh(); await w.say("um x-tudo pra retirar"); const how = await w.say(answer); assert.match(how, /Como vai pagar na retirada: dinheiro, pix, crédito ou débito\?/, answer)
      for (const title of ["Dinheiro", "Pix", "Crédito", "Débito"]) button(how, title)
      // Typed, it is no longer in doubt. Tapped, neither.
      assert.match(answer.length > 12 ? await w.say("pix") : await w.say(button(how, "Pix")), /Pagamento na retirada: Pix/, answer)
    }
    // Written with the order, the first step is skipped.
    await fresh(); assert.match(await w.say("um x-tudo, vou retirar e pagar aí"), /Como vai pagar na retirada: dinheiro/)
    // Two steps are not a trap: "agora" goes back, and changing the way to pay starts over.
    await fresh(); await w.say("um x-tudo pra retirar"); await w.say("na retirada"); assert.match(await w.say("melhor pagar agora".replace("melhor ", "")), /pix agora ou cartão agora/)
    await fresh(); await w.say("um x-tudo pra retirar")
    // Asked what is accepted, it says when each can be paid.
    assert.match(await w.say("vocês aceitam pix?"), /^Aceitamos pix agora, cartão agora, .+ ao receber\./)
    // Nor does it inside an order, whether the model picks one or says nothing. Saying when is enough.
    for (const payment of [1, null]) {
      await fresh(); state.script = (_, at) => ({ edits: [item(at("X-tudo"), { quantity: 3 })], type: "Pickup", payment })
      assert.match(await w.say("me ve 3 x tudo pra eu buscar ai, vou pagar no pix"), /pix agora ou pix na retirada/)
    }
    await fresh(); state.script = (input, at) => ({ edits: [item(at("X-tudo"))], type: "Pickup", payment: input.payments.indexOf("Pix ao receber") + 1 })
    assert.match(await w.say("um x-tudo pra retirar, pix quando chegar aí"), /Pagamento na retirada: Pix/)
    await fresh(); await w.say("um x-tudo pra retirar")
    // The word alone does not say when.
    const which = await w.say("pix")
    assert.match(which, /pix agora ou pix na retirada/)
    const summary = await w.say(button(which, "Pix agora"))
    assert.match(summary, /Pagamento: Pix agora, pelo Mercado Pago/)
    const before = await orders()
    await w.say(button(summary, "Confirmar e pagar"))
    assert.equal(await orders(), before)
    const [text, code, ...more] = await round()
    assert.equal(more.length, 0)
    assert.match(text, /Para pagar R\$ 21,00/)
    const { charges: [charge] } = await row()
    assert.equal(code, charge.payload); assert.deepEqual(state.phone.at(-1)!.sent.type, "text")
    assert.deepEqual(await round(), [], "once")
    // What the customer says proves nothing.
    assert.match(await w.say("já paguei"), /ainda não apareceu/)
    assert.match(await w.say(button(text, "Já paguei")), /ainda não apareceu/)
    assert.match(await w.say("quero mais um x-tudo"), /Falta só o pagamento de R\$ 21,00/)
    assert.equal(await w.say("ok"), "")
    await w.webhook(w.event("message.received", { from: ana, message_id: crypto.randomUUID(), type: "image", message: { from: ana.slice(1), type: "image", image: { caption: "comprovante" } } })); await w.step()
    assert.match(last(), /ainda não apareceu/)
    assert.equal((await w.chat()).state, "agent"); assert.equal(await orders(), before)
    await paid()
    const [done, ...rest] = await round()
    assert.equal(rest.length, 0)
    const { order, state: ended, charges } = await row()
    assert.equal(ended, "accepted"); assert.equal(order!.source, "WhatsApp"); assert.equal(order!.customer, "Ana"); assert.equal(order!.contactPhone, "11900000201"); assert.ok(order!.stationTasks.length)
    assert.deepEqual(order!.payments.map(p => [p.method, p.amount.toNumber(), p.shiftId]), [["pix", 21, null]])
    assert.equal(charges[0].paymentId, order!.payments[0].id)
    assert.match(done, new RegExp(`#${order!.number}[^]*Pago com Pix`))
    assert.equal(await orders(), before + 1); assert.equal((await w.chat()).cart, null)
    // Every button again, and the provider's notice twice.
    assert.match(await w.say(button(summary, "Confirmar e pagar")), new RegExp(`#${order!.number} já está confirmado`))
    assert.match(await w.say(button(text, "Já paguei")), new RegExp(`#${order!.number} foi recebido`))
    await Promise.all([round(), round()]); assert.equal(await orders(), before + 1)
    assert.equal((await db.payment.count({ where: { orderId: order!.id } })), 1)
    // It never looks like a request of the online store.
    assert.ok(!JSON.stringify(await inbox()).includes((await row()).code)); assert.equal((await pixReturns()).length, 0)
    for (const sent of state.bodies) assert.ok(!sent.includes(charge.payload!) && !sent.includes("mercadopago"))
  })

  await t.test("a delivery paid ahead leaves nothing to collect at the door", async () => {
    const delivery: typeof state.script = (_, at) => ({ edits: [item(at("X-tudo"))], type: "Delivery", address: { street: "Rua Teste", number: "12", complement: null, district: "Centro", reference: "portão azul" } })
    assert.equal((await ask("Pix agora", "um x-tudo pra entregar na Rua Teste 12, Centro, portão azul", delivery)).length, 2)
    await paid(); await round()
    const { order } = await row()
    assert.equal(order!.total.toNumber(), 26); assert.equal(order!.delivery!.collection, "prepaid"); assert.equal(order!.delivery!.fee.toNumber(), 5); assert.match(order!.delivery!.address, /Rua Teste, 12, Centro/); assert.equal(order!.delivery!.reference, "portão azul"); assert.equal(order!.delivery!.phone, "11900000201")
    assert.equal(order!.payments[0].amount.toNumber(), 26)
  })

  await t.test("card: the provider's page, refused once and then approved", async () => {
    const before = await orders(), [link, ...more] = await ask("Cartão agora")
    assert.equal(more.length, 0)
    const { charges: [charge] } = await row()
    assert.ok(link.includes(charge.url!)); assert.match(link, /Nunca envie os dados do cartão/)
    bank.refuse(charge.id); await notice()
    assert.match((await round()).join(), /não foi aprovado/)
    assert.deepEqual(await round(), [])
    await paid()
    assert.match((await round()).join(), /Pago com cartão/)
    assert.equal(await orders(), before + 1); assert.equal((await row()).order!.payments[0].method, "credit")
  })

  await t.test("changing the order ends the code, and money sent to it even so goes back", async () => {
    const before = await orders(), [text] = await ask("Pix agora")
    assert.match(await w.say(button(text, "Mudar pedido")), /O que você quer mudar/)
    assert.equal((await row()).state, "canceled")
    assert.equal(((await w.chat()).cart as { lines: object[] }).lines.length, 1, "nothing has to be asked again")
    // Paid in the bank's application in the same moment, before the provider heard of it.
    await paidLate()
    const said = await round(); state.clock += minute; said.push(...await round())
    assert.equal(await refunded(), 21); assert.equal(said.filter(x => /Devolvi o valor inteiro/.test(x)).length, 1)
    assert.equal(await orders(), before)
    // An old button gives up nothing new.
    state.clock = 0
    const summary = await w.say(button(text, "Já paguei")); assert.match(summary, /Não encontrei um pagamento aberto/)
  })

  await t.test("paid in the instant of changing: the money wins and the order goes on", async () => {
    const before = await orders(), [text] = await ask("Pix agora")
    await paid()
    assert.equal(await w.say(button(text, "Mudar pedido")), "")
    assert.match((await round()).join(), /Pedido confirmado/)
    assert.equal(await orders(), before + 1); assert.equal(await refunded(), 0)
  })

  await t.test("the time ends: no order, and one tap to try again or pay otherwise", async () => {
    const before = await orders()
    await ask("Pix agora")
    state.clock = 18 * minute
    const [ended] = await round()
    assert.match(ended, /O tempo para pagar acabou/)
    const again = await w.say(button(ended, "Tentar de novo"))
    assert.match(again, /Pagamento: Pix agora/)
    const ways = await w.say(button(ended, "Pagar de outro jeito"))
    const change = await w.say(button(await w.say(button(ways, "Na retirada")), "Dinheiro")), summary = await w.say(button(change, "Sem troco"))
    assert.match(await w.say(button(summary, "Confirmar pedido")), /Pedido confirmado/)
    assert.equal(await orders(), before + 1)
  })

  await t.test("what ran out while they paid goes back whole, with the reason", async () => {
    const before = await orders()
    await ask("Pix agora")
    const patty = await db.ingredient.findFirstOrThrow({ where: { name: "Hambúrguer" } })
    await setIngredientAvailability(patty.id, false, audit)
    await paid()
    const said = (await round()).join()
    assert.match(said, /Não consegui fazer o pedido: .*X-tudo.* em falta/); assert.match(said, /valor inteiro está sendo devolvido/)
    await round(); assert.equal(await refunded(), 21); assert.equal(await orders(), before); assert.equal((await row()).state, "rejected")
    await setIngredientAvailability(patty.id, true, audit)
  })

  await t.test("a provider that does not answer charges nobody twice, and says so", async () => {
    await fresh()
    const before = await orders(), ways = await w.say("um x-tudo pra retirar"), summary = await w.say(button(ways, "Pix agora")), made = bank.rows.size
    bank.will("lost")
    await w.say(button(summary, "Confirmar e pagar")); await pixStep(state.now())
    bank.will("ok"); state.clock = 15_000
    assert.equal((await round()).length, 2); assert.equal(bank.rows.size, made + 1)
    // Away for good.
    await fresh()
    const other = await w.say(button(await w.say("um x-tudo pra retirar"), "Pix agora"))
    bank.will("down"); await w.say(button(other, "Confirmar e pagar"))
    for (const at of [15_000, 60_000]) { state.clock = at; await round() }
    assert.match(last(), /Não consegui gerar o pagamento agora/)
    assert.equal((await row()).state, "canceled"); assert.equal(await orders(), before)
    bank.will("ok")
    button(await w.say(button(last(), "Pagar de outro jeito")), "Na retirada")
  })

  await t.test("nobody ends a payment without being told, whatever their screen showed", async () => {
    await ask("Pix agora")
    const { id: chatId, version } = await w.chat(), staff = { actor: "gerente", assign: true }, reply = { action: "reply", chatId, id: randomUUID(), body: "Oi, sou da equipe" } as const
    for (const input of [{ action: "take", chatId, version }, { action: "assign", chatId, version, login: "gerente" }, { action: "mute", chatId, version }, reply] as const) await assert.rejects(command(input, staff, w.config), /pagando agora/, input.action)
    assert.equal((await row()).state, "paying"); assert.equal((await w.chat()).version, version); assert.equal(await db.waOutbound.count({ where: { key: "primos:staff:" + reply.id } }), 0)
    await command({ ...reply, endPayment: true }, staff, w.config); await round()
    assert.equal((await row()).state, "canceled"); assert.equal(await db.waOutbound.count({ where: { key: "primos:staff:" + reply.id } }), 1)
  })

  await t.test("a chat that goes to the team, to silence or to a stop takes its code with it", async () => {
    const take = async () => { const { id: chatId, version } = await w.chat(); await command({ action: "take", chatId, version, endPayment: true }, { actor: "gerente", assign: true }, w.config) }
    const stop = (on: boolean) => setStopped(on, { actor: "gerente", deviceId: "test" })
    const cases: [string, () => Promise<unknown>, RegExp | null, () => Promise<unknown>][] = [
      ["allergy", () => w.say("tenho alergia a amendoim"), /alergia[^]*deixou de valer/, async () => {}], ["takeover", take, null, async () => {}], ["phone", () => w.webhook(w.echo("Oi, aqui é a Bia")), null, async () => {}],
      ["PARAR", () => w.say("parar"), null, async () => {}], ["stop", () => stop(true), null, () => stop(false)], ["off", async () => { state.on = false }, null, async () => { state.on = true }]]
    for (const [name, act, says, undo] of cases) {
      // Paid afterwards: no order, and the money goes back.
      let before = await orders()
      await ask("Pix agora"); await act(); if (says) assert.match(last(), says, name)
      await round()
      assert.equal((await row()).state, "canceled", name)
      await paidLate()
      await round(); await round()
      assert.equal(await refunded(), 21, name); assert.equal(await orders(), before, name)
      await undo()
      // Paid just before: the order goes on.
      before = await orders()
      await ask("Pix agora"); bank.pay((await row()).charges[0].id); await act(); await round(); await round()
      assert.equal(await orders(), before + 1, name); assert.equal((await row()).state, "accepted", name)
      if (name === "stop" || name === "off") { assert.match((await w.chat()).reason, /pago, e o cliente ainda não foi avisado/, name); await undo(); assert.match((await round()).join(), /Pago com Pix/, name) }
      await undo().catch(() => {})
    }
  })

  await t.test("a promotion that depends on paying by Pix is honoured", async () => {
    const definition = promotion({ kind: "percent", percent: 1_000, of: everyItem }, { text: "10% no Pix", rules: when({ kind: "method", in: ["pix"] }) })
    await db.offer.create({ data: { kind: "promotion", name: "Pix 10%", status: "active", version: 1, actor: "gerente", versions: { create: { version: 1, definition: definition as never, actor: "gerente" } } } })
    const [text] = await ask("Pix agora")
    assert.match(text, /R\$ 18,90/)
    await paid(); assert.match((await round()).join(), /Total: R\$ 18,90/)
    const { order } = await row(); assert.equal(order!.total.toNumber(), 18.9); assert.equal(order!.payments[0].amount.toNumber(), 18.9)
    await db.offer.updateMany({ data: { status: "paused" } })
  })

  await t.test("nothing written for the team reaches the customer, and a paid request nobody settled asks for nothing", async () => {
    await ask("Pix agora"); await db.onlineOrder.update({ where: { id: (await row()).id }, data: { state: "rejected", message: "O total mudou. Recuse e peça para o cliente enviar de novo.", decidedAt: new Date() } })
    const [said] = await round(); assert.match(said, /^Não consegui fazer o pedido\./); assert.doesNotMatch(said, /Recuse/)
    // As a restored copy leaves it: paid, ended and waiting for a person.
    await ask("Pix agora"); const { id, charges: [charge] } = await row()
    await db.pixCharge.update({ where: { id: charge.id }, data: { state: "confirmed", confirmedAt: new Date(), problem: "Pago antes de restaurar uma cópia", checkAt: null } }); await db.onlineOrder.update({ where: { id }, data: { state: "expired", decidedAt: new Date() } })
    assert.deepEqual(await round(), [])
    await db.pixCharge.update({ where: { id: charge.id }, data: { problem: null, state: "canceled" } })
  })

  await t.test("another way to pay is offered in words too, and an open payment is not erased", async () => {
    await ask("Pix agora")
    const other = await w.say("melhor pago em dinheiro na entrega"); assert.match(other, /Quer pagar de outro jeito/); button(other, "Pagar de outro jeito")
    const { id: chatId, version } = await w.chat()
    await assert.rejects(command({ action: "erase", chatId, version }, { actor: "gerente", assign: true }, w.config), /pagamento aberto/)
  })

  await t.test("two processes make one payment and one order", async () => {
    await fresh()
    const before = await orders(), summary = await w.say(button(await w.say("um x-tudo pra retirar"), "Pix agora")), made = bank.rows.size
    await Promise.all([1, 2, 3].map(() => w.webhook(w.wrapped(button(summary, "Confirmar e pagar")))))
    await Promise.all([answer(deps, 0), answer(deps, 0)])
    await Promise.all([pixStep(), pixStep()]); await Promise.all([tellPayments(deps), tellPayments(deps)]); await Promise.all([sendDue(deps), sendDue(deps)])
    assert.equal(bank.rows.size, made + 1); assert.equal(await db.waOutbound.count({ where: { key: { startsWith: "primos:pay:" + (await row()).charges[0].id } } }), 2)
    await paid(); await Promise.all([pixStep(), pixStep()]); await Promise.all([tellPayments(deps), tellPayments(deps)]); await sendDue(deps)
    assert.equal(await orders(), before + 1); assert.equal(await db.payment.count({ where: { orderId: (await row()).orderId! } }), 1)
  })
})
