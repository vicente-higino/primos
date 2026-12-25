import { readdirSync, readFileSync } from "node:fs"
import assert from "node:assert/strict"
import test from "node:test"
import { addMonths, adjusted, creditDays, documentIssue, equalParts, installmentState, monthEnd, occurrence, type Rule } from "../src/financial/model.ts"
import { breakEven, groupDays, loanDraft, salesForecast, targetState, type FlowDay } from "../src/financial/reports.ts"
import { amountOf, dateOf, fingerprints, guessColumns, readCsv, readOfx, suggest } from "../src/financial/statements.ts"
import { fileType, safeName } from "../server/financial/fileTypes.ts"
import { addDays } from "../src/payments.ts"

test("month ends, February and leap years keep the chosen day", () => {
  const rule: Rule = { frequency: "month", interval: 1, startsOn: "2027-12-31", endsOn: null, count: null, adjust: "none" }
  assert.deepEqual([1, 2, 3, 4, 5].map(n => occurrence(rule, n)), ["2027-12-31", "2028-01-31", "2028-02-29", "2028-03-31", "2028-04-30"])
  assert.equal(addMonths("2027-01-31", 1), "2027-02-28")
  assert.deepEqual([1, 2, 5].map(n => occurrence({ ...rule, frequency: "year", startsOn: "2028-02-29" }, n)), ["2028-02-29", "2029-02-28", "2032-02-29"])
  assert.equal(occurrence({ ...rule, interval: 3 }, 2), "2028-03-31")
  assert.equal(occurrence({ ...rule, frequency: "week", interval: 2 }, 3), "2028-01-28")
  assert.equal(occurrence({ ...rule, count: 3 }, 4), null)
  assert.equal(occurrence({ ...rule, endsOn: "2028-02-28" }, 3), null)
  assert.equal(occurrence({ ...rule, firstNumber: 5, startsOn: "2028-05-10" }, 6), "2028-06-10")
  assert.deepEqual(["2026-02-28", "2028-02-29"], [monthEnd("2026-02-10"), monthEnd("2028-02-01")])
  // 1 January 2027 is a Friday holiday, so the next business day is Monday.
  assert.deepEqual([adjusted("2027-01-01", "next"), adjusted("2027-01-02", "previous"), adjusted("2027-01-02", "none")], ["2027-01-04", "2026-12-31", "2027-01-02"])
})

test("parts always add up to the centavo", () => {
  for (const [total, count] of [[100, 3], [1, 1], [99_999_999_999, 7], [1001, 12], [5, 7]]) assert.equal(equalParts(total, count).reduce((a, b) => a + b, 0), total)
  assert.deepEqual(equalParts(1000, 3), [334, 333, 333])
  const draft = loanDraft(1_000_000, 2, 12, "2027-01-31", addMonths)
  assert.equal(draft.reduce((sum, i) => sum + i.principal, 0), 1_000_000)
  assert.ok(draft.every((i, n) => !n || i.interest < draft[n - 1].interest))
  assert.equal(draft[1].dueOn, "2027-02-28")
  assert.deepEqual(loanDraft(100, 0, 3, "2027-01-01", addMonths).map(i => i.principal), [33, 33, 34])
  assert.deepEqual([creditDays("2027-01-01", []), creditDays("2027-01-01", [30, 60])], [["2027-01-01"], ["2027-01-31", "2027-03-02"]])
})

test("installment states", () => {
  const row = { amount: 100, settled: 0, dueOn: "2027-01-10", canceled: false }
  assert.deepEqual([installmentState(row, "2027-01-09"), installmentState(row, "2027-01-10"), installmentState(row, "2027-01-11"), installmentState({ ...row, settled: 50 }, "2027-01-01"), installmentState({ ...row, settled: 100 }, "2027-02-01"), installmentState({ ...row, canceled: true }, "2027-02-01")],
    ["pending", "today", "overdue", "partial", "paid", "canceled"])
})

test("documents need valid check digits, letters included", () => {
  assert.deepEqual(["", "529.982.247-25", "11.222.333/0001-81", "12.ABC.345/01DE-35"].map(documentIssue), ["", "", "", ""])
  assert.deepEqual(["111.111.111-11", "529.982.247-26", "11.222.333/0001-80", "123"].map(d => !!documentIssue(d)), [true, true, true, true])
})

test("Brazilian amounts and dates", () => {
  assert.deepEqual(["1.234,56", "-1234.56", "R$ 5", "(12,00)", "12,00-", "12,00 D", "3,5 C", "1.234", "1,234.56", "0,01", "-R$ 1.000,00", "10.50"].map(amountOf), [123456, -123456, 500, -1200, -1200, -1200, 350, 123400, 123456, 1, -100000, 1050])
  assert.deepEqual(["", "abc", "1,2345", "12/01"].map(amountOf), [null, null, null, null])
  assert.deepEqual(["05/03/2027", "5/3/27", "2027-03-05", "20270305", "31/02/2027", "03/13/2027"].map(dateOf), ["2027-03-05", "2027-03-05", "2027-03-05", "2027-03-05", null, null])
})

test("statements are read once, whatever the bank's layout", () => {
  const csv = "Data;Histórico;Crédito;Débito\n01/03/2027;SALDO ANTERIOR;100,00;\n01/03/2027;PIX RECEBIDO;50,00;\n01/03/2027;PIX RECEBIDO;50,00;\n02/03/2027;ENERGIA;;1.250,10\nxx;Erro;1,00;\n"
  const map = guessColumns(["Data", "Histórico", "Crédito", "Débito"], [["Data", "Histórico", "Crédito", "Débito"], ["01/03/2027", "PIX RECEBIDO", "50,00", ""]])!
  assert.deepEqual(map, { date: 0, description: 1, amount: null, credit: 2, debit: 3, header: true })
  const { lines, problems } = readCsv(csv, map)
  assert.deepEqual(lines.map(l => l.amount), [5000, 5000, -125010])
  assert.equal(problems.length, 1)
  const marks = fingerprints(lines)
  assert.equal(new Set(marks).size, 3)
  // A longer file that repeats these days keeps the same marks.
  assert.deepEqual(fingerprints([...lines, { ...lines[2], on: "2027-03-03" }]).slice(0, 3), marks)
  const ofx = readOfx("OFXHEADER:100\n<OFX><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20270302120000[-3:BRT]<TRNAMT>-12.5<FITID>A1<MEMO>Tarifa &amp; taxa</STMTTRN><STMTTRN><DTPOSTED>20270303<TRNAMT>100,00<FITID>A2<NAME>PIX</STMTTRN></BANKTRANLIST><LEDGERBAL><BALAMT>1087.50<DTASOF>20270303</LEDGERBAL></OFX>")
  assert.deepEqual(ofx, { problems: [], closing: 108750, lines: [{ on: "2027-03-02", amount: -1250, description: "Tarifa & taxa", id: "A1" }, { on: "2027-03-03", amount: 10000, description: "PIX", id: "A2" }] })
})

test("suggestions are exact, near and never reuse a record", () => {
  const line = (id: number, on: string, amount: number, description = "") => ({ id, on, amount, description }), move = (ref: string, on: string, amount: number, description = "") => ({ ref, on, amount, description })
  assert.deepEqual(suggest([line(1, "2027-03-02", -500)], [move("entry:1", "2027-03-01", -500), move("entry:2", "2027-03-01", 500)]), [{ lineIds: [1], refs: ["entry:1"], sure: true }])
  assert.deepEqual(suggest([line(1, "2027-03-10", -500)], [move("entry:1", "2027-03-01", -500)]), [])
  // Two candidates: the one with the same words, and it is not sure.
  assert.deepEqual(suggest([line(1, "2027-03-02", -500, "PAGTO ENERGIA LIGHT")], [move("entry:1", "2027-03-02", -500, "Aluguel"), move("entry:2", "2027-03-01", -500, "Energia")]), [{ lineIds: [1], refs: ["entry:2"], sure: false }])
  assert.deepEqual(suggest([line(1, "2027-03-02", 900)], [move("payment:1", "2027-03-01", 400), move("payment:2", "2027-03-01", 500)]), [{ lineIds: [1], refs: ["payment:1", "payment:2"], sure: false }])
  assert.deepEqual(suggest([line(1, "2027-03-02", -400), line(2, "2027-03-02", -500)], [move("entry:1", "2027-03-01", -900)]), [{ lineIds: [1, 2], refs: ["entry:1"], sure: false }])
})

test("break-even never answers what it cannot know", () => {
  const input = { revenue: 100_000, orders: 50, ingredients: 30_000, fees: 5_000, delivery: 5_000, otherVariable: 0, fixed: 30_000, goal: 0, days: 25 }
  const result = breakEven(input)
  assert.deepEqual([result.marginRate, result.revenue, result.orders, result.daily, result.result, result.remaining, result.safety, result.issue], [.6, 50_000, 25, 2000, 30_000, 0, .5, ""])
  assert.equal(breakEven({ ...input, goal: 30_000 }).revenue, 100_000)
  assert.deepEqual([breakEven({ ...input, revenue: 0 }).issue, breakEven({ ...input, revenue: 0 }).revenue], ["sales", null])
  assert.deepEqual([breakEven({ ...input, ingredients: 100_000 }).issue, breakEven({ ...input, ingredients: 100_000 }).revenue], ["margin", null])
  assert.equal(breakEven({ ...input, orders: 0 }).orders, null)
})

test("the sales forecast follows weekdays and says when it does not know", () => {
  const settings = { historyWeeks: 8, low: 15, high: 10, closedWeekdays: [], closedDays: [] as string[] }, today = "2027-03-01"
  // Closed on Mondays. Saturdays sell double.
  const history = Array.from({ length: 56 }, (_, i) => addDays(today, i - 56)).filter(d => new Date(d).getUTCDay() !== 1).map(day => ({ day, net: new Date(day).getUTCDay() === 6 ? 20_000 : 10_000, orders: 10 }))
  const { enough, days, trend } = salesForecast(history, today, addDays(today, 6), settings)
  assert.deepEqual([enough, trend, days.map(d => d.expected)], [true, 0, [0, 10_000, 10_000, 10_000, 10_000, 20_000, 10_000]])
  assert.deepEqual([days[5].low, days[5].high, days[0].closed], [17_000, 22_000, true])
  assert.equal(salesForecast(history, today, addDays(today, 6), { ...settings, closedDays: [addDays(today, 5)] }).days[5].expected, 0)
  assert.deepEqual([salesForecast(history.slice(-10), today, today, settings).enough, salesForecast([], today, today, settings).enough], [false, false])
  const growing = salesForecast(history.map(d => d.day >= addDays(today, -28) ? { ...d, net: d.net * 2 } : d), today, today, settings)
  assert.equal(growing.trend, .1)
})

test("goals and limits are judged in opposite directions", () => {
  assert.deepEqual([targetState("revenue", 100, 100, null), targetState("revenue", 100, 50, 120), targetState("revenue", 100, 50, 80), targetState("category", 100, 101, null), targetState("category", 100, 50, 120), targetState("category", 100, 50, 60), targetState("cmvPercent", 3000, null, null)], ["ok", "ok", "warn", "over", "warn", "ok", "unknown"])
})

test("periods group without losing a centavo", () => {
  const days: FlowDay[] = ["2026-12-31", "2027-01-01", "2027-01-04"].map((day, i) => ({ day, in: 10 + i, out: 1, expectedIn: 0, expectedOut: 0, estimatedIn: 0, estimatedOut: 0, balance: 100 + i, estimated: 0 }))
  assert.deepEqual(groupDays(days, "year").map(d => [d.day, d.in, d.balance]), [["2026-01-01", 10, 100], ["2027-01-01", 23, 102]])
  assert.deepEqual(groupDays(days, "week").map(d => [d.day, d.in]), [["2026-12-28", 21], ["2027-01-04", 12]])
})

test("documents are recognized by content", () => {
  assert.equal(fileType("nota.exe", Buffer.from("%PDF-1.7 ...")), "application/pdf")
  for (const [name, data] of [["a.pdf", "MZ\x90"], ["a.csv", "MZ;x"], ["a.txt", "<script>1</script>"], ["a.csv", "a\0b"], ["a.svg", "<svg/>"], ["a.html", "oi"], ["a.txt", "#!/bin/sh"]]) assert.equal(fileType(name, Buffer.from(data)), null, name)
  assert.equal(safeName("..\\..\\etc/nota fiscal\u0000.exe", "application/pdf"), "nota fiscal.pdf")
  assert.equal(safeName("foto.JPEG", "image/jpeg"), "foto.JPEG")
})

test("every category a screen or the server names is one the database starts with", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")
  const seeded = read("../prisma/migrations/202612220050_financial/migration.sql")
  const files = ["../src/", "../server/"].flatMap(folder => readdirSync(new URL(folder, import.meta.url), { recursive: true, encoding: "utf8" })
    .filter(name => /\.tsx?$/.test(name)).map(name => folder + name.replaceAll("\\", "/")))
  const named = files.flatMap(file => [...read(file).matchAll(/categoryId: ?"([^"]+)"/g)].map(([, id]) => id))
  assert.ok(named.includes("motoboys"))
  for (const id of named) assert.ok(seeded.includes(`('${id}', `), id)
})
