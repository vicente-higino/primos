// How often each customer usually buys, and whether they are taking longer than that. Plain statistics over their own purchase days: no
// clock, no database and no guess about who is lost. The server reads the facts, and every screen and segment uses these rules.

export const rhythmRules = {
  /** Days with purchases before a usual interval means anything: three intervals. */
  days: 4,
  /** Only the latest intervals, so an old habit does not hide today's. */
  gaps: 12,
  /** Late: past the usual interval by this factor and by these days, so a daily customer is not late after one weekend. */
  late: 1.5, lateDays: 3,
  far: 3, farDays: 14,
  /** Two stretches of this many days are compared. */
  window: 90,
  /** Purchase days the earlier stretch needs, the share of them that is left, and the least that must be missing. */
  base: 5, drop: .6, fewer: 3,
} as const

export const rhythms = {
  steady: "Dentro da frequência habitual", falling: "Frequência em queda", late: "Demorando para voltar", far: "Muito além da frequência habitual", unknown: "Histórico insuficiente",
} as const
export type Rhythm = keyof typeof rhythms
export const rhythmList = Object.keys(rhythms) as Rhythm[]

/** What the server reads for one customer. Several orders on one day are one purchase day. Amounts in centavos. */
export type RhythmFacts = {
  id: number; days: number; first: string; last: string; since: number
  /** Median of the latest intervals, and the interval that nine in ten do not pass. Null with fewer than two purchase days. */
  usual: number | null; wide: number | null
  recentDays: number; earlierDays: number; recentCents: number; earlierCents: number; recentOrders: number; earlierOrders: number
}

/** Days without buying after which someone is late, or far beyond the usual. Null without enough history. */
export function limitsOf({ days, usual, wide }: Pick<RhythmFacts, "days" | "usual" | "wide">) {
  if (days < rhythmRules.days || usual === null) return null
  const own = wide ?? usual
  // Someone whose intervals vary a lot is only late after what is long for them.
  return { late: Math.max(usual * rhythmRules.late, usual + rhythmRules.lateDays, own), far: Math.max(usual * rhythmRules.far, usual + rhythmRules.farDays, own * rhythmRules.late) }
}
const dropped = (now: number, before: number) => now <= before * rhythmRules.drop
/** Fewer purchase days in the last 90 than in the 90 before. */
export const buysLess = (f: Pick<RhythmFacts, "recentDays" | "earlierDays">) => f.earlierDays >= rhythmRules.base && f.earlierDays - f.recentDays >= rhythmRules.fewer && dropped(f.recentDays, f.earlierDays)
/** Still buying, and leaving much less money than before. */
export const spendsLess = (f: Pick<RhythmFacts, "recentOrders" | "earlierOrders" | "recentCents" | "earlierCents">) => f.recentOrders > 0 && f.earlierOrders >= rhythmRules.base && f.earlierCents > 0 && dropped(f.recentCents, f.earlierCents)

/** The first that fits: far, late, falling, steady. */
export function rhythmOf(f: Omit<RhythmFacts, "id" | "first" | "last">): Rhythm {
  const limits = limitsOf(f)
  if (!limits) return "unknown"
  return f.since > limits.far ? "far" : f.since > limits.late ? "late" : buysLess(f) ? "falling" : "steady"
}
const inDays = (n: number) => { const whole = Math.round(n); return whole <= 1 ? "todo dia" : `a cada ${whole} dias` }
export const usualText = (usual: number | null) => usual === null ? null : inDays(usual)
/** The customer's own numbers behind the status, in words. */
export function rhythmText(f: Omit<RhythmFacts, "id" | "first">): string {
  const last = f.since === 0 ? "Comprou hoje" : `Última compra há ${f.since} ${f.since === 1 ? "dia" : "dias"}`, status = rhythmOf(f)
  if (status === "unknown") return `${last}. Precisa de ${rhythmRules.days} dias com compras para conhecer o ritmo; tem ${f.days}.`
  const usual = `Normalmente compra ${inDays(f.usual!)}. ${last}.`
  return status === "falling" ? `${usual} Comprou em ${f.recentDays} dias nos últimos ${rhythmRules.window}, contra ${f.earlierDays} nos ${rhythmRules.window} anteriores.` : usual
}
