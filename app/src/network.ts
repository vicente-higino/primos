export type NetworkStatus = {
  /** off: no domain saved. working: preparing, usually a minute. ready: other screens can connect. */
  phase: "off" | "working" | "ready" | "failed"
  /** The address other screens open, when it answers. */
  origin: string | null
  /** This computer's address on the restaurant network. */
  lan: string | null
  /** Every private address of this computer by adapter, the one used by Automático first. */
  ways: { name: string; address: string }[]
  /** End of the current certificate. */
  expiresAt: string | null
  /** Why the last attempt failed. A working address can still have one, for example while renewing. */
  problem: string
}

export type TunnelStatus = {
  phase: "off" | "working" | "ready" | "failed"
  /** The address couriers, managers or customers open, once Cloudflare reaches this computer. */
  origin: string | null
  problem: string
}
/** The store's public copy in Cloudflare. at: when it was last found up to date. */
export type CopyStatus = { phase: "off" | "working" | "ready" | "failed"; problem: string; at: string | null }
