import assert from "node:assert/strict"
import test from "node:test"
import { costToday, estimateCost, ingredientKey, requirements, withAvailability, type StockItem } from "../src/stock.ts"
import { menuItems, type MenuItem } from "../src/catalog.ts"
import { demand, packagingFor, withoutPackaging } from "../src/recipes.ts"
import { ticketStations } from "../src/kitchen.ts"
import type { RestaurantOrder } from "../src/domain.ts"

const menu:MenuItem[] = menuItems.map((i,n)=>({...i,id:String(n),prices:{},availability:"active",minutes:null}))
const item = menu.find(i=>i.name==="X-tudo")!
const key = ingredientKey("Hambúrguer","un")
test("unit-aware stock keys, exact fractional portions and customization", () => {
  assert.equal(key,ingredientKey(" HAMBURGUER ","un"))
  assert.notEqual(key,ingredientKey("Hambúrguer","g"))
  assert.equal(requirements([{quantity:3,parts:[{name:"Hambúrguer",unit:"un",amount:0.125,station:"Grill"}]}]).get(key),375)
  const stock:StockItem[] = [{key,id:1,version:1,minimum:0,name:"Hambúrguer",unit:"un",unitCost:4,onHand:5,reserved:0}]
  const cost = estimateCost(item,menu,stock,{"#carne-hamburguer":"3","-Ovo":"remove"})
  assert.equal(cost.cost,12)
  assert.ok(cost.missing.length)
  assert.ok(!cost.missing.some(n=>n.startsWith("Ovo")))
})
test("all seeded recipes can be costed and unavailable components affect combos without publishing", () => {
  for (const product of menu) assert.ok(estimateCost(product,menu,[]).price>=0)
  const combo = {...item,id:"combo",parts:[],groups:[],components:[{productId:item.id,quantity:2}]}
  const result = withAvailability([item,combo],new Map([[ingredientKey("Pão de hambúrguer","un"),1]]))
  assert.equal(result[0].stockOut,false)
  assert.equal(result[1].stockOut,true)
  assert.equal(combo.stockOut,undefined)
})
test("a cost of zero, a missing ingredient and a product without a recipe are never a full margin", () => {
  const cheese = {name:"Queijo",unit:"g" as const,amount:50,station:"Grill"}, base:MenuItem = {...item,base:10,parts:[cheese],groups:[],extras:[],removable:[],packaging:[{name:"Caixa",unit:"un",amount:1,station:"Grill"}]}
  const row = (id:number,name:string,unit:"g"|"un",unitCost:number):StockItem => ({id,name,key:ingredientKey(name,unit),unit,version:1,onHand:0,reserved:0,minimum:0,unitCost})
  const box = row(2,"Caixa","un",1.5)
  assert.deepEqual(estimateCost(base,[base],[row(1,"Queijo","g",0),box]).missing,["Queijo (g)"])
  // The same name in another unit is another ingredient.
  assert.deepEqual(estimateCost(base,[base],[row(1,"Queijo","un",2),box]).missing,["Queijo (g)"])
  const full = estimateCost(base,[base],[row(1,"Queijo","g",0.032),box])
  assert.deepEqual([full.missing,Math.round(full.cost*1000)],[[],3100])
  assert.equal(estimateCost(base,[base],[row(1,"Queijo","g",0.032),box],{},false).cost,1.6)
  assert.deepEqual(estimateCost({...base,parts:[]},[base],[box]).missing,["Receita sem ingredientes"])
})
test("the cost of what is made here follows its ingredients through every recipe", () => {
  const row = (id:number,name:string,unitCost:number,recipe:StockItem["recipe"]=null):StockItem => ({id,name,key:name,unit:"g",version:1,onHand:0,reserved:0,minimum:0,unitCost,recipe})
  const flour = row(1,"Farinha",0.005), salt = row(2,"Sal",0)
  const dough = row(3,"Massa",9,{yield:16000,parts:[{id:1,quantity:10000}]}), disc = row(4,"Disco",9,{yield:20,parts:[{id:3,quantity:16000}]})
  assert.equal(costToday(disc,[flour,dough,disc]).cost,2.5)
  assert.deepEqual(costToday({...dough,recipe:{yield:10,parts:[{id:1,quantity:10},{id:2,quantity:5}]}},[flour,salt]),{cost:0.005,missing:["Sal"]})
  assert.deepEqual(costToday(flour,[]),{cost:0.005,missing:[]})
})
test("packaging blocks only what leaves, counts in combos and costs, and is never kitchen work", () => {
  const box = {name:"Caixa",unit:"un" as const,amount:1,station:"Grill"}, boxKey = ingredientKey("Caixa","un")
  const boxed = {...item,packaging:[box]}, combo = {...item,id:"combo",station:"Packing",parts:[],groups:[],extras:[],removable:[],components:[{productId:item.id,quantity:2}],packaging:[{...box,name:"Sacola"}]}
  const all = [boxed,combo]
  assert.deepEqual(packagingFor(combo,all).map(p=>[p.name,p.amount,p.packaging]),[["Sacola",1,true],["Caixa",2,true]])
  assert.deepEqual(packagingFor(item,all),[])
  const flags = (left:number) => withAvailability(all,new Map([[boxKey,left]])).map(i=>[!!i.stockOut,!!i.packagingOut])
  assert.deepEqual([flags(2),flags(1),flags(0)],[[[false,false],[false,false]],[[false,false],[false,true]],[[false,true],[false,true]]])
  assert.deepEqual(withoutPackaging([{productId:item.id},{productId:item.id}],withAvailability(all,new Map([[boxKey,0]]))),[item.name])
  const stock:StockItem[] = [{key:boxKey,id:1,version:1,minimum:0,name:"Caixa",unit:"un",unitCost:2,onHand:5,reserved:0}]
  assert.equal(estimateCost(boxed,all,stock).cost,2)
  const line = {id:"1",name:"X",quantity:1,stations:["Grill","Packing"],parts:[...packagingFor(boxed,all),{...box,station:"Packing",packaging:true}]}
  assert.deepEqual(ticketStations([line]),["Grill"])
  const order = {status:"new",stationTasks:[],lines:[line]} as unknown as RestaurantOrder
  assert.deepEqual(demand([order]),[])
})
