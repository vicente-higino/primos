import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { restaurant } from "./payment-tools.ts"
import { db } from "../server/db.ts"
import { financialDate } from "../src/finance.ts"
import type { AccountsView, BillInput, BillView, InstallmentPage } from "../src/financial/model.ts"
import type { ResultReport } from "../src/financial/reports.ts"

export const today = financialDate(Date.now())
/** The payments harness plus Financeiro commands. */
export async function finance() {
  const base = await restaurant(), { call, boss } = base
  const send = (action: string, body: Record<string, unknown>, headers = boss, requestId: string = randomUUID()) => call<{ ok: boolean; id?: number | string; duplicates?: unknown[] }>("POST", "financial", headers, { action, requestId, ...body })
  /** A command that must work. Returns the new record's ID. */
  const run = async (action: string, body: Record<string, unknown>, headers = boss) => {
    const reply = await send(action, body, headers)
    assert.equal(reply.status, 200, action + ": " + reply.error)
    assert.equal(reply.data.ok, true, action + ": " + JSON.stringify(reply.data))
    return reply.data.id as number
  }
  const refused = async (action: string, body: Record<string, unknown>, message: RegExp, headers = boss, status = 409) => {
    const reply = await send(action, body, headers)
    assert.equal(reply.status, status, action + ": " + JSON.stringify(reply.data))
    assert.match(reply.error!, message)
  }
  const get = async <T>(path: string, headers = boss) => { const reply = await call<T>("GET", "financial/" + path, headers); assert.equal(reply.status, 200, path + ": " + reply.error); return reply.data }
  const account = (name: string, openingCents: number | null, kind = "checking", openingOn: string | null = openingCents === null ? null : today) =>
    run("saveAccount", { fields: { name, kind, institution: "", reference: "", notes: "", inFunds: true, openingCents, openingOn } }) as unknown as Promise<string>
  const balance = async (id: string) => (await get<AccountsView>("accounts")).accounts.find(a => a.id === id)!.balance
  const input = (cents: number, categoryId = "aluguel", part: Partial<BillInput> = {}): BillInput => ({ receivable: false, description: "Conta " + categoryId, supplierId: null, customerId: null, courierId: null, party: "Fulano", issuedOn: today, competenceOn: today, document: "", invoice: "", notes: "", estimated: false,
    splits: [{ categoryId, costCenterId: null, cents }], installments: [{ dueOn: today, cents }], ...part })
  const bill = (cents: number, categoryId?: string, part?: Partial<BillInput>) => run("bill", { bill: input(cents, categoryId, part), sure: true })
  const view = (id: number) => get<BillView>("bills/" + id)
  const pay = async (id: number, accountId: string | null, more: Record<string, unknown> = {}, number = 1) => {
    const row = (await view(id)).installments[number - 1], open = row.amount - row.settled
    return run("pay", { installmentId: row.id, expectedCents: open, settled: open, discount: 0, interest: 0, fine: 0, account: accountId, on: today, method: "", note: "", ...more })
  }
  const list = (query: string) => get<InstallmentPage>("bills?" + query)
  const result = async (from = today, to = today) => (await get<ResultReport>(`result?from=${from}&to=${to}`)).current
  return { ...base, send, run, refused, get, account, balance, input, bill, view, pay, list, result, close: () => db.$disconnect() }
}
/** What each part of the result adds up to, by key. */
export const lineOf = (rows: ResultReport["current"]["rows"], key: string): number => { for (const row of rows) { if (row.key === key) return row.cents; const child = row.children?.find(c => c.key === key); if (child) return child.cents } return 0 }
