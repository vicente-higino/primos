import test from "node:test"
import assert from "node:assert/strict"
import { audit, manager, sale, setup, isolated } from "./operations.ts"
import { db } from "../server/db.ts"
import { deliveryPlan, publishAreas } from "../server/areas.ts"
import { saveOrder } from "../server/orders.ts"
import { recordCash, drawer } from "../server/cash.ts"
import { locate } from "../src/areas.ts"

test("authoritative plan, concurrent edits, accepted estimate and cash settlement", {skip:!isolated}, async () => {
  try {
    await setup()
    const area = { id:"a", name:"Teste", active:true, feeCents:350, minutes:null,
      points:[{lat:0,lng:0},{lat:1,lng:0},{lat:0,lng:1}] }
    const body = { version:0, feeCents:450, minutes:32, areas:[area] }
    const results = await Promise.allSettled([1,2].map(() => publishAreas(body,audit)))
    assert.equal(results.filter(r => r.status === "fulfilled").length,1)
    const delivery = locate(await deliveryPlan(), { address:"Rua de teste", phone:"2100000000", reference:"",
      collection:"prepaid", fee:"0", minutes:1, tendered:"" }, {lat:.25,lng:.25})
    const input = { ...await sale(), orderType:"Delivery" as const, delivery }
    await assert.rejects(saveOrder({...input,delivery:{...delivery,fee:"0"}},audit,false))
    const order = await saveOrder(input,audit,false)
    assert.equal(order.total,input.total+3.5)
    assert.equal(order.delivery?.areaName,"Teste")
    assert.equal(order.delivery?.estimatedMinutes,32)
    await publishAreas({...body,version:1,minutes:50,areas:[{...area,active:false}]},audit)
    await assert.rejects(saveOrder({...input,id:"stale"},audit,false),/áreas mudaram/)
    const job = await db.delivery.findUniqueOrThrow({where:{orderId:order.id}})
    assert.equal(job.arrival.toISOString(),order.delivery?.arrival)
    assert.equal(job.fee.toNumber(),3.5)
    await recordCash({action:"pay",shiftId:1,orderId:order.id,method:"pix"},manager,"test")
    assert.equal((await drawer(manager))?.totals.pix, order.total)
  } finally { await db.$disconnect() }
})
