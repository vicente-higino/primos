import { randomUUID } from "node:crypto"
import type { FailedSlip, SlipCommand } from "../../src/printing.ts"
import { db } from "../db.ts"
import { InputError } from "../http/context.ts"
import { kitchenKinds as kinds } from "./worker.ts"

const unprinted = ["failed", "uncertain"]

/**
 * Kitchen slips of today's open or canceled orders that did not come out, may not have, or wait on a paused printer. With
 * kitchen screens (paper false) only those in doubt: somebody has to look at the paper, and nothing else says so.
 */
export async function failedSlips(paper = true): Promise<FailedSlip[]> {
  const jobs = await db.printJob.findMany({ where: { kind: { in: kinds }, orderId: { not: null },
    ...(paper ? {} : { status: "uncertain" }), OR: [{ status: { in: unprinted } }, { status: { in: ["pending", "retry"] }, printer: { enabled: false, target: { not: "virtual" } } }],
    createdAt: { gt: new Date(Date.now() - 12 * 3_600_000) } }, orderBy: { id: "asc" }, take: 50,
    select: { id: true, label: true, status: true, orderId: true, printer: { select: { name: true } } } })
  if (!jobs.length) return []
  const open = new Set((await db.order.findMany({ where: { id: { in: jobs.map(j => j.orderId!) },
    OR: [{ status: { not: "completed" } }, { canceledAt: { not: null } }] }, select: { id: true } })).map(o => o.id))
  return jobs.filter(j => open.has(j.orderId!)).map(({ id, label, status, printer }) => ({ id, label, printer: printer.name, uncertain: status === "uncertain",
    ...(unprinted.includes(status) ? {} : { paused: true }) }))
}

/** Anyone who takes orders can print a lost slip again or say that it came out, without access to the printers. */
export async function settleSlip({ id, action }: SlipCommand, audit: { actor: string; deviceId: string }) {
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "PrintJob" WHERE id = ${id} FOR UPDATE`
    const job = await tx.printJob.findUnique({ where: { id }, include: { printer: true } })
    if (!job || !kinds.includes(job.kind) || !unprinted.includes(job.status)) throw new InputError("Esta comanda já mudou. Confira a lista.", 409)
    if (action === "printed") await tx.printJob.update({ where: { id }, data: { status: "dismissed", note: "Conferida no papel" } })
    else {
      if (!job.printer.enabled) throw new InputError("Impressora pausada. Chame quem cuida das impressoras.", 409)
      const { target } = job.printer
      // A slip that may be on paper already comes out marked as a copy, so nobody prepares it twice.
      if (job.status === "failed") await tx.printJob.update({ where: { id }, data: { status: "pending", attempts: 0, availableAt: new Date(), note: "", target } })
      else {
        const { kind, station, orderId, printerId, qr, content, label } = job, copy = content.startsWith("2ª VIA")
        await tx.printJob.update({ where: { id }, data: { status: "dismissed", note: "Impressa de novo" } })
        await tx.printJob.create({ data: { event: "manual:" + randomUUID(), kind, station, orderId, printerId, target, qr,
          content: copy ? content : "2ª VIA\n" + content, label: copy ? label : "2ª via · " + label } })
      }
    }
    await tx.managementEvent.create({ data: { ...audit, action: action === "printed" ? "Comanda conferida no papel" : "Comanda impressa de novo", target: "Impressão " + id, detail: job.label } })
  })
}
