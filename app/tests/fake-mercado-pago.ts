// Stands in for Mercado Pago's Orders API, as its documentation describes it. The real one is never contacted by a test.
import { createHmac, randomUUID } from "node:crypto"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

export const fakeSettings = { MERCADO_PAGO_PIX: "on", MERCADO_PAGO_TOKEN: "APP_USR-ficticio-0000000000000000", MERCADO_PAGO_EMAIL: "pix@exemplo.test", MERCADO_PAGO_SECRET: "segredo-ficticio-123456" }
type Row = { id: string; key: string; amount: string; status: string; detail: string; minutes: string; card: boolean; /** The card machine it was sent to. */ machine?: string; seller?: boolean; refunds: { key: string; amount: number }[]; body: Record<string, unknown> }
/** lost: it goes through and the answer never arrives. down: nothing goes through. failed: it is made and fails at once. */
export type Mode = "ok" | "lost" | "down" | "refuse" | "forbidden" | "failed"

/** What the real service answered that it accepts, on 2026-12-24. */
const blockable = ["credit_card", "debit_card", "ticket", "atm", "bank_transfer", "account_money", "digital_currency", "prepaid_card"]

export async function fakeMercadoPago(port = 0) {
  const rows = new Map<string, Row>(), calls: string[] = []
  let mode: Mode = "ok"
  /** Card machines, as in Mercado Pago's guide for Point: only one in the integrated mode takes charges, one at a time. */
  const machines = new Map([["NEWLAND_N950__TESTE0001", "STANDALONE"], ["PAX_Q92__TESTE0002", "STANDALONE"]])
  /** Its guide shows no total_amount for these, only the payment's. */
  const onMachine = (r: Row) => ({ id: r.id, type: "point", external_reference: r.key, status: r.status, status_detail: r.detail, last_updated_date: new Date().toISOString(), config: { point: { terminal_id: r.machine } },
    transactions: { payments: [{ id: "PAY" + r.id.slice(3), amount: r.amount, status: r.status, ...(r.status === "processed" ? { paid_amount: r.amount } : {}) }] } })
  const shown = (r: Row) => r.machine ? onMachine(r) : ({ id: r.id, type: "online", processing_mode: "automatic", external_reference: r.key, total_amount: r.amount, status: r.status, status_detail: r.detail, last_updated_date: new Date().toISOString(), ...(r.card ? { checkout_url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/fake/card/${r.id}` } : {}),
    transactions: r.card && r.status === "created" ? {} : { payments: [{ id: "PAY" + r.id.slice(3), amount: r.amount, ...(r.status === "processed" ? { paid_amount: r.amount } : {}), status: r.status, payment_method: r.card ? { id: "master", type: "credit_card" } : { id: "pix", type: "bank_transfer", qr_code: "00020126FICTICIO" + r.id + "6304ABCD" } }],
      ...(r.refunds.length ? { refunds: r.refunds.map(x => ({ id: "REF" + x.key, amount: x.amount.toFixed(2), status: "processed" })) } : {}) } })
  const server = createServer(async (request, response) => {
    let text = ""; for await (const chunk of request) text += chunk
    const url = new URL(request.url!, "http://x"), path = url.pathname, key = String(request.headers["x-idempotency-key"] ?? "")
    const answer = (code: number, body: unknown) => { if (mode === "lost" && request.method === "POST") return void request.socket.destroy(); response.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(body)) }
    // For the browser tests, which run in another process.
    if (path === "/fake/pay") { const row = [...rows.values()].findLast(r => r.status === "action_required"); if (row) pay(row.key); return void response.end(row?.id ?? "") }
    // The keys of the machine: the last charge on it is approved, refused, let go or left without an answer.
    const [, pressed] = /^\/fake\/machine\/(processed|failed|canceled|action_required)$/.exec(path) ?? []
    if (pressed) { const row = [...rows.values()].findLast(r => r.machine && ["created", "at_terminal"].includes(r.status)); if (row) row.status = row.detail = pressed; return void response.end(row?.key ?? "") }
    // The page where the customer would type the card.
    const [, shownId, decision] = /^\/fake\/card\/(\w+)(?:\/(\w+))?$/.exec(path) ?? []
    if (shownId) {
      const row = rows.get(shownId)!
      if (decision === "approve") pay(row.key); else if (decision === "refuse") refuse(row.key)
      return void response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(decision ? "<h1>Feito</h1>" : `<h1>Página fictícia do cartão</h1><a href="${path}/approve">Aprovar</a> <a href="${path}/refuse">Recusar</a>`)
    }
    calls.push(request.method + " " + path)
    if (mode === "down") return void request.socket.destroy()
    if (mode === "forbidden" || !request.headers.authorization?.startsWith("Bearer APP_USR-")) return answer(401, {})
    if (path === "/users/me") return answer(200, { nickname: "RESTAURANTE FICTÍCIO", site_id: "MLB" })
    if (path === "/terminals/v1/list") return answer(200, { data: { terminals: [...machines].map(([id, operating_mode]) => ({ id, pos_id: 1, store_id: 1, external_pos_id: "CAIXA", operating_mode })) }, paging: { total: machines.size, offset: 0, limit: 50 } })
    if (request.method === "PATCH" && path === "/terminals/v1/setup") {
      const { terminals } = JSON.parse(text) as { terminals: { id: string; operating_mode: string }[] }
      if (terminals.some(m => !machines.has(m.id))) return answer(404, {})
      for (const m of terminals) machines.set(m.id, m.operating_mode)
      return answer(200, { terminals })
    }
    if (request.method === "GET" && path === "/v1/orders") return answer(200, { data: [...rows.values()].filter(r => r.key === url.searchParams.get("external_reference")).map(shown) })
    if (request.method === "POST" && !key) return answer(400, {})
    if (request.method === "POST" && path === "/v1/orders") {
      if (mode === "refuse") return answer(400, {})
      const body = JSON.parse(text), known = [...rows.values()].find(r => r.key === key)
      if (known) return answer(201, shown(known))
      if (body.type === "point") {
        const machine = body.config.point.terminal_id, [{ amount }] = body.transactions.payments
        if (machines.get(machine) !== "PDV" || !/^\d+\.\d{2}$/.test(amount) || !/^[\w-]{1,64}$/.test(body.external_reference)) return answer(400, {})
        if ([...rows.values()].some(r => r.machine === machine && ["created", "at_terminal"].includes(r.status))) return answer(409, { errors: [{ code: "already_queued_order_on_terminal" }] })
        const row: Row = { id: "ORD" + randomUUID().replaceAll("-", "").toUpperCase(), key, card: false, machine, amount, status: "created", detail: "created", minutes: body.expiration_time, refunds: [], body }
        rows.set(row.id, row)
        return answer(201, shown(row))
      }
      const card = body.processing_mode === "manual", wrong = (body.config?.payment_method?.not_allowed_types ?? []).findIndex((type: string) => !blockable.includes(type))
      if (wrong >= 0) return answer(400, { errors: [{ code: "property_value", message: "Invalid value for property", details: [`'$.config.payment_method.not_allowed_types[${wrong}]' - value must be one of ${blockable.map(t => `'${t}'`).join(", ")}`] }] })
      const row: Row = { id: "ORD" + randomUUID().replaceAll("-", "").toUpperCase(), key, card, amount: body.total_amount, ...(card ? { status: "created", detail: "created" } : { status: "action_required", detail: "waiting_transfer" }), minutes: card ? body.expiration_time : body.transactions.payments[0].expiration_time, refunds: [], body }
      rows.set(row.id, row)
      if (mode === "failed") { row.status = row.detail = "failed"; return answer(402, { errors: [{ code: "failed", message: "The following transactions failed", details: [`PAY${row.id.slice(3)}: processing_error`, body.payer.email] }], data: shown(row) }) }
      return answer(201, shown(row))
    }
    const [, id, action] = /^\/v1\/orders\/(\w+)(?:\/(\w+))?$/.exec(path) ?? [], row = rows.get(id ?? "")
    if (!row) return answer(404, {})
    if (request.method === "GET") return answer(200, shown(row))
    if (action === "cancel") {
      // Older machines let go only on their own keys.
      if (row.status === "at_terminal" && (row.machine?.startsWith("PAX") || request.headers["x-allow-cancelable-status"] !== "at_terminal")) return answer(409, { errors: [{ code: "cannot_cancel_order" }] })
      if (row.status === "at_terminal") { row.status = "canceled"; row.detail = "canceled"; return answer(202, { ...onMachine(row), status: "at_terminal" }) }
      if (row.status !== "action_required" && row.status !== "created") return answer(409, {})
      row.status = row.detail = "canceled"
      return answer(200, shown(row))
    }
    if (mode === "refuse") return answer(400, {})
    if (!row.refunds.some(r => r.key === key)) {
      const left = Number(row.amount) - row.refunds.reduce((sum, r) => sum + r.amount, 0), amount = text ? Number(JSON.parse(text).transactions[0].amount) : left
      if (row.status !== "processed" || amount > left + 0.001) return answer(409, {})
      row.refunds.push({ key, amount })
      row.detail = Math.abs(amount - left) < 0.001 ? "refunded" : "partially_refunded"
    }
    return answer(201, shown(row))
  })
  await new Promise<void>(ready => server.listen(port, "127.0.0.1", ready))
  const of = (key: string) => [...rows.values()].find(r => r.key === key)!
  function pay(key: string) { Object.assign(of(key), { status: "processed", detail: "accredited" }) }
  const refuse = (key: string) => { Object.assign(of(key), { status: "failed", detail: "rejected_by_issuer" }) }, review = (key: string) => { Object.assign(of(key), { status: "processing", detail: "in_process" }) }, dispute = (key: string) => { Object.assign(of(key), { status: "charged_back", detail: "in_process" }) }
  return { machines, /** What the machine shows or did. */ machine: (key: string, status: string) => { Object.assign(of(key), { status, detail: status }) }, refuse, review, dispute, url: "http://127.0.0.1:" + (server.address() as AddressInfo).port, rows, calls, of, pay, will: (next: Mode) => { mode = next },
    /** The headers and address of a notice, signed as the provider does. */
    notice(id: string, secret = fakeSettings.MERCADO_PAGO_SECRET) {
      const ts = String(Date.now()), request = randomUUID()
      return { path: `notices/mercado-pago?data.id=${id}&type=order`, headers: { "x-request-id": request, "x-signature": `ts=${ts},v1=${createHmac("sha256", secret).update(`id:${id.toLowerCase()};request-id:${request};ts:${ts};`).digest("hex")}` } }
    },
    close: () => { server.closeAllConnections(); server.close() } }
}
