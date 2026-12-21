import { ordersChanged } from "../live.ts"
import { processReplies } from "./simulator.ts"

let timer: NodeJS.Timeout | undefined

export function startReplies() {
  if (timer) return
  async function tick() {
    try {
      if (await processReplies()) ordersChanged()
    } catch { console.error("Falha ao processar as respostas simuladas.") }
    if (timer) timer = setTimeout(tick, 1000).unref()
  }
  timer = setTimeout(tick, 1000).unref()
}

export function stopReplies() {
  clearTimeout(timer)
  timer = undefined
}
