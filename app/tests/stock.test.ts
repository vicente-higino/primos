import assert from "node:assert/strict"
import test from "node:test"
import { costToday, estimateCost, ingredientKey, requirements, withAvailability, type StockItem } from "../src/stock.ts"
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
test("the cost of what is made here follows its ingredients through every recipe", () => {
  const row = (id:number,name:string,unitCost:number,recipe:StockItem["recipe"]=null):StockItem => ({id,name,key:name,unit:"g",version:1,onHand:0,reserved:0,minimum:0,unitCost,recipe})
  const flour = row(1,"Farinha",0.005), salt = row(2,"Sal",0)
  const dough = row(3,"Massa",9,{yield:16000,parts:[{id:1,quantity:10000}]}), disc = row(4,"Disco",9,{yield:20,parts:[{id:3,quantity:16000}]})
  assert.equal(costToday(disc,[flour,dough,disc]).cost,2.5)
  assert.deepEqual(costToday({...dough,recipe:{yield:10,parts:[{id:1,quantity:10},{id:2,quantity:5}]}},[flour,salt]),{cost:0.005,missing:["Sal"]})
  assert.deepEqual(costToday(flour,[]),{cost:0.005,missing:[]})
})
