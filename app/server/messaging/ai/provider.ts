import { InputError } from "../../http/context.ts"
import type { Tx } from "../../stock.ts"
import type { SettingName } from "../../../src/settings.ts"

export type VoiceFixture = { transcript: string; seconds: number }
export type DecisionInput = { text: string; candidates: string[][]; needsReview: boolean; unsafe: boolean }
export interface SimulatedProvider {
  transcribe(clip: VoiceFixture): unknown
  decide(input: DecisionInput): unknown
}

export function simulationLimit(settings: Partial<Record<SettingName, string>>) {
  const value = (settings.PRIMOS_AI_BUDGET_USD ?? "10").replace(",", ".")
  if ((settings.PRIMOS_AI_MODE ?? "simulated") !== "simulated" ||
      !/^\d{1,3}(\.\d{1,2})?$/.test(value) || Number(value) === 0)
    throw new InputError("Simulação de IA desativada. Use a análise no navegador.", 409)
  return Math.round(Number(value) * 100) * 10000
}

export const localMonth = (date: Date) => new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit",
}).format(date)

// Rough planning units only. Round each analysis up to the next microdollar.
export function estimate(input: unknown, output: unknown, audioSeconds: number) {
  const tokens = (data: unknown) => Math.ceil(Buffer.byteLength(JSON.stringify(data)) / 3)
  const inputTokens = tokens(input), outputTokens = tokens(output)
  const microUsd = Math.ceil(inputTokens / 10 + outputTokens / 2 + audioSeconds * 75)
  return { inputTokens, outputTokens, audioSeconds, microUsd }
}

export class BudgetExceeded extends InputError {}

export async function recordEstimate(tx: Tx, key: string, usage: ReturnType<typeof estimate>, limit: number) {
  // Under READ COMMITTED, serialize checks across all operators and conversations.
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(3301, 1)`
  const month = localMonth(new Date())
  const ledger = tx.simulatedAiUsage
  const previous = await ledger.findUnique({ where: { key } })
  const sum = await ledger.aggregate({ where: { month }, _sum: { microUsd: true } })
  const total = (sum._sum.microUsd ?? 0) + (previous ? 0 : usage.microUsd)
  if (!previous) {
    if (total > limit) throw new BudgetExceeded("Limite mensal da simulação atingido", 409)
    await ledger.create({ data: { key, month, ...usage } })
  }
  return { limit, total, microUsd: previous?.microUsd ?? usage.microUsd, repeated: !!previous }
}
