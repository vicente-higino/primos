import assert from "node:assert/strict"
import test from "node:test"
import { estimateCost, ingredientKey, requirements, withAvailability, type StockItem } from "../src/stock.ts"
import { menuItems, type MenuItem } from "../src/catalog.ts"

const menu:MenuItem[] = menuItems.map((i,n)=>({...i,id:String(n),prices:{},availability:"active",minutes:null}))
const item = menu.find(i=>i.name==="X-tudo")!
const key = ingredientKey("Hambúrguer","un")
test("unit-aware stock keys, exact fractional portions and customization", () => {
  assert.equal(key,ingredientKey(" HAMBURGUER ","un"))
  assert.notEqual(key,ingredientKey("Hambúrguer","g"))
  assert.equal(requirements([{quantity:3,parts:[{name:"Hambúrguer",unit:"un",amount:0.125,station:"Grill"}]}]).get(key),375)
  const stock:StockItem[] = [{key,id:1,version:1,minimum:0,name:"Hambúrguer",unit:"un",unitCost:4,onHand:5,reserved:0}]
  const cost = estimateCost(item,menu,stock,{"+Carne":"2","-Ovo":"remove"})
  assert.equal(cost.cost,12)
  assert.ok(cost.missing.length)
  assert.ok(!cost.missing.some(n=>n.startsWith("Ovo")))
})
test("all seeded recipes can be costed and unavailable components affect combos without publishing", () => {
  for (const product of menu) assert.ok(estimateCost(product,menu,[]).price>=0)
  const combo = {...item,id:"combo",parts:[],components:[{productId:item.id,quantity:2}]}
  const result = withAvailability([item,combo],new Map([[key,1]]))
  assert.equal(result[0].stockOut,false)
  assert.equal(result[1].stockOut,true)
  assert.equal(combo.stockOut,undefined)
})
