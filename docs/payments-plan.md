# Configurable payments: design and checkpoint

Status 2026-12-22: code read and design chosen. **No schema, server or screen code is written yet.** Nothing here is approved policy beyond the owner's request.

## Where the three methods are hardcoded

- Database: enums `Method` (`Payment.method`, `OrderCorrection.method`, `Order.preferredMethod`) and `Collection` (`Delivery.collection`); the `valid_payment` check.
- Server: `balance.ts`, `cash.ts`, `orders.ts` (`payOnCreate`, `sameOrder`, `correctOrder`), `receipts.ts`, `delivery.ts`, `finance.ts`, `manager.ts` (`dailySales`), `exports.ts`, `printing/tickets.ts`, `http/common.ts` (`method`, used by orders, drafts, guide, settlement and the iFood provider), `messaging/guide.ts`, `messaging/ai/checkout.ts`, `ifood/intake.ts`, `ifood/simulator.ts`.
- Client: `cash.ts`, `delivery.ts`, `orderDetails.ts`, `finance.ts`, `manager.ts`, `guide.ts`, `marketplace.ts`, `CashBoard`, `ShiftStatement`, `DeliveryFields`, `DeliveryBoard`, `CourierScreen`, `OrderCorrection`, `OrdersBoard`, `ThermalPrint`, `FinancePanel`, `ManagerPanel`, `GuidedOrder`, `MessageAssist`, `IfoodBoard`. `savedView.ts` keeps the collection for couriers without signal and will need the method names too.

## Design

- **Methods are rows with text IDs**, converted from the enums as `202612210023_stations` did. `cash`, `pix` and `card` keep their IDs, so history, drafts and old copies stay valid. `prepaid` is reserved. Drop `valid_payment` before the enum and add it again. Never name the `public` schema.
- **Category is a fixed enum**, apart from the name. Only `cash` may have the cash category and only `fiado` the customer credit one, both enforced by checks, so existing `=== "cash"` drawer rules stay right.
- **Seeds**: Dinheiro, Pix and Cartão active as today. Crédito, Débito and Fiado inactive. One action, "Separar crédito e débito", turns on the first two and turns off Cartão.
- **Payment snapshots**: category, names, terminal, account, applied fee, fee, net and settlement date. Old rows get only category and name; their fee stays null, meaning unknown, never zero.
- **Fee rules are append-only** with an effective date, per method and optionally per terminal. The terminal's rule wins whole. Percentage part rounds half up to centavos, then the fixed part is added, capped at the amount. No rule means no fee and no receivable.
- **Settlement dates** use calendar or bank business days (weekends and national holidays).
- **Receivables are derived** from payments with a settlement date. A reconciliation groups payments of one account; a partial unique index stops a payment being settled twice. Differences are corrected with audited adjustments or by undoing the reconciliation. A settled payment cannot be reversed first.
- **Split payments**: `pay` takes an amount up to the balance and commits each part when it is received. Courier settlement may record a method other than the planned one only when the request names the planned one.
- **Fiado**: account per customer plus a signed ledger, checked under a row lock. Repayments are payments without an order, so `Payment.orderId` becomes nullable and sales reports must leave them out.
- **Cortesia**: its own table, never a payment, so no money total can include it. The balance due subtracts it.
- **New permissions**: manage methods, view fees, reconcile, view credit, manage credit, authorize courtesies (with the existing PIN approval).
- **Adapters**: interfaces and an in-memory simulator only.

## Found while reading

- The blind count is only hidden on screen. `drawer()` in `server/cash.ts` still returns `expected` and the cash total to staff without `cash.allShifts`. Hide both on the server, and check Hoje, Financeiro and exports for the same person.
- Courier settlement sums use the order total, not the balance, so they need changing once partial payments reach deliveries.

## Next action

Write the Milestone 1 migration and a before-and-after totals test on fictional data from the three-method schema. The worktree still needs its packages linked one by one (not `.tmp`), a generated Prisma client and a fresh `verify_*` database.
