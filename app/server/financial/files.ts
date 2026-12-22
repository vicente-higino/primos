import { createHash, randomUUID } from "node:crypto"
import { db } from "../db.ts"
import { fileType, safeName } from "./fileTypes.ts"
import { by, check, record, settings, type Operator } from "./common.ts"

export type FileTarget = { billId?: number; orderId?: number; loanId?: number }
export const hardLimit = 15_000_000

export const storage = async () => (await db.financeFile.aggregate({ where: { removedAt: null }, _sum: { size: true }, _count: true }))

export async function addFile(who: Operator, target: FileTarget, name: string, data: Buffer) {
  const limits = await settings()
  check(data.length > 0 && data.length <= limits.fileMb * 1_000_000, `Use um arquivo de até ${limits.fileMb} MB.`)
  const type = fileType(name, data)
  check(type, "Use PDF, foto (JPG, PNG ou WebP), CSV, OFX ou TXT.")
  return db.$transaction(async tx => {
    // One at a time, so two uploads together cannot pass the total.
    await tx.$queryRaw`SELECT id FROM "FinanceSettings" WHERE id = 1 FOR UPDATE`
    const used = (await tx.financeFile.aggregate({ where: { removedAt: null }, _sum: { size: true } }))._sum.size ?? 0
    check(used + data.length <= limits.storageMb * 1_000_000, `O espaço para anexos acabou (${limits.storageMb} MB). Remova arquivos ou aumente o limite.`)
    await owner(who, target)
    const file = await tx.financeFile.create({ data: { ...by(who), id: randomUUID(), ...target, name: safeName(name, type), type, size: data.length, digest: createHash("sha256").update(data).digest("hex"), data: new Uint8Array(data) }, omit: { data: true } })
    await record(tx, who, "Anexo adicionado", label(target), "", await restricted(target))
    return file.id
  }, { timeout: 30_000 })
}
const label = (t: FileTarget) => t.billId ? "#" + t.billId : t.orderId ? "Compra #" + t.orderId : "Empréstimo " + t.loanId
const restricted = async (t: FileTarget) => !!t.billId && !!(await db.bill.findUnique({ where: { id: t.billId }, select: { restricted: true } }))?.restricted

/** A document is as private as what it belongs to. */
async function owner(who: Operator, { billId, orderId, loanId }: FileTarget) {
  const found = billId ? await db.bill.findUnique({ where: { id: billId }, select: { restricted: true } }) : orderId ? await db.purchaseOrder.findUnique({ where: { id: orderId }, select: { id: true } }) : loanId ? await db.loan.findUnique({ where: { id: loanId }, select: { id: true } }) : null
  check(found, "Registro não encontrado.")
  const { access } = who
  check(billId ? (access["finance.view"] || access["finance.record"]) && (!("restricted" in found && found.restricted) || access["finance.personnel"]) : orderId ? access["finance.purchases"] : access["finance.loans"], "Sua função não permite ver este documento.")
}
const targetOf = (f: { billId: number | null; orderId: number | null; loanId: number | null }): FileTarget => ({ billId: f.billId ?? undefined, orderId: f.orderId ?? undefined, loanId: f.loanId ?? undefined })

export async function readFile(who: Operator, id: string) {
  const file = await db.financeFile.findUnique({ where: { id } })
  if (!file?.data) return null
  await owner(who, targetOf(file))
  const data = Buffer.from(file.data)
  check(createHash("sha256").update(data).digest("hex") === file.digest, "Este arquivo está danificado. Procure uma cópia de segurança anterior.")
  return { name: file.name, type: file.type, data }
}
export async function removeFile(who: Operator, id: string) {
  const file = await db.financeFile.findUnique({ where: { id }, omit: { data: true } })
  check(file && !file.removedAt, "Arquivo não encontrado.")
  await owner(who, targetOf(file))
  await db.$transaction(async tx => {
    await tx.financeFile.update({ where: { id }, data: { data: null, removedAt: new Date(), removedBy: who.actor } })
    await record(tx, who, "Anexo removido", label(targetOf(file)), "", await restricted(targetOf(file)))
  })
}
