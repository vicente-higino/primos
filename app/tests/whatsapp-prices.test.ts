import assert from "node:assert/strict"
import test from "node:test"
import { namedIn } from "../server/messaging/live/prices.ts"
import type { MenuItem } from "../src/catalog.ts"

const items = ["X-tudo", "X-tudo duplo", "X-bacon", "Pizza média", "Pizza grande", "Coca-Cola lata", "Coca-Cola 2 L", "Suco de laranja", "Batata frita"].map((name, i) => ({ id: "p" + i, name, availability: "active" }) as MenuItem)
const names = (text: string, menu = items) => namedIn(text, menu).map(i => i.name)

test("the products a price question names", () => {
  for (const text of ["quanto custa o X-tudo?", "xtudo quanto é", "preço dos x tudos"]) assert.deepEqual(names(text), ["X-tudo"], text)
  assert.deepEqual(names("quanto é o x-tudo duplo?"), ["X-tudo duplo"], "never the shorter name inside it")
  assert.deepEqual(names("x-tudo duplo e x-tudo, quanto fica?"), ["X-tudo", "X-tudo duplo"])
  assert.deepEqual(names("quanto tá a pizza?"), ["Pizza média", "Pizza grande"])
  assert.deepEqual(names("quanto custa a pizza grande de calabresa"), ["Pizza grande"])
  const long = ["Pizza Gigante 45cm", "Pizza Média 30cm"].map((name, i) => ({ ...items[0], id: "l" + i, name }))
  assert.deepEqual(names("quanto é a pizza média?", long), ["Pizza Média 30cm"]); assert.deepEqual(names("quanto é a gigante?", long), [])
  assert.deepEqual(names("quanto é a coca?"), ["Coca-Cola lata", "Coca-Cola 2 L"])
  assert.deepEqual(names("valor da batata"), ["Batata frita"])
})
test("a question about the menu names none", () => {
  for (const text of ["quanto custam os lanches?", "me passa os preços", "tem promoção?", "qual o valor da entrega?", "o que tem de grande?", ""]) assert.deepEqual(names(text), [], text)
  assert.deepEqual(names("quanto custa o suco?", Array.from({ length: 7 }, (_, i) => ({ ...items[7], id: "s" + i, name: "Suco " + i }))), [], "too many to list")
  assert.deepEqual(names("quanto custa o x-tudo?", [{ ...items[0], availability: "archived" }]), [])
})
