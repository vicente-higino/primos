import { useSyncExternalStore } from "react"
import { ApiError, requestId, requestRecorded, sendOnce, Unconfirmed } from "./api"
import type { CashCommand } from "./cash"

/*
 * The last drawer operation this tab sent, kept until its result is known. It is saved before sending, so a refresh
 * in the middle of a payment still finds out whether it was recorded. It holds amounts and order numbers, never customers.
 */
type Saved = { id: string; command: CashCommand; summary: string }
export type PendingCash = Saved & { state: "sending" | "unknown" | "unrecorded" | "recorded" | "refused"; message?: string }

const names: Record<CashCommand["action"], string> = { pay: "Pagamento", settle: "Acerto", open: "Abertura do caixa", close: "Fechamento do caixa", follow: "Registro do fechamento",
  move: "Movimentação", reverse: "Estorno", replace: "Correção do pagamento", repay: "Pagamento de fiado" }
export const operationName = ({ command }: Saved) => names[command.action]
/** Money may already have changed hands: nothing else goes to the drawer until this is settled. */
export const unresolved = (pending?: PendingCash) => pending?.state === "unknown" || pending?.state === "unrecorded"

const storageKey = (login: string) => "primos-pending-cash:" + login
const entries = new Map<string, PendingCash | undefined>()
const listeners = new Set<() => void>()
const checking = new Set<string>()

function read(login: string) {
  if (!entries.has(login)) {
    let saved: Saved | undefined
    try {
      const value = JSON.parse(sessionStorage.getItem(storageKey(login)) ?? "null") as Saved | null
      if (value && typeof value.id === "string" && value.command?.action in names) saved = value
    } catch { /* Storage blocked or damaged. */ }
    entries.set(login, saved && { ...saved, state: "unknown" })
  }
  return entries.get(login)
}

function write(login: string, pending?: PendingCash) {
  entries.set(login, pending)
  try {
    if (pending && (pending.state === "sending" || unresolved(pending)))
      sessionStorage.setItem(storageKey(login), JSON.stringify({ id: pending.id, command: pending.command, summary: pending.summary } satisfies Saved))
    else sessionStorage.removeItem(storageKey(login))
  } catch { /* Without storage only a refresh loses the record; the server still refuses a second charge. */ }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function usePendingCash(login: string) {
  return useSyncExternalStore(subscribe, () => read(login))
}

/** False when another operation is still being sent or confirmed. Throws when refused (ApiError) or unconfirmed. */
export async function sendCash(login: string, command: CashCommand, summary: string) {
  const current = read(login)
  // Read and written without a pause, so a second tap can never send a second request.
  if (current?.state === "sending" || unresolved(current)) return false
  await deliver(login, { id: requestId(), command, summary })
  write(login)
  return true
}

async function deliver(login: string, saved: Saved) {
  write(login, { ...saved, state: "sending" })
  try {
    await sendOnce("/api/cash", saved.id, saved.command)
  } catch (error) {
    if (error instanceof ApiError) write(login)
    else write(login, { ...saved, state: error instanceof Unconfirmed && error.recorded === false ? "unrecorded" : "unknown" })
    throw error
  }
}

/** Asks the server what happened to an operation whose answer was lost. */
export async function checkPending(login: string) {
  const pending = read(login)
  if (pending?.state !== "unknown" || checking.has(pending.id)) return
  checking.add(pending.id)
  try {
    const recorded = await requestRecorded(pending.id)
    if (read(login) === pending) write(login, { ...pending, state: recorded ? "recorded" : "unrecorded" })
  } catch { /* Still unknown. */ } finally { checking.delete(pending.id) }
}

/** Sends the same operation again, under the same id. */
export async function resendPending(login: string) {
  const pending = read(login)
  if (pending?.state !== "unrecorded") return
  try {
    await deliver(login, { id: pending.id, command: pending.command, summary: pending.summary })
    write(login, { ...pending, state: "recorded" })
  } catch (error) {
    if (error instanceof ApiError) write(login, { ...pending, state: "refused", message: error.message })
  }
}

export function dismissPending(login: string) {
  const pending = read(login)
  if (pending && pending.state !== "sending" && pending.state !== "unknown") write(login)
}
