import type { StoreConfig } from "./config.ts"

/*
 * Pix by the restaurant's own key: the "copia e cola" text and what a key can be. It is worked out here, without any
 * provider, so nothing here ever knows whether the money arrived. Layout: Manual de Padrões para Iniciação do Pix (BR Code).
 */

/** Check digits of a CPF or CNPJ. Letters of the newer CNPJ count as their ASCII code minus 48. */
function document(text: string, size: 11 | 14) {
  if (text.length !== size || /^(.)\1+$/.test(text)) return false
  const digit = (length: number) => {
    let sum = 0
    for (let i = 0; i < length; i++) sum += (text.charCodeAt(i) - 48) * (size === 11 ? length + 1 - i : (length - 1 - i) % 8 + 2)
    return sum % 11 < 2 ? 0 : 11 - sum % 11
  }
  return digit(size - 2) === Number(text[size - 2]) && digit(size - 1) === Number(text[size - 1])
}
export type PixKey = { kind: "CPF" | "CNPJ" | "Celular" | "E-mail" | "Chave aleatória"; key: string }
/**
 * A key as the banks expect it, or null. A phone needs "+55" or its DDD in parentheses: a mistyped CPF read as a phone
 * would send the money to a stranger.
 */
export function pixKey(typed: string): PixKey | null {
  const text = typed.trim(), clean = text.replace(/[\s()./-]/g, "").toUpperCase()
  if (/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(text)) return { kind: "Chave aleatória", key: text.toLowerCase() }
  if (text.includes("@")) return text.length <= 77 && /^[\w.!#$%&'*+/=?^`{|}~-]+@[\w-]+(\.[\w-]+)+$/.test(text) ? { kind: "E-mail", key: text.toLowerCase() } : null
  if (/^\+55[1-9]\d9\d{8}$/.test(clean)) return { kind: "Celular", key: clean }
  if (/^\d{11}$/.test(clean) && document(clean, 11)) return { kind: "CPF", key: clean }
  if (/^[\dA-Z]{12}\d\d$/.test(clean) && document(clean, 14)) return { kind: "CNPJ", key: clean }
  return /^\([1-9]\d\)/.test(text) && /^[1-9]\d9\d{8}$/.test(clean) ? { kind: "Celular", key: "+55" + clean } : null
}

const field = (id: string, value: string) => id + String(value.length).padStart(2, "0") + value
const plain = (text: string, size: number) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\w .-]/g, "").replace(/\s+/g, " ").trim().slice(0, size).trim()
/** CRC-16/CCITT-FALSE, as the BR Code asks. */
export function crc16(text: string) {
  let crc = 0xffff
  for (const char of text) { crc ^= char.charCodeAt(0) << 8; for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? crc << 1 ^ 0x1021 : crc << 1) & 0xffff }
  return crc.toString(16).toUpperCase().padStart(4, "0")
}
/** `reference` travels as the txid. Some banks show it to whoever receives, others do not. */
export function pixCode({ key, name, city, cents, reference }: { key: string; name: string; city: string; cents: number; reference: string }) {
  const body = field("00", "01") + field("26", field("00", "br.gov.bcb.pix") + field("01", key)) + field("52", "0000") + field("53", "986") + field("54", (cents / 100).toFixed(2))
    + field("58", "BR") + field("59", plain(name, 25)) + field("60", plain(city, 15)) + field("62", field("05", reference.replace(/[^\dA-Za-z]/g, "").slice(0, 25) || "***")) + "6304"
  return body + crc16(body)
}
/** What is missing before customers can pay this way. */
export function pixProblem(pix: StoreConfig["pix"], methods: { id: string; category?: string }[]) {
  if (!pixKey(pix.key)) return "Informe uma chave Pix válida."
  if (!plain(pix.name, 25) || !plain(pix.city, 15)) return "Informe o nome e a cidade de quem recebe o Pix."
  return methods.some(m => m.id === pix.method && m.category === "pix") ? "" : "Escolha a forma de pagamento do Pix agora."
}
