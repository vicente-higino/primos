import { z } from "zod"
import { InputError } from "../../http/context.ts"
import type { SimulatedProvider } from "./provider.ts"

const response = z.strictObject({
  text: z.string().trim().min(1).max(1000).refine(value => !value.includes("\0")),
})

// The editable caption stands in for speech. Never read a file, URL or microphone.
export const simulateTranscription: SimulatedProvider["transcribe"] = clip => ({
  text: clip.transcript,
})

export function transcribeFixture(body: string, provider: Pick<SimulatedProvider, "transcribe">) {
  const seconds = Math.ceil(body.trim().split(/\s+/).length / 3)
  if (!body.trim() || body.length > 1000 || seconds > 60)
    throw new InputError("Use uma transcrição curta de até um minuto simulado.")
  try {
    const result = response.safeParse(provider.transcribe({ transcript: body, seconds }))
    if (result.success) {
      const text = result.data.text
      const unclear = /inaud[ií]vel|incompreens[ií]vel|\[(ru[ií]do|sil[eê]ncio)\]/i.test(text)
      return { text, seconds, unclear }
    }
  } catch {
    // Keep provider errors and possible transcript fragments out of HTTP responses.
  }
  throw new InputError("Falha na transcrição simulada. Peça o pedido por escrito.", 409)
}
