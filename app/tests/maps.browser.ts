import assert from "node:assert/strict"
import { article, browserTest, moreActions } from "./browser.ts"
import { audit, sale } from "./operations.ts"
import { publishAreas } from "../server/areas.ts"
import { db } from "../server/db.ts"
import { stationQueue } from "../server/orders.ts"

await browserTest(async ({screen, button, fit}) => {
  await publishAreas({version:0,feeCents:450,minutes:40,areas:[{
    id:"jardim",name:"Jardim",active:true,feeCents:625,minutes:25,
    points:[{lat:-22.82,lng:-43.33},{lat:-22.82,lng:-43.32},{lat:-22.812,lng:-43.32},{lat:-22.812,lng:-43.33}],
  }]},audit)
  const product = (await sale()).lines[0].name
  for (const [width,height] of [[390,844],[768,1024],[1366,768]]) {
    const p = await screen(width,height)
    // From the second screen on, the first order's confirmed position answers before the map.
    const located = width === 390 ? /Número encontrado/ : /pedido anterior/
    const tiles = new Set<string>()
    const outside: string[] = []
    await p.route("**/*",route => {
      const url = new URL(route.request().url())
      if (url.hostname === "127.0.0.1" || !url.protocol.startsWith("http")) return route.continue()
      outside.push(url.hostname)
      return route.abort()
    })
    p.on("response",r=>{ if (r.url().includes("/map/tiles/") && r.status() === 200) tiles.add(r.url()) })
    await button(p,"Novo pedido").tap()
    await button(p,"Adicionar "+product).tap()
    await button(p,"Dados").tap()
    await button(p,"Entrega").tap()
    await p.getByLabel("Nome ou identificação").fill("Cliente Fictício")
    await p.getByRole("textbox",{name:"Telefone"}).fill("2100000000")
    const address = p.getByLabel("Endereço",{exact:true})
    await address.fill("inexistentezzzz")
    await p.getByText(/Rua não encontrada/).waitFor()
    await address.fill("otavio mangabeira")
    await p.getByRole("button").filter({hasText:"Costa Barros · "}).waitFor()
    await p.getByRole("button").filter({hasText:"Jardim América · "}).tap()
    await p.getByText(/Fora das áreas/).first().waitFor()
    await p.getByLabel("Complemento",{exact:true}).fill("Porta verde")
    await p.getByLabel("Referência").fill("Teste local")
    await address.fill("jornalista geraldo rocha")
    await p.getByRole("button").filter({hasText:"Jardim América · "}).tap()
    await p.getByLabel("Número",{exact:true}).fill("75")
    await p.getByText(located).waitFor()
    await p.getByText(/Jardim · .*6,25 · 25 min/).waitFor()
    const map = p.getByRole("img",{name:/Mapa local/})
    await map.scrollIntoViewIfNeeded()
    await p.locator(".maplibregl-marker").waitFor()
    // Map tools open only while correcting; a tap then moves the entrance and keeps the street.
    await button(p,"Corrigir no mapa").tap()
    await button(p,"Leste").tap()
    await button(p,"Ver ponto").tap()
    await fit(p,"map-"+width)
    await map.tap({position:{x:60,y:85}})
    await p.getByText(/Entrada ajustada/).waitFor()
    await button(p,"Fechar mapa").tap()
    assert.equal(await p.getByLabel("Complemento",{exact:true}).inputValue(),"Porta verde")
    assert.equal(await p.getByLabel("Referência").inputValue(),"Teste local")
    await address.fill("Rua do Catete, 153")
    await p.locator(".maplibregl-marker").waitFor({state:"detached"})
    const distantTile = p.waitForResponse(r=>r.url().includes("/map/tiles/") && r.status()===200 &&
      Number(r.url().split("/").at(-2)) >= 12450, {timeout:5000})
    await p.getByRole("button").filter({hasText:"Flamengo · "}).first().tap()
    await p.getByText(/Fora das áreas/).first().waitFor()
    await distantTile
    // One level 15 tile covers the whole map at street zoom, so check both places instead of counting tiles.
    assert.ok([...tiles].some(url => /\/tiles\/15\/1244\d\//.test(url)), "Jardim América tile")
    await address.fill("Jornalista Geraldo Rocha")
    await p.getByRole("button").filter({hasText:"Jardim América · "}).tap()
    await p.getByLabel("Número",{exact:true}).fill("75")
    await p.getByText(located).waitFor()
    await button(p,"Confirmar ponto").tap()
    await button(p,"Ver pedido").tap()
    await button(p,"Continuar").tap()
    await button(p,"Já pago").tap()
    await button(p,"Adicionar à fila").tap()
    await p.locator("dialog").waitFor({state:"detached"})
    const job = await db.delivery.findFirstOrThrow({where:{reference:"Teste local"},orderBy:{arrival:"desc"}})
    assert.ok(job.address.includes("Porta verde") && job.address.includes("75"))
    assert.equal(job.areaId,"jardim")
    assert.ok(job.latitude && job.longitude)
    const kitchen = await stationQueue("Grill")
    assert.ok(kitchen.some(row => row.id===job.orderId && row.delivery===undefined))
    assert.deepEqual(outside,[])
    console.log("Offline address and pin",width,tiles.size,"tiles")
    await p.close()
  }
  const other = await screen(390,844,"Delivery")
  await moreActions(article(other,"Jornalista Geraldo Rocha").first())
  await article(other,"Jornalista Geraldo Rocha").first().getByText("Editar pedido").tap()
  await button(other,"Dados").tap()
  await other.locator(".maplibregl-marker").waitFor()
  assert.match(await other.getByLabel("Endereço",{exact:true}).inputValue(),/^(Rua )?Jornalista Geraldo Rocha$/)
  assert.equal(await other.getByLabel("Número",{exact:true}).inputValue(),"75")
  assert.equal(await other.getByLabel("Complemento",{exact:true}).inputValue(),"Porta verde")
})
