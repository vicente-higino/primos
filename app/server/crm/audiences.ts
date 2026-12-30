import { audienceKeys, lifeGroups, type Audience } from "../../src/crm/groups.ts"
import { sameRules, type SegmentRules } from "../../src/crm/segments.ts"
import type { Access } from "../../src/permissions.ts"
import { buys, config, inSnapshot } from "./common.ts"
import { membersOf } from "./segments.ts"

/** Groups worth planning a campaign for. Being in one is not permission to be contacted, so the two counts stay apart. Nothing is created. */
export const audiences = (access: Access): Promise<Audience[]> => inSnapshot(async tx => {
  const groups = lifeGroups(await config(tx)), segments = await tx.segment.findMany({ where: { archivedAt: null, dynamic: true }, select: { id: true, rules: true } }), found: Audience[] = []
  for (const key of audienceKeys) {
    const { label, why, rules } = groups.find(g => g.key === key)!, ids = await membersOf(tx, rules)
    const [row] = await tx.$queryRaw<{ allowed: number }[]>`SELECT count(*)::int AS allowed FROM (SELECT DISTINCT ON ("customerId") granted FROM "Consent" WHERE channel = 'marketing' AND "customerId" = ANY(${ids}) ORDER BY "customerId", id DESC) c WHERE granted`
    const [money] = access["customers.insights"] && ids.length ? await tx.$queryRaw<{ orders: number; net: number }[]>`WITH ${buys(null)} SELECT count(*)::int AS orders, coalesce(sum(net), 0)::float8 AS net FROM buys WHERE customer = ANY(${ids})` : [null]
    found.push({ key, label, why, rules, customers: ids.length, allowed: row.allowed, ticketCents: money && money.orders >= 5 ? Math.round(money.net / money.orders) : null, segmentId: segments.find(s => sameRules(s.rules as unknown as SegmentRules, rules))?.id ?? null })
  }
  return found
})
