import assert from "node:assert/strict"
import { browserTest } from "./browser.ts"
import { sale } from "./operations.ts"
import { db } from "../server/db.ts"

await browserTest(async ({screen,button,fit}) => {
  const product = (await sale()).lines[0].name
  async function open(width:number, height:number) {
    const p = await screen(width,height)
    await p.route("**/*",r=>new URL(r.request().url()).hostname==="127.0.0.1" ? r.continue() : r.abort())
    await button(p,"Novo pedido").tap()
    await button(p,"Adicionar "+product).tap()
    await button(p,"Dados").tap()
    await p.getByRole("combobox",{name:/Tipo/}).selectOption("Delivery")
    await p.getByRole("textbox",{name:"Telefone"}).fill("2100000000")
    await p.getByLabel("Endereço",{exact:true}).fill("jornalista geraldo rocha")
    await p.locator(".map-results button").filter({hasText:"Jardim América"}).tap()
    await button(p,"Sem número").tap()
    const field=p.getByLabel("Número",{exact:true})
    assert.equal(await field.inputValue(),"S/N")
    await field.fill("75")
    await field.fill("12A")
    return p
  }
  const phone=await open(390,844)
  await button(phone,"Ajustar entrada").tap()
  await phone.getByRole("img",{name:/Mapa local/}).tap({position:{x:90,y:125}})
  await phone.getByText(/Entrada ajustada/).waitFor()
  await button(phone,"Confirmar ponto").tap()
  await phone.getByText("Salvar ou corrigir entrada").tap()
  await phone.getByLabel("Nome da entrada").fill("Portão azul")
  await button(phone,"Salvar entrada para a equipe").tap()
  await phone.getByText("Entrada da equipe · Portão azul").waitFor()
  await fit(phone,"entrance37")
  const tablet=await open(768,1024)
  await tablet.getByText("Entrada confirmada pela equipe · Portão azul").waitFor()
  await button(tablet,"Ajustar entrada").tap()
  await tablet.getByRole("img",{name:/Mapa local/}).tap({position:{x:80,y:90}})
  await tablet.getByText(/Entrada ajustada/).waitFor()
  await button(tablet,"Confirmar ponto").tap()
  await tablet.getByText("Salvar ou corrigir entrada").tap()
  assert.equal(await tablet.getByLabel("Nome da entrada").inputValue(),"Portão azul")
  for (const label of ["Portão azul","Fundos"]) {
    await tablet.getByLabel("Nome da entrada").fill(label)
    await button(tablet,"Salvar entrada para a equipe").tap()
    await tablet.getByText("Entrada da equipe · "+label).waitFor()
  }
  const records=await db.deliveryEntrance.findMany({orderBy:{id:"asc"}})
  assert.equal(records.length,3)
  assert.notEqual(records[0].longitude,records[1].longitude)
  assert.equal(records[0].actor,"gerente")
  const pc=await open(1366,768)
  await button(pc,"Entrada · Portão azul").tap()
  await button(pc,"Confirmar ponto").tap()
  await button(pc,"Ver pedido").tap()
  await button(pc,"Adicionar à fila").tap()
  await pc.locator("dialog").waitFor({state:"detached"})
  const saved=await db.delivery.findFirstOrThrow({where:{address:{contains:"12A"}}})
  assert.equal(saved.longitude,records[1].longitude)
  assert.equal(saved.addressParts.number,"12A")
  assert.equal(saved.addressParts.label,"Portão azul")
  console.log("Offline entrances: suffix, no number, correction, audit and multiple doors passed")
})
