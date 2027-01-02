import assert from "node:assert/strict"
import test from "node:test"
process.env.DATABASE_URL ??= "postgresql://none@127.0.0.1:1/none"
const { said } = await import("../server/messaging/live/cart.ts")
const { atDoor } = await import("../server/messaging/live/payments.ts")

const door = [{ id: "cash", name: "Dinheiro", category: "cash" }, { id: "pix", name: "Pix", category: "pix" }, { id: "credit", name: "Crédito", category: "credit" }, { id: "debit", name: "Débito", category: "debit" }] as const
const plain = door.map(m => ({ ...m, base: m.name })), both = [{ id: "now:pix", name: "Pix agora", category: "pix" as const, ahead: "pix" as const, base: "Pix" }, { id: "now:card", name: "Cartão agora", category: "credit" as const, ahead: "card" as const, base: "Cartão" }, ...plain]
const read = (text: string, options: typeof both | typeof plain = plain) => { const found = said(text, options as typeof both); return found && [found.method.id, found.tender] }

test("what is written plainly about the payment", () => {
  for (const [text, tender] of [["Gigante portuguesa sem tomate, cortar fatias, refrigerante, dinheiro troco 100 rua padre boss 448", 10_000], ["pago em dinheiro, troco pra 50", 5_000], ["troco para R$ 100,00", 10_000], ["dinheiro, troco p/ 20", 2_000], ["dinheiro troco de 50", 5_000], ["dinheiro com nota de 100", 10_000], ["dinheiro sem troco", "exact"], ["em dinheiro, rua das flores 12", undefined], ["2 x-tudo no dinheiro", undefined]] as const)
    for (const options of [plain, both]) assert.deepEqual(read(text, options), ["cash", tender], text)
  assert.deepEqual(read("1 x-tudo pagar no crédito rua padre boss 672"), ["credit", undefined])
  assert.deepEqual(read("pix"), ["pix", undefined])
  // Now or at the door is for the customer to say.
  assert.equal(read("no pix", both), null)
  // Said to be at the door, it is no longer in doubt, whatever the form says.
  for (const [text, id] of [["credito na entrega", "credit"], ["pode entregar aqui, crédito na entrega", "credit"], ["débito quando chegar", "debit"], ["pix na retirada", "pix"]] as const) assert.deepEqual(read(text, both), [id, undefined], text)
  for (const text of ["no crédito", "crédito online", "cartão na entrega"]) assert.equal(read(text, both), null, text)
  for (const text of ["um x-tudo", "dinheiro ou pix", "metade no pix e metade em dinheiro", "não tenho dinheiro", "sem dinheiro", "no cartão", "crédito ou débito?"]) assert.equal(read(text), null, text)
})
test("what only exists on the provider's page is not offered at the door", () => {
  const online = [{ id: "o1", name: "Pix Online", category: "pix" }, { id: "o2", name: "Cartão Online", category: "credit" }] as const
  assert.deepEqual(atDoor([...door, ...online], ["o1", "o2"]).map(m => m.id), ["cash", "pix", "credit", "debit"])
  assert.deepEqual(atDoor([...door, ...online], []).map(m => m.id), ["cash", "pix", "credit", "debit"])
  // Another name, but the store's own beside one of the same kind.
  assert.deepEqual(atDoor([...door, { id: "mp", name: "Pix MP", category: "pix" as const }], ["mp"]).map(m => m.id), ["cash", "pix", "credit", "debit"])
  // The only Pix there is serves both.
  assert.deepEqual(atDoor([...door], ["pix", "credit"]).map(m => m.id), ["cash", "pix", "credit", "debit"])
})
