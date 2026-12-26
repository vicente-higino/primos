import assert from "node:assert/strict"
import test from "node:test"
import { connection, freshFor, healthWarnings, inactiveAfter, type HealthView } from "../src/health.ts"

test("a screen is active only with an open stream and a recent confirmation", () => {
  const now = 1_000_000_000_000
  assert.equal(connection(true, now - freshFor, now), "active")
  assert.equal(connection(true, now - freshFor - 1, now), "disconnected", "stream left open by a sleeping tablet")
  assert.equal(connection(false, now, now), "disconnected")
  assert.equal(connection(false, now - inactiveAfter, now), "disconnected")
  assert.equal(connection(false, now - inactiveAfter - 1, now), "inactive")
  assert.equal(connection(true, null, now), "inactive")
  assert.equal(connection(false, null, now), "inactive", "a registration alone proves nothing")
  assert.equal(connection(true, now - freshFor - 1, now, true), "active", "phones outside have no confirmation route")
})

const calm: HealthView = {
  store: null, mercadoPago: null, now: "", startedAt: "", version: "1.0.0",
  devices: { list: [], revoked: [{ id: "x", name: "Antiga", at: "" }] },
  printing: { printers: [], agents: [], failed: 0, uncertain: 0, retry: 1, pending: 1 },
  data: { backups: { latest: null, daily: true, dailyFailed: false, overdue: false, outside: null }, disk: { free: 1, total: 1, low: false },
    update: { supported: true, available: null, checkedAt: null, phase: "idle", problem: "" } },
}
test("warnings name the section that fixes them and skip normal absences", () => {
  assert.deepEqual(healthWarnings(calm), [])
  assert.deepEqual(healthWarnings({ ...calm, devices: null, printing: null, data: null }), [])
  const screen = { id: "a", name: "Tela", station: null, terminal: null, outsideLogin: null, state: "disconnected" as const, lastSeenAt: null, signedOut: false }
  const pages = (view: Partial<HealthView>) => healthWarnings({ ...calm, ...view }).map(w => w.page + ": " + w.text)
  assert.deepEqual(pages({ devices: { revoked: [], list: [screen, { ...screen, station: "Grill", name: "Chapa" }, { ...screen, station: "Grill", state: "inactive" },
    { ...screen, terminal: "Cashier", signedOut: true }, { ...screen, terminal: "Cashier", name: "Caixa" }] } }),
  ["Dispositivos: Chapa · Sem conexão", "Dispositivos: Caixa · Sem conexão"])
  assert.deepEqual(pages({ store: { local: "off", tunnel: "failed" } }), [])
  assert.deepEqual(pages({ store: { local: "failed", tunnel: "failed" } }), ["Loja online: Loja online indisponível no servidor"])
  const { update, backups } = calm.data!
  assert.ok(backups !== "unavailable")
  assert.deepEqual(pages({ data: { ...calm.data!, backups: { ...backups, rehearsal: { result: "failed", at: null, lastSuccess: null } } } }),
    ["Dados: Ensaio de restauração não concluído"])
  assert.deepEqual(pages({ data: { disk: { free: 1, total: 9, low: true }, update: { ...update, available: "1.1.0" },
    backups: { ...backups, dailyFailed: true, overdue: true, outside: { sentAt: null, failed: false, late: true } } } }),
  ["Dados: Falha na cópia diária", "Dados: Pouco espaço em disco", "Dados: Cópia externa atrasada", "Dados: Versão 1.1.0 disponível"])
  assert.deepEqual(pages({ data: { disk: "unavailable", backups: "unavailable", update } }), ["Dados: Não foi possível ler as cópias", "Dados: Não foi possível consultar o espaço em disco"])
})
