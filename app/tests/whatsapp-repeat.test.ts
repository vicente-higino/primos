import assert from "node:assert/strict"
import test from "node:test"
process.env.DATABASE_URL ??= "postgresql://none@127.0.0.1:1/none"
const { repeatAsk, samePlace } = await import("../server/messaging/live/repeat.ts")

test("a request to repeat an order, and nothing that only sounds like it", () => {
  for (const text of ["repetir ultimo pedido", "Repetir último pedido", "repete o pedido anterior por favor", "o de sempre", "quero o mesmo pedido de ontem", "a mesma coisa da última vez", "oi, boa noite! quero repetir o último pedido", "manda o de sempre", "repetir meu último pedido", "quero o meu pedido anterior", "tem como repetir meu ultimo pedido?", "repetir a última compra", "melhor repetir meu último pedido"])
    assert.deepEqual(repeatAsk(text), { earlier: true, rest: "" }, text)
  for (const text of ["pedir msm coisa", "quero a mesma coisa", "o mesmo pedido", "repete o pedido", "pode repetir"]) assert.deepEqual(repeatAsk(text), { earlier: false, rest: "" }, text)
  for (const text of ["um x-tudo", "quero o mesmo", "mais um igual", "o mesmo endereço", "2 x-tudo iguais", "a última coca", "repete o x-tudo", "não quero repetir", "qual foi meu último pedido? veio errado", "sempre peço x-tudo", "cadê meu pedido", "como tá meu último pedido", "meu pedido", "cancela meu último pedido", "meu último pedido veio frio"])
    assert.equal(repeatAsk(text), null, text)
})
test("with a change, the change is read on its own", () => {
  assert.deepEqual(repeatAsk("repetir o último pedido, mas sem cebola"), { earlier: true, rest: "sem cebola" })
  assert.deepEqual(repeatAsk("o mesmo pedido de ontem só que pra retirar"), { earlier: true, rest: "pra retirar" })
  assert.deepEqual(repeatAsk("quero a mesma coisa. pago no pix"), { earlier: false, rest: "pago no pix" })
})
test("the same address, alone or inside an order", () => {
  for (const text of ["x-bacon com carne de frango no lugar da outra", "põe cheddar no lugar do outro", "atum no lugar da última"]) assert.equal(samePlace(text), null, text)
  for (const text of ["entrega no lugar da outra vez", "no endereço do outro pedido"]) assert.ok(samePlace(text), text)
  for (const text of ["Msm endereço", "Último endereço", "mesmo endereço", "no mesmo endereço", "o mesmo endereço de sempre", "endereço de sempre", "entrega no mesmo lugar", "é o mesmo endereço da última vez", "manda pro mesmo endereço", "meu ultimo endereço", "endereço do último pedido", "endereço é o mesmo", "msm end", "msg endereco", "ultimo enderco", "entrega msg endereço"])
    assert.deepEqual(samePlace(text), { rest: "" }, text)
  assert.deepEqual(samePlace("um x-tudo, entrega no mesmo endereço, pago no pix"), { rest: "um x-tudo, pago no pix" })
  assert.deepEqual(samePlace("mesmo endereço, dinheiro troco 50"), { rest: "dinheiro troco 50" })
  assert.deepEqual(samePlace("dois x-egg, manda no msg endereco, no pix"), { rest: "dois x-egg, no pix" })
  for (const text of ["Rua Padre Fictício 448", "mandei o endereço por msg", "não é o mesmo endereço", "o mesmo endereço que eu falei", "mudei de endereço", "qual o endereço de vocês", "o mesmo lanche", "último pedido", "meu endereço é Rua Tal 3"]) assert.equal(samePlace(text), null, text)
})
