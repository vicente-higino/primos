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

## Closed months

Closing a month stores its totals and refuses new financial records dated in it. Sales, shifts and provider deposits are never blocked. A later correction uses an open date, or a manager reopens the month. Reversing a record from a closed month is dated today. If a late deposit or refund changes a closed month, the screen shows the closed total beside the current one.

## Attachments

Files are stored in PostgreSQL (`FinanceFile`), whose data folder is inside `dataDirectory`. So a file and its record are saved together, every copy and restore includes both, updates keep them, and there is no path to traverse or folder to publish. The type is checked by content, the size by a configurable limit, and a SHA-256 digest is checked at each download. The backup format does not change. Files make every copy larger, so there is also a total limit.

## Who sees what

Permissions named `finance.*` are checked by the server on every route. Only Gerente has them after the update. Payroll categories are `restricted`: without `finance.personnel`, names and descriptions are withheld and the DRE says that the line is missing. Whoever is counting a drawer blind is refused every financial figure. No route is on the couriers' door.

## Limits of the design

- Orders paid online at iFood are outside revenue, as in the existing reports.
- Per-shift drawer cash and accounts are in reais only.
- The database keeps no views, triggers or functions, because restores recreate only tables, enums and indexes.
