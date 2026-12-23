import assert from "node:assert/strict"
import { readdirSync } from "node:fs"
import { join, relative } from "node:path"
import test from "node:test"
import { affected, alone, areaRules, never, packaged, separate, share, subjects, suites } from "../scripts/testPlan.ts"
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

/** The suites a subject names, each of which must exist. */
const inSubject = (subject: keyof typeof subjects) => subjects[subject].split(" ").flatMap(word => {
  const found = names.filter(name => word.endsWith("*") ? name.startsWith(word.slice(0, -1)) : name === word)
  assert.ok(found.length, subject + ": " + word)
  return found
})
const chosen = (file: string) => {
  const list = affected(["docs/payments.md", file], names)
  assert.ok(list !== "all", file + " has no row in scripts/testPlan.ts")
  return list
}
const long = [...alone, ...packaged, "crm-simulation", "financial-simulation", "store-simulation"]

test("subjects name suites that exist", () => {
  for (const subject of Object.keys(subjects) as (keyof typeof subjects)[]) inSubject(subject)
})

test("shared files get the check of orders, payments and login, without the long suites", () => {
  for (const file of ["app/server/orders.ts", "app/server/times.ts", "app/server/printing/tickets.ts", "app/server/http/auth.ts", "app/server/http/app.ts", "app/src/App.tsx", "app/src/api.ts", "app/src/domain.ts", "app/src/ui.tsx", "app/prisma/schema.prisma", "app/tests/operations.ts", "app/tests/live/serve.ts"]) {
    const list = chosen(file)
    for (const name of inSubject("core")) assert.ok(list.includes(name), file + " needs " + name)
    assert.deepEqual(list.filter(name => long.includes(name)), [], file)
  }
})

test("a calculation gets its own simulation", () => {
  assert.ok(chosen("app/server/payments/record.ts").includes("financial-simulation"))
  assert.ok(chosen("app/server/financial/bills.ts").includes("financial-simulation"))
  assert.ok(chosen("app/src/crm/engine.ts").includes("crm-simulation"))
  assert.ok(chosen("app/server/store/orders.ts").includes("store-simulation"))
  assert.ok(chosen("app/package.json").includes("package"))
})

test("every source file has a row, and an unknown one needs everything", () => {
  for (const folder of ["agent", "installer", "prisma", "public", "scripts", "server", "shared", "src", "store", "tests"])
    for (const entry of readdirSync(appDirectory + "/" + folder, { recursive: true, withFileTypes: true }))
      if (entry.isFile()) chosen(("app/" + relative(appDirectory, join(entry.parentPath, entry.name))).replaceAll("\\", "/"))
  assert.equal(affected(["docs/payments.md", "app/novo.ts"], names), "all")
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
