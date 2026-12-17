import { db } from "./db.ts"
import { normalize } from "../src/search.ts"
import { phoneKey, profileIssue, type ProfileInput, type Address } from "../src/customers.ts"
import { Prisma } from "../generated/prisma/client.ts"

export class CustomerError extends Error {}

const fields = { id: true, version: true, name: true, phone: true, addresses: true } as const
function present(row: Prisma.CustomerGetPayload<{select: typeof fields}>) {
  return { ...row, addresses: row.addresses as Address[] }
}

export async function findCustomers(query: unknown, offset: unknown) {
  if (typeof query !== "string" || query.length > 120 || typeof offset !== "number" || !Number.isInteger(offset)
    || offset < 0 || offset > 1000000) throw new CustomerError("Busca inválida.")
  const text = normalize(query)
  const phone = phoneKey(text)
  const rows = await db.customer.findMany({
    where: phone && !/[a-z]/.test(text) ? { phone: { contains: phone } }
      : { searchName: { contains: text.replace(/[\\%_]/g, "\\$&") } },
    select: fields, orderBy: [{searchName:"asc"},{id:"asc"}], skip: offset, take: 21,
  })
  return { customers: rows.slice(0,20).map(present), more: rows.length > 20 }
}

export async function saveCustomer(input: ProfileInput, actor: string) {
  const issue = profileIssue(input)
  if (issue) throw new CustomerError(issue)
  const data = { name: input.name.trim(), phone: phoneKey(input.phone), searchName: normalize(input.name), actor,
    addresses: input.addresses.map(a => ({ label:a.label.trim(), address:a.address.trim(), reference:a.reference.trim() })) }
  try {
    if (input.id === undefined) return present(await db.customer.create({ data, select: fields }))
    if (!Number.isSafeInteger(input.id) || !Number.isSafeInteger(input.version)) throw new CustomerError("Cliente inválido.")
    return present(await db.customer.update({ where: { id: input.id, version: input.version },
      data: { ...data, version: { increment: 1 } }, select: fields }))
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") throw new CustomerError("Este telefone já tem cadastro. Busque o cliente pelo número.")
      if (error.code === "P2025") throw new CustomerError("Cadastro alterado em outra tela. Busque o cliente novamente.")
    }
    throw error
  }
}
