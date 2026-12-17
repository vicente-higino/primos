import test from "node:test"
import assert from "node:assert/strict"
import { audit, isolated, manager, sale, setup } from "./operations.ts"
import { db } from "../server/db.ts"
import { correctOrder, listOrders, saveOrder, stationQueue } from "../server/orders.ts"
import { drawer, recordCash } from "../server/cash.ts"
import { orderDetails } from "../src/orderDetails.ts"
import { changeInventory, inventory } from "../server/inventory.ts"

test("editing contact and payment preserves reservations, privacy and original receipts", {skip:!isolated}, async () => {
  try {
    await setup()
    await changeInventory({version:(await inventory()).version,action:"opening",name:"Hambúrguer",unit:"un",
      quantity:"25",minimum:"2",cost:"3"},audit)
    const order = await saveOrder(await sale(),audit,false)
    const reserved = (await inventory()).items[0].reserved
    const details = {...orderDetails(order),customer:"Teste balcão",phone:"2100000000",method:"pix"}
    const body = {orderId:order.id,action:"edit",reason:"Atualizar dados",revision:0,status:"new",paymentId:null,
      deliveryVersion:null,total:order.total,details}
    await assert.rejects(correctOrder({...body,details:{...details,phone:"12"}},audit,false))
    await assert.rejects(correctOrder({...body,total:1},audit,false))
    await correctOrder(body,audit,false)
    await assert.rejects(correctOrder(body,audit,false))
    assert.equal((await inventory()).items[0].reserved,reserved)
    const kitchen = (await stationQueue("Grill")).find(o => o.id === order.id)!
    assert.equal(kitchen.contactPhone,undefined)
    assert.equal(kitchen.preferredMethod,undefined)
    const updated = (await listOrders()).find(o => o.id === order.id)!
    assert.equal(updated.preferredMethod,"pix")
    assert.equal(updated.contactPhone,details.phone)
    await recordCash({action:"pay",orderId:order.id,shiftId:1,method:"pix",revision:1},manager,"test")
    const correction = {...body,revision:1,paymentId:1,shiftId:1,details:{...details,method:"cash"},confirmed:true}
    await assert.rejects(correctOrder(correction,audit,false))
    await assert.rejects(correctOrder({...correction,confirmed:false},audit,true))
    await assert.rejects(correctOrder({...correction,shiftId:2},audit,true))
    await assert.rejects(correctOrder({...correction,cashReceived:"1"},audit,true))
    await correctOrder({...correction,cashReceived:"50"},audit,true)
    const shift = (await drawer(manager))!
    assert.equal(shift.totals.pix,0)
    assert.equal(shift.totals.cash,order.total)
    assert.equal(shift.receipts.length,2)
    assert.equal(shift.receipts[0].tendered,50)
    assert.equal(shift.receipts[1].reversal?.actor,manager.login)
    assert.equal(shift.receipts[0].paidAt,shift.receipts[1].paidAt)
  } finally { await db.$disconnect() }
})
