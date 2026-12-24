import { Prisma } from "../generated/prisma/client.ts"
import { ingredientKey, units, type Inventory, type MovementKind, type Recipe, type Unit } from "../src/stock.ts"
import { db } from "./db.ts"
import { repeated } from "./once.ts"
import { systemOperator, today } from "./financial/common.ts"
import { closeLine, receiveGoods } from "./financial/purchasing.ts"
import { sameRecipe, setRecipe, undoProduction } from "./production.ts"
import { bumpStock, expiries, expiryDate, InventoryError, lockStock, move, openingReservations } from "./stock.ts"

export { InventoryError }

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new InventoryError(message)
}
function decimal(input: unknown, digits = 3) {
  check(typeof input === "string" && /^\d{1,9}([.,]\d+)?$/.test(input) &&
    (input.split(/[.,]/)[1]?.length ?? 0) <= digits, "Confira os valores e as casas decimais.")
  return new Prisma.Decimal(input.replace(",","."))
}
function text(input: unknown, max = 160, optional = false) {
  check(typeof input === "string" && (optional || input.trim()) && input.length <= max, "Confira os campos obrigatórios.")
  return input.trim()
}

function id(input: unknown) {
  check(typeof input === "number" && Number.isInteger(input) && input > 0 && input <= 2147483647, "Selecione um registro.")
  return input
}

export function inventory(before?: number, kind?: string, ingredientId?: number): Promise<Inventory> {
  return db.$transaction(async tx => {
    const {stockVersion} = await tx.serviceState.findUniqueOrThrow({where:{id:1}})
    const all = await tx.ingredient.findMany({orderBy:{name:"asc"},include:{recipe:{orderBy:{position:"asc"}}}})
    const ingredients = all.filter(i => i.tracked)
    const suppliers = await tx.supplier.findMany({orderBy:{name:"asc"}})
    const purchases = await tx.purchase.findMany({orderBy:{id:"desc"}})
    const productions = await tx.production.findMany({orderBy:{id:"desc"},take:30})
    const movements = await tx.stockMovement.findMany({
      where:{
        id:before === undefined ? undefined : {lt:id(before)},
        ingredientId:ingredientId === undefined ? undefined : id(ingredientId),
        kind:kind || undefined,
      }, include:{order:{select:{number:true}}}, orderBy:{id:"desc"},take:51,
    })
    return {
      version:stockVersion, suppliers, expiries:await expiries(tx),
      catalog:all.filter(i => !i.tracked).map(i => ({id:i.id,name:i.name,unit:i.unit as Unit})),
      items:ingredients.map(i => ({id:i.id,name:i.name,key:i.key,version:i.version,unit:i.unit as Unit, minimum:i.minimum.toNumber(), unitCost:i.unitCost.toNumber(),
        onHand:i.onHand.toNumber(), reserved:i.reserved.toNumber(), hidden:!!i.archivedAt,
        recipe:i.recipeYield && {yield:i.recipeYield.toNumber(),parts:i.recipe.map(p => ({id:p.ingredientId,quantity:p.quantity.toNumber()}))}})),
      productions:productions.map(p => ({id:p.id,ingredientId:p.ingredientId,batches:p.batches.toNumber(),expected:p.expected.toNumber(),
        quantity:p.quantity.toNumber(),cost:p.cost.toNumber(),actor:p.actor,createdAt:p.createdAt.toISOString(),
        undone:p.undoneAt && {at:p.undoneAt.toISOString(),actor:p.undoneBy ?? "",reason:p.undoReason}})),
      purchases:purchases.map(p => ({...p,total:p.total.toNumber(),quantity:p.quantity.toNumber(),
        received:p.received.toNumber(),createdAt:p.createdAt.toISOString()})),
      more:movements.length > 50,
      movements:movements.slice(0,50).map(m => ({
        id:m.id, ingredientId:m.ingredientId, kind:m.kind as MovementKind,
        before:m.before.toNumber(), delta:m.delta.toNumber(), reservedDelta:m.reservedDelta.toNumber(),
        unitCost:m.unitCost.toNumber(), reason:m.reason, actor:m.actor, orderNumber:m.order?.number,
        purchaseId:m.purchaseId, productionId:m.productionId, createdAt:m.createdAt.toISOString(),
      })),
    }
  }, {isolationLevel:"RepeatableRead"})
}

/** Goods entering the stock at the purchase's price, averaged with the balance. The caller holds the stock lock. */
export async function stockReceipt(tx: Prisma.TransactionClient, audit: {actor:string; deviceId:string}, purchaseId: number, delta: Prisma.Decimal, reason: string, expiresOn: Date | null = null) {
  const purchase = await tx.purchase.findUnique({where:{id:purchaseId},include:{ingredient:true}})
  check(purchase && !purchase.closed,"Compra encerrada ou inexistente.")
  const item = purchase.ingredient
  const received = purchase.received.plus(delta)
  check(delta.gt(0) && received.lte(purchase.quantity),"Quantidade acima do saldo ou igual a zero.")
  await tx.purchase.update({where:{id:purchase.id},data:{received,closed:received.eq(purchase.quantity),version:{increment:1}}})
  const price = purchase.total.div(purchase.quantity)
  const cost = item.onHand.lte(0) ? price : item.onHand.mul(item.unitCost).plus(delta.mul(price)).div(item.onHand.plus(delta))
  check(cost.lt(1e9),"Custo unitário acima do limite.")
  await move(tx,audit,item,{kind:"receipt",purchaseId:purchase.id,delta,cost:cost.toDecimalPlaces(6),reason,expiresOn})
  return tx.stockMovement.findFirstOrThrow({where:{purchaseId:purchase.id,kind:"receipt"},orderBy:{id:"desc"},select:{id:true}})
}

/**
 * One change by whoever manages the stock. Orders move balances all the time, so each action checks only what the person
 * had to see to decide: `expected` for a count, a cost or a recipe, `seen` for the version of a purchase or supplier.
 * The request ID keeps a form sent twice from being recorded twice.
 */
export function changeInventory({requestId,...body}: Record<string,unknown>, audit: {actor:string; deviceId:string}) {
  return db.$transaction(async tx => {
    if (await repeated(tx,requestId,audit,body)) return
    await lockStock(tx)
    const { action } = body
    const same = (version: number) => body.seen === undefined || body.seen === version
    await bumpStock(tx)
    if (action === "supplier") {
      const name = text(body.name,100)
      const contact = text(body.contact,120,true)
      check(typeof body.active === "boolean","Disponibilidade inválida.")
      const data = { name, contact, active:body.active }
      if (body.id === undefined) await tx.supplier.create({data})
      else {
        const row = await tx.supplier.findUnique({where:{id:id(body.id)}})
        check(row && same(row.version),"Este fornecedor mudou. Volte e confira.")
        await tx.supplier.update({where:{id:row.id},data:{...data,version:{increment:1}}})
      }
      await tx.managementEvent.create({data:{...audit,action:"Fornecedor",target:name,detail:data.active ? "Ativo" : "Inativo"}})
      return
    }
    if (action === "coverage") {
      // Only how far suggestions look ahead. No balance, minimum or movement changes.
      const days = body.days as number | null
      let target = "Todos os ingredientes"
      if (body.id === undefined) {
        check(days,"Escolha a cobertura.")
        await tx.serviceState.update({where:{id:1},data:{stockCoverage:days}})
      } else {
        const item = await tx.ingredient.findUnique({where:{id:id(body.id)}})
        check(item?.tracked,"Ingrediente não encontrado.")
        await tx.ingredient.update({where:{id:item.id},data:{coverageDays:days,version:{increment:1}}})
        target = item.name
      }
      await tx.managementEvent.create({data:{...audit,action:"Cobertura de compra",target,detail:days === null ? "Padrão" : days+" dias"}})
      return
    }
    if (action === "opening") {
      const costs = {minimum:decimal(body.minimum),unitCost:decimal(body.cost,6),tracked:true}
      let item
      // Recipes create untracked catalog rows. Opening one, by id or by the same name and unit,
      // starts reservations for its stock.
      const entry = body.id !== undefined ? await tx.ingredient.findUnique({where:{id:id(body.id)}}) : null
      if (body.id !== undefined) check(entry,"Ingrediente inexistente.")
      const name = entry ? entry.name : text(body.name,160)
      const unit = entry ? entry.unit : units.find(u => u === body.unit)
      check(unit,"Unidade inválida.")
      const known = entry ?? await tx.ingredient.findUnique({where:{key:ingredientKey(name,unit)}})
      if (known) {
        check(known.mergedIntoId === null,"Esse ingrediente foi juntado com outro. Use o ingrediente que ficou.")
        check(!known.tracked,"Ingrediente já cadastrado no estoque.")
        item = await tx.ingredient.update({where:{id:known.id},data:{...costs,version:{increment:1}}})
      } else {
        item = await tx.ingredient.create({data:{...costs,name,unit,key:ingredientKey(name,unit),onHand:0}})
      }
      const opened = await move(tx,audit,item,{kind:"opening",delta:decimal(body.quantity),expiresOn:expiryDate(body.expiresOn)})
      await openingReservations(tx,audit,opened)
      return
    }
    if (action === "receipt" || action === "closePurchase") {
      const purchase = await tx.purchase.findUnique({where:{id:id(body.id)},include:{orderLine:{select:{id:true,orderId:true}}}})
      check(purchase && !purchase.closed,"Compra encerrada ou inexistente.")
      check(same(purchase.version),"Esta compra mudou. Volte e confira o que falta.")
      if (action === "closePurchase") {
        await tx.purchase.update({where:{id:purchase.id},data:{closed:true,version:{increment:1}}})
        if (purchase.orderLine) await closeLine(tx,purchase.orderLine)
        await tx.managementEvent.create({data:{...audit,action:"Saldo da compra cancelado",target:"#"+purchase.id,detail:text(body.reason)}})
        return
      }
      const delta = decimal(body.quantity)
      const reference = text(body.reference,160,true)
      // Part of an order from Financeiro: the same delivery also becomes payable, with the order's terms.
      if (purchase.orderLine) await receiveGoods(tx,systemOperator(audit),{orderId:purchase.orderLine.orderId,receivedOn:today(),invoice:reference,note:"",
        lines:[{lineId:purchase.orderLine.id,quantity:delta.toString(),refused:"0",reason:"",expiresOn:body.expiresOn as string | undefined}],bill:{mode:"create"}})
      else await stockReceipt(tx,audit,purchase.id,delta,reference,expiryDate(body.expiresOn))
      return
    }
    if (action === "recipe") {
      const parts = body.parts as {id:number; quantity:string}[], expected = body.expected as Recipe | null | undefined
      if (expected !== undefined) {
        const row = await tx.ingredient.findUnique({where:{id:id(body.id)},include:{recipe:true}})
        check(row && sameRecipe(row,expected),"A receita mudou. Volte e confira as quantidades.")
      }
      await setRecipe(tx,audit,id(body.id),body.yield === null ? null : decimal(body.yield),parts.map(p => ({id:id(p.id),quantity:decimal(p.quantity)})))
      return
    }
    if (action === "expiry") {
      // Corrects or removes dates typed wrong. The movement itself, its quantity and its cost stay as recorded.
      for (const entry of body.entries as {id:number; expiresOn:string|null}[]) {
        const row = await tx.stockMovement.findUnique({where:{id:id(entry.id)},include:{ingredient:true}})
        check(row?.expiresOn,"Validade não encontrada.")
        const next = entry.expiresOn === null ? null : new Date(entry.expiresOn+"T00:00:00Z")
        await tx.stockMovement.update({where:{id:row.id},data:{expiresOn:next}})
        const day = (value: Date | null) => value ? value.toISOString().slice(0,10).split("-").reverse().join("/") : "sem data"
        await tx.managementEvent.create({data:{...audit,action:"Validade corrigida",target:row.ingredient.name,detail:day(row.expiresOn)+" → "+day(next)}})
      }
      return
    }
    if (action === "undoProduction") return undoProduction(tx,audit,id(body.id),text(body.reason))
    const item = await tx.ingredient.findUnique({where:{id:id(body.id)}})
    check(item?.tracked,"Ingrediente não encontrado.")
    if (action === "configure") {
      const expected = body.expected as {cost:number; minimum:number} | undefined
      check(!expected || (item.unitCost.eq(expected.cost) && item.minimum.eq(expected.minimum)),"O custo ou o mínimo mudou. Volte e confira.")
      await move(tx,audit,item,{kind:action,cost:decimal(body.cost,6),minimum:decimal(body.minimum),reason:text(body.reason)})
      return
    }
    const quantity = decimal(body.quantity)
    check(action === "count" || quantity.gt(0),"Informe uma quantidade maior que zero.")
    if (action === "purchase") {
      const supplier = await tx.supplier.findUnique({where:{id:id(body.supplierId)}})
      check(supplier?.active,"Escolha um fornecedor ativo.")
      const total = decimal(body.total,2)
      check(total.gt(0) && total.div(quantity).lt(1e9),"Confira o valor da compra.")
      await tx.purchase.create({data:{ingredientId:item.id,supplierId:supplier.id,quantity,total,
        reference:text(body.reference,160,true),actor:audit.actor}})
      return
    }
    check(action === "count" || action === "waste" || action === "spoilage" || action === "add" || action === "remove",
      "Operação inválida.")
    // Orders finished or goods received since the person looked change what the difference means.
    check(action !== "count" || body.expected === undefined || item.onHand.eq(body.expected as number),
      "O saldo de "+item.name+" mudou. Confira a contagem.")
    const delta = action === "count" ? quantity.minus(item.onHand) : action === "add" ? quantity : quantity.negated()
    check(action === "count" || action === "add" || quantity.lte(item.onHand),"Quantidade maior que o saldo físico.")
    await move(tx,audit,item,{kind:action,delta,reason:text(body.reason,160,action === "count")})
  },{timeout:15000})
}
