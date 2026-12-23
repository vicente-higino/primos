import { normalize } from "../search.ts"
/** "Cachorros-quentes" → "cachorros-quentes", "Porções" → "porcoes" */
export const slug = (text: string) => normalize(text).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
