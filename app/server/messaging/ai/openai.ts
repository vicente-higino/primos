import { z } from "zod"
import type { MenuItem } from "../../../src/catalog.ts"
import { suggestItems } from "../../../src/messageSuggestions.ts"
import { normalize } from "../../../src/search.ts"
import { InputError } from "../../http/context.ts"
import { estimate, type SimulatedProvider } from "./provider.ts"
import { simulateTranscription, transcribeFixture } from "./voice.ts"

const decision = z.strictObject({
  action: z.enum(["suggest", "clarify", "handoff"]),
  productIds: z.array(z.string().min(1).max(100)).max(12),
})

const simulatedOpenAI: SimulatedProvider = {
  transcribe: simulateTranscription,
  decide({ unsafe, candidates, needsReview }) {
    if (unsafe) return { action: "handoff", productIds: [] }
    if (needsReview) return { action: "clarify", productIds: [] }
    return { action: "suggest", productIds: candidates.map(([id]) => id) }
  },
}

export function analyze(body: string, voice: boolean, previous: string | undefined,
  items: MenuItem[], provider = simulatedOpenAI) {
  const clip = voice ? transcribeFixture(body, provider) : undefined
  const text = clip?.text ?? body
  const follow = /^mais (um|uma|dois|duas|tres|[1-9]\d?)[.!]?$/.exec(normalize(text))
  let context: string | undefined
  if (follow && previous) {
    const prior = suggestItems(previous, items)
    const row = prior.rows[0]
    if (!prior.warnings.length && prior.rows.length === 1 && row.selected && !row.options[0].removal)
      context = row.options[0].name
  }
  const proposal = suggestItems(context && follow ? follow[1] + " " + context : text, items)
  const unsafe = !!clip?.unclear || /\b(alerg\w*|atendente|humano|cancel\w*|estorno|pessoa)\b/.test(normalize(text))
  const candidates = proposal.rows.map(row => row.options.map(o => o.id))
  const needsReview = !candidates.length || !!proposal.warnings.length || proposal.rows.some(row => !row.selected)
  const input = { text, context, candidates, needsReview, unsafe }
  const parsed = decision.safeParse(provider.decide(input))
  if (!parsed.success || (unsafe && parsed.data.action !== "handoff"))
    throw new InputError("Resposta inválida. Confira com a equipe.", 409)
  const { action, productIds } = parsed.data
  // Reuse only trusted local rows. The model cannot supply quantities, prices or options.
  if (action === "suggest" ? needsReview || productIds.length !== candidates.length ||
    productIds.some((id, i) => id !== proposal.rows[i].selected) : productIds.length !== 0)
    throw new InputError("Sugestão inválida. Confira com a equipe.", 409)
  if (action === "handoff") {
    proposal.rows = []
    proposal.warnings = [clip?.unclear ? "Áudio pouco claro. Peça o pedido por escrito." : "Encaminhe à equipe."]
    proposal.question = "Pode enviar os detalhes por escrito para a equipe?"
  }
  const usage = estimate({ model: "gpt-6-luna", store: false, input }, parsed.data, clip?.seconds ?? 0)
  return { action, proposal, context, usage }
}
