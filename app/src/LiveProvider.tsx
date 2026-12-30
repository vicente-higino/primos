import { useCallback, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import { ApiError, request, clearDeviceToken, currentSession, getServerHealth, visitOver, watchOrders, type QueueSnapshot } from "./api"
import { initialPlan } from "./areas"
import { LiveContext } from "./live"
import { keepShell, savedView, saveView } from "./savedView"
import { Notice, type ConnectionState } from "./Shell"
import StaffLogin from "./StaffLogin"
import { ScreenCard, Loading } from "./ui"

/**
 * Keeps one live connection to the local server for a registered screen and shares its snapshot through useLive().
 * Shows the staff login while the server asks for it, and a loading card until the first snapshot arrives.
 */
export default function LiveProvider({ revoked, children }: { revoked: () => void; children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<QueueSnapshot | null>(null)
  const [connection, setConnection] = useState<ConnectionState>("connecting")
  const [lost, setLost] = useState("")
  // Why something was refused. Every change on another screen brings a snapshot, so this stays long enough to be read.
  const [refused, setRefused] = useState({ text: "", at: 0 })
  const setError = useCallback((text: string) => setRefused({ text, at: Date.now() }), [])
  const [locked, setLocked] = useState(false)
  const [demo, setDemo] = useState(false)
  const [version, setVersion] = useState("")
  const [loaded, setLoaded] = useState("")
  const [attempt, setAttempt] = useState(0)
  const [clock, setClock] = useState(Date.now)
  const unauthorized = useEffectEvent(() => {
    clearDeviceToken()
    revoked()
  })
  const [visitEnded, setVisitEnded] = useState(false)
  // Only opening the page again leads to Cloudflare's sign-in.
  const retry = useCallback(() => visitEnded ? location.reload() : setAttempt(current => current + 1), [visitEnded])

  // Read again after every reconnect: the server may have come back updated.
  const online = connection === "online"
  useEffect(() => {
    let stopped = false
    void getServerHealth().then(health => {
      if (stopped) return
      setDemo(health.demo)
      setVersion(health.version ?? "")
      setLoaded(current => current || (health.version ?? ""))
    }).catch(() => {
      if (!stopped) setDemo(false)
    })
    return () => { stopped = true }
  }, [attempt, online])

  useEffect(() => {
    // Couriers only: open from what the phone keeps when the server does not answer. A real snapshot always replaces it.
    const openSaved = () => setSnapshot(current => current ?? savedView(currentSession()))
    const patience = window.setTimeout(openSaved, 4000)
    let closed = false
    const unsubscribe = watchOrders(
      received => {
        const latest = { ...received, seenAt: Date.now() }
        window.clearTimeout(patience)
        setSnapshot(latest)
        if (latest.device) { saveView(latest, currentSession()); keepShell() }
        setConnection("online")
        setVisitEnded(false)
        setLost("")
        setRefused(old => old.text && Date.now() - old.at > 12_000 ? { text: "", at: 0 } : old)
      },
      () => {
        setConnection("offline")
        setLost("Conexão interrompida. Tentando reconectar ao servidor local…")
        // Never reloads by itself: something typed could be lost.
        void visitOver().then(over => { if (over && !closed) { setVisitEnded(true); setLost("Confirme seu e-mail de novo para continuar fora do restaurante.") } })
        openSaved()
      },
      () => setLocked(true),
      unauthorized,
    )
    return () => { closed = true; window.clearTimeout(patience); unsubscribe() }
  }, [attempt])

  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 30_000)
    return () => window.clearInterval(interval)
  }, [])

  // Only intentional input extends the session. SSE, polling, reconnects and
  // background tabs must never count as an operator at the screen.
  const signedIn = !!snapshot?.staff && !locked
  useEffect(() => {
    if (!signedIn) return
    let nextAttempt = 0
    const controller = new AbortController()
    const activity = (event: Event) => {
      if (!event.isTrusted || document.hidden || Date.now() < nextAttempt) return
      nextAttempt = Date.now() + 60_000
      void request("/api/session/renew", {
        method: "POST", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
      }).catch(reason => {
        if (controller.signal.aborted) return
        if (reason instanceof ApiError && reason.status === 428) setLocked(true)
        else if (reason instanceof ApiError && reason.status === 401) retry()
        else nextAttempt = Date.now() + 5_000
      })
    }
    for (const type of ["pointerdown", "keydown", "input", "wheel"])
      window.addEventListener(type, activity, { capture: true, passive: true, signal: controller.signal })
    return () => controller.abort()
  }, [signedIn, retry])

  const error = lost || refused.text
  const live = useMemo(() => snapshot && {
    ...snapshot, plan: snapshot.plan ?? initialPlan,
    connection, online, error, setError, clock, demo, version, retry,
  }, [snapshot, connection, online, error, setError, clock, demo, version, retry])

  // This page still runs the version it was loaded from. Kitchen screens hold nothing unsaved and Totem customers cannot be asked.
  const outdated = !!loaded && !!version && loaded !== version
  const unattended = outdated && (!!snapshot?.station || snapshot?.terminal === "Kiosk")
  useEffect(() => { if (unattended) location.reload() }, [unattended])

  if (locked) return <StaffLogin />
  if (!live) return <ScreenCard>
    {connection === "offline" ? <div role="status" className="grid justify-items-center gap-3 text-center">{error}<Button onClick={retry}>Reconectar</Button></div>
      : <Loading>Carregando a fila…</Loading>}
  </ScreenCard>
  return <LiveContext value={live}>
    {outdated && <Notice severity="info" action={<Button onClick={() => location.reload()}>Atualizar tela</Button>}>Primos atualizado para {version}. Salve o que estiver aberto.</Notice>}
    {children}
  </LiveContext>
}
