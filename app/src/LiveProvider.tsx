import { useCallback, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from "react"
import Button from "@mui/material/Button"
import { clearDeviceToken, getServerHealth, watchOrders, type QueueSnapshot } from "./api"
import { initialPlan } from "./areas"
import { LiveContext } from "./live"
import type { ConnectionState } from "./Shell"
import StaffLogin from "./StaffLogin"
import { ScreenCard } from "./ui"

/**
 * Keeps one live connection to the local server for a paired screen and shares its snapshot through useLive().
 * Shows the staff login while the server asks for it, and a loading card until the first snapshot arrives.
 */
export default function LiveProvider({ unpaired, children }: { unpaired: () => void; children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<QueueSnapshot | null>(null)
  const [connection, setConnection] = useState<ConnectionState>("connecting")
  const [error, setError] = useState("")
  const [locked, setLocked] = useState(false)
  const [demo, setDemo] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [clock, setClock] = useState(Date.now)
  const revoked = useEffectEvent(() => {
    clearDeviceToken()
    unpaired()
  })
  const retry = useCallback(() => setAttempt(current => current + 1), [])

  useEffect(() => {
    let stopped = false
    void getServerHealth().then(health => { if (!stopped) setDemo(health.demo) }).catch(() => {
      if (!stopped) setDemo(false)
    })
    const unsubscribe = watchOrders(
      latest => {
        setSnapshot(latest)
        setConnection("online")
        setError("")
      },
      () => {
        setConnection("offline")
        setError("Conexão interrompida. Tentando reconectar ao servidor local…")
      },
      () => setLocked(true),
      revoked,
    )
    return () => {
      stopped = true
      unsubscribe()
    }
  }, [attempt])

  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 30_000)
    return () => window.clearInterval(interval)
  }, [])

  const live = useMemo(() => snapshot && {
    ...snapshot, plan: snapshot.plan ?? initialPlan,
    connection, online: connection === "online", error, setError, clock, demo, retry,
  }, [snapshot, connection, error, clock, demo, retry])

  if (locked) return <StaffLogin />
  if (!live) return <ScreenCard>
    <div role="status" className="flex flex-wrap items-center gap-3">{connection === "offline" ? error : "Carregando a fila…"}
      {connection === "offline" && <Button onClick={retry}>Reconectar</Button>}
    </div>
  </ScreenCard>
  return <LiveContext value={live}>{children}</LiveContext>
}
