import { db } from "./db.ts"
import { normalize, searchTerms } from "../src/search.ts"
import { addressDetails, phoneKey, profileIssue, sameAddress, type ProfileInput, type Address } from "../src/customers.ts"
import type { NewRestaurantOrder } from "../src/domain.ts"
import { Prisma } from "../generated/prisma/client.ts"

export class CustomerError extends Error {}

const fields = { id: true, version: true, name: true, phone: true, addresses: true, status: true } as const
/** Profiles staff can pick. Joined ones are reached through the profile that kept them. */
export const listed = { mergedIntoId: null, anonymizedAt: null } as const
function present(row: Prisma.CustomerGetPayload<{select: typeof fields}>) {
  const { status, ...customer } = row
  // Archived addresses stay in Clientes and out of the order form.
  return { ...customer, ...(status === "restricted" ? { restricted: true } : {}), addresses: (row.addresses as Address[]).filter(a => !a.archived) }
}

export function stored(a: Address): Address {
  const extra = Object.fromEntries(addressDetails.flatMap(key => a[key]?.trim() ? [[key, a[key].trim()]] : []))
  return { label: a.label.trim(), address: a.address.trim(), reference: a.reference.trim(), ...extra,
    ...(a.point ? { point: { lat: a.point.lat, lng: a.point.lng } } : {}), ...(a.archived ? { archived: true } : {}) }
}

export async function findCustomers(query: unknown, offset: unknown) {
  if (typeof query !== "string" || query.length > 120 || typeof offset !== "number" || !Number.isInteger(offset)
    || offset < 0 || offset > 1000000) throw new CustomerError("Busca inválida.")
  const text = normalize(query)
  const phone = phoneKey(text)
  const rows = await db.customer.findMany({
    where: { ...listed, status: { not: "archived" }, ...(phone && !/[a-z]/.test(text) ? { OR: [{ phone: { contains: phone } }, { phones: { some: { phone: { contains: phone } } } }] }
      : { AND: searchTerms(text).map(term => ({ searchName: { contains: term.replace(/[\\%_]/g, "\\$&") } })) }) },
    select: fields, orderBy: [{searchName:"asc"},{id:"asc"}], skip: offset, take: 21,
  })
  return { customers: rows.slice(0,20).map(present), more: rows.length > 20 }
}

export async function findCustomer(tx: Prisma.TransactionClient, id: number) {
  const row = await tx.customer.findUnique({ where: { id }, select: fields })
  return row && present(row)
}

/** Exact match for the phone typed in the order form. `others` share the number: which one is calling is for staff to ask. */
export async function findByPhone(phone: string) {
  const key = phoneKey(phone)
  if (!/^\d{8,11}$/.test(key)) return { customer: null, others: [] }
  const rows = await db.customer.findMany({ where: { ...listed, status: { not: "archived" }, OR: [{ phone: key }, { phones: { some: { phone: key } } }] }, select: { ...fields, shared: true }, orderBy: [{ shared: "asc" }, { id: "asc" }], take: 6 })
  const [first, ...others] = rows.sort((a, b) => Number(b.phone === key) - Number(a.phone === key)).map(({ shared: _s, ...row }) => present(row))
  return { customer: first ?? null, others }
}

export async function saveCustomer(input: ProfileInput, actor: string) {
  const issue = profileIssue(input)
  if (issue) throw new CustomerError(issue)
  const data = { name: input.name.trim(), phone: phoneKey(input.phone), searchName: normalize(input.name), actor }
  // The order form never receives archived addresses, so they are put back when it saves.
  const kept = input.id === undefined ? [] : ((await db.customer.findUnique({ where: { id: input.id }, select: { addresses: true } }))?.addresses as Address[] | undefined)?.filter(a => a.archived) ?? []
  const addresses = [...input.addresses.map(stored), ...kept]
  try {
    if (input.id === undefined) return present(await db.customer.create({ data: { ...data, shared: !!input.shared, addresses }, select: fields }))
    if (!Number.isSafeInteger(input.id) || !Number.isSafeInteger(input.version)) throw new CustomerError("Cliente inválido.")
    return present(await db.customer.update({ where: { id: input.id, version: input.version },
      data: { ...data, addresses, ...(input.shared ? { shared: true } : {}), version: { increment: 1 } }, select: fields }))
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") throw new CustomerError("Este telefone já tem cadastro. Busque o cliente pelo número ou confirme que é outra pessoa.")
      if (error.code === "P2025") throw new CustomerError("Cadastro alterado em outra tela. Busque o cliente novamente.")
    }
    throw error
  }
}

/**
 * Save the delivery customer inside the order transaction, so the profile and the order commit together.
 * A linked profile must already be locked FOR UPDATE and checked against the order's name and version.
 * Returns the profile to link to the order.
 */
export async function rememberCustomer(tx: Prisma.TransactionClient, order: NewRestaurantOrder, actor: string) {
  const delivery = order.delivery
  if (!delivery || !order.remember) throw new CustomerError("Só é possível salvar clientes de entrega.")
  const address = stored({ label: order.remember.label, address: delivery.address, reference: delivery.reference, point: delivery.point })
  if (order.customerId === undefined) {
    const profile = { name: order.customer.trim(), phone: delivery.phone, addresses: [address] }
    const issue = profileIssue(profile)
    if (issue) throw new CustomerError(issue)
    const phone = phoneKey(delivery.phone)
    if (!/^\d{10,11}$/.test(phone)) throw new CustomerError("Confira o telefone com DDD.")
    if (await tx.customer.count({ where: { phone, shared: false } }))
      throw new CustomerError("Este telefone já tem cadastro. Use o cadastro encontrado.")
    try {
      const row = await tx.customer.create({ select: { id: true },
        data: { name: profile.name, phone, searchName: normalize(profile.name), actor, addresses: [address] } })
      return row.id
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
        throw new CustomerError("Este telefone já tem cadastro. Use o cadastro encontrado.")
      throw error
    }
  }
  const row = await tx.customer.findUniqueOrThrow({ where: { id: order.customerId }, select: { name: true, phone: true, addresses: true } })
  const addresses = row.addresses as Address[]
  const index = addresses.findIndex(a => sameAddress(a.address, address.address))
  // A saved address keeps its name and details. Refresh its reference and pin from this order.
  const next = index >= 0
    ? addresses.map((a, i) => i === index ? { ...a, address: address.address, reference: address.reference, point: address.point ?? a.point, archived: undefined } : a)
    : [...addresses, address]
  const issue = profileIssue({ name: row.name, phone: row.phone, addresses: next })
  if (issue) throw new CustomerError(issue === "Dê um nome diferente a cada endereço."
    ? "Já existe um endereço com este nome no cadastro. Escolha outro nome." : issue)
  await tx.customer.update({ where: { id: order.customerId },
    data: { addresses: next.map(stored), actor, version: { increment: 1 } } })
  return order.customerId
}
