import test from "node:test"
import assert from "node:assert/strict"
import { phoneKey, profileIssue } from "../src/customers.ts"
import { reviewOrder } from "../src/review.ts"
import { draftTotal } from "../src/recipes.ts"
import type { RestaurantOrder } from "../src/domain.ts"
import type { MenuItem } from "../src/catalog.ts"

test("customer keys strip Brazil prefix and reject duplicate labels", () => {
  assert.equal(phoneKey("+55 (21) 90000-0000"),"21900000000")
  const address = { label:"Casa", address:"Rua Exemplo", reference:"" }
  assert.ok(profileIssue({ name:"Teste", phone:"21900000000", addresses:[address,{...address,label:"casa"}] }))
})
test("repeat uses current channel price and requires review of unavailable or changed lines", () => {
  const item: MenuItem = { id:"a", name:"Novo", availability:"active", parts:[], station:"Packing", base:5, prices:{Phone:7},
    category:"Teste", minutes:null, groups:[], extras:[], limit:0, removable:[] }
  const line = { id:"1", productId:"a", quantity:2, changes:{}, name:"Antigo", stations:["Packing"] as ["Packing"] }
  const order: RestaurantOrder = {id:"o",number:"1",customer:"Teste",status:"completed",createdAt:"",promisedAt:"",
    orderType:"Pickup",source:"Phone",total:12,stationTasks:[],lines:[line,{...line,productId:"b"},{...line,changes:{old:"missing"}}]}
  const review = reviewOrder(order,{version:2,items:[item,{...item,id:"b",availability:"soldOut"}],canEdit:false},()=>"new")
  assert.equal(review.warnings.length,2)
  assert.equal(review.lines[0].name,"Novo")
  assert.equal(draftTotal(review.lines,review.items),14)
  assert.equal(order.lines[0].name,"Antigo")
})
