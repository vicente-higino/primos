import { z } from "zod"
import type { MenuItem } from "../../../src/catalog.ts"
import { suggestItems } from "../../../src/messageSuggestions.ts"
import { normalize } from "../../../src/search.ts"
import { InputError } from "../../http/context.ts"
import { estimate, type SimulatedProvider } from "./provider.ts"
import { checkoutIntent } from "./checkout.ts"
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
  const phrase = normalize(text).replace(/[.!]$/, "")
  const remove = /^(?:tira|tirar|retira|retirar|remove|remover) (?:o |a |os |as )?(.+)$/.exec(phrase)
  const change = /^(?:muda|altera|troca|ajusta|deixa) (?:o |a |os |as )?(.+?) (?:para|pra) ([a-z]+|[1-9]\d?)$/.exec(phrase)
  const edit = remove ? "remove" : change ? "set" : "add"
  const target = remove?.[1] ?? change?.[1]
  const amount = change?.[2]
  const validTarget = target && !/^(?:\d+|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\b/.test(target)
  const validAmount = !amount || /^(?:[1-9]\d?|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)$/.test(amount)
  let request = context && follow ? follow[1] + " " + context :
    phrase.replace(/^(?:adiciona|acrescenta|inclui|coloca|mais) (?:mais )?/, "")
  if (target) request = validTarget && validAmount ? (amount ? amount + " " : "") + target : ""
  const size = /^(?:a |o )?(pequen[ao]|medi[ao]|grande)$/.exec(phrase)
  if (size && previous) {
    const prior = suggestItems(previous, items)
    const row = prior.rows[0]
    if (prior.rows.length === 1 && !prior.warnings.length && !row.selected) {
      const matches = row.options.filter(o => normalize(o.name).split(" ").includes(size[1]))
      if (matches.length === 1 && !matches[0].removal) {
        context = matches[0].name
        request = row.quantity + " " + context
      }
    }
  }
  const proposal = suggestItems(request, items)
  if (edit !== "add" && (proposal.rows.length !== 1 || proposal.warnings.length)) {
    proposal.rows = []
    proposal.warnings = ["Altere um item por vez e informe a quantidade final."]
    proposal.question = "Qual item deseja alterar e quantas unidades devem ficar?"
  }
  const unsafe = !!clip?.unclear || /\b(alerg\w*|atendente|humano|cancel\w*|estorno|pessoa)\b/.test(normalize(text))
  const checkout = !unsafe && checkoutIntent(text)
  if (checkout) {
    const usage = estimate({ model: "gpt-6-luna", store: false, text }, checkout, clip?.seconds ?? 0)
    return { action: "checkout" as const, checkout, edit, usage, proposal: { rows: [], warnings: [],
      question: "Pode confirmar a entrega ou retirada e a forma de pagamento?" } }
  }
  const candidates = proposal.rows.map(row => row.options.map(o => o.id))
  const needsReview = !candidates.length || !!proposal.warnings.length || proposal.rows.some(row => !row.selected)
  const input = { text, edit, context, candidates, needsReview, unsafe }
  const parsed = decision.safeParse(provider.decide(input))
  if (!parsed.success || (unsafe && parsed.data.action !== "handoff"))
    throw new InputError("Resposta inválida. Confira com a equipe.", 409)
  const { action, productIds } = parsed.data
  // Reuse only trusted local rows. The model cannot supply quantities, prices or options.
  if (action === "suggest" ? needsReview || productIds.length !== candidates.length ||
    productIds.some((id, i) => id !== proposal.rows[i].selected) : productIds.length !== 0)
    throw new InputError("Sugestão inválida. Confira com a equipe.", 409)
  if (action === "clarify" && edit !== "add") {
    proposal.question = "Qual item deseja alterar? Informe o nome completo e o tamanho."
  }
  if (action === "handoff") {
    proposal.rows = []
    proposal.warnings = [clip?.unclear ? "Áudio pouco claro. Peça o pedido por escrito." : "Encaminhe à equipe."]
    proposal.question = "Pode enviar os detalhes por escrito para a equipe?"
  }
  const usage = estimate({ model: "gpt-6-luna", store: false, input }, parsed.data, clip?.seconds ?? 0)
  return { action, proposal, context, usage, edit }
}
