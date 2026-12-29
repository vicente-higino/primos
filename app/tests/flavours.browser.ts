import assert from "node:assert/strict"
import { currentMenu, publish } from "../server/menu.ts"
import type { MenuItem } from "../src/catalog.ts"
import { copyOptions } from "../src/menuGroups.ts"
import { browserTest } from "./browser.ts"
import { openView } from "./management.ts"

// Joins the flavours of the three pizzas, edits several at once and publishes, with a mouse and with touch.
const names = ["Pizza Gigante 45cm", "Pizza Família 40cm", "Pizza Média 30cm"]
const load = async () => { const { items } = await currentMenu(); return names.map(name => items.find(i => i.name === name)!) }
const halves = (item: MenuItem) => item.groups.find(g => g.halves)!
const flavour = (item: MenuItem, label: string) => halves(item).options.find(o => o.label === label)
const save = async (item: MenuItem, change: (g: MenuItem["groups"][number]) => MenuItem["groups"][number]) =>
  publish({ version: (await currentMenu()).version, product: { ...item, groups: item.groups.map(g => g.halves ? change(g) : g) } }, "test")

await browserTest(async ({ screen, button, fit }) => {
  // The sweet pizza is chosen whole here, so its flavours are not offered to the other three.
  const sweet = (await currentMenu()).items.find(i => i.name === "Pizza doce Média 30cm")!
  await save(sweet, ({ halves: _h, ...g }) => g)
  for (const [width, height, device] of [[1366, 768, "desktop"], [390, 844, "mobile"], [844, 390, "mobile"]] as const) {
    // Separate lists again, where Média lacks Banana and makes Atum without onion.
    for (const item of await load()) await save(item, ({ linkId: _l, ...g }) => ({ ...g, options: copyOptions(g.options, item.station, item.station).map(o => ({ ...o, prices: undefined })) }))
    const [first] = await load()
    if (!flavour(first, "Banana")) await save(first, g => ({ ...g, options: [...g.options, { label: "Banana", price: 36.25, parts: [{ name: "Banana", amount: 2.25, unit: "porção", station: "Pizza" }] }] }))
    await save((await load())[2], g => ({ ...g, options: g.options.filter(o => o.label !== "Banana" && o.label !== "Palmito")
      .map(o => o.label === "Atum" ? { ...o, parts: o.parts.filter(p => p.name !== "Cebola") } : o) }))
    const start = await load()

    const page = await screen(width, height, undefined, device)
    const press = async (name: string) => { const target = button(page, name); await (device === "mobile" ? target.tap() : target.click()) }
    const tick = async (name: string | RegExp) => { const box = page.getByRole("checkbox", { name }); await (device === "mobile" ? box.tap() : box.click()) }
    const sized = async (scope: string) => {
      const small = await page.locator(scope).getByRole("button").evaluateAll(all => all.filter(b => b.checkVisibility()).map(b => ({ name: b.getAttribute("aria-label") ?? b.textContent, box: b.getBoundingClientRect() })).filter(b => b.box.width < 47.5 || b.box.height < 47.5).map(b => b.name))
      assert.deepEqual(small, [], "buttons under 48 px at " + width)
    }
    await openView(page, "Cardápio", target => device === "mobile" ? target.tap() : target.click())
    await press("Grupos")
    await press("Unir sabores")
    await page.getByRole("dialog", { name: "Unir sabores" }).waitFor()
    await fit(page, "flavours-join-" + width)
    await press("Conferir diferenças")
    const differences = page.getByRole("dialog", { name: "Conferir diferenças" })
    await differences.waitFor()
    assert.ok(await differences.getByRole("button", { name: /^Faltam/ }).isDisabled())
    await fit(page, "flavours-differences-" + width)
    await sized("dialog[open]")
    const choose = async (label: string, option: RegExp) => { const target = differences.getByRole("region", { name: label, exact: true }).getByRole("button", { name: option }); await (device === "mobile" ? target.tap() : target.click()) }
    await choose("Atum", /^Como em Gigante 45cm, Família 40cm/)
    if (await differences.getByRole("region", { name: "Banana", exact: true }).count()) await choose("Banana", /^Incluir em todos/)
    await press("Continuar")

    const editor = page.getByRole("dialog", { name: /Editar grupo/ })
    await editor.waitFor()
    const price = (label: string, size: string) => page.getByLabel(`Preço ${label} · ${size}`, { exact: true })
    assert.equal(await price("Banana", "Média 30cm").inputValue(), "")
    await press("Publicar alterações")
    assert.ok(await editor.isVisible(), "a missing price stops it")
    await price("Banana", "Média 30cm").fill("22")
    await fit(page, "flavours-editor-" + width)
    await sized("dialog[open]")

    // One size costs more in iFood. The normal prices come back untouched.
    const show = async (name: RegExp) => { const target = editor.getByRole("group", { name: "Mostrar preços de" }).getByRole("button", { name }); await (device === "mobile" ? target.tap() : target.click()) }
    await press("Preços por canal")
    await show(/^iFood/)
    await price("Calabresa", "Média 30cm · iFood").fill("25")
    await fit(page, "flavours-channel-" + width)
    await sized("dialog[open]")
    await show(/^Normal/)
    assert.equal(await price("Calabresa", "Média 30cm").inputValue(), String(flavour(start[2], "Calabresa")!.price))

    // Two flavours, 10% more in one size, with a new ingredient that follows the sizes.
    await press("Selecionar")
    await tick(/^Mussarela/)
    await tick(/^Bacon R/)
    await fit(page, "flavours-select-" + width)
    await press("Alterar")
    const bulk = page.getByRole("dialog", { name: "Alterar 2 opções" })
    await bulk.waitFor()
    await press("Percentual")
    await bulk.getByLabel("Percentual (%)").fill("10")
    for (const size of ["Família 40cm", "Média 30cm"]) { const target = bulk.getByRole("group", { name: "Aplicar em" }).getByRole("button", { name: size }); await (device === "mobile" ? target.tap() : target.click()) }
    await press("+ Ingrediente")
    await bulk.getByRole("combobox", { name: "Novo ingrediente", exact: true }).fill("Palmito")
    await bulk.getByLabel("Quantidade · Palmito · Média 30cm").fill("2")
    assert.equal(await bulk.getByLabel("Quantidade · Palmito · Gigante 45cm").inputValue(), "4.5")
    await fit(page, "flavours-bulk-" + width)
    await sized("dialog[open] >> nth=-1")
    await press("Aplicar")
    assert.equal(await price("Mussarela", "Gigante 45cm").inputValue(), String(Math.round(flavour(start[0], "Mussarela")!.price * 110) / 100))
    await editor.getByLabel("Opção 1", { exact: true }).fill("Muçarela")
    await press("Publicar alterações")
    await editor.waitFor({ state: "hidden" })

    const [big, family, medium] = await load()
    assert.equal(new Set([big, family, medium].map(i => halves(i).linkId)).size, 1)
    assert.ok([big, family, medium].every(i => flavour(i, "Muçarela") && !flavour(i, "Mussarela")))
    assert.equal(flavour(family, "Bacon")!.price, flavour(start[1], "Bacon")!.price)
    assert.equal(flavour(medium, "Banana")!.price, 22)
    assert.deepEqual([big, family, medium].map(i => flavour(i, "Calabresa")!.prices), [undefined, undefined, { iFood: 25 }])
    assert.deepEqual([big, family, medium].map(i => flavour(i, "Bacon")!.parts.find(p => p.name === "Palmito")!.amount), [4.5, 3.556, 2])
    assert.equal(flavour(medium, "Atum")!.parts.find(p => p.name === "Cebola")!.amount, 1)

    // Ordinary lists choose several too, and Unir sabores is gone.
    await button(page, "Unir sabores").waitFor({ state: "hidden" })
    await press("Editar grupo Cobertura de Batata grande 460g")
    await press("Selecionar")
    await press("Marcar todas")
    assert.ok(await button(page, "Excluir").isDisabled())
    await press("Voltar")
    await press("Fechar")
    if (device === "desktop") {
      // A new size made from Média shares the flavours and says how much more it takes.
      await press("Produtos")
      await press("Editar Pizza Média 30cm")
      await press("Duplicar produto")
      const product = page.getByRole("dialog", { name: "Novo produto" })
      await product.getByLabel("Nome do produto").fill("Pizza Grande 35cm")
      await press("Publicar alterações")
      assert.ok(await product.isVisible(), "the quantities are asked for")
      await product.getByLabel("Multiplicar as quantidades por").fill("1.4")
      await press("Publicar alterações")
      await product.waitFor({ state: "hidden" })
      const large = (await currentMenu()).items.find(i => i.name === "Pizza Grande 35cm")!
      assert.equal(halves(large).linkId, halves(medium).linkId)
      assert.equal(flavour(large, "Bacon")!.parts.find(p => p.name === "Palmito")!.amount, 2.8)
      assert.deepEqual((await load()).map(i => halves(i).options), [big, family, medium].map(i => halves(i).options), "the other sizes stay")
      await save(large, ({ linkId: _l, halves: _h, ...g }) => ({ ...g, options: copyOptions(g.options, "Pizza", "Pizza") }))
    }
    // Back to the first name and recipe for the next size.
    for (const item of await load()) { await save(item, ({ linkId: _l, ...g }) => ({ ...g, options: copyOptions(g.options, item.station, item.station)
      .map(o => ({ ...o, prices: undefined, label: o.label === "Muçarela" ? "Mussarela" : o.label, parts: o.parts.filter(p => p.name !== "Palmito") })) })) }
    await page.close()
  }
})
