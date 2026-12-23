import test from "node:test"
import assert from "node:assert/strict"
import { addressLimit, nextLabel, phoneKey, profileIssue, rememberMode, sameAddress, type Customer } from "../src/customers.ts"
import { reviewOrder } from "../src/review.ts"
import { draftTotal } from "../src/recipes.ts"
import type { RestaurantOrder } from "../src/domain.ts"
import type { MenuItem } from "../src/catalog.ts"

test("customer keys strip Brazil prefix and reject duplicate labels", () => {
  assert.equal(phoneKey("+55 (21) 90000-0000"),"21900000000")
  const address = { label:"Casa", address:"Rua Exemplo", reference:"" }
  assert.ok(profileIssue({ name:"Teste", phone:"21900000000", addresses:[address,{...address,label:"casa"}] }))
})
test("order form offers to save only what is new, and only for phones with DDD", () => {
  const point = { lat: -22.87, lng: -43.33 }
  const delivery = { phone: "(21) 98888-7777", address: "Rua Exemplo, 10", reference: "Portão azul", point }
  assert.equal(rememberMode(undefined, delivery, null), "new")
  assert.equal(rememberMode(undefined, delivery, undefined), null, "unknown lookup offers nothing")
  assert.equal(rememberMode(undefined, { ...delivery, phone: "98888-7777" }, null), null, "no DDD")
  assert.equal(rememberMode(undefined, { ...delivery, address: "" }, null), null)
  const profile: Customer = { id: 1, version: 1, name: "Ana", phone: "21988887777",
    addresses: [{ label: "Casa", address: "rua exemplo 10", reference: "Portão azul", point }] }
  assert.ok(sameAddress("Rua Exemplo, 10", "rua exemplo 10"))
  assert.equal(rememberMode(undefined, delivery, profile), null, "existing profile must be linked, not duplicated")
  assert.equal(rememberMode(profile, delivery, undefined), null, "saved address unchanged")
  assert.equal(rememberMode(profile, { ...delivery, reference: "Casa 2" }, undefined), "update")
  assert.equal(rememberMode(profile, { ...delivery, point: { lat: -22.88, lng: -43.33 } }, undefined), "update")
  assert.equal(rememberMode(profile, { ...delivery, address: "Avenida Nova, 5" }, undefined), "add")
  const full = { ...profile, addresses: Array.from({ length: addressLimit }, (_, i) => ({ label: "E" + i, address: "Rua " + i + " teste", reference: "" })) }
  assert.equal(rememberMode(full, { ...delivery, address: "Avenida Nova, 5" }, undefined), null, "address cap")
  assert.equal(nextLabel([]), "Casa")
  assert.equal(nextLabel(profile.addresses), "Trabalho")
  assert.equal(nextLabel([...profile.addresses, { ...profile.addresses[0], label: "trabalho" }]), "Endereço 3")
  assert.ok(profileIssue({ ...profile, addresses: [{ ...profile.addresses[0], point: { lat: 200, lng: 0 } }] }))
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
