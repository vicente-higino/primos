# Financial architecture

How the financial system is put together and why. For daily use, see [financial-management.md](financial-management.md). This is managerial software. It is not certified accounting, payroll, banking, tax or fiscal software, and it never moves real money.

## What existed (audit, 2026-12-22)

| Fact | Authoritative record | Used for |
| --- | --- | --- |
| Sale and money from customers | `Payment`, minus `OrderCorrection` refunds; reversed payments never count | Revenue, drawer, provider receivables |
| Provider fee and expected day | Copied into `Payment` (`fee`, `net`, `settlesOn`) | Fees, receivables |
| Provider deposit | `Settlement`, `SettlementAdjustment` | Money in an account. Never a sale |
| Fiado | `CreditEntry` | Customer debt. The sale is the `Payment`, a repayment is not a sale |
| Cortesia | `Courtesy` | Given away. Neither payment nor revenue |
| Drawer | `CashShift`, `CashMovement` | Physical cash |
| Courier pay | `Delivery.courierPay`, on the day delivered | Variable cost |
| Ingredients | `StockMovement`, with the unit cost of that moment | CMV, losses, stock value |
| Purchase | `Purchase`, one ingredient each | Stock and average cost. No payable |

Gaps found:

- Accounts were labels, without kind, opening balance or movements.
- A sangria reduced the drawer without saying where the money went.
- Cash taken out between two shifts left no record at all.
- Purchases created no obligation, and suppliers had only a name and a contact.
- There was no expense, payable, transfer, category, period or bank statement.

Double counting to avoid: a purchase and its consumption; a Fiado sale and its repayment; a sale and its provider deposit; courier pay per delivery and the money handed to the courier; a sangria and the expense it paid; loan principal as income or expense.

## One ledger, two sources

Money in an account comes from two places, joined when read by `server/financial/movements.ts`:

1. **Records that already exist.** Payments, refunds, deposits and drawer movements are read where they are. They are never copied.
2. **`FinanceEntry`**, for what had no record: transfers, adjustments, bill payments, loans, owner movements and courier payouts.

An entry is one row with one positive amount, an account it left (`fromId`) and an account it entered (`toId`). A transfer has both. Anything else has exactly one, and the other side is its category, bill, loan or courier. One amount serves both sides, so an entry cannot be unbalanced. The database checks this.

Every movement has a stable reference, such as `entry:12`, `payment:40` or `settlement:3`. Reconciliation points at it.

Entries, bill payments, supplier credits and refunds are only added. A mistake is corrected with an opposite row that names the original (`reversesId`, unique), so both stay visible. Money operations carry a request ID, stored in the same transaction (`CashRequest`), so repeating one changes nothing.

Amounts are `Decimal(14,2)` in PostgreSQL and integer centavos in TypeScript. Splits use whole centavos, and the first parts receive the remainder.

## Accounts

`PaymentAccount` became the only list of accounts. Receiving accounts from Gestão → Pagamentos are the same rows.

The balance is the opening balance plus every movement from the opening date on. Before that date the restaurant's history is not guessed. An account without an opening balance shows none.

The **drawer** (`drawer`, one row) has no typed balance. Its movements are the shift's own:

| Movement | When |
| --- | --- |
| Cash payments, cash refunds, sangrias and suprimentos | As recorded in the Caixa |
| Closing difference | Counted minus expected |
| Opening difference | New float minus the last count, minus transfers recorded between the two shifts |

While a shift is open, money leaves the drawer only through a `CashMovement`. A bill paid or a transfer made from the drawer creates that sangria and links to it. Only the sangria counts in the drawer. With the drawer closed, the entry names the shift it came after. An opening difference that nobody explained is shown, never hidden.

A payment by card or Pix with a deposit schedule enters an account through its `Settlement`. Without a schedule, it is taken as received on the spot, for its full amount.

## Bills

`Bill` is an obligation, to pay or to receive. `BillSplit` divides it among categories and cost centers, `BillInstallment` holds due dates, and `BillPayment` holds what was settled.

`settled` lowers the balance. Money moved = settled − discount + interest + fine. It comes from an entry or from a supplier credit. A discount can also settle part of a bill alone.

Creating a bill recognizes the expense. Paying it only moves money, except for interest, fines and discounts, which belong to the day of payment.

## Dates

| Date | Field | Affects |
| --- | --- | --- |
| Sale | `Payment.paidAt`, São Paulo day | Revenue, fees |
| Purchase or issue | `Bill.issuedOn` | Duplicate check, purchase reports |
| Competence | `Bill.competenceOn` | DRE, budgets, break-even |
| Due | `BillInstallment.dueOn` | Payables, projection |
| Payment or settlement | `FinanceEntry.on`, `Settlement.receivedOn` | Balances, cash flow |
| Bank reconciliation | `Reconciliation.createdAt` | Reconciled balance only |

Timestamps are stored in UTC. Business days are plain `date` values in America/Sao_Paulo.

## Result

| Line | Source |
| --- | --- |
| Product sales and delivery fees | Payments, split by the order's fee. Fiado sales included |
| Refunds | `OrderCorrection` |
| CMV | Stock consumption minus returns, losses, count differences. Plus expenses classified as direct cost |
| Variable | Provider fees, deposit shortfalls, courier pay per delivery, bills |
| Fixed and personnel | Bills by competence, drawer closing differences |
| Financial | Interest, fines, discounts, bills |
| Outside the result | Stock purchases, transfers, loan principal, owner movements, investments, balance adjustments |

A purchase of controlled ingredients is an asset until it is consumed. Expenses in ingredient categories entered by hand are direct costs at once, because they never enter the stock.

A bill split copies the category's name and classification. Later changes to a category do not touch it.

**Stock value** is a moving weighted average, as before: each receipt averages its price with the balance. The value on any day is the last movement of each ingredient up to it, `(before + delta) × unitCost`. A supplier return leaves at the average cost, and the credit follows the purchase price. The difference goes to stock adjustments.

## Discounts, rewards and cashback

Revenue comes from payments, so discounts already lower it. The DRE also shows them: `valor-descontos` in the gross, and one line per kind in the deductions, from `BenefitUse` on the day the order was settled. The two are equal, so net revenue does not change. Free products cost their ingredients in the CMV. Cashback counts when used, never when earned. What customers may still use is a promise, shown in Promoções → Resultados and never in the result.

## Product profitability

Two calculations, never mixed on a screen without a label:

| | Past sales | Today |
| --- | --- | --- |
| Where | `readSales` in `server/profit.ts` | `estimateCost` in `src/stock.ts` |
| Prices | The menu revision, iFood order or `OrderPricing` each order was accepted with | The published menu, by channel through `inChannel` |
| Cost | The stock movement of the order, shared among its lines by recipe quantity | Average cost in stock now |
| Used by | Produtos, product details, channels, alerts about the period, files | Estoque → Custos, options, the simulator, alerts about prices |

| Figure | Formula |
| --- | --- |
| Net sales | gross − discounts − refunds, without delivery fees |
| Cost | recorded + estimated, packaging included and also shown apart |
| Gross contribution | net sales − cost. Not net profit: fees, commissions, couriers, staff, rent and taxes stay out |
| Gross margin | gross contribution ÷ net sales. Null when a cost is missing or nothing was sold |
| Per unit | each of these ÷ units sold. The cost of canceled food weighs on the units that were sold |
| Contribution of orders (**Canais e pedidos**) | also takes off provider fees and couriers, and includes delivery fees |

- **Estimated cost**: the order has no movement for that ingredient, so today's average is used and marked. An ingredient with a cost of zero, or a product without a recipe, has an unknown cost, never a free one.
- **Margin of a group**: `knownMargin` uses only products with complete costs and says how much of the sales they are.
- **Channels and order types**: every product row is the sum of its cells (`ProductCell`). Costs are rounded once per product and its cells share that total, so filters, details, channels and files add up exactly. Provider fees belong to whole orders (`OrderGroup`) and are shown beside the channels, never shared among products.
- **iFood commission** (`ChannelFee`, `server/financial/commission.ts`): a percentage from a day on, charged on the items or on the items and the delivery fee, as the manager reads it on the iFood statement. Rows are only added, and of two with the same day the last one counts. Each order uses the rate of the day it was made, on what the customer paid and was not refunded, rounded once per order. `commissionOf` is the only place that works it out. Products share it by value, the part on the delivery fee stays with the order, and it is shown after the gross contribution, never inside it. Before the first rate it is unknown, never zero. The price-below-cost alert and the simulator use today's rate. **It never enters the DRE**, where the real bill goes to the category Comissão de aplicativos: both would count it twice.
- **Reconciliation**: product net sales + fees kept + orders without item prices = receipts − refunds. Product cost + ingredients of removed items = ingredients in **Canais e pedidos** = consumption in the CMV for the same orders, up to one centavo of rounding. The CMV counts by the day of consumption and the products by the day of the last payment, so the ends of a period may differ.

### Purchase prices

`server/financial/prices.ts`. The latest purchase of the period against the last one before it or, without one, the first inside it. A first purchase is no increase. One purchase is one price, however many deliveries it took, with its share of freight and discounts. A purchase given back whole is ignored. Prices are always in the ingredient's own unit, so units never mix.

Estimated impact = price difference × what accepted orders of the last 30 days of the period asked for. It assumes the same sales and today's production recipes. `boughtUse` opens dough and sauces into what was bought, and quantities come from the orders, so nothing counts at both levels. Batches have rows of their own, without an impact.

### Alerts

`attention` in `src/financial/profitability.ts`, over the last 30 days against the 30 before. One alert per kind, problems before opportunities, then by estimated money. A product may be in more than one, so amounts are never added up.

| Alert | Rule |
| --- | --- |
| Price below cost | Today's price in any channel under today's cost of the usual recipe, packaging included |
| Option below cost | It adds more cost than price. A free swap counts only when the whole product loses |
| Low margin | Under 30% (`lowMargin`) or a loss in the period's sales |
| Falling margin | 5 points or more, with 10 units or more in both periods |
| Dearer product | Cost per unit up by the limit in Configurações (10%), same minimum |
| Dearer ingredient | Purchase price up by the same limit |
| Sells well, leaves little | High sales in its category and up to 60% of its average contribution |
| Packaging | 10% or more of what pickups and deliveries brought in |
| Without cost, old cost | Unknown cost on something sold; no purchase or correction for 90 days |

### Menu groups

`classifyMenu` compares a product with its own category. High sales: at least 70% of the category's average units per product. High contribution: a unit leaves at least the category's average, in money. It needs 14 days, three products and ten units per product. Left out: unknown costs, products first sold less than 28 days before the end, and those off the menu. Suggestions only.

### Simulator

`src/financial/simulator.ts`, in the browser only: no request, nothing stored. Price for a margin = (cost + fixed) ÷ (1 − percentage − margin), rounded up to the centavo. Break-even is the same with a margin of zero. Hypothetical expenses weigh on both sides. Units that may be lost = volume − ⌈today's contribution ÷ new contribution per unit⌉, shown only when both are positive. It takes the typed volume as given and says nothing about demand.

### Losses

`server/financial/losses.ts` reads waste and spoilage at the average cost of the moment, as the CMV does. Counts and corrections stand apart. A loss belongs to an ingredient: nobody records which product it was for. The station is the one the recording screen shows today.

### Permissions

| Screen | Needs |
| --- | --- |
| Alerts, products, details, menu groups, their files | `finance.results` and `finance.costs` |
| Orders by channel, area, hour | `finance.results` |
| Purchase prices, losses, today's costs | `finance.costs` |
| Products in Gestão → Vendas | `reports.view`, with fees only for `payments.fees` |
| Estoque → Custos | `stock.manage` |

Files also need `finance.export`. The server checks all of it and refuses whoever is counting a drawer blind.

## Closed months

Closing a month stores its totals and refuses new financial records dated in it. Sales, shifts and provider deposits are never blocked. A later correction uses an open date, or a manager reopens the month. Reversing a record from a closed month is dated today. If a late deposit or refund changes a closed month, the screen shows the closed total beside the current one.

## Attachments

Files are stored in PostgreSQL (`FinanceFile`), whose data folder is inside `dataDirectory`. So a file and its record are saved together, every copy and restore includes both, updates keep them, and there is no path to traverse or folder to publish. The type is checked by content, the size by a configurable limit, and a SHA-256 digest is checked at each download. The backup format does not change. Files make every copy larger, so there is also a total limit.

## Who sees what

Permissions named `finance.*` are checked by the server on every route. Only Gerente has them after the update. Payroll categories are `restricted`: without `finance.personnel`, names and descriptions are withheld and the DRE says that the line is missing. Whoever is counting a drawer blind is refused every financial figure. No route is on the couriers' door.

## Limits of the design

- Orders paid online at iFood are outside revenue, as in the existing reports. No commission is worked out for them.
- The iFood commission is an estimate from the registered percentage. A payment fee for orders paid in its app, or a monthly fee, is not part of it.
- Order lines keep no price. It is worked out from the accepted menu revision and checked against the total.
- Per-shift drawer cash and accounts are in reais only.
- The database keeps no views, triggers or functions, because restores recreate only tables, enums and indexes.
