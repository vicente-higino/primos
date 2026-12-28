import assert from "node:assert/strict"
import test from "node:test"
process.env.DATABASE_URL ??= "postgresql://none@127.0.0.1:1/none"
const { repeatAsk } = await import("../server/messaging/live/repeat.ts")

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
