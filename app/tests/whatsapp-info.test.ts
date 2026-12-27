import assert from "node:assert/strict"
import test from "node:test"
import { infoAsk } from "../server/messaging/live/info.ts"

test("where the restaurant is and how to pay, and nothing that only sounds like it", () => {
  for (const text of ["onde vocês ficam?", "Oi, boa noite! Onde fica a loja?", "qual o endereço de vocês", "me manda a localização de vcs", "onde é", "qual é o endereço pra eu buscar?", "como faço pra chegar no endereço"])
    assert.deepEqual(infoAsk(text), { where: true, pay: false, rest: "" }, text)
  for (const text of ["aceitam cartão?", "vocês aceitam pix", "oi, quais as formas de pagamento?", "posso pagar com cartão?", "tem maquininha de cartão?", "aceita VR ou vale refeição?", "como posso pagar?", "vcs recebem dinheiro na entrega?"])
    assert.deepEqual(infoAsk(text), { where: false, pay: true, rest: "" }, text)
  for (const text of ["onde está meu pedido?", "meu endereço é Rua das Flores 200", "um x-tudo no cartão", "pago no pix", "pode ser no pix", "vou pagar em dinheiro", "pix", "cartão de crédito", "entrega no endereço que falei", "tem x-tudo?", "quanto custa?", "a localização é essa", "onde está o entregador"])
    assert.equal(infoAsk(text), null, text)
})
test("beside an order, and in the middle of one", () => {
  assert.deepEqual(infoAsk("Quero um x-tudo pra retirar. Onde vocês ficam?"), { where: true, pay: false, rest: "Quero um x-tudo pra retirar." })
  assert.deepEqual(infoAsk("oi\nonde vocês ficam?\naceitam pix?"), { where: true, pay: true, rest: "" })
  // An answer to what was just asked is not a question.
  assert.equal(infoAsk("posso pagar no pix?", "payment"), null)
  assert.deepEqual(infoAsk("aceitam cartão?", "payment"), { where: false, pay: true, rest: "" })
  assert.equal(infoAsk("na localização", "where"), null)
  assert.equal(infoAsk("manda a localização", "pin"), null)
})
