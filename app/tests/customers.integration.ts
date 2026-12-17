import assert from "node:assert/strict"
import test from "node:test"
import { audit, isolated, setup, sale } from "./operations.ts"
import { db } from "../server/db.ts"
import { saveCustomer, findCustomers } from "../server/customers.ts"
import { listOrders, saveOrder, stationQueue } from "../server/orders.ts"

test("customer search, duplicate prevention, snapshots, stale edits and kitchen privacy", {skip:!isolated}, async () => {
  try {
    await setup()
    const data = { name:"João Teste", phone:"(21) 90000-0000", addresses:[{label:"Casa",address:"Rua A",reference:""}] }
    const customer = await saveCustomer(data,audit.actor)
    await assert.rejects(saveCustomer({...data,phone:"+55 21 90000 0000"},audit.actor),/telefone/)
    assert.equal((await findCustomers("Joao",0)).customers[0].id,customer.id)
    assert.equal((await findCustomers("21 900",0)).customers.length,1)
    const input = {...await sale(),customer:customer.name,customerId:customer.id,customerVersion:customer.version}
    const order = await saveOrder(input,audit,false)
    const results = await Promise.allSettled([1,2].map(() => saveCustomer({...customer,name:"Novo",addresses:[]},audit.actor)))
    assert.equal(results.filter(r => r.status === "fulfilled").length,1)
    await assert.rejects(saveOrder({...input,id:"new"},audit,false),/Cadastro alterado/)
    await assert.rejects(saveOrder(input,audit,true))
    assert.equal((await listOrders()).find(o => o.customerId === customer.id)?.customer,data.name)
    assert.equal((await stationQueue("Grill")).find(o => o.id === order.id)?.customerId,undefined)
  } finally { await db.$disconnect() }
})
