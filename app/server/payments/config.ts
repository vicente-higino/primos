import { randomBytes } from "node:crypto"
import type { PaymentFee, Prisma } from "../../generated/prisma/client.ts"
import { cents } from "../../src/cash.ts"
import { financialDate } from "../../src/finance.ts"
import { categories, external, percentUnits, placeList, places, ruleInForce, usesTerminal,
  type FeeRow, type PaymentCommand, type PaymentConfig, type PaymentSettings, type State } from "../../src/payments.ts"
import { openStates } from "../../src/machineCharge.ts"
import { normalize } from "../../src/search.ts"
import { db } from "../db.ts"

export class PaymentError extends Error {}

type Tx = Prisma.TransactionClient
const sorted = { orderBy: [{ position: "asc" }, { id: "asc" }] } satisfies Prisma.PaymentMethodFindManyArgs
/** The drawer is an account too, but its money never comes through a provider. */
const receiving = { ...sorted, where: { kind: { not: "drawer" } }, select: { id: true, name: true, institution: true, notes: true, position: true, active: true, archivedAt: true, version: true } } satisfies Prisma.PaymentAccountFindManyArgs
const limit = 60
const dayOf = (date: Date) => date.toISOString().slice(0, 10)
const stateOf = (row: { active: boolean; archivedAt: Date | null }): State => row.archivedAt ? "archived" : row.active ? "active" : "inactive"

export function feeRow(row: PaymentFee): FeeRow {
  const { createdAt: _, percent, fixed, effectiveFrom, ...rest } = row
  return { ...rest, percent: percent.times(10_000).toNumber(), fixedCents: fixed.times(100).toNumber(), effectiveFrom: dayOf(effectiveFrom) }
}

async function read(tx: Tx | typeof db) {
  const [methods, terminals, fees, policy] = [
    await tx.paymentMethod.findMany(sorted),
    await tx.paymentTerminal.findMany({ ...sorted, include: { methods: { select: { methodId: true } } } }),
    (await tx.paymentFee.findMany({ orderBy: { id: "asc" } })).map(feeRow),
    await tx.paymentPolicy.findUniqueOrThrow({ where: { id: 1 } }),
  ]
  return { methods, terminals, fees, policy }
}

/** What checkouts on every screen need. No fees, accounts, identifiers or notes. */
export async function paymentConfig(tx: Tx | typeof db = db): Promise<PaymentConfig> {
  const { methods, terminals, fees, policy } = await read(tx)
  const today = financialDate(Date.now())
  return { version: policy.version, courtesies: policy.courtesies, methods: methods.map(m => {
    const usable = terminals.filter(t => t.active && !t.archivedAt && t.methods.some(link => link.methodId === m.id))
    // With several terminals the choice matters when it changes who pays, how much or where.
    const outcomes = new Set(usable.map(t => JSON.stringify([t.accountId ?? m.accountId, ruleInForce(fees, m.id, t.id, today)?.id])))
    return { ...Object.fromEntries(placeList.map(p => [p, m[p]])) as Record<typeof placeList[number], boolean>,
      id: m.id, name: m.name, receiptName: m.receiptName, icon: m.icon, category: m.category,
      active: m.active && !m.archivedAt, version: m.version, confirm: m.confirm, roleIds: m.roleIds,
      pickTerminal: m.terminalRequired || (usable.length > 1 && outcomes.size > 1), terminals: usable.map(({ id, name, machineId }) => ({ id, name, ...(machineId ? { charges: true } : {}) })) }
  }) }
}

export async function paymentSettings(seesFees: boolean, tx: Tx | typeof db = db): Promise<PaymentSettings> {
  const { methods, terminals, fees, policy } = await read(tx)
  const accounts = await tx.paymentAccount.findMany(receiving)
  const roles = await tx.role.findMany({ where: { archivedAt: null, system: false }, orderBy: { nameKey: "asc" }, select: { id: true, name: true } })
  const used = new Set((await tx.payment.groupBy({ by: ["method"] })).map(row => row.method))
  return {
    version: policy.version, courtesies: policy.courtesies, today: financialDate(Date.now()), roles, fees: seesFees ? fees : null,
    methods: methods.map(({ active, archivedAt, position: _position, ...m }) => ({ ...m, state: stateOf({ active, archivedAt }), used: used.has(m.id),
      terminalIds: terminals.filter(t => t.methods.some(link => link.methodId === m.id)).map(t => t.id) })),
    terminals: terminals.map(({ active, archivedAt, position: _position, methods: links, ...t }) =>
      ({ ...t, state: stateOf({ active, archivedAt }), methodIds: links.map(link => link.methodId) })),
    accounts: accounts.map(({ active, archivedAt, position: _position, ...a }) => ({ ...a, state: stateOf({ active, archivedAt }) })),
  }
}

const stateLabels: Record<State, string> = { active: "ativada", inactive: "desativada", archived: "arquivada" }
const stale = () => new PaymentError("As configurações de pagamento mudaram em outra tela. Confira e tente novamente.")
const stateData = (state: State) => ({ active: state === "active", archivedAt: state === "archived" ? new Date() : null, version: { increment: 1 } })
const newId = (prefix: string) => prefix + "-" + randomBytes(6).toString("hex")

/** One change at a time. Every row carries a version, so a screen that is behind never overwrites a newer change. */
export async function changePayments(command: PaymentCommand, audit: { actor: string; deviceId: string }) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "PaymentPolicy" WHERE id = 1 FOR UPDATE`
    const { methods, terminals, fees, policy } = await read(tx)
    const accounts = await tx.paymentAccount.findMany(receiving)
    const record = (action: string, target: string, detail = "") => tx.managementEvent.create({ data: { ...audit, action, target, detail } })
    const next = (rows: { position: number }[]) => Math.max(0, ...rows.map(r => r.position)) + 1
    const current = <T extends { id: string; version: number }>(rows: T[], id: string, version?: number) => {
      const row = rows.find(r => r.id === id)
      if (!row || (version !== undefined && row.version !== version)) throw stale()
      return row
    }
    const free = (rows: { id: string; name: string; archivedAt: Date | null }[], name: string, id?: string) => {
      const same = rows.find(r => r.id !== id && normalize(r.name) === normalize(name))
      if (same) throw new PaymentError("Já existe um cadastro com este nome" + (same.archivedAt ? ", arquivado." : "."))
      if (!id && rows.length >= limit) throw new PaymentError(`Limite de ${limit} cadastros, contando os arquivados.`)
    }
    const account = (id: string | null) => {
      if (id && accounts.find(a => a.id === id && !a.archivedAt) === undefined) throw new PaymentError("Escolha uma conta em uso.")
      return id
    }
    // What the customer is paying there will be recorded with these settings.
    const idle = async (terminalId: string) => {
      if (await tx.machineCharge.count({ where: { terminalId, state: { in: [...openStates] } } })) throw new PaymentError("Há uma cobrança aberta nesta maquininha. Aguarde o fim.")
    }
    // Staff must always have some way to receive an order now.
    const keepOne = (closing: string[]) => {
      if (!methods.some(m => m.active && m.category !== "customerCredit" && !closing.includes(m.id)))
        throw new PaymentError("Mantenha pelo menos uma forma de pagamento ativa.")
    }
    const done = () => tx.paymentPolicy.update({ where: { id: 1 }, data: { version: { increment: 1 } } })

    switch (command.action) {
      case "saveMethod": {
        const { terminalIds, ...fields } = command.fields
        const row = command.id ? current(methods, command.id, command.version) : undefined
        if (command.id && command.version === undefined) throw stale()
        free(methods, fields.name, command.id)
        const own = row?.category === "cash" || row?.category === "customerCredit"
        if (row ? own && fields.category !== row.category : fields.category === "cash" || fields.category === "customerCredit")
          throw new PaymentError("Esta categoria já tem sua própria forma de pagamento.")
        if (row && !own && (fields.category === "cash" || fields.category === "customerCredit"))
          throw new PaymentError("Esta categoria já tem sua própria forma de pagamento.")
        if (row && fields.category !== row.category && await tx.payment.count({ where: { method: row.id } }))
          throw new PaymentError("Já existem recebimentos nesta forma. Crie outra para usar uma categoria diferente.")
        if (!external(fields.category) && (fields.accountId || fields.terminalRequired || terminalIds.length))
          throw new PaymentError(categories[fields.category] + " não usa maquininha nem conta de recebimento.")
        if (!usesTerminal(fields.category) && (terminalIds.length || fields.terminalRequired)) throw new PaymentError("Esta categoria não usa maquininha.")
        if (!placeList.some(p => ["dineIn", "pickup", "delivery"].includes(p) && fields[p])) throw new PaymentError("Escolha pelo menos um tipo de pedido.")
        if (terminalIds.some(id => !terminals.some(t => t.id === id))) throw stale()
        account(fields.accountId === row?.accountId ? null : fields.accountId)
        const roles = await tx.role.count({ where: { id: { in: fields.roleIds } } })
        if (roles !== new Set(fields.roleIds).size) throw stale()
        const id = row?.id ?? newId("pm")
        if (row) await tx.paymentMethod.update({ where: { id }, data: { ...fields, version: { increment: 1 } } })
        else await tx.paymentMethod.create({ data: { ...fields, id, position: next(methods) } })
        await tx.paymentTerminalMethod.deleteMany({ where: { methodId: id } })
        await tx.paymentTerminalMethod.createMany({ data: terminalIds.map(terminalId => ({ terminalId, methodId: id })) })
        const names = (ids: string[]) => ids.map(t => terminals.find(row => row.id === t)?.name ?? t).join(", ") || "nenhuma"
        const before = row && terminals.filter(t => t.methods.some(link => link.methodId === id)).map(t => t.id)
        const changes = !row ? [categories[fields.category]] : [
          row.name !== fields.name && "Nome " + row.name + " → " + fields.name,
          row.receiptName !== fields.receiptName && "Comprovante " + fields.receiptName,
          row.category !== fields.category && categories[row.category] + " → " + categories[fields.category],
          row.accountId !== fields.accountId && "Conta " + (accounts.find(a => a.id === fields.accountId)?.name ?? "nenhuma"),
          row.terminalRequired !== fields.terminalRequired && (fields.terminalRequired ? "Exige maquininha" : "Maquininha opcional"),
          row.confirm !== fields.confirm && (fields.confirm ? "Exige confirmação" : "Sem confirmação"),
          ...placeList.map(p => row[p] !== fields[p] && places[p] + (fields[p] ? " sim" : " não")),
          row.roleIds.join() !== fields.roleIds.join() && "Funções permitidas alteradas",
          row.icon !== fields.icon && "Ícone alterado", row.notes !== fields.notes && "Observações alteradas",
          before!.toSorted().join() !== terminalIds.toSorted().join() && "Maquininhas " + names(terminalIds)].filter(Boolean)
        await record(row ? "Forma de pagamento alterada" : "Forma de pagamento criada", fields.name, changes.join(" · "))
        await done()
        return { id }
      }
      case "methodState": {
        const row = current(methods, command.id, command.version)
        const before = stateOf(row)
        if (before === command.state) return { id: row.id }
        if (command.state === "archived" && !external(row.category)) throw new PaymentError(row.name + " pode ser desativado, mas não arquivado.")
        if (command.state !== "active") keepOne([row.id])
        await tx.paymentMethod.update({ where: { id: row.id }, data: stateData(command.state) })
        await record("Forma de pagamento " + (before === "archived" && command.state === "inactive" ? "restaurada" : stateLabels[command.state]), row.name)
        break
      }
      case "duplicateMethod": {
        const row = current(methods, command.id)
        if (!external(row.category)) throw new PaymentError("Só existe uma forma de pagamento desta categoria.")
        free(methods, command.name)
        const { id: _, ...copy } = row
        const id = newId("pm")
        await tx.paymentMethod.create({ data: { ...copy, id, name: command.name, receiptName: command.name.slice(0, 20), active: false, archivedAt: null, version: 0, position: next(methods) } })
        await tx.paymentTerminalMethod.createMany({ data: terminals.filter(t => t.methods.some(l => l.methodId === row.id)).map(t => ({ terminalId: t.id, methodId: id })) })
        const today = financialDate(Date.now())
        for (const terminalId of [null, ...terminals.map(t => t.id)]) {
          // Only the rule in force now and the ones already scheduled.
          const own = fees.filter(f => f.methodId === row.id && f.terminalId === terminalId)
          const now = own.filter(f => f.effectiveFrom <= today).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.id - a.id)[0]
          for (const f of [...now ? [now] : [], ...own.filter(f => f.effectiveFrom > today)]) await tx.paymentFee.create({ data: {
            methodId: id, terminalId, percent: f.percent / 10_000, fixed: f.fixedCents / 100, settlementDays: f.settlementDays, businessDays: f.businessDays,
            refundable: f.refundable, inherits: f.inherits, effectiveFrom: new Date(f.effectiveFrom), actor: audit.actor } })
        }
        await record("Forma de pagamento duplicada", command.name, "A partir de " + row.name)
        await done()
        return { id }
      }
      case "orderMethods": {
        const shown = methods.filter(m => !m.archivedAt).map(m => m.id)
        if (command.ids.length !== shown.length || new Set(command.ids).size !== shown.length || !shown.every(id => command.ids.includes(id))) throw stale()
        for (const [index, id] of [...command.ids, ...methods.filter(m => m.archivedAt).map(m => m.id)].entries())
          await tx.paymentMethod.update({ where: { id }, data: { position: index + 1 } })
        await record("Ordem das formas de pagamento", command.ids.map(id => methods.find(m => m.id === id)!.name).join(", "))
        break
      }
      case "saveTerminal": {
        const { methodIds, ...fields } = command.fields
        if (command.id && command.version === undefined) throw stale()
        const row = command.id ? current(terminals, command.id, command.version) : undefined
        free(terminals, fields.name, command.id)
        account(fields.accountId === row?.accountId ? null : fields.accountId)
        for (const id of methodIds) {
          const method = current(methods, id)
          if (!usesTerminal(method.category)) throw new PaymentError(method.name + " não usa maquininha.")
        }
        if (row) await idle(row.id)
        const id = row?.id ?? newId("pt")
        if (row) await tx.paymentTerminal.update({ where: { id }, data: { ...fields, version: { increment: 1 } } })
        else await tx.paymentTerminal.create({ data: { ...fields, id, position: next(terminals) } })
        await tx.paymentTerminalMethod.deleteMany({ where: { terminalId: id } })
        await tx.paymentTerminalMethod.createMany({ data: methodIds.map(methodId => ({ terminalId: id, methodId })) })
        await record(row ? "Maquininha alterada" : "Maquininha cadastrada", fields.name, [row && row.name !== fields.name && "Era " + row.name,
          "Aceita " + (methodIds.map(m => methods.find(row => row.id === m)!.name).join(", ") || "nenhuma forma"),
          "Conta " + (accounts.find(a => a.id === fields.accountId)?.name ?? "da forma de pagamento")].filter(Boolean).join(" · "))
        await done()
        return { id }
      }
      case "terminalState": {
        const row = current(terminals, command.id, command.version)
        await idle(row.id)
        if (command.state === "archived" && row.machineId) throw new PaymentError("Desligue a cobrança automática antes de arquivar.")
        await tx.paymentTerminal.update({ where: { id: row.id }, data: stateData(command.state) })
        await record("Maquininha " + stateLabels[command.state], row.name)
        break
      }
      case "saveAccount": {
        if (command.id && command.version === undefined) throw stale()
        const row = command.id ? current(accounts, command.id, command.version) : undefined
        free(accounts, command.fields.name, command.id)
        const id = row?.id ?? newId("pa")
        if (row) await tx.paymentAccount.update({ where: { id }, data: { ...command.fields, version: { increment: 1 } } })
        else await tx.paymentAccount.create({ data: { ...command.fields, id, position: next(accounts) } })
        await record(row ? "Conta de recebimento alterada" : "Conta de recebimento cadastrada", command.fields.name, row && row.name !== command.fields.name ? "Era " + row.name : "")
        await done()
        return { id }
      }
      case "accountState": {
        const row = current(accounts, command.id, command.version)
        if (command.state !== "active") {
          const uses = [...methods, ...terminals].filter(r => r.accountId === row.id && !r.archivedAt).map(r => r.name)
          if (uses.length) throw new PaymentError("Conta usada por " + uses.join(", ") + ". Escolha outra conta antes.")
        }
        await tx.paymentAccount.update({ where: { id: row.id }, data: stateData(command.state) })
        await record("Conta de recebimento " + stateLabels[command.state], row.name)
        break
      }
      case "addFee": {
        const method = current(methods, command.methodId)
        if (!external(method.category)) throw new PaymentError(method.name + " não tem taxa de operadora.")
        const terminal = command.terminalId ? terminals.find(t => t.id === command.terminalId && t.methods.some(l => l.methodId === method.id)) : undefined
        if (command.terminalId && !terminal) throw new PaymentError("Esta maquininha não aceita " + method.name + ".")
        const today = financialDate(Date.now())
        // Payments already recorded keep their own fee, so a rule never starts in the past.
        if (command.effectiveFrom < today) throw new PaymentError("Escolha hoje ou uma data futura.")
        const { rule } = command
        if (!rule && !terminal) throw new PaymentError("Informe a taxa.")
        const percent = rule ? percentUnits(rule.percent) : 0, fixed = rule ? cents(rule.fixed) : 0
        if (percent === null || fixed === null || fixed > 10_000) throw new PaymentError("Confira a taxa: até 100% e até R$ 100,00 por transação.")
        await tx.paymentFee.create({ data: { methodId: method.id, terminalId: terminal?.id ?? null, percent: percent / 10_000, fixed: fixed / 100,
          settlementDays: rule?.settlementDays ?? 0, businessDays: rule?.businessDays ?? false, refundable: rule?.refundable ?? false, inherits: !rule,
          effectiveFrom: new Date(command.effectiveFrom), actor: audit.actor } })
        // No figures: the log is read without permission to see fees. The rule itself keeps them with its author.
        await record("Taxa de pagamento", [method.name, terminal?.name].filter(Boolean).join(" · "), (rule ? "Nova taxa" : "Volta a usar a taxa da forma de pagamento")
          + " · a partir de " + command.effectiveFrom.split("-").reverse().join("/"))
        break
      }
      case "removeFee": {
        const row = fees.find(f => f.id === command.id)
        if (!row) throw stale()
        if (row.effectiveFrom <= financialDate(Date.now())) throw new PaymentError("Esta taxa já está em vigor. Cadastre uma nova.")
        await tx.paymentFee.delete({ where: { id: row.id } })
        await record("Taxa futura cancelada", methods.find(m => m.id === row.methodId)!.name, "Começaria em " + row.effectiveFrom.split("-").reverse().join("/"))
        break
      }
      case "courtesies": {
        if (policy.courtesies === command.enabled) return {}
        await tx.paymentPolicy.update({ where: { id: 1 }, data: { courtesies: command.enabled } })
        await record("Cortesias " + (command.enabled ? "ativadas" : "desativadas"), "Pagamentos")
        break
      }
    }
    await done()
    return {}
  })
}
