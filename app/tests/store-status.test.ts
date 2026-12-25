import assert from "node:assert/strict"
import test from "node:test"
import type { Switches } from "../src/store/config.ts"
import { closeAt, nextOpening, openUntil, openWindow, slotsOf, type Hours } from "../src/store/hours.ts"
import { afterThis, dayHours, storeStatus, todayChanges, type StoreNow } from "../src/store/status.ts"

// Friday, 2026-01-02, in São Paulo.
const at = (time: string, day = "2026-01-02") => Date.parse(`${day}T${time}:00-03:00`)
const week = [1, 2, 3, 4, 5, 6, 7], split: Hours = { periods: [{ days: week, from: "11:00", to: "14:00" }, { days: week, from: "18:00", to: "23:00" }], special: [] }, late: Hours = { periods: [{ days: week, from: "18:00", to: "02:00" }], special: [] }, always: Hours = { periods: [{ days: week, from: "00:00", to: "00:00" }], special: [] }
const on: Switches = { accepting: true, pause: null, pausedUntil: null, extraPrep: 0, extraTravel: 0, manualUntil: null, today: null }
const store = (hours: Hours, more: Partial<StoreNow> = {}): StoreNow => ({ hours: { delivery: hours, pickup: hours }, cutoffMinutes: 15, scheduled: false, busy: {}, ...more })
const told = (s: StoreNow | null, switches: Switches, now: number) => { const { title, detail, kinds, today } = storeStatus(s, switches, now); return [title, detail, ...kinds.map(k => k.kind + ": " + k.text), ...today] }

test("tells each status with its hours", () => {
  const today = "Hoje: 11h às 14h e 18h às 23h"
  assert.deepEqual(told(store(split), on, at("20:00")), ["Aberta agora", "Até 23h · último pedido às 22h45", today])
  assert.deepEqual(told(store(split), on, at("22:50")), ["Encerrando", "Sem novos pedidos · fecha às 23h", today])
  assert.deepEqual(told(store(split), on, at("15:00")), ["Fechada agora", "Abre às 18h", today])
  assert.deepEqual(told(store(split, { scheduled: true }), on, at("23:30")), ["Fechada agora", "Abre amanhã às 11h · aceita agendamentos", today])
  assert.deepEqual(told(store(split), { ...on, accepting: false }, at("20:00")), ["Loja desligada", "Não abre sozinha no horário", today])
  assert.deepEqual(told(null, on, at("20:00")), ["Loja não publicada", ""])
  assert.deepEqual(told(store(split, { busy: { delivery: true, pickup: true } }), on, at("20:00"))[0], "Cozinha no limite")
  assert.deepEqual(told(store(always), on, at("20:00")), ["Aberta agora", "", "Hoje: o dia todo"])
  assert.deepEqual(told(store({ ...split, special: [{ day: "2026-01-02", spans: [], note: "Feriado" }] }), on, at("20:00")), ["Fechada agora", "Abre amanhã às 11h", "Hoje: fechada · Feriado"])
})
test("a pause says when orders really come back, and ends by itself", () => {
  const paused = (until: number | null, pause: Switches["pause"] = "all") => ({ ...on, pause, pausedUntil: until && new Date(until).toISOString() }) as Switches
  assert.equal(told(store(split), paused(at("20:30")), at("20:00"))[1], "Volta às 20h30")
  assert.equal(told(store(split), paused(at("23:20")), at("22:30"))[1], "Volta amanhã às 11h")
  assert.equal(told(store(split), paused(null), at("20:00"))[1], "Até alguém retomar")
  assert.equal(told(store(split), paused(at("20:30")), at("20:31"))[0], "Aberta agora")
  assert.deepEqual(told(store(split), paused(at("20:30"), "delivery"), at("20:00")).slice(0, 4), ["Aberta agora", "", "delivery: Pausada · volta às 20h30", "pickup: Aberta agora · até 23h · último pedido às 22h45"])
})
test("an opening that passes midnight belongs to the day it began", () => {
  const now = at("01:00", "2026-01-03"); assert.equal(told(store(late), on, now)[1], "Até 2h · último pedido às 1h45"); assert.equal(dayHours(late, now), "18h às 2h")
  const today = closeAt(late, at("01:30", "2026-01-03"), now)!; assert.deepEqual(openWindow({ ...late, today }, now), [at("18:00"), at("01:30", "2026-01-03")]); assert.equal(nextOpening({ ...late, today }, now), at("18:00", "2026-01-03"))
})
test("closing earlier ends only this opening", () => {
  const lunch = { ...split, today: closeAt(split, at("13:00"), at("12:00"))! }
  assert.equal(openWindow(lunch, at("13:00")), null); assert.equal(nextOpening(lunch, at("13:00")), at("18:00")); assert.equal(dayHours(lunch, at("13:10")), "11h às 13h e 18h às 23h")
  const now = { ...split, today: closeAt(split, at("20:00"), at("20:00"))! }; assert.equal(nextOpening(now, at("20:00")), at("11:00", "2026-01-03"))
  assert.equal(closeAt(split, at("23:00"), at("20:00")), null); assert.equal(closeAt(now, at("20:01"), at("20:01")), null)
  // A store that never closes comes back at midnight.
  const day = { ...always, today: closeAt(always, at("21:00"), at("20:00"))! }; assert.equal(nextOpening(day, at("21:00")), at("00:00", "2026-01-03")); assert.equal(openWindow(day, at("23:00")), null)
  // No booking is offered after it.
  assert.ok(slotsOf(now, { leadMinutes: 0, days: 0, slotMinutes: 30 }, at("20:00")).length === 0)
})
test("staying open or opening now lasts until that time, or joins the next opening", () => {
  const later = { ...split, today: openUntil(split, at("00:30", "2026-01-03"), at("20:00"))! }; assert.deepEqual(openWindow(later, at("23:59")), [at("18:00"), at("00:30", "2026-01-03")])
  // Changed again: earlier than the extension, then back into the published hours.
  const again = { ...split, today: closeAt(later, at("22:00"), at("21:00"))! }; assert.equal(openWindow(again, at("22:30")), null)
  const back = { ...split, today: openUntil(again, at("22:45"), at("22:10"))! }; assert.ok(openWindow(back, at("22:30"))); assert.equal(openWindow(back, at("22:50")), null)
  const early = { ...split, today: openUntil(split, at("16:30"), at("15:00"))! }; assert.equal(openWindow(early, at("16:30")), null); assert.equal(nextOpening(early, at("16:30")), at("18:00"))
  const joined = { ...split, today: openUntil(split, at("18:30"), at("17:00"))! }; assert.deepEqual(openWindow(joined, at("17:00")), [at("17:00"), at("23:00")])
  assert.equal(openUntil(split, at("22:00"), at("20:00")), null)
})
test("a change touches only the kinds chosen, and later openings of today", () => {
  const hours = { delivery: { ...split, periods: [split.periods[1]] }, pickup: { ...split, periods: [{ days: week, from: "11:00", to: "23:00" }] } }
  const made = todayChanges(hours, ["delivery", "pickup"], "close", at("21:00"), at("14:00")); assert.deepEqual([made.delivery?.from, made.pickup?.from, made.delivery?.to], [at("18:00"), at("11:00"), at("21:00")])
  assert.deepEqual(Object.keys(todayChanges(hours, ["pickup"], "close", at("21:00"), at("14:00"))), ["pickup"])
  assert.equal(afterThis(store(split), ["delivery", "pickup"], at("12:00")), at("18:00")); assert.equal(afterThis(store(split), ["delivery"], at("15:00")), null); assert.equal(afterThis(store(always), ["delivery"], at("15:00")), null)
})
