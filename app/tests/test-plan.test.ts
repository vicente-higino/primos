import assert from "node:assert/strict"
import { readdirSync } from "node:fs"
import test from "node:test"
import { affected, alone, areaRules, never, packaged, separate, share, suites } from "../scripts/testPlan.ts"
import { appDirectory } from "../server/paths.ts"

const all = suites(appDirectory), names = all.map(suite => suite.name)

test("every test file is in the plan", () => {
  const count = (folder: string, end: string) => readdirSync(appDirectory + "/" + folder).filter(file => file.endsWith(end)).length
  assert.equal(names.length, new Set(names).size)
  // unit and fixtures stand for their folders, and shift.spec.ts is the suite named shift.
  assert.equal(names.length, 2 + count("tests", ".integration.ts") - never.length + count("tests", ".browser.ts") + count("tests/live", ".spec.ts") + count("tests/store", ".spec.ts"))
  for (const name of [...alone, ...packaged, ...separate]) assert.ok(names.includes(name), name)
})

test("each area chooses suites that exist", () => {
  for (const { files, suites } of areaRules.slice(1)) assert.ok(names.some(name => suites.test(name)), String(files))
})

test("the shared core and unknown files need everything", () => {
  for (const file of ["app/server/orders.ts", "app/server/payments/record.ts", "app/server/times.ts", "app/server/printing/tickets.ts", "app/server/http/auth.ts", "app/src/domain.ts", "app/src/ui.tsx", "app/prisma/schema.prisma", "app/package.json", "app/tests/operations.ts", "app/tests/live/serve.ts", "app/tests/couriers.integration.ts", "app/novo.ts"])
    assert.equal(affected(["docs/payments.md", file], names), "all", file)
})

test("a change on its own needs only its area", () => {
  assert.deepEqual(affected([], names), [])
  assert.deepEqual(affected(["PROGRESS.md", "docs/payments.md"], names), ["unit"])
  assert.deepEqual(new Set(affected(["app/tests/live/roles.spec.ts"], names)), new Set(["live:roles", "unit"]))
  const times = affected(["app/src/TimesPanel.tsx"], names)
  assert.ok(times.includes("times") && times.includes("live:times") && !times.includes("payments"))
  assert.ok(affected(["app/server/updates.ts"], names).includes("update-recovery"))
})

test("parts together hold every suite once", () => {
  const live = all.filter(suite => suite.name.startsWith("live:")), parts = share(live, 4)
  assert.deepEqual(parts.flat().map(suite => suite.name).toSorted(), live.map(suite => suite.name).toSorted())
  const seconds = parts.map(part => part.reduce((sum, suite) => sum + suite.seconds, 0))
  assert.ok(Math.max(...seconds) - Math.min(...seconds) < 20, seconds.join())
})
