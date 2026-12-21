export type NetworkStatus = {
  /** off: no domain saved. working: preparing, usually a minute. ready: other screens can connect. */
  phase: "off" | "working" | "ready" | "failed"
  /** The address other screens open, when it answers. */
  origin: string | null
  /** This computer's address on the restaurant network. */
  lan: string | null
  /** End of the current certificate. */
  expiresAt: string | null
  /** Why the last attempt failed. A working address can still have one, for example while renewing. */
  problem: string
}
