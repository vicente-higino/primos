import type { StoreConfig } from "./config.ts"

export const cardCategories = ["credit", "debit", "card"]
/** What is missing before customers can pay by card on the provider's page. */
export function cardProblem(card: StoreConfig["card"], methods: { id: string; category?: string }[]) {
  return methods.some(m => m.id === card.method && cardCategories.includes(m.category ?? "")) ? "" : "Escolha a forma de pagamento do Cartão agora."
}
