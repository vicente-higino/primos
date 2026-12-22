import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { audit, enroll, manager, sale, setup } from "./operations.ts"
import { drawer } from "../server/cash.ts"
import { createApp } from "../server/http/app.ts"
import { manage, roleByName } from "../server/manager.ts"
import { saveOrder } from "../server/orders.ts"
import type { MethodFields, PaymentSettings } from "../src/payments.ts"
import type { Permission } from "../src/permissions.ts"

type Headers = Record<string, string>
type Reply<T> = { status: number; error?: string; data: T }

export const fields = (part: Partial<MethodFields>): MethodFields => ({ name: "Vale Teste", receiptName: "Vale", icon: "voucher", category: "meal", accountId: null, terminalRequired: false,
  confirm: false, roleIds: [], notes: "", terminalIds: [], counter: true, phone: true, kiosk: true, dineIn: true, pickup: true, delivery: true, ...part })

/** The app in this process with a signed-in manager, on a fresh fictional database. */
export async function restaurant() {
  const secret = await setup()
  const app = createApp({ demo: true, tls: true, checkDatabase: async () => undefined })
  const call = async <T = Record<string, unknown>>(method: string, path: string, headers: Headers, body?: unknown): Promise<Reply<T>> => {
    const response = await app.request("/api/" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    const text = await response.text()
    const data = text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text
    return { status: response.status, error: data?.error, data }
  }
  async function signIn(login: string, password: string, assignment = {}) {
    const device = await enroll(assignment)
    const session = await call<{ token: string }>("POST", "session", device, { login, secret: password })
    assert.equal(session.status, 200, session.error)
    return { ...device, "x-staff-session": session.data.token }
  }
  const boss = await signIn(manager.login, secret)
  async function employee(login: string, permissions: Permission[]) {
    await manage({ action: "createRole", name: "Função " + login, permissions }, "terminal")
    const { secret } = await manage({ action: "add", login, roleId: await roleByName("Função " + login) }, "terminal")
    return signIn(login, secret!)
  }
  const settings = async (command: unknown, headers = boss) => call<{ id?: string; settings: PaymentSettings }>("POST", "payments", headers, command)
  /** A settings change that must work. */
  const set = async (command: unknown) => {
    const reply = await settings(command)
    assert.equal(reply.status, 200, reply.error)
    return reply.data
  }
  const cash = (body: Record<string, unknown>, headers = boss) => call("POST", "cash", headers, { shiftId: 1, requestId: randomUUID(), ...body })
  const place = async (quantity = 1, part = {}) => saveOrder({ ...await sale(quantity), ...part }, audit, false)
  const due = (order: { total: number }) => Math.round(order.total * 100)
  const pay = (order: { id: string; total: number }, method: string, more = {}, headers = boss) => cash({ action: "pay", orderId: order.id, method, expectedDueCents: due(order),
    ...(method === "cash" ? { tendered: "1000" } : {}), ...more }, headers)
  const shift = async () => (await drawer(manager))!
  return { app, call, signIn, boss, employee, settings, set, cash, place, due, pay, shift, secret }
}
