export type UpdateResult = { from: string; to: string; at: string; problem: string }
export type UpdateView = {
  version: string
  /** Updates install only through the Windows service, from a browser on the server PC. */
  ready: boolean
  available: { version: string; notes: string; size: number } | null
  /** When the published version was last read, or null if it never was. */
  checkedAt: string | null
  phase: "idle" | "downloading" | "installing"
  /** Downloaded share, 0 to 100. */
  percent: number
  problem: string
  last: UpdateResult | null
}

/** Compares versions like 1.2.10. */
export function newer(offered: string, current: string) {
  const [a, b] = [offered, current].map(text => text.split(".").map(Number))
  const at = a.findIndex((part, index) => part !== b[index])
  return at >= 0 && a[at] > b[at]
}
