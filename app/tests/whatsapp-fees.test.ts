import assert from "node:assert/strict"
import test from "node:test"
import { areaNamed, feeAsk, feeSpan } from "../server/messaging/live/fees.ts"
import type { Area, DeliveryPlan } from "../src/areas.ts"

const area = (name: string, feeCents: number | null, active = true) => ({ id: name, name, active, feeCents, minutes: null, points: [] }) as unknown as Area
const plan: DeliveryPlan = { version: 1, feeCents: 700, minutes: 30, areas: [area("Centro", 500), area("Vila Nova", null), area("Longe", 2000, false)] }

test("only a question about the fee is one", () => {
  for (const text of ["quanto custa a entrega?", "Oi, boa noite! Quanto é a entrega?", "qual o valor do frete", "taxa de entrega?", "entrega quanto é", "vocês cobram entrega?", "quanto vcs cobram pra entregar", "tem taxa de entrega?"])
    assert.deepEqual(feeAsk(text), { place: "" }, text)
  assert.deepEqual(feeAsk("quanto fica a entrega pro Centro?"), { place: "centro" })
  assert.deepEqual(feeAsk("entrega na vila nova quanto é?"), { place: "vila nova" })
  assert.deepEqual(feeAsk("qual a taxa de entrega pra Rua das Flores, 200"), { place: "rua das flores 200" })
  for (const text of ["entrega", "quero 2 x-tudo, quanto fica com entrega?", "um x-tudo pra entrega", "quanto custa o x-tudo?", "qual o valor da entrega e do x-tudo?", "vocês entregam no centro?", "entrega na rua das flores 200", "minha entrega está demorando", ""])
    assert.equal(feeAsk(text), null, text)
})
test("the fees come from the plan, without the areas that are off", () => {
  assert.deepEqual(feeSpan(plan), { from: 500, to: 700 })
  assert.deepEqual(feeSpan({ ...plan, areas: [] }), { from: 700, to: 700 })
  assert.deepEqual(areaNamed(plan, "centro"), { name: "Centro", feeCents: 500 })
  assert.deepEqual(areaNamed(plan, "rua tal vila nova"), { name: "Vila Nova", feeCents: 700 })
  assert.equal(areaNamed(plan, "longe"), null)
  assert.equal(areaNamed(plan, "centro perto da vila nova"), null, "two names tell nothing")
})
