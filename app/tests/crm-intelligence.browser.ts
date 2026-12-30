import assert from "node:assert/strict"
import { db } from "../server/db.ts"
import { browserTest } from "./browser.ts"
import { seedHistory } from "./crm-history.ts"
import { openView } from "./management.ts"

// Indicadores, Oportunidades, campaign planning and the cashier's suggestions over a fictional year, at three sizes, by mouse, touch and keyboard.
await browserTest(async ({ screen, button, fit }) => {
  await seedHistory({ customers: 260, orders: 2_600, days: 400 })
  await db.customer.create({ data: { name: "Rita Alérgica", searchName: "rita alergica", phone: "21955550001", addresses: [], actor: "x", preferences: [{ kind: "allergy", text: "amendoim" }] } })
  for (const [width, height, device] of [[1366, 768, "desktop"], [390, 844, "mobile"], [1024, 768, "tablet"], [844, 390, "mobile"]] as const) {
    const page = await screen(width, height, undefined, device === "desktop" ? "desktop" : "mobile"), touch = device !== "desktop"
    const tap = (target: ReturnType<typeof button>) => touch ? target.tap() : target.click(), press = (name: string) => tap(button(page, name))
    const loaded = async () => { await page.waitForFunction(() => !/Carregando [^\n]*…/.test(document.body.innerText)); assert.equal(await page.getByText(/Falha ao consultar|temporariamente indisponível/).count(), 0) }
    /** Nothing passes the screen, and every control is a full tap target. */
    const good = async (name: string) => {
      await loaded()
      const small = await page.locator("main button, main summary, dialog[open] button").evaluateAll(all => all.filter(b => b.checkVisibility()).map(b => ({ name: b.getAttribute("aria-label") ?? b.textContent, box: b.getBoundingClientRect() })).filter(b => b.box.width < 47.5 || b.box.height < 47.5).map(b => `${b.name} ${Math.round(b.box.width)}x${Math.round(b.box.height)}`))
      assert.deepEqual(small, [], `buttons under 48 px in ${name} at ${width}`)
      await fit(page, `intelligence-${name}-${width}`)
      if (width !== 844) await page.screenshot({ path: `data/intelligence-${name}-${width}-full.png`, fullPage: true })
    }
    const area = (name: string) => tap(page.getByRole("group", { name: "Áreas de Clientes" }).getByRole("button", { name, exact: true })), part = (group: string, name: string) => tap(page.getByRole("navigation", { name: group }).getByRole("button", { name, exact: true }))

    await openView(page, "Clientes", tap)
    await area("Indicadores")
    await page.getByRole("region", { name: "Precisam de atenção hoje" }).getByRole("listitem").first().waitFor()
    await good("periodo")
    for (const [name, file] of [["Segunda compra", "segunda"], ["Momentos", "momentos"], ["Valor", "valor"]] as const) { await press(name); await good(file) }
    await press("Momentos")
    // From a figure to its customers, to one of them, and back with the browser.
    const late = button(page, "Ver clientes: Muito além do habitual")
    await tap(late)
    await page.getByText("Três vezes o intervalo de cada um ou mais").waitFor()
    await good("lista")
    await tap(page.getByRole("region", { name: "Clientes", exact: true }).getByRole("table").getByRole("button").first())
    await page.getByRole("region", { name: "Histórico de compras" }).getByText(/Normalmente compra a cada/).waitFor()
    await good("perfil")
    await page.goBack()
    await page.getByText("Três vezes o intervalo de cada um ou mais").waitFor()

    await area("Indicadores")
    await part("Indicadores", "Oportunidades")
    const sales = page.getByRole("status").filter({ hasText: "Todas juntas" })
    await sales.waitFor()
    const before = await sales.innerText()
    await press("20%")
    assert.notEqual(await sales.innerText(), before)
    await good("oportunidades")
    await press("Combos")
    const combo = page.getByRole("list", { name: "Ideias de combo" }).getByRole("listitem").first()
    await combo.waitFor()
    assert.match(await combo.innerText(), /Diferença simulada na contribuição\s*-?−?/)
    await combo.getByLabel("Pedidos novos por mês").fill("400")
    await good("combos")
    await press("Adicionais"); await good("adicionais")
    await press("Dias da semana"); await good("dias")
    await area("Fidelidade")
    await part("Fidelidade", "Resultados")
    await good("fidelidade")

    if (width !== 844) {
      // Planning opens the ordinary form, and what comes out is a draft that contacts nobody.
      await openView(page, "Promoções", tap)
      await tap(page.getByRole("group", { name: "Áreas de Promoções" }).getByRole("button", { name: "Campanhas", exact: true }))
      await press("Planejar campanha: Aguardando a segunda compra")
      const plan = page.getByRole("dialog", { name: "Aguardando a segunda compra" })
      await plan.getByLabel("Benefício (R$)").fill("8,00")
      await plan.getByLabel("Pedido mínimo (R$)").fill("60,00")
      assert.match(await plan.getByRole("status").innerText(), /R\$\s[\d.]+,00[\s\S]*13,3%/)
      await good("plano")
      await tap(plan.getByRole("button", { name: /^Criar (segmento e )?campanha$/ }))
      const form = page.getByRole("dialog", { name: "Nova campanha" })
      await form.getByLabel("Nome").fill("Segunda compra " + width)
      await tap(form.getByRole("button", { name: "Criar campanha" }))
      await page.getByRole("article", { name: "Segunda compra " + width }).getByText("Rascunho", { exact: true }).waitFor()
      await good("campanhas")
      assert.equal(await db.campaign.count({ where: { status: "active" } }), 0)
      await openView(page, "Gestão", tap)
      await tap(page.getByRole("button", { name: "Ver o dia" }))
      await page.getByRole("button", { name: /aguardando a segunda compra/ }).waitFor()
      await good("hoje")
    }

    // Novo pedido, first as it always was.
    const dialog = page.getByRole("dialog").first(), group = page.getByRole("group", { name: "Combina com este pedido" })
    const start = async () => { await openView(page, "Pedidos", tap); await page.reload(); await page.getByText(/^(Servidor conectado|Conectado)$/).filter({ visible: true }).first().waitFor(); await page.waitForTimeout(400); await press("Novo pedido") }
    const add = async (name: string) => { if (!await page.getByLabel("Buscar produto").isVisible()) await press("Cardápio"); await page.getByLabel("Buscar produto").fill(name); await tap(dialog.getByRole("button", { name: "Adicionar " + name, exact: true })) }
    const leave = async () => { await press("Fechar"); const discard = page.getByRole("button", { name: /^Descartar/ }); await discard.waitFor(); page.once("dialog", d => void d.accept()); await tap(discard); const sure = page.getByRole("dialog").getByRole("button", { name: /^Descartar/ }); if (await sure.count()) await tap(sure); await discard.waitFor({ state: "detached" }) }
    await start(); await add("X-tudo")
    await page.waitForTimeout(300)
    assert.equal(await group.count(), 0, "off until someone turns it on")
    await leave()

    await openView(page, "Clientes", tap)
    await area("Indicadores"); await part("Indicadores", "Oportunidades"); await press("Vender junto")
    await press("Ligar sugestões")
    await button(page, "Desligar sugestões").waitFor()
    let asked = 0
    page.on("request", r => { if (r.url().includes("/api/crm/")) asked++ })
    await start()
    asked = 0
    await add("X-tudo")
    await group.waitFor()
    const offered = await group.getByRole("button").count()
    assert.ok(offered > 0 && offered <= 3)
    assert.equal(await page.getByRole("dialog").count(), 1, "nothing opens over the order")
    await group.scrollIntoViewIfNeeded()
    await good("pedido")
    const side = group.getByRole("button", { name: /Batata/ }), name = (await side.getAttribute("aria-label"))!.replace("Adicionar ", "")
    if (touch) await side.tap(); else { await side.focus(); await page.keyboard.press("Enter") }
    await page.getByRole("region", { name: "Itens do pedido" }).getByRole("button", { name: new RegExp("^Duplicar " + name.replace(/[()]/g, "\\$&")) }).waitFor()
    assert.equal(await group.getByRole("button", { name: /Batata/ }).count(), 0, "one side is enough")
    assert.equal(asked, 0, "choosing never asks the server")
    await leave()

    // Whoever told about an allergy gets no suggestion.
    if (width === 1366) {
      await start(); await add("X-tudo"); await group.waitFor()
      await press("Dados"); await tap(dialog.getByRole("button", { name: "Buscar cliente", exact: true }))
      const book = page.getByRole("dialog").last()
      await book.getByRole("searchbox").fill("Rita Al")
      await book.getByRole("button", { name: /Rita Alérgica/ }).first().click()
      await book.getByRole("button", { name: /^Usar/ }).last().click()
      await page.getByRole("button", { name: /^Pedido \(/ }).click()
      await page.waitForTimeout(500)
      assert.equal(await group.count(), 0)
      await leave()
    }
    const row = await db.crmSettings.findUniqueOrThrow({ where: { id: 1 } })
    await db.crmSettings.update({ where: { id: 1 }, data: { version: { increment: 1 }, values: { ...row.values as object, suggest: false } } })
    await page.close()
  }
})
