import { settingValues } from "../settings.ts"

/*
 * Sends the sign-in codes of the online store, the only messages Primos sends to a customer besides the notices of
 * notices.ts. Another provider needs only
 * another Sender. The address and the code are never logged.
 */
export type Mail = { to: string; subject: string; text: string }
export type Setup = { key: string; from: string; limit: number }
/** `id` is the same when the same message is tried again, so it arrives once. */
export type Sender = (mail: Mail, setup: Setup, name: string, id: string) => Promise<void>
/** `sent: false`: certainly not delivered. Otherwise nobody knows. `quota`: the provider's allowance ended. */
export class MailError extends Error {
  sent: boolean; quota: boolean
  constructor(reason: string, { sent = false, quota = false } = {}) { super(reason); this.name = "MailError"; this.sent = sent; this.quota = quota }
}

export async function mailSetup(): Promise<Setup | null> {
  const { RESEND_API_KEY: key, STORE_EMAIL_FROM: from, STORE_EMAIL_DAILY_LIMIT: limit = "90" } = await settingValues()
  // An unreadable limit comes back empty, which stops the sending instead of lifting the limit.
  return key && from && limit ? { key, from, limit: Number(limit) } : null
}
export const mailReady = async () => !!await mailSetup()

/** Tests talk to a stand-in on this computer, and never to the provider. */
const resendUrl = () => process.env.PRIMOS_TEST === "1" ? process.env.PRIMOS_RESEND_URL ?? "http://127.0.0.1:9/emails" : "https://api.resend.com/emails"
/** The store's name in front of the address, without what has a meaning there. */
const label = (name: string) => name.replace(/[^\p{L}\p{N} .&'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60)

/** https://resend.com/docs/api-reference/emails/send-email, read on 2026-12-23. */
export const resend: Sender = async ({ to, subject, text }, { key, from }, name, id) => {
  const shown = label(name), once = async () => {
    let response
    try {
      response = await fetch(resendUrl(), { method: "POST", redirect: "error", signal: AbortSignal.timeout(8_000),
        headers: { authorization: "Bearer " + key, "content-type": "application/json", "user-agent": "primos-store/1.0", "idempotency-key": id },
        body: JSON.stringify({ from: shown ? `"${shown}" <${from}>` : from, to: [to], subject, text }) })
    } catch { throw new MailError("no answer", { sent: true }) }
    if (response.ok) return void response.body?.cancel()
    const body = await response.json().catch(() => null) as { name?: unknown } | null
    // Only the kind of error. The provider's message may repeat the address.
    const reason = typeof body?.name === "string" && /^[a-z_]{1,40}$/.test(body.name) ? body.name : "refused"
    throw new MailError(response.status + " " + reason, { sent: response.status >= 500 || response.status === 409, quota: /quota/.test(reason) })
  }
  try { await once() } catch (error) {
    // Unknown, or too many in one second: once more with the same id.
    if (!(error instanceof MailError) || error.quota || !(error.sent || error.message.startsWith("429"))) throw error
    await new Promise(done => setTimeout(done, 1_100))
    try { await once() } catch (again) { throw again instanceof MailError ? new MailError(again.message, { sent: error.sent || again.sent, quota: again.quota }) : again }
  }
}
let sender = resend
export const sendMail: Sender = (...mail) => sender(...mail)
/** For tests. Without an argument, back to the provider. */
export const setSender = (next: Sender = resend) => { sender = next }
