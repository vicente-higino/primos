# Customers and promotions: architecture

How Clientes and Promoções are put together and why. For daily use, see [crm.md](crm.md), [loyalty.md](loyalty.md), [promotions.md](promotions.md) and [campaigns.md](campaigns.md).

## What existed (audit, 2026-12-22)

| Fact | Authoritative record | Kept |
| --- | --- | --- |
| Who the customer is | `Customer`: name, one unique phone, up to 12 addresses in JSON, a version for concurrent edits | Extended |
| What was sold, to whom | `Order` with `customerId`, and the name, phone and address as they were | Untouched |
| Line prices | None. Lines keep no price; reports worked it out from the published menu | Orders with benefits now store theirs |
| Money | `Payment` minus `OrderCorrection`. Everything reads `Order.total` as what the customer owes | Untouched |
| Fiado | `CreditEntry` | Untouched |
| Cortesia | `Courtesy`. Covers a balance, never changes the total | Untouched |
| Discounts | Only inside iFood orders, set by iFood | Untouched |
| Combinations and frequent products | `MenuShortcut` and the last orders | Untouched |
| WhatsApp | Simulation, with a consent flag per conversation | Separate from customer consent |

Gaps: no discount of any kind, no second phone, no shared number, no registration date, no tags, notes, consent or history screen, and `findByPhone` assumed one person per number.

## One of each

There is one customer table, one order history and one financial record. The new tables only add what had no record.

| Boundary | Where |
| --- | --- |
| Identity, contact, addresses, preferences | `Customer`, `CustomerPhone`, `Tag`, `CustomerNote` |
| Permission to contact | `Consent`, append-only. No row means no |
| Segments | `Segment`: a typed rule read each time, or a fixed list |
| What a promotion, reward or program does | `Offer` and `OfferVersion`. A published version never changes |
| Codes | `Coupon`, pointing at a promotion |
| Campaigns | `Campaign`: audience, dates and limits over offers |
| How an order's price was reached | `OrderPricing`, and `Order.discount`, `feeDiscount`, `cashback` |
| Who used what | `BenefitUse`: reserved, used or released |
| Points, cashback, stamps | `WalletEntry` and `WalletSplit`, append-only, never mixed |
| Rewards given to one person | `RewardGrant` |
| Tier history, referrals, joins, review, audit | `TierEntry`, `Referral`, `CustomerMerge`, `ReviewItem`, `CrmEvent` |

## One calculation

`src/crm/engine.ts` is the only place where a discount is worked out. It has no clock, database or randomness. Managers configure plain data from a fixed list of conditions and benefits; nothing they type is executed. Checkout, corrections and the simulator call the same function.

`Order.total` still means what the customer pays, and `Delivery.fee` what is charged for the trip. So payments, the drawer, card fees, Fiado, refunds and couriers needed no new rule: a discount is simply money that was never owed.

The order stores its lines, offers with their versions, and the facts they were judged by: day, minute, channel, tier, purchases so far. A correction prices it again from that, never from today's offers.

The screen sends the total it showed. If the server reaches another, it refuses and says the new one. A screen that sends no request gets no discount.

## Balances

A positive row is a lot with its own expiry. A negative row lists the lots it took from, the earliest expiry first. The balance is the sum. Nobody can type a balance over another.

`syncOrder` runs after every change of payment or status. It works out what the order should have earned, compares it with what was written, and adds the difference. Repeating it changes nothing, so a crash or a lost answer cannot pay twice.

If points are already spent when their order is refunded, the reversal leaves a visible debt that the next points pay. Nothing is hidden and no past row changes.

## Locks

Stock and order numbering, then the shift, then the order, then one CRM lock. The CRM lock covers balances, limits and budgets, so two screens never spend the same points or the last coupon.

## In the reports

Discounts, rewards and used cashback lower revenue on the day the order is settled. The DRE shows them on both sides, as value given and as a deduction, so net revenue is what customers paid. Free products cost their ingredients, already in the CMV. Cashback is not an expense when earned: the outstanding amount is shown apart as a promise. Recognizing it at both moments would count it twice. The owner accepts this policy before cashback can be turned on.

## Joining two profiles

Orders and payments keep the profile they were made with, and reads include the joined ones. Balances and debts move with paired entries that add up to zero. For contact permissions, a withdrawal on either side wins.

## Customer figures

Everything is worked out when asked, from orders and the ledger, so joining, separating and anonymizing need nothing more. No table, tag or status is written.

| Rule | Where |
| --- | --- |
| A purchase | `buys` in `server/crm/common.ts`, for every customer figure |
| Usual interval and its status | `src/crm/rhythm.ts`. Lists, segments, the profile and Gestão use it |
| Groups | `src/crm/groups.ts`, as ordinary segment rules |
| Second purchase, value | `src/crm/second.ts`, `src/crm/value.ts`; read in `server/crm/retention.ts` |
| Products together, combos | `src/crm/baskets.ts`; read in `server/crm/baskets.ts`, kept in memory for an hour or until the menu changes |
| Suggestions of the order | `src/crm/suggest.ts`, chosen on the screen from its own menu |

Each file states its thresholds in one constant. New segment tests: `first`, `visited`, `rhythm`, `spendsLess`, and `expiring` for rewards. Old segments did not change.

The store keeps its own simpler ranking of products (`rankings`). It was not changed.

**Who sees what:** totals need `customers.insights`; names need `customers.view` too. Contribution of customers needs `finance.results`, product costs `finance.costs`. Audiences need `campaigns.manage` and show counts only. While a drawer is counted blind, all of them wait. Nothing goes through SSE.

**Speed**, with 6,000 fictional customers, 40,000 orders and 101,000 lines on the development computer: 30 days compared 0.6 s, groups 0.2 s, second purchase of a year 0.65 s, value of a year 0.3 s, opportunities 0.35 s the first time and 0.05 s after, results of a year 1.7 s. For the cashier, the rules take 2 ms, asked before the order starts, and choosing takes 0.006 ms.

## Limits of the design

- Money in the new tables is whole centavos. Older tables keep `Decimal(14,2)`.
- No views, triggers or functions, because a restore recreates only tables, enums and indexes.
- The Totem applies automatic promotions only, priced by `totemQuote` for an unidentified customer and checked again in the order. Guided WhatsApp orders apply no benefits yet.
- No message is ever sent. Templates are drafts for a future provider.
