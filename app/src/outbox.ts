import { ApiError, sendCourierStep } from "./api.ts"
import type { ConflictCode, CourierStep, Delivery, DispatchState } from "./delivery.ts"

/*
 * Steps a courier confirmed on this phone, kept until the server answers for each one. Every step goes through here,
 * with or without signal, so a lost answer is always sent again with the same id and never as a second step.
 * Only the order number and what the courier entered are stored: no name, phone or address.
 */
export type Owner = CourierStep["owner"]
export type StoredStep = CourierStep & {
  number: string
  /** Phone clock, for display only. */
  createdAt: number
  status: "pending" | "confirmed" | "conflict"
  /** Why it was refused, or why the last attempt did not finish. */
  problem?: string
  code?: ConflictCode
  settledAt?: number
}
export type NewStep = Pick<StoredStep, "action" | "orderId" | "number" | "version" | "reason" | "tendered">

const keepConfirmed = 12 * 3600_000
/** A queue read this soon after a confirmation may still be from before it. A later one always wins. */
const snapshotDelay = 15_000

export const sameOwner = (a: Owner, b: Owner) => a.login === b.login && a.device === b.device
const byOrder = (a: StoredStep, b: StoredStep) => a.orderId === b.orderId ? a.version - b.version : a.createdAt - b.createdAt

/** crypto.randomUUID is missing on the plain HTTP restaurant network. */
export function stepId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = bytes[6] & 0x0f | 0x40
  bytes[8] = bytes[8] & 0x3f | 0x80
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("").replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-")
}

/**
 * What the courier can do next, counting steps the server has not shown yet. A failed attempt opens the return, which
 * will find the version that the failed attempt leaves. Undefined step: the server's view stands.
 * seenAt: when this phone last read the queue. Confirmed steps still count while the signal is gone and it stays old.
 */
export function afterSteps(job: Pick<Delivery, "state" | "version">, steps: StoredStep[], seenAt = 0): { state: DispatchState; version: number; step?: StoredStep } {
  let { state, version } = job
  let step: StoredStep | undefined
  for (const next of steps.filter(s => s.status === "pending" || (s.status === "confirmed" && (s.settledAt ?? 0) + snapshotDelay > seenAt)).sort(byOrder)) {
    if (next.version !== version) continue
    state = next.action === "deliver" ? "delivered" : next.action === "fail" ? "failed" : "returned"
    version++
    step = next
  }
  return { state, version, step }
}

let opened: Promise<IDBDatabase> | undefined
function open() {
  return opened ??= new Promise<IDBDatabase>((done, fail) => {
    const request = indexedDB.open("primos-courier", 1)
    request.onupgradeneeded = () => request.result.createObjectStore("steps", { keyPath: "id" })
    request.onsuccess = () => {
      request.result.onclose = () => { opened = undefined }
      done(request.result)
    }
    request.onerror = () => fail(request.error)
  }).catch(error => { opened = undefined; throw error })
}

/** One read-and-write over all steps. Resolves only once the phone has written it down. */
async function change<T>(work: (rows: StoredStep[], store: IDBObjectStore) => T): Promise<T> {
  const database = await open()
  return new Promise((done, fail) => {
    const transaction = database.transaction("steps", "readwrite", { durability: "strict" })
    const store = transaction.objectStore("steps"), all = store.getAll()
    let result: T
    all.onsuccess = () => {
      try { result = work(all.result as StoredStep[], store) } catch (error) { transaction.abort(); fail(error) }
    }
    transaction.oncomplete = () => done(result)
    transaction.onerror = transaction.onabort = () => fail(transaction.error)
  })
}

// Other tabs of the same browser share the store.
const channel = typeof BroadcastChannel === "function" && typeof window !== "undefined" ? new BroadcastChannel("primos-courier") : undefined
const listeners = new Set<() => void>()
const tell = () => listeners.forEach(listener => listener())
if (channel) channel.onmessage = tell
function changed() { tell(); channel?.postMessage("") }
export function watchSteps(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Steps of this account on this browser, including any left by an earlier registration of the phone. */
export function readSteps(login: string) {
  return change((rows, store) => {
    const old = rows.filter(row => row.status === "confirmed" && Date.now() - (row.settledAt ?? 0) > keepConfirmed)
    old.forEach(row => store.delete(row.id))
    return rows.filter(row => row.owner.login === login && !old.includes(row)).sort(byOrder)
  })
}

/** How many steps wait here, whoever recorded them. For the sign-in screen, which shows nothing else about them. */
export const waitingSteps = () => change(rows => rows.filter(row => row.status === "pending").length)

/** Writes a step down. A second tap, or another tab, finds the one already waiting for the same delivery and version. */
export async function recordStep(owner: Owner, step: NewStep) {
  const row: StoredStep = { ...step, id: stepId(), owner, createdAt: Date.now(), status: "pending" }
  const id = await change((rows, store) => {
    const waiting = rows.find(r => r.status === "pending" && sameOwner(r.owner, owner) && r.orderId === step.orderId && r.version === step.version)
    if (!waiting) store.add(row)
    return waiting?.id ?? row.id
  })
  changed()
  return id
}

export async function dismissStep(id: string) {
  await change((_, store) => store.delete(id))
  changed()
}

/** An answer for a step. A late one from another tab never replaces the first. */
async function settle(id: string, update: Partial<StoredStep>) {
  await change((rows, store) => {
    const row = rows.find(r => r.id === id)
    if (row?.status !== "pending") return
    // Confirmed: the server has the details now.
    store.put({ ...row, ...update, ...update.status === "confirmed" ? { reason: undefined, tendered: undefined, problem: undefined } : {} })
    if (update.status === "conflict") for (const later of rows)
      if (later.status === "pending" && sameOwner(later.owner, row.owner) && later.orderId === row.orderId && later.version > row.version)
        store.put({ ...later, status: "conflict", code: "stale", settledAt: Date.now(), problem: "O registro anterior desta entrega não foi aceito." })
  })
  changed()
}

/** Only a complete answer for this very step counts. Anything else may be a proxy or a sign-in page of some Wi-Fi. */
export async function deliverStep({ id, owner, action, orderId, version, reason, tendered, createdAt = Date.now() }: CourierStep & { createdAt?: number }) {
  const answer = await sendCourierStep({ id, owner, action, orderId, version, reason, tendered, age: Math.max(0, Date.now() - createdAt) }, AbortSignal.timeout(15_000))
  if (answer?.ok !== true || answer.id !== id) throw new Error("Resposta incompleta")
}

const sending = new Set<string>()
export const isSending = (id: string) => sending.has(id)

export type SyncResult = "done" | "waiting" | "signin"
let running: Promise<SyncResult> | undefined
/** Sends what waits, oldest first and in order within each delivery. Tabs may overlap: the server applies each id once. */
export async function syncSteps(owner: Owner, recorded = false) {
  // A step recorded just as a round ends would otherwise wait for the next one.
  if (recorded) await running?.catch(() => {})
  return running ??= sync(owner).finally(() => { running = undefined })
}
async function sync(owner: Owner): Promise<SyncResult> {
  const stuck = new Set<string>()
  const tried = new Set<string>()
  for (;;) {
    // Read again each time: a refusal also settles the steps that depended on it, and new ones may have arrived.
    const step = (await readSteps(owner.login)).find(row => row.status === "pending" && sameOwner(row.owner, owner) && !stuck.has(row.orderId) && !tried.has(row.id))
    if (!step) return stuck.size ? "waiting" : "done"
    tried.add(step.id)
    sending.add(step.id)
    tell()
    try {
      await deliverStep(step)
      await settle(step.id, { status: "confirmed", settledAt: Date.now() })
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0
      if (error instanceof ApiError && error.code) {
        await settle(step.id, { status: "conflict", code: error.code, problem: error.message, settledAt: Date.now() })
        continue
      }
      const signin = status === 401 || status === 428
      await settle(step.id, { problem: signin ? "Entre de novo para enviar." : status === 403 ? "Seu acesso não permite enviar. Fale com o gerente." : status ? "O servidor não concluiu. Tentando de novo." : "Sem resposta do servidor. Tentando de novo." })
      if (signin) return "signin"
      // Without an answer the others would wait for nothing. With one, they may still pass.
      if (!status) return "waiting"
      stuck.add(step.orderId)
    } finally {
      sending.delete(step.id)
      tell()
    }
  }
}
