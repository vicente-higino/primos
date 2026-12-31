import assert from "node:assert/strict"
import test from "node:test"
import { backupWarnings, connection, freshFor, healthWarnings, inactiveAfter, type HealthView } from "../src/health.ts"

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
  data: { backups: { latest: null, latestTested: false, attempt: null, seconds: null, daily: true, dailyFailed: false, overdue: false, outside: null }, interruptedAt: null, disk: { free: 1, total: 1, low: false },
    update: { supported: true, available: null, checkedAt: null, phase: "idle", last: null } },
}
test("warnings name the section that fixes them and skip normal absences", () => {
  assert.deepEqual(healthWarnings(calm), [])
  const grouped = healthWarnings({ ...calm, printing: { ...calm.printing!, failed: 1, uncertain: 2, issues: ["Caixa · Sem papel"] } })
  assert.equal(grouped.length, 1)
  assert.equal(grouped[0].page, "Impressoras")
  assert.match(grouped[0].next!, /Confira no papel antes de repetir · 2.*Sem papel.*falha · 1/)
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
  assert.deepEqual(pages({ data: { interruptedAt: null, disk: { free: 1, total: 9, low: true }, update: { ...update, available: "1.1.0" },
    backups: { ...backups, dailyFailed: true, overdue: true, outside: { sentAt: null, failed: false, late: true, failedAt: null, problem: null, testedAt: null } } } }),
  ["Dados: Falha na cópia diária", "Dados: Pouco espaço em disco", "Dados: Cópia externa atrasada", "Dados: Versão 1.1.0 disponível"])
  const last = { from: "1.0.0", to: "1.1.0", at: "", outcome: "returned" as const, cause: "migration" as const, kept: false }
  const told = (change: Partial<typeof update>) => healthWarnings({ ...calm, data: { ...calm.data!, update: { ...update, ...change } } }).map(w => [w.severity, w.text])
  assert.deepEqual(told({ last }), [["error", "Atualização para 1.1.0 desfeita. A versão 1.0.0 voltou."]])
  assert.deepEqual(told({ last: { ...last, outcome: "failed" as "returned", cause: "space" as "migration" } }), [["warning", "Não atualizou para 1.1.0"]])
  assert.deepEqual(told({ last: { ...last, from: "0.9.0" } }), [], "another version was installed since")
  assert.deepEqual(told({ phase: "waiting" }), [["warning", "Atualização pronta para instalar"]])
  assert.deepEqual(pages({ data: { interruptedAt: null, disk: "unavailable", backups: "unavailable", update } }), ["Dados: Não foi possível ler as cópias", "Dados: Não foi possível consultar o espaço em disco"])
})

test("every problem with the copies says what to do, and an unknown one never looks good", () => {
  const now = Date.parse("2026-12-30T15:00:00Z"), ago = (days: number) => new Date(now - days * 86_400_000).toISOString()
  const base = { latest: ago(0), latestTested: true, attempt: { at: ago(0), problem: null }, seconds: 20, daily: true, dailyFailed: false, overdue: false, outside: null, rehearsal: { at: ago(1), lastSuccess: ago(1), result: "passed" as const } }
  const outside = { sentAt: ago(2), failed: true, late: true, failedAt: ago(0), problem: "missing" as const, testedAt: null }
  assert.deepEqual(backupWarnings(base, now), [])
  assert.match(backupWarnings({ ...base, hourlyFailed: true }, now)[0].text, /Falha na cópia por hora/)
  assert.match(backupWarnings({ ...base, hourlyOverdue: true }, now)[0].text, /por hora atrasada/)
  assert.match(backupWarnings({ ...base, scheduleDamaged: true }, now)[0].next!, /Salve o horário/)
  assert.deepEqual(backupWarnings({ ...base, outside }, now).map(w => [w.severity, w.text, w.next]),
    [["error", "Falha na cópia externa · Desatualizada há 2 dias", "Conecte a unidade ou confira a rede. As cópias locais continuam funcionando."]])
  assert.match(backupWarnings({ ...base, attempt: { at: ago(0), problem: "space" } }, now)[0].next!, /Libere espaço/)
  assert.match(backupWarnings({ ...base, rehearsal: { ...base.rehearsal, lastSuccess: ago(12) } }, now)[0].text, /há 12 dias/)
  assert.equal(backupWarnings("unavailable", now)[0].severity, "error")
  for (const problem of ["missing", "denied", "space", "damaged", "failed"] as const) assert.ok(backupWarnings({ ...base, outside: { ...outside, problem } }, now)[0].next)
  assert.match(healthWarnings({ ...calm, now: new Date(now).toISOString(), data: { ...calm.data!, interruptedAt: ago(0) } })[0].text, /voltou a funcionar após uma interrupção/)
})
