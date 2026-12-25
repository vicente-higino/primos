import { useCallback, useEffect, useRef, useState } from "react"
import { api, ApiError, preview } from "./api.ts"
import { installByHand } from "./install.ts"
import { loadNotices, saveNotices } from "./keep.ts"

const supported = () => !preview && isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
const bytes = (text: string) => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0))
const same = (a: ArrayBuffer | null, b: Uint8Array) => { const one = new Uint8Array(a ?? []); return one.length === b.length && one.every((n, i) => n === b[i]) }
/** The worker that shows the notices. It is missing when its file could not be loaded. */
const worker = () => Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, fail) => setTimeout(() => fail(new Error("no worker")), 10_000))])

async function turnOn(token: string, key: string) {
  const { pushManager } = await worker(), own = bytes(key)
  let subscription = await pushManager.getSubscription()
  // The restaurant changed computers, so the old one would be refused.
  if (subscription && !same(subscription.options.applicationServerKey, own)) { await subscription.unsubscribe(); subscription = null }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: own })
  const { endpoint, keys } = subscription.toJSON()
  await api("track/notify", { endpoint, p256dh: keys?.p256dh, auth: keys?.auth }, { "x-order-token": token })
}
async function turnOff(token: string) {
  const subscription = await (await worker()).pushManager.getSubscription()
  if (!subscription) return
  const { endpoint } = subscription
  // Ended here first: from now on nothing arrives, even if the restaurant does not hear about it.
  await subscription.unsubscribe()
  await api("track/quiet", { endpoint }, { "x-order-token": token }).catch(() => {})
}

/** Notices of this order on this device. Turned on once, the next orders have them too. */
export default function Notices({ token }: { token: string }) {
  const [key, setKey] = useState<string | null>(null), [on, setOn] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(""), [blocked, setBlocked] = useState(() => supported() && Notification.permission === "denied"), acting = useRef(false)
  const act = useCallback(async (work: () => Promise<boolean>) => {
    if (acting.current) return
    acting.current = true; setBusy(true); setProblem("")
    try { const next = await work(); setOn(next) } catch (error) { setProblem(error instanceof ApiError ? error.message : "Este navegador não aceitou os avisos.") } finally { acting.current = false; setBusy(false) }
  }, [])
  useEffect(() => {
    if (!supported()) return
    let left = false
    void api<{ key: string | null }>("push").then(({ key: found }) => {
      if (left) return
      setKey(found)
      if (found && loadNotices() && Notification.permission === "granted") void act(async () => { await turnOn(token, found); return true })
    }, () => { /* Without an answer nothing is offered. */ })
    return () => { left = true }
  }, [token, act])
  if (!supported()) return installByHand() ? <p className="hint">Para receber avisos no iPhone ou iPad, instale o app da loja e faça o próximo pedido por ele.</p> : null
  if (!key) return null
  if (blocked) return <p className="hint">Os avisos desta loja estão bloqueados neste navegador.</p>
  // Safari asks only right after the tap, so nothing is awaited before the question.
  const ask = () => void act(async () => {
    const answer = await Notification.requestPermission()
    setBlocked(answer === "denied")
    if (answer !== "granted") return false
    await turnOn(token, key); saveNotices(true)
    return true
  })
  const stop = () => void act(async () => { saveNotices(false); await turnOff(token); return false })
  return <section className="notices" aria-live="polite">{on ? <><span>Avisos ligados neste aparelho</span><button type="button" className="plain" disabled={busy} onClick={stop}>Desligar</button></> : <button type="button" className="button" disabled={busy} onClick={ask}>{busy ? "Ligando os avisos…" : "Receber avisos do pedido"}</button>}{problem && <p role="alert" className="bad">{problem}</p>}</section>
}
