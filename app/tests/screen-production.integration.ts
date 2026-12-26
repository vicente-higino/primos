import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { audit, enroll, isolated } from "./operations.ts"
import { finance } from "./financial-tools.ts"
import { db } from "../server/db.ts"
import { changeInventory, inventory } from "../server/inventory.ts"

test("a kitchen screen records batches and losses only with a cook's PIN", { skip: !isolated }, async t => {
  const f = await finance(), { call } = f, secret = "senha-ficticia-123"
  try {
    const stock = async (body: Record<string, unknown>) => changeInventory(body, audit)
    for (const [name, quantity] of [["Tomate fictício", "5000"], ["Molho fictício", "0"]]) await stock({ action: "opening", name, unit: "g", quantity, minimum: "0", cost: "0,01" })
    const id = async (name: string) => (await db.ingredient.findFirstOrThrow({ where: { name } })).id, tomato = await id("Tomate fictício"), sauce = await id("Molho fictício")
    await stock({ action: "recipe", id: sauce, yield: "1500", parts: [{ id: tomato, quantity: "2000" }] })
    const made = async () => (await db.ingredient.findUniqueOrThrow({ where: { id: sauce } })).onHand.toNumber()
    const password = async (login: string) => { const { encode } = await import("../server/access.ts"); await db.staff.update({ where: { login }, data: { secretHash: await encode(secret) } }) }
    const cook = await f.employee("cozinheira", ["kitchen.view", "stock.produce"]), helper = await f.employee("ajudante", ["orders.cancel"])
    for (const login of ["cozinheira", "ajudante"]) await password(login)
    assert.equal((await call("POST", "pin", cook, { secret, pin: "7391" })).status, 200, "a cook may set a PIN")
    assert.equal((await call("POST", "pin", helper, { secret, pin: "7391" })).status, 200)
    const kds = await enroll({ station: "Grill" }), totem = await enroll({ terminal: "Kiosk" })
    const batch = (approval?: object, requestId: string = randomUUID()) => ({ requestId, id: sauce, batches: "1", quantity: "1500", recipe: { yield: 1500, parts: [{ id: tomato, quantity: 2000 }] }, ...(approval ? { approval } : {}) })

    await t.test("the screen reads recipes and balances, never costs", async () => {
      const board = await call("GET", "production", kds)
      assert.equal(board.status, 200); assert.ok(!/cost|custo|value/i.test(JSON.stringify(board.data)))
      assert.equal((await call("GET", "production", totem)).status, 403); assert.equal((await call("GET", "inventory", kds)).status, 403)
    })
    await t.test("no PIN, a wrong one, or someone without the permission records nothing", async () => {
      for (const approval of [undefined, { login: "cozinheira", pin: "1111" }, { login: "ajudante", pin: "7391" }, { login: "ninguem", pin: "7391" }]) assert.equal((await call("POST", "production", kds, batch(approval))).status, 403)
      assert.equal((await call("POST", "production", totem, batch({ login: "cozinheira", pin: "7391" }))).status, 403)
      assert.equal(await made(), 0)
    })
    await t.test("the batch carries the cook's name, once, however often it is sent", async () => {
      const body = batch({ login: "cozinheira", pin: "7391" })
      for (let i = 0; i < 2; i++) assert.equal((await call("POST", "production", kds, body)).status, 200)
      assert.equal(await made(), 1500); assert.deepEqual((await db.production.findMany()).map(p => p.actor), ["cozinheira"])
      const saved = await db.cashRequest.findUniqueOrThrow({ where: { id: body.requestId } }); assert.ok(!JSON.stringify(saved).includes("7391"))
    })
    await t.test("a loss needs the PIN of someone who may record losses", async () => {
      const board = await call("GET", "losses", kds)
      assert.equal(board.status, 200); assert.ok(!/cost|custo|value/i.test(JSON.stringify(board.data)))
      assert.equal((await call("GET", "losses", totem)).status, 403)
      const loss = (approval?: object, fields = {}) => ({ requestId: randomUUID(), id: tomato, kind: "waste", quantity: "250", reason: "Caiu", ...(approval ? { approval } : {}), ...fields })
      const lost = async () => (await db.stockMovement.findMany({ where: { kind: "waste" } })).map(m => [m.actor, m.delta.toNumber(), m.deviceId])
      const keeper = await f.employee("estoquista", ["kitchen.view", "stock.waste"]); await password("estoquista")
      assert.equal((await call("POST", "pin", keeper, { secret, pin: "7391" })).status, 200, "whoever records losses may set a PIN")
      // The cook here records batches only.
      for (const approval of [undefined, { login: "estoquista", pin: "1111" }, { login: "cozinheira", pin: "7391" }]) assert.equal((await call("POST", "losses", kds, loss(approval))).status, 403)
      assert.equal((await call("POST", "losses", totem, loss({ login: "estoquista", pin: "7391" }))).status, 403)
      assert.deepEqual(await lost(), [])
      const body = loss({ login: "estoquista", pin: "7391" })
      for (let i = 0; i < 2; i++) assert.equal((await call("POST", "losses", kds, body)).status, 200)
      const screen = (await db.device.findFirstOrThrow({ where: { station: "Grill" } })).id
      assert.deepEqual(await lost(), [["estoquista", -250, screen]])
      assert.ok(!JSON.stringify(await db.cashRequest.findUniqueOrThrow({ where: { id: body.requestId } })).includes("7391"))
      assert.equal((await call("POST", "losses", kds, loss({ login: "estoquista", pin: "7391" }, { quantity: "99999" }))).status, 409)
      await stock({ action: "add", id: tomato, quantity: "250", reason: "Teste" })
    })
    await t.test("a signed-in cook needs no PIN, and five wrong ones lock it", async () => {
      assert.equal((await call("POST", "production", cook, batch())).status, 200); assert.equal(await made(), 3000)
      for (let i = 0; i < 5; i++) await call("POST", "production", kds, batch({ login: "cozinheira", pin: "1111" }))
      assert.equal((await call("POST", "production", kds, batch({ login: "cozinheira", pin: "7391" }))).status, 429); assert.equal(await made(), 3000)
    })
  } finally { await f.close() }
})
