import test from "node:test"
import assert from "node:assert/strict"
import { contains, validPolygon, quote, type Area } from "../src/areas.ts"
import { edgeAt } from "../src/mapView.ts"

const points = [{ lat: 0,lng: 0 },{ lat: 0,lng: 2 },{ lat: 2,lng: 2 },{ lat: 2,lng: 0 }]
const area: Area = { id: "a", name: "A", feeCents: 0, minutes: null, active: true, points }
const other = { ...area, id: "b", name: "B", feeCents: null, minutes: 30, points: points.map(p => ({...p,lng:p.lng+2})) }
const plan = { version: 1, feeCents: 500, minutes: 40, areas: [area, other] }

test("boundary taps choose the nearest segment and leave open space for appending", () => {
  const dots = [{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 100 }, { x: 0, y: 100 }]
  assert.equal(edgeAt({ x: 60, y: 12 }, dots), 1)
  assert.equal(edgeAt({ x: 60, y: 13 }, dots), -1)
  assert.equal(edgeAt({ x: 5, y: 60 }, dots), 4)
  assert.equal(edgeAt({ x: 60, y: 0 }, dots.slice(0, 2)), 1)
  assert.equal(edgeAt({ x: 160, y: 0 }, dots), -1)
  assert.equal(edgeAt({ x: 60, y: 9 }, dots.map(p => ({ ...p, y: p.y / 10 }))), 3)
})

test("polygons reject intersections, duplicates and collinear backtracking", () => {
  assert.ok(validPolygon(points))
  assert.ok(!validPolygon([points[0],points[2],points[3],points[1]]))
  assert.ok(!validPolygon([...points,points[0]]))
  assert.ok(!validPolygon([points[0],points[1],{lat:0,lng:1}]))
  assert.ok(contains(points,points[0]))
  assert.ok(contains(points,{lat:1,lng:1}))
  assert.ok(!contains(points,{lat:1,lng:3}))
})
test("shared edges need explicit review, disabled areas do not match and overrides are independent", () => {
  const point = {lat:1,lng:2}
  assert.equal(quote(plan,point).resolved,false)
  assert.equal(quote(plan,point,"a").minutes,40)
  assert.equal(quote(plan,point,"a").feeCents,0)
  assert.equal(quote(plan,point,"b").minutes,30)
  assert.equal(quote(plan,undefined,"b").feeCents,500)
  assert.equal(quote(plan,{lat:5,lng:2}).resolved,false)
  assert.equal(quote({...plan,areas:[{...area,active:false},other]},point).area?.id,"b")
})
