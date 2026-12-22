import type { CheckoutIntent } from "../../../src/guide.ts"
import { normalize } from "../../../src/search.ts"

// Recognize whole turns only. Never guess a saved address, fee or historical order.
export function checkoutIntent(text: string): CheckoutIntent | undefined {
  const intent: CheckoutIntent = { repeat: false }
  const parts = text.trim().replace(/[.!]$/, "").split(/\s*[,;]\s*/)
  for (const part of parts) {
    const phrase = normalize(part)
    if (!intent.repeat && /^(?:quero )?(?:repete|repetir|repita) (?:o )?(?:meu )?ultimo pedido$/.test(phrase)) {
      intent.repeat = true
    } else if (!intent.type && /^(?:para |pra )?retirada$|^vou retirar$/.test(phrase)) {
      intent.type = "Pickup"
    } else if (!intent.type && /^(?:para |pra )?entrega(?: em casa| no endereco salvo| no mesmo endereco)?$/.test(phrase)) {
      intent.type = "Delivery"
      intent.saved = phrase.includes("endereco") || phrase.endsWith("em casa")
    } else if (!intent.type && /^entrega (?:na|no|em) .{3,220}\s\d+[a-z]?$/.test(phrase)) {
      intent.type = "Delivery"
      intent.address = part.replace(/^entrega (?:na|no|em) /i, "")
    } else if (!intent.method && /^(?:pagamento |pago )?(?:no |em )?(pix|cartao(?: de (?:credito|debito))?|credito|debito|dinheiro)$/.test(phrase)) {
      // The editor offers it only if the restaurant still accepts it. Plain "cartão" never becomes credit or debit.
      intent.method = phrase.endsWith("pix") ? "pix" : phrase.endsWith("credito") ? "credit" : phrase.endsWith("debito") ? "debit" : phrase.endsWith("cartao") ? "card" : "cash"
    } else return
  }
  return intent
}
