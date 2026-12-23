import { Prisma } from "../../generated/prisma/client.ts"
import { parseCsv } from "../../src/csv.ts"
import { fullPhone, nextLabel, phoneKey, profileIssue, sameAddress, type Address } from "../../src/customers.ts"
import type { SheetField, SheetMap, SheetPreview } from "../../src/crm/sheets.ts"
import { guessColumns } from "../../src/crm/sheets.ts"
import { normalize } from "../../src/search.ts"
import { db } from "../db.ts"
import { decode } from "../exports.ts"
import { readXlsx } from "../menuSheet.ts"
import { check, record, type Operator, type Tx } from "./common.ts"
import { validDocument } from "./profiles.ts"

const maxRows = 20_000
/** Cells as text, from a CSV or the first sheet of an XLSX. Formulas are read as their saved values and never run. */
export async function cells(bytes: Buffer): Promise<string[][]> {
  if (bytes.subarray(0, 2).toString("latin1") !== "PK") return parseCsv(decode(bytes)).map(r => r.cells)
  return (await readXlsx(bytes)).map(r => r.cells.map(c => c === null || c === undefined ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : String(c).trim()))
}
type Person = { line: number; name: string; phone: string; email: string | null; birthDay: number | null; birthMonth: number | null; birthYear: number | null; document: string | null; addresses: Address[]; tags: string[] }
function birthday(value: string) {
  const m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}))?$/.exec(value) ?? undefined, iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  const [day, month, year] = iso ? [Number(iso[3]), Number(iso[2]), Number(iso[1])] : m ? [Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : null] : [0, 0, null]
  return month >= 1 && month <= 12 && day >= 1 && new Date(Date.UTC(year ?? 2024, month - 1, day)).getUTCMonth() === month - 1 && (year === null || (year >= 1900 && year <= new Date().getUTCFullYear())) ? { birthDay: day, birthMonth: month, birthYear: year } : null
}
function readPeople(rows: string[][], map: SheetMap) {
  const people = new Map<string, Person>(), problems: SheetPreview["problems"] = []
  rows.forEach((cells, i) => {
    const line = i + 2, at = (f: SheetField) => (map[f] === undefined ? "" : cells[map[f]] ?? "").trim(), refuse = (reason: string) => { problems.push({ line, reason, cells }) }
    if (!cells.some(c => c.trim())) return
    const phone = phoneKey(at("phone")), email = at("email").toLowerCase(), born = at("birthday"), when = born ? birthday(born) : null, document = at("document").replace(/\D/g, "")
    if (!fullPhone(phone)) return refuse("Confira o telefone com DDD.")
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return refuse("Confira o e-mail.")
    if (born && !when) return refuse("Confira o aniversário, como 25/12 ou 25/12/1990.")
    if (document && !validDocument(document)) return refuse("Confira o CPF ou CNPJ.")
    const known = people.get(phone), person: Person = known ?? { line, name: at("name"), phone, email: null, birthDay: null, birthMonth: null, birthYear: null, document: null, addresses: [], tags: [] }
    if (known && at("name") && normalize(known.name) !== normalize(at("name"))) return refuse("Telefone repetido na planilha com outro nome.")
    const address = at("address"), addresses = [...person.addresses]
    if (address && !addresses.some(a => sameAddress(a.address, address))) { const label = at("label"); addresses.push({ label: label && !addresses.some(a => normalize(a.label) === normalize(label)) ? label.slice(0, 40) : nextLabel(addresses), address, reference: at("reference") }) }
    const issue = profileIssue({ name: person.name, phone, addresses })
    if (issue) return refuse(issue)
    people.set(phone, { ...person, addresses, email: person.email ?? (email || null), document: person.document ?? (document || null), ...(when && !person.birthDay ? when : {}), tags: [...new Set([...person.tags, ...at("tags").split(/[,;|]/).map(t => t.trim().replace(/\s+/g, " ").slice(0, 40)).filter(Boolean)])] })
  })
  return { people: [...people.values()], problems }
}

/**
 * Reviews a customer spreadsheet and, with `save`, applies that same review. New numbers become new profiles. For a number
 * already registered, only empty fields are filled, and only when the manager says so. It never touches balances, credit
 * or contact permissions, whatever columns the file has.
 */
export async function customerSheet(bytes: Buffer, map: SheetMap | null, fill: boolean, who: Operator | null): Promise<SheetPreview> {
  const [header, ...rows] = await cells(bytes)
  check(header?.length, "A planilha está vazia.")
  check(rows.length <= maxRows, `Importe até ${maxRows.toLocaleString("pt-BR")} linhas por arquivo.`)
  const columns = map ?? guessColumns(header)
  if (columns.name === undefined || columns.phone === undefined) return { header, map: columns, rows: rows.length, added: 0, filled: 0, unchanged: 0, conflicts: [], problems: [], ready: false, sample: rows.slice(0, 3) }
  const { people, problems } = readPeople(rows, columns)
  const work = async (tx: Tx) => {
    const saved = new Map((await tx.customer.findMany({ where: { phone: { in: people.map(p => p.phone) }, shared: false }, include: { tags: true } })).map(c => [c.phone, c])), conflicts: SheetPreview["conflicts"] = []
    const fresh = people.filter(p => !saved.has(p.phone)), changes: { id: number; version: number; data: Prisma.CustomerUpdateInput; tags: string[] }[] = []
    let unchanged = 0
    for (const p of people) {
      const old = saved.get(p.phone)
      if (!old) continue
      const differs = [normalize(old.name) !== normalize(p.name) && "nome", old.email && p.email && old.email !== p.email && "e-mail", old.birthDay && p.birthDay && (old.birthDay !== p.birthDay || old.birthMonth !== p.birthMonth) && "aniversário", old.document && p.document && old.document !== p.document && "documento"].filter(Boolean) as string[]
      if (differs.length) conflicts.push({ line: p.line, name: old.name, fields: differs })
      const kept = old.addresses as Address[], added = p.addresses.filter(a => !kept.some(k => sameAddress(k.address, a.address))), addresses = [...kept]
      for (const a of added) addresses.push(addresses.some(k => normalize(k.label) === normalize(a.label)) ? { ...a, label: nextLabel(addresses) } : a)
      const data: Prisma.CustomerUpdateInput = { ...(!old.email && p.email ? { email: p.email } : {}), ...(!old.document && p.document ? { document: p.document } : {}), ...(!old.birthDay && p.birthDay ? { birthDay: p.birthDay, birthMonth: p.birthMonth, birthYear: p.birthYear } : {}), ...(added.length ? { addresses: addresses as unknown as Prisma.InputJsonArray } : {}) }
      if (old.anonymizedAt || old.mergedIntoId || (!Object.keys(data).length && !p.tags.length)) unchanged++
      else changes.push({ id: old.id, version: old.version, data, tags: p.tags })
    }
    if (who) {
      const names = [...new Set([...fresh.flatMap(p => p.tags), ...(fill ? changes.flatMap(c => c.tags) : [])])]
      await tx.tag.createMany({ data: [...new Map(names.map(name => [normalize(name), { name, nameKey: normalize(name) }])).values()], skipDuplicates: true })
      const tags = new Map((await tx.tag.findMany({ where: { nameKey: { in: names.map(normalize) } } })).map(t => [t.nameKey, t.id])), link = (customerId: number, list: string[]) => list.map(t => ({ customerId, tagId: tags.get(normalize(t))! }))
      for (let i = 0; i < fresh.length; i += 1_000) {
        const made = await tx.customer.createManyAndReturn({ skipDuplicates: true, select: { id: true, phone: true }, data: fresh.slice(i, i + 1_000).map(({ line: _l, tags: _t, addresses, ...p }) => ({ ...p, addresses: addresses as unknown as Prisma.InputJsonArray, searchName: normalize(p.name), actor: who.actor })) }), byPhone = new Map(made.map(m => [m.phone, m.id]))
        await tx.customerTag.createMany({ skipDuplicates: true, data: fresh.slice(i, i + 1_000).flatMap(p => byPhone.has(p.phone) ? link(byPhone.get(p.phone)!, p.tags) : []) })
      }
      if (fill) for (const c of changes) {
        const { count } = await tx.customer.updateMany({ where: { id: c.id, version: c.version }, data: { ...c.data, version: { increment: 1 } } as Prisma.CustomerUpdateManyMutationInput })
        if (count) await tx.customerTag.createMany({ skipDuplicates: true, data: link(c.id, c.tags) })
      }
      await record(tx, who, "Planilha de clientes importada", `${fresh.length} novos`, `${fill ? changes.length : 0} completados · ${problems.length} recusados`)
    }
    return { header, map: columns, rows: rows.length, added: fresh.length, filled: changes.length, unchanged, conflicts: conflicts.slice(0, 200), problems: problems.slice(0, 2_000), ready: true, sample: rows.slice(0, 3) }
  }
  return db.$transaction(work, { timeout: 120_000, maxWait: 10_000 })
}

/** Customers for a spreadsheet, within what the role may see. Contact data only of who allowed it when asked for offers. */
export async function exportRows(tx: Tx, who: Operator, ids: number[] | null, marketing: string | null) {
  const allowed = marketing ? new Set((await tx.$queryRaw<{ id: number }[]>`SELECT "customerId" AS id FROM (SELECT DISTINCT ON ("customerId") "customerId", granted FROM "Consent" WHERE channel = ${marketing} ORDER BY "customerId", id DESC) c WHERE granted`).map(r => r.id)) : null
  const rows = await tx.customer.findMany({ where: { mergedIntoId: null, anonymizedAt: null, ...(ids ? { id: { in: ids } } : {}) }, orderBy: [{ searchName: "asc" }, { id: "asc" }], include: { tags: { include: { tag: { select: { name: true } } } } } })
  const kept = rows.filter(r => !allowed || allowed.has(r.id))
  await record(tx, who, "Clientes exportados", kept.length + " clientes", marketing ? "Só quem permitiu contato" : ids ? "Segmento" : "Todos")
  return [["Nome", "Telefone", "E-mail", "Aniversário", "Etiquetas", "Nome do endereço", "Endereço", "Referência"], ...kept.flatMap(r => {
    const who = [r.name, r.phone.replace(/^(\d\d)(\d{4,5})(\d{4})$/, "($1) $2-$3"), r.email ?? "", r.birthDay ? `${String(r.birthDay).padStart(2, "0")}/${String(r.birthMonth).padStart(2, "0")}${r.birthYear ? "/" + r.birthYear : ""}` : "", r.tags.map(t => t.tag.name).join(", ")], list = (r.addresses as Address[]).filter(a => !a.archived)
    return list.length ? list.map(a => [...who, a.label, a.address, a.reference]) : [[...who, "", "", ""]]
  })]
}
