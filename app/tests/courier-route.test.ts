import assert from "node:assert/strict"
import test from "node:test"
import { mapLegs, sequence } from "../src/courierRoute.ts"

test("the return leg affects the choice of last stop and late stops take priority", () => {
  const home = { lat: 0, lng: 0 }, start = { lat: 0, lng: 0.01 }
  const points = [{ lat: 0, lng: 0.009 }, { lat: 0, lng: 0.014 }]
  assert.deepEqual(sequence(points, start), [0, 1])
  assert.deepEqual(sequence(points, start, home), [1, 0])
  assert.deepEqual(sequence(points, start, home, 1), [0, 1])
})

test("large runs keep every stop once across mobile links", () => {
  const points = Array.from({ length: 12 }, (_, i) => ({ lat: 0, lng: i / 100 }))
  const order = sequence(points, points[4], points[0], 2)
  assert.deepEqual(new Set(order.slice(0, 2)), new Set([0, 1]))
  assert.deepEqual(new Set(order), new Set(points.keys()))
  const route = [...order.map(i => points[i]), points[0]]
  const links = mapLegs(route)
  assert.equal(links.length, 4)
  assert.deepEqual(links.flatMap(link => {
    const query = new URL(link).searchParams
    const via = query.get("waypoints")?.split("|") ?? []
    assert.ok(via.length <= 3)
    return [...via, query.get("destination")]
  }), route.map(p => p.lat + "," + p.lng))
})
