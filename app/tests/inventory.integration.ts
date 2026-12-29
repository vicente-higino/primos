import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { audit, isolated, setup, sale } from "./operations.ts"
import { db } from "../server/db.ts"
import { saveOrder, correctOrder, changeOrder, restoreDemoOrders, stationQueue, listOrders } from "../server/orders.ts"
import { kitchenLines } from "../src/kitchen.ts"
import { demand } from "../src/recipes.ts"
import { changeInventory, inventory } from "../server/inventory.ts"
import { stockMenu } from "../server/stock.ts"
import { available } from "../src/recipes.ts"

test("reservations, last unit race, corrections, consumption, receipts and counts reconcile", {skip:!isolated},async () => {
  try {
    await setup()
    const command = async (body:Record<string,unknown>) =>
      changeInventory(body,audit)
    const item = async () => (await inventory()).items[0]
    const prev = await saveOrder(await sale(),audit,false)
    await command({action:"opening",name:"Hambúrguer",unit:"un",quantity:"25",minimum:"2",cost:"3"})
    const {id:ingredient,reserved:initial} = await item()
    assert.ok(initial >= 1)
    await assert.rejects(restoreDemoOrders())
    await command({action:"count",id:ingredient,quantity:String(initial+2),reason:"Inventário"})
    // Someone opens a count, an order arrives, and the count still saves: a reservation does not change what is on the shelf.
    const {onHand:shelf} = await item()
    const meanwhile = await saveOrder(await sale(),audit,false)
    const counted = {action:"count",requestId:randomUUID(),id:ingredient,quantity:String(shelf),expected:shelf,reason:""}
    await changeInventory(counted,audit)
    assert.equal((await item()).onHand,shelf)
    // Sent again after a lost answer it changes nothing, and a different balance than the one seen is refused.
    const recorded = await db.stockMovement.count()
    await changeInventory(counted,audit)
    assert.equal(await db.stockMovement.count(),recorded)
    await assert.rejects(changeInventory({...counted,requestId:randomUUID(),expected:shelf+1},audit),/mudou/)
    await assert.rejects(command({action:"configure",id:ingredient,minimum:"2",cost:"3",reason:"x",expected:{cost:2,minimum:2}}),/mudou/)
    await correctOrder({orderId:meanwhile.id,action:"cancel",status:"new",reason:"Teste",paymentId:null,deliveryVersion:null,revision:0},audit,true)
    const input1 = await sale(), input2 = await sale()
    for (const input of [input1,input2]) input.lines[0].changes={"#carne-hamburguer":"2"}
    const race = await Promise.allSettled([input1,input2].map(s => saveOrder(s,audit,false)))
    assert.equal(race.filter(r=>r.status==="fulfilled").length,1)
    assert.equal((await item()).reserved,initial+2)
    const menu = await stockMenu()
    const short = menu.items.find(i=>i.name==="X-tudo")!
    assert.equal(short.groups[0].options[0].stockOut,true)
    assert.equal(available(short,menu.items),true,"another meat is left")
    const winner = race.find(r => r.status==="fulfilled")!.value
    const correction = {orderId:winner.id,action:"edit",status:"new",reason:"Sem extra",paymentId:null,deliveryVersion:null,revision:0}
    await correctOrder(correction,audit,true,await sale())
    assert.equal((await item()).reserved,initial+1)
    await correctOrder({...correction,action:"cancel",revision:1},audit,true)
    assert.equal((await item()).reserved,initial)
    assert.equal((await stockMenu()).items.find(i=>i.name==="X-tudo")!.stockOut,false)
    for (const {station} of prev.stationTasks) {
      for (const status of ["preparing","ready"] as const)
        assert.ok("order" in await changeOrder(prev.id,{station,status},audit))
    }
    assert.equal((await item()).onHand,initial+1)
    assert.equal((await item()).reserved,initial-1)
    const ready = {...correction,orderId:prev.id,status:"ready"}
    await assert.rejects(correctOrder(ready,audit,false,await sale(2)))
    await assert.rejects(correctOrder(ready,audit,true,await sale(2),true))
    await correctOrder(ready,audit,true,await sale(2))
    const reopened = (await listOrders()).find(o => o.id === prev.id)!
    assert.equal(reopened.lines[0].quantity, 2)
    for (const { station } of prev.stationTasks) {
      const ticket = (await stationQueue(station)).find(o => o.id === prev.id)!
      assert.deepEqual(ticket.lines.map(l => l.quantity), [1])
      assert.deepEqual(kitchenLines(reopened.lines, station).map(l => l.quantity), [1])
      assert.deepEqual(demand([reopened], station), demand([ticket], station))
    }
    assert.equal((await item()).reserved,initial)
    assert.equal((await db.order.findUniqueOrThrow({where:{id:prev.id}})).status,"preparing")
    await correctOrder({...ready,status:"preparing",revision:1},audit,true,await sale())
    assert.equal((await item()).reserved,initial-1)
    for (const {station} of prev.stationTasks) {
      for (const status of ["preparing","ready"] as const)
        assert.ok("order" in await changeOrder(prev.id,{station,status},audit,2))
    }
    await correctOrder({...ready,revision:2,action:"cancel"},audit,true)
    assert.equal((await item()).onHand,initial+1)
    await command({action:"supplier",name:"Fornecedor",contact:"Teste",active:true})
    await command({action:"purchase",id:ingredient,supplierId:1,quantity:"10",total:"50,00",reference:"Teste"})
    const receipt = {action:"receipt",id:1,quantity:"4",reference:"Lote A",seen:(await inventory()).purchases[0].version}
    const receipts = await Promise.allSettled([1,2].map(()=>changeInventory(receipt,audit)))
    assert.equal(receipts.filter(r=>r.status==="fulfilled").length,1)
    await assert.rejects(command({...receipt,quantity:"7",seen:(await inventory()).purchases[0].version}),/acima do saldo/)
    await command({action:"receipt",id:1,quantity:"6",reference:"Lote B"})
    const stocked = await inventory()
    assert.equal(stocked.purchases[0].closed,true)
    assert.equal(stocked.items[0].onHand,initial+11)
    assert.ok(stocked.items[0].unitCost > 3 && stocked.items[0].unitCost < 5)
    for (const action of ["waste","spoilage","add","remove"])
      await command({action,id:ingredient,quantity:"0,125",reason:"Teste"})
    const end = await inventory()
    assert.equal(end.items[0].onHand,initial+10.75)
    assert.equal(end.movements.reduce((s,m)=>s+m.delta,0),end.items[0].onHand)
    assert.equal(end.movements.reduce((s,m)=>s+m.reservedDelta,0),end.items[0].reserved)
    const counts = await inventory(undefined,"count")
    assert.equal(counts.movements[0].delta,0)
    counts.movements.shift()
    assert.equal(counts.movements[0].before,25)
    assert.equal(counts.movements[0].delta,initial+2-25)
  } finally { await db.$disconnect() }
})
