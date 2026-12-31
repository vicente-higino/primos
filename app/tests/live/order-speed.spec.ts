import { expect, test, type Locator, type Page } from "@playwright/test"
import { randomUUID } from "node:crypto"
import type { MenuItem } from "../../src/catalog"
import type { RestaurantOrder } from "../../src/domain"
import { initialChoices, prepare } from "../../src/recipes"
import { menuVersion, session, signIn } from "./session"

// Novo pedido under load: what fourteen common orders cost in taps, fields, scrolling and screens, and how quickly it
// answers with a large menu. Each order takes the shortest way the screen offers, and the saved order is checked.
test.use({ actionTimeout: 5000 })

const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole("button", { name, exact: true })
type Headers = Record<string, string>
const menuOf = async (page: Page, headers: Headers) => (await (await page.request.get("/api/menu", { headers })).json()).items as MenuItem[]

/** Everything the operator does with a finger. Letters are not counted, only going to a field. */
function hand(page: Page, touch: boolean) {
  const count = { taps: 0, fields: 0, scrolls: 0, screens: 0 }
  let screen = ""
  const seen = async () => {
    const now = await page.getByRole("dialog", { name: "Novo pedido" }).first().getByRole("region").evaluateAll(all =>
      all.filter(e => e.getBoundingClientRect().width).map(e => e.getAttribute("aria-label")).join("+")).catch(() => "")
    if (now && screen && now !== screen) count.screens++
    if (now) screen = now
  }
  /** Out of sight when its middle is covered or outside the screen. */
  const reach = async (target: Locator) => {
    await target.waitFor()
    const hidden = await target.evaluate(element => {
      const box = element.getBoundingClientRect(), hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      return !hit || !(element.contains(hit) || hit.contains(element))
    })
    if (hidden) count.scrolls++
  }
  return { count,
    tap: async (target: Locator) => { await reach(target); count.taps++; await (touch ? target.tap() : target.click()); await seen() },
    type: async (target: Locator, text: string) => {
      if (!await target.evaluate(element => element === document.activeElement)) { await reach(target); count.fields++; await (touch ? target.tap() : target.click()) }
      await target.fill(text)
      await seen()
    } }
}
type Hand = ReturnType<typeof hand>

async function post(page: Page, headers: Headers, data: object): Promise<RestaurantOrder> {
  const response = await page.request.post("/api/orders", { headers, data: { ...session.draft, id: randomUUID(), menuVersion: await menuVersion(page, headers), ...data } })
  expect(response.status(), await response.text()).toBe(201)
  return response.json()
}

/** A shift's worth of orders, so Mais pedidos holds what a restaurant sells most. */
async function sell(page: Page, headers: Headers) {
  const items = await menuOf(page, headers)
  const rounds: Record<string, number> = { "X-duplo": 12, "Lata": 11, "Batata pequena 145g": 10, "X-tudo": 9, "Pizza Gigante 45cm": 8, "X-bacon": 7, "Batata média 210g": 6, "Guaravita": 5 }
  for (const [name, times] of Object.entries(rounds)) for (let i = 0; i < times; i++) {
    const item = items.find(item => item.name === name)!, turn = (n: number) => item.groups[0]?.options[(i + n) % item.groups[0].options.length].label
    const changes = { ...initialChoices(item, items), ...(name === "Lata" ? { [item.groups[0].label]: turn(0) } : {}), ...(name.startsWith("Pizza") ? { "1ª metade": turn(0), "2ª metade": turn(1) } : {}) }
    const { price, stations } = prepare(item, changes, false, items)
    await post(page, headers, { total: price, lines: [{ id: randomUUID(), productId: item.id, name, quantity: 1, stations, changes }] })
  }
}

test("what common orders cost", async ({ page, hasTouch }, info) => {
  test.setTimeout(240_000)
  const headers = await signIn(page), phone = info.project.name === "phone"
  const items = await menuOf(page, headers), dialog = page.getByRole("dialog", { name: "Novo pedido" })
  if (!items.some(item => item.name === "Combo da rapidez")) {
    await sell(page, headers)
    const id = (name: string) => items.find(item => item.name === name)!.id
    const combo = await page.request.post("/api/menu", { headers, data: { version: await menuVersion(page, headers), product: { name: "Combo da rapidez", category: "Combos", station: "Packing",
      availability: "active", minutes: null, base: 30, prices: {}, parts: [], components: [{ productId: id("X-duplo"), quantity: 1 }, { productId: id("Lata"), quantity: 1 }] } } })
    expect(combo.ok(), await combo.text()).toBe(true)
  }
  await page.reload()
  await (await page.waitForResponse("**/api/menu/frequent")).finished()

  /** The menu, from the order on a phone, where only one shows. */
  const more = async (h: Hand) => { if (!await dialog.getByRole("region", { name: "Cardápio" }).isVisible()) await h.tap(button(dialog, "Cardápio")) }
  const add = async (h: Hand, name: string, category: string) => {
    await more(h)
    const card = dialog.getByRole("button", { name: new RegExp("^Adicionar (mais um )?" + name.replace(/[.()]/g, "\\$&") + "$") })
    if (!await card.isVisible()) await h.tap(button(dialog, category))
    await h.tap(card)
  }
  /** A can by its flavour: at once where the menu offers it, or the product and then the flavour. */
  const can = async (h: Hand, flavour: string) => {
    await more(h)
    const direct = dialog.getByRole("button", { name: new RegExp("^Adicionar (mais um )?Lata · " + flavour + "$") })
    if (await direct.isVisible()) return h.tap(direct)
    await add(h, "Lata", "Bebidas")
    await h.tap(dialog.getByRole("group", { name: "Sabor" }).getByRole("button", { name: new RegExp("^" + flavour) }))
  }
  const line = (name: string, nth = 0) => dialog.getByRole("button", { name: new RegExp("^" + name + "\\s*(A partir|R\\$)") }).nth(nth)
  /** Opens an item of the order, unless it already is. */
  const open = async (h: Hand, name: string, nth = 0) => { if (await line(name, nth).getAttribute("aria-expanded") !== "true") await h.tap(line(name, nth)) }
  const rows: Record<string, Hand["count"]> = {}
  async function order(name: string, choose: (h: Hand) => Promise<void>, lines: [string, number, Record<string, string | undefined>?][], how: { start?: string; before?: () => Promise<void> } = {}) {
    return test.step(name, async () => {
      await how.before?.()
      const h = hand(page, hasTouch)
      await h.tap(button(page, how.start ?? "Novo pedido"))
      await choose(h)
      await page.screenshot({ path: info.outputPath(Object.keys(rows).length + 1 + "-" + name.replace(/\W+/g, "-") + ".png") })
      const answer = page.waitForResponse(r => r.url().endsWith("/api/orders") && r.request().method() === "POST")
      await h.tap(button(dialog, "Adicionar à fila"))
      expect((await answer).status()).toBe(201)
      const saved = await (await answer).json() as RestaurantOrder
      await expect(dialog).toHaveCount(0)
      rows[name] = h.count
      console.log(`SPEED ${info.project.name} | ${name} | taps ${h.count.taps} | fields ${h.count.fields} | scrolls ${h.count.scrolls} | screens ${h.count.screens}`)
      // What was saved, not what the screen showed.
      expect(saved.lines.map(l => [l.name, l.quantity])).toEqual(lines.map(([name, quantity]) => [name, quantity]))
      for (const [i, [, , changes]] of lines.entries()) for (const [key, value] of Object.entries(changes ?? {})) expect(saved.lines[i].changes?.[key], name + " " + key).toBe(value)
      const sum = saved.lines.reduce((sum, l) => sum + prepare(items.find(i => i.id === l.productId) ?? combo!, l.changes, false, items).price * l.quantity, 0)
      expect(saved.total).toBeCloseTo(sum + (saved.delivery?.fee ?? 0), 2)
      return saved
    })
  }
  const combo = (await menuOf(page, headers)).find(item => item.name === "Combo da rapidez")
  const chapa = "Sanduíches"

  await order("1 burger", h => add(h, "X-duplo", chapa), [["X-duplo", 1]])
  await order("2 burger with changes", async h => {
    await add(h, "X-duplo", chapa)
    await h.tap(button(dialog, "Cebola"))
    await h.tap(button(dialog, "Mais 1 · Bacon"))
    await h.tap(button(dialog, "Mais 1 · Cheddar"))
  }, [["X-duplo", 1, { "-Cebola": "remove", "+Bacon": "1", "+Cheddar": "1" }]])
  await order("3 two identical burgers", async h => { await add(h, "X-duplo", chapa); await h.tap(button(dialog, "Aumentar X-duplo")) }, [["X-duplo", 2]])
  await order("4 two similar burgers", async h => {
    await add(h, "X-duplo", chapa)
    await h.tap(button(dialog, "Cebola"))
    await h.tap(button(dialog, "Mais 1 · Bacon"))
    await h.tap(button(dialog, "Duplicar X-duplo"))
    await h.tap(button(dialog, "Mais 1 · Ovo"))
  }, [["X-duplo", 1, { "-Cebola": "remove", "+Bacon": "1", "+Ovo": undefined }], ["X-duplo", 1, { "-Cebola": "remove", "+Bacon": "1", "+Ovo": "1" }]])
  await order("5 burger fries and drink", async h => {
    await add(h, "X-duplo", chapa)
    await add(h, "Batata pequena 145g", "Batata frita")
    await can(h, "Coca")
  }, [["X-duplo", 1], ["Batata pequena 145g", 1], ["Lata", 1, { Sabor: "Coca" }]])
  await order("6 family order", async h => {
    await add(h, "X-tudo", chapa)
    await h.tap(button(dialog, "Tomate"))
    await add(h, "X-bacon", chapa)
    await h.tap(button(dialog, "Mais 1 · Cheddar"))
    await add(h, "X-duplo", chapa)
    await h.tap(button(dialog, "Duplicar X-duplo"))
    await h.tap(button(dialog, "Cebola"))
    await add(h, "Batata média 210g", "Batata frita")
    await can(h, "Coca")
    await h.tap(button(dialog, "Aumentar Lata"))
    await can(h, "Guaraná")
    await can(h, "Sprite")
  }, [["X-tudo", 1, { "-Tomate": "remove" }], ["X-bacon", 1, { "+Cheddar": "1" }], ["X-duplo", 1, { "-Cebola": undefined }], ["X-duplo", 1, { "-Cebola": "remove" }],
    ["Batata média 210g", 1], ["Lata", 2, { Sabor: "Coca" }], ["Lata", 1, { Sabor: "Guaraná" }], ["Lata", 1, { Sabor: "Sprite" }]])
  const half = (name: string) => dialog.getByRole("group", { name, exact: true })
  await order("7 whole pizza", async h => {
    await add(h, "Pizza Gigante 45cm", "Pizzas")
    await h.tap(half("Sabor").getByRole("button", { name: /^Calabresa(?! com)/ }))
  }, [["Pizza Gigante 45cm", 1, { "1ª metade": "Calabresa", "2ª metade": "Calabresa" }]])
  await order("8 half and half with extras", async h => {
    await more(h)
    const direct = button(dialog, "Adicionar Pizza Gigante 45cm · Meio a meio")
    if (await direct.isVisible()) await h.tap(direct)
    else { await add(h, "Pizza Gigante 45cm", "Pizzas"); await h.tap(button(dialog, "Meio a meio")) }
    await h.tap(half("1ª metade").getByRole("button", { name: /^Calabresa(?! com)/ }))
    await h.tap(half("2ª metade").getByRole("button", { name: /^Portuguesa/ }))
    const bacon = half("Bacon").getByRole("button", { name: /^inteira/ })
    if (!await bacon.isVisible()) await h.tap(dialog.locator("summary").filter({ hasText: "Adicionais" }))
    await h.tap(bacon)
    await h.tap(half("Catupiry").getByRole("button", { name: /^1ª metade/ }))
  }, [["Pizza Gigante 45cm", 1, { "1ª metade": "Calabresa", "2ª metade": "Portuguesa", "+Bacon": "inteira", "+Catupiry": "1ª metade" }]])

  const known = phone ? "21966661002" : "21966661001", burger = items.find(item => item.name === "X-duplo")!
  await order("9 returning delivery", async h => {
    await h.type(dialog.getByLabel(/^Telefone/), known)
    await h.tap(dialog.getByRole("button", { name: /^Repetir pedido #/ }))
    await h.tap(button(dialog, "Continuar"))
    await h.tap(dialog.getByRole("button", { name: /^Pix/ }))
  }, [["X-duplo", 1, { "-Cebola": "remove", "+Bacon": "1" }]], { start: "Nova entrega", before: async () => {
    const customer = await (await page.request.post("/api/customers", { headers, data: { action: "save", profile: { name: "Lia Fictícia " + info.project.name, phone: known, addresses: [{ label: "Casa", address: "Rua Fictícia, 10", reference: "" }] } } })).json()
    const changes = { ...initialChoices(burger, items), "-Cebola": "remove", "+Bacon": "1" }, { price, stations } = prepare(burger, changes, false, items)
    await post(page, headers, { customer: customer.name, customerId: customer.id, customerVersion: customer.version, source: "Phone", orderType: "Delivery", total: price,
      delivery: { phone: known, address: "Rua Fictícia, 10", reference: "", fee: "0.00", minutes: 30, collection: "pix", tendered: "" }, lines: [{ id: randomUUID(), productId: burger.id, name: burger.name, quantity: 1, stations, changes }] })
    await button(page, "Entregas").click()
  } })
  const delivered = await order("10 new delivery", async h => {
    await h.type(dialog.getByLabel(/^Telefone/), phone ? "21966661004" : "21966661003")
    await h.type(dialog.getByLabel("Nome ou identificação"), "Nova Fictícia")
    await h.type(dialog.getByLabel(/^Endereço/), "Rua Fictícia, 77")
    await h.tap(button(dialog, "Escolher itens"))
    await add(h, "X-duplo", chapa)
    await can(h, "Coca")
    await h.tap(button(dialog, "Continuar"))
    await h.tap(dialog.getByRole("button", { name: /^Pix/ }))
  }, [["X-duplo", 1], ["Lata", 1, { Sabor: "Coca" }]], { start: "Nova entrega" })
  expect(delivered).toMatchObject({ customer: "Nova Fictícia", delivery: { address: expect.stringContaining("Rua Fictícia, 77"), collection: "pix" } })
  await button(page, "Pedidos").click()

  await order("11 combo without onion", async h => {
    await add(h, "Combo da rapidez", "Combos")
    const onion = dialog.getByRole("group", { name: "1× X-duplo" }).getByRole("button", { name: "Cebola", exact: true })
    if (!await onion.isVisible()) await h.tap(dialog.getByRole("group", { name: "1× X-duplo" }).getByText("Retirar ingredientes"))
    await h.tap(onion)
    await h.tap(dialog.getByRole("group", { name: "Sabor" }).getByRole("button", { name: /^Coca/ }))
  }, [["Combo da rapidez", 1, { ["@" + burger.id + ":-Cebola"]: "remove" }]])
  await order("12 three burgers and one without onion", async h => {
    await add(h, "X-duplo", chapa)
    await h.tap(button(dialog, "Aumentar X-duplo"))
    await h.tap(button(dialog, "Aumentar X-duplo"))
    const split = button(dialog, "Separar 1 X-duplo")
    if (await split.isVisible()) await h.tap(split)
    else { await h.tap(button(dialog, "Remover X-duplo").first()); await h.tap(button(dialog, "Duplicar X-duplo")) }
    await h.tap(button(dialog, "Cebola"))
  }, [["X-duplo", 2, { "-Cebola": undefined }], ["X-duplo", 1, { "-Cebola": "remove" }]])
  await order("13 back to the standard burger", async h => {
    await add(h, "X-duplo", chapa)
    for (const name of ["Cebola", "Tomate", "Mais 1 · Bacon"]) await h.tap(button(dialog, name))
    const reset = button(dialog, "Voltar ao padrão")
    if (await reset.isVisible()) await h.tap(reset)
    else for (const name of ["Cebola", "Tomate", "Diminuir Bacon"]) await h.tap(button(dialog, name))
  }, [["X-duplo", 1, { "-Cebola": undefined, "-Tomate": undefined, "+Bacon": undefined }]])
  await order("14 first item changed at the end", async h => {
    await add(h, "X-tudo", chapa)
    await add(h, "X-bacon", chapa)
    await add(h, "Batata média 210g", "Batata frita")
    await open(h, "X-tudo")
    await h.tap(button(dialog, "Cebola"))
  }, [["X-tudo", 1, { "-Cebola": "remove" }], ["X-bacon", 1, { "-Cebola": undefined }], ["Batata média 210g", 1]])
})

// After the orders above, so the menu opens on Mais pedidos with every product below.
test("answers quickly with a large menu and a long order", async ({ page }, info) => {
  test.setTimeout(120_000)
  await signIn(page)
  // 330 products on the screen. The server's own menu stays as it is.
  await page.route("**/api/menu", async route => {
    if (route.request().method() !== "GET") return route.continue()
    const body = await (await route.fetch()).json()
    await route.fulfill({ json: { ...body, items: [...body.items, ...Array.from({ length: 10 }, (_, copy) => body.items.filter((i: MenuItem) => !i.components?.length).map((i: MenuItem) => ({ ...i, id: i.id + "-" + copy, name: i.name + " " + String.fromCharCode(65 + copy) }))).flat()] } })
  })
  await page.reload()
  const dialog = page.getByRole("dialog", { name: "Novo pedido" })
  await button(page, "Novo pedido").click()
  await expect(dialog).toBeVisible()
  const requests: string[] = []
  page.on("request", request => { if (request.url().includes("/api/")) requests.push(request.method() + " " + new URL(request.url()).pathname) })
  const client = await page.context().newCDPSession(page)
  await client.send("Emulation.setCPUThrottlingRate", { rate: 6 })
  /** Milliseconds from an action to the next painted frame, the middle of the tries. */
  const time = async (name: string, action: "click" | "type", target: Locator, tries: number, values?: string[]) => {
    const times = await target.first().evaluate(async (element, { action, tries, values }) => {
      const all: number[] = []
      for (let i = 0; i < tries; i++) {
        const start = performance.now()
        if (action === "click") (element as HTMLElement).click()
        else {
          const field = element as HTMLInputElement
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, values![i % values!.length])
          field.dispatchEvent(new Event("input", { bubbles: true }))
        }
        await new Promise(done => requestAnimationFrame(() => { const channel = new MessageChannel(); channel.port1.onmessage = done; channel.port2.postMessage(0) }))
        all.push(performance.now() - start)
        await new Promise(done => setTimeout(done, 60))
      }
      return all.sort((a, b) => a - b)
    }, { action, tries, values })
    console.log(`TIME ${info.project.name} | ${name} | median ${Math.round(times[Math.floor(times.length / 2)])} ms | worst ${Math.round(times.at(-1)!)} ms`)
  }
  const phone = info.project.name === "phone", show = async (name: string | RegExp) => { if (phone) await button(dialog, name).click() }
  await time("search, per letter", "type", dialog.getByLabel("Buscar produto"), 12, ["x", "xd", "xdu", "xdup", "", "b", "ba", "bat", "bata", "", "c", "co"])
  expect(requests.filter(r => !/\/(drafts|presence|queue)/.test(r)), "only the screen's own heartbeat while searching").toEqual([])
  await dialog.getByLabel("Buscar produto").fill("")
  // Thirty different items.
  for (let i = 0; i < 30; i++) {
    await show("Cardápio")
    await dialog.getByRole("region", { name: "Cardápio" }).getByRole("button", { name: /^Adicionar (?!mais um)/ }).nth(i * 3 + 5).evaluate((element: HTMLElement) => element.click())
  }
  await show("Cardápio")
  await dialog.getByLabel("Buscar produto").fill("x-duplo")
  await time("add one more, 30 items", "click", dialog.getByRole("button", { name: /^Adicionar (mais um )?X-duplo$/ }), 1)
  await show("Cardápio")
  await dialog.getByLabel("Buscar produto").fill("")
  await show(/^Pedido \(/)
  if (await dialog.getByLabel(/^Observação · X-duplo/).count() === 0) await dialog.getByRole("region", { name: "Itens do pedido" }).getByRole("button", { name: /^X-duplo\s*(A partir|R\$)/ }).click()
  await expect(dialog.getByLabel(/^Observação · X-duplo/)).toBeVisible()
  await time("quantity, 30 items", "click", button(dialog, "Aumentar X-duplo"), 10)
  await time("remove an ingredient, 30 items", "click", button(dialog, "Cebola"), 10)
  await time("note, per letter, 30 items", "type", dialog.getByLabel(/^Observação · X-duplo/), 10, ["s", "se", "sem", "sem ", "sem s", "sem sa", "sem sal"])
  await page.screenshot({ path: info.outputPath("long-order.png") })
  await client.send("Emulation.setCPUThrottlingRate", { rate: 1 })
})
