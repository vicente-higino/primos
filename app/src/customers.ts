export type Address = { label: string; address: string; reference: string }
export type Customer = { id: number; version: number; name: string; phone: string; addresses: Address[] }
export type ProfileInput = Omit<Customer,"id"|"version"> & { id?: number; version?: number }
export type SearchResult = { customers: Customer[]; more: boolean }

export function phoneKey(phone: string) {
  const digits = phone.replace(/\D/g,"")
  return /^55\d{10,11}$/.test(digits) ? digits.slice(2) : digits
}

export function profileIssue(profile: ProfileInput) {
  if (typeof profile.name !== "string" || !profile.name.trim() || profile.name.length > 120) return "Confira o nome do cliente."
  if (typeof profile.phone !== "string" || !/^[+()\d -]{8,24}$/.test(profile.phone) || !/^\d{8,11}$/.test(phoneKey(profile.phone)))
    return "Confira o telefone com DDD."
  if (!Array.isArray(profile.addresses) || profile.addresses.length > 12) return "Cadastre até 12 endereços."
  const labels = new Set<string>()
  for (const a of profile.addresses) {
    if (!a || typeof a.label !== "string" || !a.label.trim() || a.label.length > 40 || labels.has(a.label.trim().toLowerCase()))
      return "Dê um nome diferente a cada endereço."
    labels.add(a.label.trim().toLowerCase())
    if (typeof a.address !== "string" || a.address.trim().length < 4 || a.address.length > 240 ||
        typeof a.reference !== "string" || a.reference.length > 160) return "Confira o endereço e a referência."
  }
  return ""
}
