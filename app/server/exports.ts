import type { CustomerImport, ExportName } from "../src/backups.ts"
import { parseCsv, toCsv } from "../src/csv.ts"
import { fullPhone, nextLabel, phoneKey, profileIssue, sameAddress, type Address } from "../src/customers.ts"
import { customerName } from "../src/orderDetails.ts"
import { normalize } from "../src/search.ts"
import { categories } from "../src/payments.ts"
import { sourceLabels, typeLabels } from "../src/ticketLabels.ts"
import { listed } from "./customers.ts"
import { db } from "./db.ts"
import { currentMenu } from "./menu.ts"
import { stationNames } from "./stations.ts"

const clock = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })
const when = (date: Date | null) => date ? clock.format(date).replace(",", "") : ""
// São Paulo has been UTC-3 all year since 2019, before the earliest accepted period.
const range = (from: string, to: string) => ({ gte: new Date(from + "T00:00:00-03:00"), lt: new Date(Date.parse(to + "T00:00:00-03:00") + 86_400_000) })
const statuses = { new: "Novo", preparing: "Em preparo", ready: "Pronto", completed: "Concluído" }
// Written with punctuation so Excel keeps it as text instead of a rounded number.
const phoneText = (phone: string) => phone.replace(/^(\d\d)(\d{4,5})(\d{4})$/, "($1) $2-$3")

async function orders(from: string, to: string) {
  const rows = await db.order.findMany({ where: { createdAt: range(from, to) }, orderBy: { createdAt: "asc" },
    include: { lines: { orderBy: { position: "asc" }, select: { name: true, quantity: true } }, delivery: { select: { phone: true, address: true, fee: true } } } })
  return [["Pedido", "Data", "Canal", "Tipo", "Situação", "Cliente", "Telefone", "Endereço", "Itens", "Taxa de entrega", "Total", "Descontos", "Cashback usado"],
    ...rows.map(row => [row.number, when(row.createdAt), sourceLabels[row.source], typeLabels[row.orderType as keyof typeof typeLabels] ?? row.orderType,
      row.canceledAt ? "Cancelado" : statuses[row.status], customerName(row.customer), phoneText(row.delivery?.phone ?? row.contactPhone ?? ""), row.delivery?.address,
      row.lines.map(line => line.quantity + "x " + line.name).join(" | "), row.delivery ? Number(row.delivery.fee) : "", Number(row.total), Number(row.discount.plus(row.feeDiscount)), Number(row.cashback)])]
}

async function payments(from: string, to: string, fees: boolean) {
  const rows = await db.payment.findMany({ where: { paidAt: range(from, to) }, orderBy: { id: "asc" },
    include: { order: { select: { number: true, source: true } }, customer: { select: { name: true } }, refunds: { select: { refund: true, feeRefund: true } },
      settlements: { where: { active: true }, select: { settlement: { select: { receivedOn: true } } } } } })
  const day = (date?: Date | null) => date ? date.toISOString().slice(0, 10).split("-").reverse().join("/") : ""
  return [["Data", "Pedido", "Forma", "Valor", "Devolvido", "Estornado em", "Motivo do estorno", "Registrado por", "Turno", "Categoria", "Maquininha", "Conta", "Canal", "Operação",
    ...(fees ? ["Taxa", "Taxa devolvida", "Previsão do repasse", "Repasse conciliado em"] : [])],
    ...rows.map(row => [when(row.paidAt), row.order?.number ?? "", row.methodName, Number(row.amount),
      Math.round(row.refunds.reduce((sum, r) => sum + Number(r.refund), 0) * 100) / 100, when(row.reversedAt), row.reversalReason, row.recordedBy ?? (row.shiftId ? "" : "Mercado Pago"), row.shiftId ?? "",
      categories[row.category], row.terminalName, row.accountName, row.order ? sourceLabels[row.order.source] : "", row.customer ? "Pagamento de fiado · " + row.customer.name : "Venda",
      ...(fees ? [row.fee === null ? "" : Number(row.fee), Number(row.refunds.reduce((sum, r) => sum + Number(r.feeRefund ?? 0), 0).toFixed(2)),
        day(row.settlesOn), day(row.settlements[0]?.settlement.receivedOn)] : [])])]
}

const customerColumns = ["Nome", "Telefone", "Nome do endereço", "Endereço", "Referência", "Latitude", "Longitude"]
async function customers() {
  const rows = await db.customer.findMany({ where: listed, orderBy: [{ searchName: "asc" }, { id: "asc" }] })
  return [customerColumns, ...rows.flatMap(({ name, phone, addresses }) => {
    const list = addresses as Address[]
    const who = [name, phoneText(phone)]
    return list.length ? list.map(a => [...who, a.label, a.address, a.reference, a.point?.lat, a.point?.lng]) : [who]
  })]
}

async function menu() {
  const { items } = await currentMenu()
  const nameOf = await stationNames()
  const channels = Object.keys(sourceLabels) as (keyof typeof sourceLabels)[]
  const states = { active: "Disponível", soldOut: "Esgotado", archived: "Arquivado" }
  return [["Categoria", "Produto", "Estação", "Situação", "Preço base", ...channels.map(name => "Preço " + sourceLabels[name])],
    ...items.map(item => [item.category, item.name, nameOf(item.station), states[item.availability], item.base,
      ...channels.map(name => item.prices[name] ?? item.base)])]
}

async function stock() {
  const rows = await db.ingredient.findMany({ where: { tracked: true, archivedAt: null }, orderBy: { name: "asc" } })
  return [["Ingrediente", "Unidade", "Saldo", "Reservado", "Mínimo", "Custo por unidade"],
    ...rows.map(row => [row.name, row.unit, Number(row.onHand), Number(row.reserved), Number(row.minimum), Number(row.unitCost)])]
}

export async function exportCsv(name: ExportName, from: string, to: string, fees = false) {
  return toCsv(await { orders, payments, customers, menu, stock }[name](from, to, fees))
}

export class ImportError extends Error {}

/** Excel saves plain CSV in the Windows encoding, so bytes that are not valid UTF-8 are read that way. */
export function decode(bytes: Buffer) {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes) }
  catch { return new TextDecoder("windows-1252").decode(bytes) }
}

const aliases = {
  name: ["nome", "cliente", "nome do cliente"], phone: ["telefone", "celular", "whatsapp", "fone"],
  label: ["nome do endereco", "tipo de endereco"], address: ["endereco", "endereco completo"], reference: ["referencia", "complemento"],
  lat: ["latitude"], lng: ["longitude"],
}

/**
 * Reads customers from a CSV with one line per address. With save, adds the new ones.
 * A phone that already has a profile is left as it is.
 */
export async function importCustomers(bytes: Buffer, actor: string, save: boolean): Promise<CustomerImport> {
  const [header, ...rows] = parseCsv(decode(bytes))
  const titles = header?.cells.map(normalize) ?? []
  const column = (field: keyof typeof aliases) => titles.findIndex(title => aliases[field].includes(title))
  const at = Object.fromEntries(Object.keys(aliases).map(field => [field, column(field as keyof typeof aliases)])) as Record<keyof typeof aliases, number>
  if (at.name < 0 || at.phone < 0) throw new ImportError("O arquivo precisa das colunas Nome e Telefone na primeira linha.")
  if (rows.length > 50_000) throw new ImportError("Importe até 50.000 linhas por arquivo.")

  const problems: CustomerImport["problems"] = []
  const profiles = new Map<string, { line: number; name: string; phone: string; addresses: Address[] }>()
  for (const { line, cells } of rows) {
    const text = (field: keyof typeof aliases) => cells[at[field]] ?? ""
    const phone = phoneKey(text("phone"))
    if (!fullPhone(phone)) { problems.push({ line, reason: "Confira o telefone com DDD." }); continue }
    const known = profiles.get(phone)
    const profile = known ?? { line, name: text("name"), phone, addresses: [] }
    const address = text("address")
    const next = [...profile.addresses]
    if (address && !next.some(a => sameAddress(a.address, address))) {
      const label = text("label")
      const [lat, lng] = [text("lat"), text("lng")].map(value => value ? Number(value.replace(",", ".")) : NaN)
      next.push({ label: label && !next.some(a => a.label.toLowerCase() === label.toLowerCase()) ? label : nextLabel(next),
        address, reference: text("reference"), ...(Number.isNaN(lat) || Number.isNaN(lng) ? {} : { point: { lat, lng } }) })
    }
    const reason = profileIssue({ ...profile, addresses: next })
    if (reason) { problems.push({ line, reason }); continue }
    profiles.set(phone, { ...profile, addresses: next })
  }

  const saved = new Set((await db.customer.findMany({ select: { phone: true } })).map(row => row.phone))
  const fresh = [...profiles.values()].filter(profile => !saved.has(profile.phone))
  const existing = profiles.size - fresh.length
  if (!save || !fresh.length) return { added: save ? 0 : fresh.length, existing, problems }
  // Someone may register the same phone meanwhile; that profile wins.
  const { count } = await db.customer.createMany({ skipDuplicates: true,
    data: fresh.map(({ name, phone, addresses }) => ({ name, phone, searchName: normalize(name), addresses, actor })) })
  return { added: count, existing: existing + fresh.length - count, problems }
}
