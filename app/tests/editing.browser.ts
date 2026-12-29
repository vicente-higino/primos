import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import type { Page } from "playwright"
import { article, browserTest, moreActions, openDetails } from "./browser.ts"
import { audit, manager, sale } from "./operations.ts"
import { changeOrder, saveOrder } from "../server/orders.ts"
import { currentMenu } from "../server/menu.ts"
import { recordCash } from "../server/cash.ts"
import { db } from "../server/db.ts"

await browserTest(async ({screen, button, fit}) => {
  // Two stations, so the order also goes through Embalagem.
  const drink = (await currentMenu()).items.find(item => item.station === "Drinks" && !item.groups.length)!
  const single = await sale()
  const counter = await saveOrder({ ...single, total: single.total + drink.base, lines: [...single.lines,
    { ...single.lines[0], id: randomUUID(), productId: drink.id, name: drink.name, stations: [drink.station], changes: {} }] }, audit, false)
  const unpaid = await saveOrder(await sale(), audit, false)
  const delivery = await saveOrder({ ...await sale(), orderType: "Delivery", delivery: {
    phone: "2100000000", address: "Rua Teste", reference: "", fee: "4", collection: "cash",
    tendered: "", minutes: 30,
  } }, audit, false)
  await recordCash({action:"pay", orderId:counter.id, method:"pix", shiftId:1}, manager, audit.deviceId)
  for (const order of [counter, delivery]) {
    // Embalagem starts only after the other stations.
    for (const {station} of order.stationTasks.toSorted((a,b) => Number(a.station==="Packing")-Number(b.station==="Packing"))) {
      for (const status of ["preparing","ready"] as const)
        assert.ok("order" in await changeOrder(order.id, {station,status},audit))
    }
  }
  const board = await screen(1366,768)
  const cash = await screen(768,1024,"Cashier")
  const dispatch = await screen(390,844,"Delivery")
  const grill = await screen(1024,768,"Grill")
  const packing = await screen(768,1024,"Packing")
  const row = article(board,"#"+counter.number)
  const job = article(dispatch,"#"+delivery.number)
  const ticket = (p: Page) => article(p,"#"+counter.number)
  const personalize = (p: Page) => p.getByRole("button", {name:/Personalizar$/}).first()
  const inProgress = (p: Page) => p.getByRole("group", {name:"Outros pedidos em andamento"})
    .getByRole("button", {name:new RegExp("^#"+counter.number)})
  async function save(page: Page, reason: string) {
    await button(page, "Revisar correção").tap()
    await page.getByLabel("Motivo", { exact: true }).fill(reason)
    await button(page, "Salvar correção").tap()
    await page.locator("dialog").waitFor({state:"detached"})
  }
  await row.getByText("Finalizar pedido").waitFor()
  await fit(board,"edit-queue")
  await (await openDetails(board,counter.number,false)).getByText("Editar pedido").click()
  await personalize(board).click()
  await board.getByLabel(/Observação ·/).fill("Cortar ao meio")
  await fit(board,"edit-desktop")
  await save(board,"Pedido do cliente")
  await row.getByText("Em preparo", {exact:true}).waitFor()
  assert.equal(await row.getByText("Finalizar pedido").count(),0)
  await ticket(grill).getByText("Cortar ao meio").waitFor()
  assert.ok(await ticket(packing).getByRole("button",{name:/^Aguarda Chapa/}).isDisabled())
  for (const page of [grill,packing]) {
    await ticket(page).getByText("Iniciar preparo").tap()
    await ticket(page).getByText("Marcar como pronto").tap()
  }
  await row.getByText("Finalizar pedido").waitFor()
  await inProgress(cash).tap()
  await button(cash,"Editar pedido").tap()
  await fit(cash,"edit-tablet")
  await button(cash,"Aumentar X-tudo").tap()
  await button(cash,"Revisar correção").tap()
  await cash.getByText(/Saldo a receber/).waitFor()
  await cash.getByLabel("Motivo", { exact: true }).fill("Mais um lanche")
  assert.ok(await button(cash,"Salvar correção").isEnabled())
  await button(cash,"Voltar").tap()
  await button(cash,"Remover X-tudo").tap()
  await personalize(cash).tap()
  await cash.getByLabel(/Observação ·/).fill("Cortar em quatro")
  await save(cash,"Ajuste no caixa")
  await ticket(grill).getByText("Cortar em quatro").waitFor()
  await moreActions(job)
  await job.getByText("Editar pedido").tap()
  await button(dispatch,"Aumentar X-tudo").tap()
  await fit(dispatch,"edit-phone")
  await save(dispatch,"Mais um lanche")
  await job.getByText(/Revisado/).waitFor()
  await fit(dispatch,"edit-delivery")
  const saved = await db.order.findUniqueOrThrow({where:{id:delivery.id},include:{delivery:true}})
  assert.equal(saved.status,"preparing")
  assert.equal(saved.total.toNumber(),42)
  assert.equal(saved.delivery?.tendered?.toNumber(),42)
  assert.equal(saved.delivery?.fee.toNumber(),4)
  await button(board,"Entregas").click()
  await moreActions(article(board,"#"+delivery.number))
  await article(board,"#"+delivery.number).getByText("Editar pedido").click()
  await button(board,"Remover X-tudo").click()
  await save(board,"Retirar uma unidade")
  await job.getByText(/23,00/).first().waitFor()
  await button(board,"Caixa").click()
  await inProgress(board).click()
  await button(board,"Editar pedido").click()
  await button(board,"Fechar").click()
  await cash.setViewportSize({width:320,height:568})
  const toReceive = cash.getByRole("group", {name:"Pedidos a receber"}).getByRole("button", {name:new RegExp("^#"+unpaid.number)})
  await toReceive.tap()
  await button(cash,"Valor exato").tap()
  await button(cash,"Editar pedido").tap()
  await personalize(cash).tap()
  await button(cash,"Cebola").tap()
  await button(cash,"Aumentar X-tudo").tap()
  await fit(cash,"edit-small")
  await save(cash,"Dobrar sem cebola")
  await toReceive.tap()
  await cash.getByRole("button",{name:/Registrar Dinheiro.*38,00/}).waitFor()
  assert.equal(await cash.getByLabel(/Valor recebido/).inputValue(),"")
  await article(grill,"#"+unpaid.number).getByText("Sem cebola").waitFor()
  console.log("Chrome: ready edits, paid order guards, Grill and Packing, cashier and delivery terminals passed")
})
