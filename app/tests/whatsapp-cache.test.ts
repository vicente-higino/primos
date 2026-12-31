import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { menuItems, type MenuItem } from "../src/catalog.ts"
import { askModel, cost, formOnly, requestBody, withOptions, worstCost } from "../server/messaging/live/model.ts"
import { secondBody } from "../server/messaging/live/second.ts"

const product: MenuItem = { ...menuItems.find(p => p.extras.length >= 2)!, id: "internal", prices: {}, availability: "active", minutes: null }
const products = [product], cart = { lines: [] }
const first = requestBody({ products, categories: [], payments: [], cart, text: "texto privado" })
const prefix = (body: string) => JSON.parse(body).input.slice(0, 2)

test("the pizza reminder is fixed, customer-only and outside the cached menu on both readings", () => {
  const text = "duas pizzas, uma de presunto e outra de portuguesa"
  const one = requestBody({ products, categories: [], payments: [], cart, text })
  const two = secondBody(products, [{ from: "customer", text }])
  assert.deepEqual(prefix(one), prefix(first))
  assert.deepEqual(prefix(two), prefix(secondBody(products, [])))
  for (const body of [one, two]) {
    const last = JSON.parse(body).input.at(-1)
    assert.equal(last.role, "developer")
    assert.match(last.content, /duas linhas/)
    assert.doesNotMatch(last.content, /presunto|portuguesa/)
  }
  assert.equal(JSON.parse(secondBody(products, [{ from: "restaurant", text }])).input.length, 3)
})

test("both explicit boundaries exclude all customer data and follow the menu", () => {
  const next = requestBody({ products, categories: [], payments: ["Débito"], cart: { lines: [], asked: "choice" },
    text: "outra mensagem", before: "me vê dois", history: [{ from: "customer", text: "Rua Teste" }] })
  const second = secondBody(products, [{ from: "customer", text: "texto privado" }])
  assert.deepEqual(prefix(first), prefix(next))
  assert.deepEqual(prefix(second), prefix(secondBody(products, [])))
  for (const body of [first, second]) {
    assert.doesNotMatch(JSON.stringify(prefix(body)), /texto privado|internal/)
    assert.deepEqual(JSON.parse(body).prompt_cache_options, { mode: "explicit", ttl: "30m" })
    assert.equal(prefix(body)[1].content[0].prompt_cache_breakpoint.mode, "explicit")
    assert.equal(body.match(/prompt_cache_breakpoint/g)?.length, 1)
    assert.ok(worstCost(body) >= cost(Buffer.byteLength(body), JSON.parse(body).max_output_tokens))
  }
  const changed = structuredClone(products)
  changed[0].extras[0].stockOut = true
  assert.notDeepEqual(prefix(second), prefix(secondBody(changed, [])))
  assert.notDeepEqual(prefix(first), prefix(requestBody({ products: changed, categories: [], payments: [], cart, text: "texto privado" })))
  assert.ok(worstCost(second) >= 1500 + 0.125 * Buffer.byteLength(second))
  assert.equal(cost(1000, 100), 150)
  assert.equal(cost(1000, 100, { cached_tokens: 1000 }), 60)
  assert.equal(cost(1000, 100, { cache_write_tokens: 1000 }), 175)
})

test("every choice and add-on has its own number beside it, and the second reading only names", () => {
  const { menu } = JSON.parse(prefix(first)[1].content[0].text), listed = (list: string | object) => typeof list === "string" ? menu.lists[list] : list
  assert.deepEqual(listed(menu.products[0].extras), Object.fromEntries(product.extras.map((e, i) => [i + 1, e.label])))
  product.groups.forEach((g, i) => assert.deepEqual(listed(menu.products[0].groups[i].options), Object.fromEntries(g.options.map((o, n) => [n + 1, o.label]))))
  assert.ok(Array.isArray(listed(menu.products[0].remove)), "what is taken off goes by name")
  assert.doesNotMatch(JSON.stringify(prefix(secondBody(products, []))), /\{\\"1\\":/)
})

test("without the lookup there are no tools, not even on a second try, and the menu is the same", () => {
  const bare = requestBody({ products, categories: [], payments: [], cart, text: "texto privado", lookup: false }), menu = (body: string) => JSON.parse(body).input[1]
  assert.match(readFileSync("server/messaging/live/worker.ts", "utf8"), /noLookup: true/, "the real agent goes without it")
  assert.equal(JSON.parse(first).tools.length, 1)
  for (const body of [bare, formOnly(bare)]) { assert.equal(JSON.parse(body).tools, undefined); assert.equal(JSON.parse(body).tool_choice, undefined) }
  assert.deepEqual(menu(bare), menu(first)); assert.doesNotMatch(bare, /ferramenta|consultar_opcoes/)
})

test("arguments in ordinary model text cannot trigger a lookup", async () => {
  const result = await askModel("test", first, new AbortController().signal, async () => Response.json({
    status: "completed", usage: { input_tokens: 3100, output_tokens: 10 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: '{"products":[2]}' }] }],
  }))
  assert.equal(result.choice, null)
  assert.equal(result.calls, undefined)
  assert.equal(JSON.parse(formOnly(first)).tool_choice, "none")
})

test("one form beside a stray message is that form, and two forms are none", async () => {
  const form = (quantity: number) => JSON.stringify({ intent: "order", team: null, edits: [{ op: "add", line: null, product: 1, quantity, without: [], choices: [], extras: [], note: null }], type: null, address: null, payment: null, change: null, name: null, doubt: null, category: null })
  const said = (...texts: string[]) => askModel("test", first, new AbortController().signal, async () => Response.json({ status: "completed", usage: { input_tokens: 3100, output_tokens: 10 },
    output: texts.map(text => ({ type: "message", role: "assistant", content: [{ type: "output_text", text }] })) }))
  assert.equal((await said('{"products":[1]}', form(2))).choice?.edits[0].quantity, 2)
  assert.equal((await said(form(1), form(2))).choice, null)
})

test("only one bounded lookup can run, without exposing prices or renumbering unavailable extras", () => {
  const call = { type: "function_call" as const, name: "consultar_opcoes", call_id: "abc", arguments: '{"products":[1]}' }
  const changed = structuredClone(products)
  changed[0].extras[0].stockOut = true
  const body = requestBody({ products: changed, categories: [], payments: [], cart, text: "quero um" })
  const next = withOptions(body, [call], changed)!
  const output = JSON.parse(next).input.at(-1).output
  assert.doesNotMatch(output, /internal|"price"|"parts"|"base"|"id"/)
  assert.equal(JSON.parse(output)[0].extras[0].index, 2)
  assert.equal(withOptions(next, [call], changed), null)
  assert.equal(withOptions(secondBody(products, []), [call], products), null)
  // One call is answered however it comes: twice, after thinking, or beside its arguments in words.
  for (const output of [[call, call], [{ type: "reasoning" as const }, call], [call, { type: "message" as const, role: "assistant" as const, content: [{ type: "output_text" as const, text: '{"products":[1]}' }] }]]) {
    const sent = JSON.parse(withOptions(first, output, products)!).input
    assert.deepEqual(sent.slice(3).map((i: { type: string }) => i.type), ["function_call", "function_call_output"])
  }
  assert.equal(withOptions(first, [{ ...call, name: "confirm" }], products), null)
  for (const args of ["{", '{"products":[]}', '{"products":[0]}', '{"products":[2]}', '{"products":[1,1,1,1,1]}', '{"products":[1],"extra":1}'])
    assert.equal(withOptions(first, [{ ...call, arguments: args }], products), null)
})
