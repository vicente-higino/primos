import assert from "node:assert/strict"
import type { Page } from "playwright"
import { browserTest } from "./browser.ts"
import { audit, manager, sale } from "./operations.ts"
import { changeOrder, saveOrder } from "../server/orders.ts"
import { recordCash } from "../server/cash.ts"
import { db } from "../server/db.ts"

await browserTest(async ({screen, button, fit}) => {
  const counter = await saveOrder(await sale(), audit, false)
  const unpaid = await saveOrder(await sale(), audit, false)
  const delivery = await saveOrder({ ...await sale(), orderType: "Delivery", delivery: {
    phone: "2100000000", address: "Rua Teste", reference: "", fee: "4", collection: "cash",
    tendered: "", minutes: 30,
  } }, audit, false)
  await recordCash({action:"pay", orderId:counter.id, method:"pix", shiftId:1}, manager, audit.deviceId)
  for (const order of [counter, delivery]) {
    for (const {station} of order.stationTasks) {
      for (const status of ["preparing","ready"] as const)
        assert.ok("order" in await changeOrder(order.id, {station,status},audit))
    }
  }
  const board = await screen(1366,768)
  const cash = await screen(768,1024,"Cashier")
  const dispatch = await screen(390,844,"Delivery")
  const grill = await screen(1024,768,"Grill")
  const packing = await screen(768,1024,"Packing")
  const row = board.locator(".order-row").filter({hasText:"#"+counter.number})
  const job = dispatch.locator(".delivery-row").filter({hasText:"#"+delivery.number})
  const ticket = (p: Page) => p.locator(".kds-ticket").filter({hasText:"#"+counter.number})
  async function save(page: Page, reason: string) {
    await button(page, "Revisar correção").tap()
    await page.getByLabel("Motivo").fill(reason)
    await button(page, "Salvar correção").tap()
    await page.locator("dialog").waitFor({state:"detached"})
  }
  await row.getByText("Finalizar pedido").waitFor()
  await fit(board,"edit-queue")
  await row.getByText("Editar pedido").click()
  await board.locator(".edit-line").first().click()
  await board.getByLabel(/Observação ·/).fill("Cortar ao meio")
  await fit(board,"edit-desktop")
  await save(board,"Pedido do cliente")
  await row.getByText("Em preparo", {exact:true}).waitFor()
  assert.equal(await row.getByText("Finalizar pedido").count(),0)
  await ticket(grill).getByText("Cortar ao meio").waitFor()
  assert.ok(await ticket(packing).getByRole("button").isDisabled())
  for (const page of [grill,packing]) {
    await ticket(page).getByText("Iniciar preparo").tap()
    await ticket(page).getByText("Marcar como pronto").tap()
  }
  await row.getByText("Finalizar pedido").waitFor()
  await cash.getByLabel("Outros pedidos em andamento").selectOption(counter.id)
  await cash.getByText("Editar pedido #"+counter.number).tap()
  await fit(cash,"edit-tablet")
  await button(cash,"Aumentar X-tudo").tap()
  await button(cash,"Revisar correção").tap()
  await cash.getByText(/Saldo a receber/).waitFor()
  await cash.getByLabel("Motivo").fill("Mais um lanche")
  assert.ok(await button(cash,"Salvar correção").isEnabled())
  await button(cash,"Voltar").tap()
  await button(cash,"Remover X-tudo").tap()
  await cash.locator(".edit-line").first().tap()
  await cash.getByLabel(/Observação ·/).fill("Cortar em quatro")
  await save(cash,"Ajuste no caixa")
  await ticket(grill).getByText("Cortar em quatro").waitFor()
  await job.getByText("Editar pedido").tap()
  await button(dispatch,"Aumentar X-tudo").tap()
  await fit(dispatch,"edit-phone")
  await save(dispatch,"Mais um lanche")
  await job.getByText(/Revisado/).waitFor()
  await fit(dispatch,"edit-delivery")
  const saved = await db.order.findUniqueOrThrow({where:{id:delivery.id},include:{delivery:true}})
  assert.equal(saved.status,"preparing")
  assert.equal(saved.total.toNumber(),46)
  assert.equal(saved.delivery?.tendered?.toNumber(),46)
  assert.equal(saved.delivery?.fee.toNumber(),4)
  await button(board,"Entregas").click()
  await board.locator(".delivery-row").filter({hasText:"#"+delivery.number}).getByText("Editar pedido").click()
  await button(board,"Remover X-tudo").click()
  await save(board,"Retirar uma unidade")
  await job.getByText(/25,00/).first().waitFor()
  await button(board,"Caixa").click()
  await board.getByLabel("Outros pedidos em andamento").selectOption(counter.id)
  await board.getByText("Editar pedido #"+counter.number).click()
  await button(board,"Fechar").click()
  await cash.setViewportSize({width:320,height:568})
  await cash.locator(".unpaid-orders").getByText("#"+unpaid.number, {exact:false}).tap()
  await button(cash,"Valor exato").tap()
  await button(cash,"Editar pedido").tap()
  await cash.locator(".edit-line").first().tap()
  await cash.getByText(/Retirar ingredientes/).tap()
  await cash.locator(".remove-grid").getByText("Cebola crua",{exact:true}).tap()
  await button(cash,"Aumentar X-tudo").tap()
  await fit(cash,"edit-small")
  await save(cash,"Dobrar sem cebola")
  await cash.getByRole("button",{name:/Registrar Dinheiro.*42,00/}).waitFor()
  assert.equal(await cash.getByLabel(/Valor recebido/).inputValue(),"")
  await grill.locator(".kds-ticket").filter({hasText:"#"+unpaid.number}).getByText("Sem cebola").waitFor()
  console.log("Chrome: ready edits, paid order guards, Grill and Packing, cashier and delivery terminals passed")
})
