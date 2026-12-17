export function normalize(text: string) {
  return text.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
}
