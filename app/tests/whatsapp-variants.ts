// The models the comparison of the WhatsApp agent may ask. Only for tests: the agent itself always sends what model.ts and second.ts say.
/** Millionths of a dollar per thousand tokens, standard tier, 30-minute cache writes. From OpenAI's price page on 2026-12-30. */
const luna = { input: 100, cached: 10, write: 125, output: 500 }, terra = { input: 1000, cached: 50, write: 1250, output: 5000 }
/** `first` reads each message and `second` reads the whole conversation again before the summary. */
export const variants = {
  luna: { title: "Luna, without thinking", model: "gpt-6-luna", first: "none", second: "low", rates: luna },
  "luna-low": { title: "Luna, as today", model: "gpt-6-luna", first: "low", second: "low", rates: luna },
  "luna-medium": { title: "Luna, second reading thinking more", model: "gpt-6-luna", first: "low", second: "medium", rates: luna },
  terra: { title: "Terra", model: "gpt-6.1-terra", first: "none", second: "low", rates: terra },
} as const
export type Variant = keyof typeof variants
export const isVariant = (name: string): name is Variant => Object.hasOwn(variants, name)

/** The agent's own request with another model. Thinking counts as output, so more thinking gets more room. */
const room = { mensagem: { none: 1500, low: 4000, medium: 8000 }, conferencia: { none: 3000, low: 3000, medium: 8000 } }
export function dress(body: string, variant: Variant) {
  const { model, first, second } = variants[variant], request = JSON.parse(body), form: keyof typeof room = request.text.format.name, effort = form === "conferencia" ? second : first
  return JSON.stringify({ ...request, model, reasoning: { effort }, max_output_tokens: room[form][effort] })
}
type Usage = { input_tokens: number; output_tokens: number; input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } }
/** Millionths of a dollar. */
export function bill(variant: Variant, { input_tokens: input, output_tokens: output, input_tokens_details: { cached_tokens: hit = 0, cache_write_tokens: write = 0 } = {} }: Usage) {
  const { rates } = variants[variant]
  return Math.ceil((Math.max(0, input - hit - write) * rates.input + hit * rates.cached + write * rates.write + output * rates.output) / 1000)
}
/** Never less than the call can cost: a token has at least one byte, and nothing is taken as cached. */
export const most = (variant: Variant, body: string) => bill(variant, { input_tokens: Buffer.byteLength(body) + 1000, output_tokens: JSON.parse(body).max_output_tokens, input_tokens_details: { cache_write_tokens: Buffer.byteLength(body) + 1000 } })

/** How likely a split at least this uneven is when both are equally good. Exact, for the conversations only one got right. */
export function chance(better: number, worse: number) {
  const n = better + worse
  let term = 0.5 ** n, sum = 0
  for (let k = 0; k <= Math.min(better, worse); k++) { sum += term; term *= (n - k) / (k + 1) }
  return Math.min(1, 2 * sum)
}
