import test from "node:test"
import assert from "node:assert/strict"
import { audit, sale, setup, isolated } from "./operations.ts"
import { db } from "../server/db.ts"
import { deliveryPlan, publishAreas } from "../server/areas.ts"
import { correctOrder, saveOrder, stationQueue } from "../server/orders.ts"
import { locate } from "../src/areas.ts"
import { orderDetails } from "../src/orderDetails.ts"

test("point-only correction rechecks coverage, fee and time and keeps the original snapshot", {skip:!isolated}, async () => {
  try {
    await setup()
    await publishAreas({version:0, feeCents:500, minutes:40, areas:[{
      id:"a", name:"Área", active:true, feeCents:250, minutes:20,
      points:[{lat:0,lng:0},{lat:1,lng:0},{lat:0,lng:1}],
    }]},audit)
    const plan = await deliveryPlan()
    const delivery = locate(plan,{address:"Rua Exemplo, 12",phone:"2100000000",reference:"Porta",
      collection:"prepaid",fee:"0",minutes:1,tendered:""},{lat:.25,lng:.25})
    const order = await saveOrder({...await sale(),orderType:"Delivery",delivery},audit,false)
    const details = orderDetails(order)
    const edit = { orderId:order.id, action:"edit", status:order.status, revision:0, deliveryVersion:order.delivery!.version,
      paymentId:null, reason:"Corrigir ponto", total:order.total+2.5 }
    const point = {lat:1,lng:1}
    await assert.rejects(correctOrder({...edit,details:{...details,delivery:{...delivery,point,areaId:undefined}}},audit,true),/Fora das áreas/)
    details.delivery = {...locate(plan,delivery,point,"default"),reschedule:true}
    await correctOrder({...edit,details},audit,true)
    const updated = await db.delivery.findUniqueOrThrow({where:{orderId:order.id}})
    assert.equal(updated.address,delivery.address)
    assert.equal(updated.latitude,1)
    assert.equal(updated.longitude,1)
    assert.equal(updated.fee.toNumber(),5)
    assert.equal(updated.estimatedMinutes,40)
    assert.ok(updated.arrival > new Date(order.delivery!.arrival))
    const history = await db.orderCorrection.findFirstOrThrow({where:{orderId:order.id}})
    assert.equal(history.before.delivery.latitude,.25)
    assert.ok((await stationQueue("Grill")).some(row => row.id===order.id && row.delivery===undefined))
  } finally { await db.$disconnect() }
})
