import { article, browserTest } from "./browser.ts"
import { sale } from "./operations.ts"
import { publish, currentMenu } from "../server/menu.ts"
import { listOrders } from "../server/orders.ts"
import assert from "node:assert/strict"

await browserTest(async ({screen,button,fit}) => {
  const p = await screen(375,720)
  await button(p,"Buscar cliente").tap()
  await button(p,"Novo cliente").tap()
  await p.getByLabel("Nome do cliente").fill("José Exemplo")
  await p.getByLabel("Telefone com DDD").fill("(21) 90000-0000")
  await button(p,"Adicionar endereço").tap()
  await p.getByLabel("Identificação do endereço").fill("Casa")
  await p.getByLabel("Endereço completo").fill("Rua de teste, 20")
  await fit(p,"customer27")
  await button(p,"Salvar cliente").tap()
  await button(p,"Usar no pedido").tap()
  await button(p,"Escolher itens").tap()
  const line = (await sale()).lines[0]
  await button(p,"Adicionar "+line.name).tap()
  await button(p,"Continuar").tap()
  await button(p,"Já pago").tap()
  await button(p,"Adicionar à fila").tap()
  await article(p,"José Exemplo").waitFor()
  const menu = await currentMenu()
  const product = menu.items.find(i => i.id === line.productId)!
  await publish({version:menu.version,product:{...product,base:product.base+3}}, "test")
  await p.reload()
  await button(p,"Buscar cliente").tap()
  await p.getByLabel("Buscar por nome ou telefone").fill("jose")
  await p.getByRole("button",{name:/^José Exemplo/}).tap()
  await button(p,"Editar cadastro").tap()
  await p.getByLabel("Endereço completo").fill("Rua de teste, 30")
  await button(p,"Salvar cliente").tap()
  await p.getByText("Cadastro salvo",{exact:false}).waitFor()
  await p.getByRole("dialog").locator("summary").filter({ hasText: "#" }).tap()
  await fit(p,"history27")
  await p.getByRole("button",{name:/^Repetir pedido #/}).tap()
  await button(p,"Continuar").tap()
  await button(p,"Já pago").tap()
  await button(p,"Adicionar à fila").tap()
  await article(p,"José Exemplo").nth(1).waitFor()
  const linked = (await listOrders()).filter(o => o.customerId)
  assert.equal(linked.length,2)
  assert.equal(linked[0].total,linked[1].total+3)
  assert.equal(linked[0].delivery?.address,"Rua de teste, 30")
  assert.equal(linked[1].delivery?.address,"Rua de teste, 20")
  const kitchen = await screen(1024,768,"Grill")
  const status = await kitchen.evaluate(async () => (await fetch("/api/customers", { method:"POST",
    headers: {authorization:"Bearer "+localStorage.getItem("primos-device-token-v1")},body:"{}" })).status)
  assert.equal(status,403)
  console.log("Chrome: profile, repeat with changed address/price, preserved snapshot and KDS exclusion passed")
})
