import type { CrmConfig, Objective } from "./model.ts"
import { money } from "../ticketLabels.ts"
import type { SegmentRules, Test } from "./segments.ts"
import { rhythmRules } from "./rhythm.ts"

// Moments of a customer's life with the restaurant, as rules of the ordinary segments. Nothing is stored: each is read again when shown.
// They follow the limits set in Promoções → Limites, the same ones of Indicadores and of the RFM groups.

export const groupKeys = ["first", "waiting", "becoming", "frequent", "big", "loyal", "late", "far", "falling", "less", "recovered", "inactive", "unused", "expiring", "birthday"] as const
export type GroupKey = typeof groupKeys[number]
export type LifeGroup = { key: GroupKey; label: string; why: string; rules: SegmentRules; /** Built from what each one spent, so only for whoever may see it. */ money?: boolean }
const all = (...items: Test[]): SegmentRules => ({ all: true, groups: [{ all: true, items }] })
const any = (...items: Test[]): SegmentRules => ({ all: true, groups: [{ all: false, items }] })
/** Days a first purchase is still recent, and days ahead for what expires. */
export const firstDays = 14, expiringDays = 15, loyalDays = 365, loyalPurchases = 12

export function lifeGroups({ rfm, activeDays, recoveredDays }: Pick<CrmConfig, "rfm" | "activeDays" | "recoveredDays">): LifeGroup[] {
  const { days, recent, stale, often, spentCents } = rfm, waits = Math.max(stale, firstDays + 1)
  return [
    { key: "first", label: "Primeira compra há pouco", why: `Uma compra, nos últimos ${firstDays} dias`, rules: all({ field: "purchases", min: 1, max: 1 }, { field: "last", max: firstDays }) },
    { key: "waiting", label: "Aguardando a segunda compra", why: `Uma compra só, há mais de ${firstDays} e até ${waits} dias`, rules: all({ field: "purchases", min: 1, max: 1 }, { field: "last", min: firstDays + 1, max: waits }) },
    { key: "becoming", label: "Virando frequentes", why: `Já voltaram, a primeira compra foi há até ${stale} dias e a última há até ${recent}`, rules: all({ field: "purchases", min: 2 }, { field: "first", max: stale }, { field: "last", max: recent }) },
    { key: "frequent", label: "Frequentes", why: `${often} compras ou mais em ${days} dias, a última há até ${stale}`, rules: all({ field: "purchases", min: often, days }, { field: "last", max: stale }) },
    { key: "big", label: "Gastam mais", why: `${money(spentCents / 100)} ou mais em ${days} dias`, rules: all({ field: "spent", min: spentCents, days }), money: true },
    { key: "loyal", label: "Fiéis de longa data", why: `Compram há mais de um ano, ${loyalPurchases} compras ou mais, a última há até ${stale} dias`, rules: all({ field: "first", min: loyalDays }, { field: "purchases", min: loyalPurchases }, { field: "last", max: stale }) },
    { key: "late", label: "Demorando para voltar", why: "Passaram do intervalo habitual de cada um", rules: all({ field: "rhythm", in: ["late"] }, { field: "last", max: stale }) },
    { key: "far", label: "Muito além do habitual", why: `Três vezes o intervalo de cada um ou mais, a última compra há até ${stale} dias`, rules: all({ field: "rhythm", in: ["far"] }, { field: "last", max: stale }) },
    { key: "falling", label: "Reduziram a frequência", why: `Ainda no intervalo habitual, com bem menos dias de compra nos últimos ${rhythmRules.window} do que nos ${rhythmRules.window} anteriores`, rules: all({ field: "rhythm", in: ["falling"] }) },
    { key: "less", label: "Passaram a gastar menos", why: `Continuam comprando e gastaram até 60% do que nos ${rhythmRules.window} dias anteriores`, rules: all({ field: "spendsLess" }), money: true },
    { key: "recovered", label: "Voltaram depois de sumir", why: `Voltaram nos últimos 30 dias, depois de ${recoveredDays} dias ou mais`, rules: all({ field: "recovered", gap: recoveredDays, days: 30 }) },
    { key: "inactive", label: "Inativos", why: `Sem comprar há ${activeDays} dias ou mais`, rules: all({ field: "last", min: activeDays }) },
    { key: "unused", label: "Com benefício sem usar", why: "Têm recompensa, cupom ou cashback disponível", rules: any({ field: "reward" }, { field: "coupon" }, { field: "cashback", min: 1 }) },
    { key: "expiring", label: "Com benefício vencendo", why: `Recompensa, pontos ou cashback que vencem em até ${expiringDays} dias`, rules: any({ field: "reward", expiring: expiringDays }, { field: "points", min: 1, expiring: expiringDays }, { field: "cashback", min: 1, expiring: expiringDays }) },
    { key: "birthday", label: "Aniversariantes do mês", why: "Com aniversário registrado neste mês", rules: all({ field: "birthday" }) },
  ]
}
export type LifeCount = { key: GroupKey; label: string; why: string; customers: number }

/** The groups a campaign may be planned for, with the objective it starts from. */
export const audienceKeys = ["late", "far", "waiting", "falling", "unused", "birthday"] as const satisfies readonly GroupKey[]
export type AudienceKey = typeof audienceKeys[number]
export const audienceObjectives: Record<AudienceKey, Objective> = { late: "frequency", far: "recover", waiting: "repeat", falling: "frequency", unused: "loyalty", birthday: "loyalty" }
export type Audience = Omit<LifeCount, "key"> & { key: AudienceKey; rules: SegmentRules; /** With a recorded yes to offers, not withdrawn. */ allowed: number; /** Null without permission or with few purchases. */ ticketCents: number | null; /** A segment that already has these rules. */ segmentId: number | null }
