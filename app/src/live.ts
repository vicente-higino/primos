import { createContext, useContext } from "react"
import type { QueueSnapshot } from "./api"
import type { DeliveryPlan } from "./areas"
import type { ConnectionState } from "./Shell"

/** The latest server snapshot plus connection state, shared by every registered screen. */
export type Live = Omit<QueueSnapshot, "plan"> & {
  plan: DeliveryPlan
  connection: ConnectionState
  online: boolean
  /** Connection problem or last failed action. A snapshot clears the first at once and the second after some seconds. */
  error: string
  setError: (message: string) => void
  /** Wall time, refreshed every 30 seconds for deadlines and elapsed minutes. */
  clock: number
  demo: boolean
  /** Installed server version, empty until the server answers. */
  version: string
  /** Reconnects to the server now instead of waiting for the next retry. */
  retry: () => void
}

export const LiveContext = createContext<Live | null>(null)

export function useLive(): Live {
  const live = useContext(LiveContext)
  if (!live) throw new Error("useLive must be used inside LiveProvider")
  return live
}
