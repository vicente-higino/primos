# Family Restaurant Operations System — Project Plan

## Goal

Build one dependable system for a single family restaurant that receives and manages orders from the counter, cashier, self-service kiosk, WhatsApp, phone, and iFood; sends each item to the right preparation station; tracks service times and delivery; and keeps sales, cash, and stock in one place.

The operational core should run on a small on-site server and local network. External services still need internet: iFood and WhatsApp are hosted platforms, payment providers authorize transactions, and an automated phone agent needs a reachable phone service. When internet is down, staff should still be able to create and prepare local orders, while external channels show a clear disconnected/degraded state and sync when service returns.

## Design principles

1. **One order record:** every channel creates the same canonical order, with its source retained for reporting and support.
2. **Local-first operations:** menus, active orders, kitchen screens, cashier, and inventory remain available over the LAN during an internet outage.
3. **Human override:** staff can pause channels, edit/decline an order, move it between stations, reassign a driver, and correct stock or payment records with an audit trail.
4. **Never lose or duplicate an order:** durable local storage, idempotent channel imports, queued outbound updates, retries, and a visible exception list.
5. **Integrate through adapters:** keep provider-specific details out of the order, inventory, and cashier rules.
6. **Start with reliable workflows:** add conversational AI only after menu data and order handling are dependable.

## Scope

### Core modules

- **Menu and catalog:** products, options/modifiers, combos, prices by channel, availability, prep stations, recipes, and item-specific prep estimates.
- **Order hub:** dine-in/table, pickup, restaurant delivery, kiosk, WhatsApp, phone, and iFood orders with a shared lifecycle and event history.
- **Kitchen display system (KDS):** station queues for grill, fryer, drinks, packing, etc.; timers; priorities; bump/recall; allergy and modifier highlights; and completed-item coordination.
- **Cashier/POS:** open/close shifts, cash drawer, discounts, refunds/voids with permission, payment method, reconciliation, and receipts.
- **Delivery dispatch:** driver roster, assignment, pickup/hand-off state, delivery zones, promised times, and basic manual dispatch. Route suggestions can come later.
- **Inventory:** ingredients and packaged goods, recipes/BOM, receiving, waste, stock counts, low-stock alerts, and theoretical usage from sold items.
- **Manager view:** sales by channel, order volume, median and overdue preparation times, cancellations, stock variance, cashier close, and integration health.
- **Administration:** staff roles, audit log, backups, device status, menu publishing, and channel pause controls.

Kitchen displays should support a dedicated full-screen, touch-friendly station mode on a tablet or browser-connected monitor. Pair each KDS device to one station so it opens directly into that station's queue and cannot accidentally switch to another station during service.

Each sellable product should have a portioned recipe/BOM (for example, a single burger uses one patty and a double uses two). Customization groups should support defaults, removals, additions, and extras, with each option able to change both price and ingredient quantities. Aggregate demand from accepted, active orders into a live prep count (such as patties needed now); exclude canceled and completed orders and recalculate after edits. Keep this demand projection separate from the inventory consumption ledger so fulfillment and stock movements remain auditable and are not double-counted. Show the selected modifiers and substitutions on the relevant KDS tickets.

### Defer from the first release

- Fully autonomous voice ordering and complex AI substitutions.
- Multi-store support, loyalty, marketing campaigns, predictive purchasing, and advanced driver route optimization.
- Fully unattended cash handling. Cash counts and exceptions stay staff-confirmed.

## Suggested system shape

```text
Kiosk ─┐
Cashier├── Local web app / LAN ── On-site application server ── PostgreSQL
KDS ───┤                               │                         ├─ order/event history
Manager┘                               ├─ integration workers     ├─ catalog/recipes
                                       ├─ local job queue         ├─ stock/payments
                                       └─ receipt printer         └─ reports/backups
                                                │
                     Internet when available ──┼── iFood API
                                                ├── Meta WhatsApp Business Platform
                                                ├── payment/fiscal provider(s)
                                                └── phone/VoIP provider
```

Use a **modular monolith** initially: one deployable backend with clear modules and background workers, rather than many independently operated services. Make the clients browser-based and installable on kiosk/tablet/PC screens on the LAN. Use PostgreSQL for durable business records and Prisma ORM for typed data access and versioned schema migrations; reserve raw SQL for database-specific operations that need it. Keep an append-only order event/audit history and a transactional outbox/queue for messages that must eventually reach external services. Add a small UPS, wired Ethernet for server and fixed screens, Wi-Fi coverage for tablets, and a separate guest Wi-Fi network.

Connected screens should receive order and kitchen updates through an authenticated Server-Sent Events stream. Keep writes on the normal HTTP API, and reload an authoritative snapshot on connect/reconnect so a disconnected screen can recover events it missed.

Prefer a local polling worker for iFood where supported, so the restaurant server does not need an inbound public endpoint. For WhatsApp inbound messages and status callbacks, use a small secured public bridge or a provider-managed connector that forwards signed events to the local system; do not expose the whole restaurant LAN. Keep any bridge stateless and queue events locally for processing. Document which functions stop during internet loss.

## Order flow and kitchen routing

1. A channel adapter validates the request and maps it into the canonical order format.
2. The system checks menu version, options, opening status, delivery zone, and channel constraints. Unavailable or ambiguous requests go to staff review.
3. The order is durably saved and assigned an order number before it appears on the KDS.
4. Each line item is routed to one or more prep stations using the item's configured station and dependencies. For example, a burger can create grill and fries tickets, with a packing ticket released when both are ready.
5. Station screens sort by promised handoff time and prep duration, then show aging/overdue alerts. A manager can reprioritize during a rush.
6. When required items are ready, packing verifies the order, then the order moves to ready, pickup/driver handoff, and completed.
7. The cashier/payment and inventory ledgers receive linked events; channel status updates are queued and retried.

For the first version, “optimal route” should mean **correct station routing and a sensible make-line sequence**, not AI. Estimate station workload from active tickets and prep times. Later, tune batching and release timing using real order data. The restaurant should define station layout, dependencies, promised-time rules, and what constitutes “ready” before implementation.

## Channel plan

- **Counter/cashier:** implement first; staff enters orders and captures dine-in/pickup/delivery details.
- **Kiosk:** same catalog and order service with a simplified, accessible flow; take payment only through a supported payment terminal/provider.
- **iFood:** use the official integration path, map events/statuses carefully, reconcile cancellations and amendments, and go through the required developer onboarding/homologation. Make acceptance, pause, and failure states visible to staff.
- **WhatsApp:** begin with structured menus, buttons/lists, address and payment collection, and confirmation before order submission. Use approved WhatsApp Business Platform APIs and templates where required. Add free-form conversational interpretation only with explicit customer confirmation and a staff fallback.
- **Phone:** first use caller/agent-assisted order entry, then a voice agent that repeats items, options, address, total, and promised time and asks the customer to confirm. Always offer transfer to a person. Keep a typed transcript/order summary; recording needs a deliberate retention and notice policy.
- **Payments:** isolate provider/TEF/Pix integration behind a payment adapter. Do not store card numbers or security codes. Define an outage workflow with the payment provider and accountant; never claim a digital payment succeeded until confirmed.
- **Fiscal documents:** select a provider and validate the restaurant’s state, tax regime, and POS/payment requirements with its accountant before committing to cashier workflows. In São Paulo, NFC-e contingency rules are state-specific and should be implemented through a maintained fiscal integration, not improvised in the POS.

## iFood integration notes (researched 2026-12-20)

Nothing is connected to iFood. Milestone 31 has a local simulation; see `PROGRESS.md` for what is built. These notes come from search excerpts of iFood's official docs, not the full pages. Confirm them against the portal and a test order before writing code.

**Owner decisions**

- The restaurant's own couriers deliver iFood orders. Tracking iFood couriers is out of scope.
- Developer portal registration has not started.

**Registration**

- iFood requires a Professional account with a CNPJ that has a technology-related CNAE. A restaurant integrating its own system without one must request a release through the portal's Suporte tab ([create account](https://developer.ifood.com.br/en-US/docs/getting-started/first-steps/create-account/)).
- An account includes a test store and test app. Choose the Food category.
- Keep the client secret in the server's local settings, never in Git.

**Connection**

- Use a private "distributed" app, iFood's model for software installed at a store. It has no webhook, so it needs no public endpoint ([create app](https://developer.ifood.com.br/pt-BR/docs/getting-started/first-steps/create-app/)).
- A manager, preferably the "Dono", authorizes the app in the Portal do Parceiro. Removing that user stops the integration ([merchant workflow](https://developer.ifood.com.br/pt-BR/docs/guides/merchant/workflow/)).
- Poll every 30 seconds, which also keeps the store online. Polling more often can get the app blocked ([polling](https://developer.ifood.com.br/pt-BR/docs/guides/modules/events/polling-overview/)).
- Save each event before acknowledging it and discard repeats by event ID ([best practices](https://developer.ifood.com.br/en-US/docs/getting-started/documentation/best-practices/)).
- Renew tokens from the returned `expiresIn`; the docs give conflicting lifetimes ([authentication](https://developer.ifood.com.br/en-US/docs/guides/authentication/)).

**Approval requirements**

- Order and Events are the required modules. Catalog sync is optional and approved separately. The app must be complete before review ([order homologation](https://developer.ifood.com.br/en-US/docs/food/guides/modules/order/homologation)).
- Confirm orders within 8 minutes or they are canceled automatically. For scheduled orders, the clock starts at the preparation time.
- Show card brand, change, coupons and who pays for them, item notes, CPF/CNPJ and pickup code. Use iFood's own cancellation reasons.
- Answer cancellation disputes before their deadline, or iFood applies its automatic action ([negotiation](https://developer.ifood.com.br/en-US/docs/food/guides/modules/order/handshake-platform)).

**Own-courier delivery**

| Local step | Sent to iFood |
|---|---|
| Staff accept the order | Confirm |
| Packing finishes, order is `ready` | `readyToPickup`, required before dispatch |
| Courier departs (`dispatched`) | `dispatch` with `deliveredBy: MERCHANT` |
| Courier records `delivered` | Possibly a delivery code; iFood otherwise concludes the order itself |

Assignment, failed attempts and returns have no equivalent found so far and stay local ([order workflow](https://developer.ifood.com.br/en-US/docs/food/guides/modules/order/workflow)).

**Gaps found during research** (covered by the simulation unless `PROGRESS.md` says otherwise)

- iFood order ID, saved events and a persistent queue that sends updates in order. An internet drop must not stop couriers leaving.
- An "awaiting acceptance" step with a countdown before `new`.
- iFood's totals, discounts and delivery fee kept as received instead of recalculated from the local menu and areas.
- Product mapping, with a visible alert for unmapped items.
- Payments made through iFood kept out of the cash drawer. Prepaid departures currently require a receipt recorded in a Caixa shift.
- The amount to collect at the door, which may be lower than the order value when coupons apply.
- The phone localizer on the courier's delivery slip.

**Open questions for the test store**

- Whether own-courier deliveries must validate a customer code. If so, add it to **Registrar entrega**.
- Whether ready and dispatch use `POST` or `PUT`; the docs disagree.
- The full order payload, including payments and discounts.
- Cancellation disputes: event codes, response time, whether refusing needs a reason, and partial refunds or other counter-offers. The simulation covers whole-order cancellations only and invents a 5-minute deadline.
- How a refused cancellation request is reported, and whether an order can change after it is placed. The simulation assumes both arrive as events. iFood's documentation pages refuse automated reading, so none of this has been checked.

**Order of work**

1. Owner registers on the portal and requests the CNAE release if needed.
2. Build the adapter against a labeled simulated iFood.
3. Switch to the test store, settle the open questions and request approval.
4. Consider price and availability sync.

## Delivery, inventory, and money rules

- Driver dispatch starts as a manual assignment board with driver availability, promised time, and delivery status. Track cash collected by driver separately and reconcile it on return.
- Inventory should be recipe-based: each sale can deduct theoretical ingredient quantities; receiving, waste, staff meals, and physical counts are explicit stock movements. Show theoretical versus counted stock rather than silently forcing counts to match.
- Cash shifts record opening float, cash sales, withdrawals, refunds, and closing count. Corrections require a reason and are auditable.
- Keep order totals, payment transactions, fiscal documents, and stock movements linked but separately recorded; a cancellation/refund should not erase history.

## Reliability, security, and recovery

- Local server is the source of truth for in-store activity; every device reconnects to it over the LAN.
- Use database transactions for order creation and stock/payment side effects; use idempotency keys and retry-safe integrations to avoid duplicate imports or messages.
- Show a prominent health panel: server, database, internet, iFood, WhatsApp, payment, fiscal service, printer, and KDS connectivity.
- Provide encrypted automatic backups to a device separate from the server, plus an off-site encrypted copy when internet is available. Test restores before launch and periodically.
- Use staff accounts, role-based access, individual PIN/badge login at shared stations, encrypted secrets, least-privilege integration credentials, automatic screen locking, and an audit log.
- Keep only customer data needed to fulfill orders and meet legal/accounting obligations; set retention/deletion rules and access controls. Have a Brazilian privacy professional/accountant review the customer data and call-handling policy.
- Create printed/manual fallback steps for internet, server, power, printer, payment, and fiscal-service outages. A UPS protects graceful shutdown, not indefinite service.

## Delivery roadmap

Each phase should be used during real service before the next major dependency is added.

### Phase 0 — Map the restaurant (1–2 weeks)

Document channels, menu/options, prep stations and dependencies, table/pickup/delivery flow, order-time targets, busiest periods, staff roles, payment terminals, printer needs, inventory units/recipes, delivery zones, current iFood setup, internet/power/network, and fiscal/accounting requirements. Observe a lunch or dinner rush and note exceptions.

**Exit:** approved workflow diagrams, menu data template, hardware inventory, and a prioritized first-release scope.

### Phase 1 — Operational backbone (3–5 weeks)

Build catalog, cashier/manual order entry, canonical order lifecycle, order history, KDS by station, manual status updates, basic receipts, users/roles, and manager channel pause controls. Run first on a local server and LAN.

**Exit:** one shift can be run from the system, orders do not disappear on screen refresh/reboot, and staff can recover from common mistakes.

### Phase 2 — Cash, times, and stock (2–4 weeks)

Add shift close/reconciliation, payment recording and one supported terminal/provider, preparation timers and reports, recipes/ingredient units, receiving, waste, and stock counts. Add backup/restore and outage procedures.

**Exit:** daily sales and cash can be reconciled; stock movements are traceable; restore has been rehearsed.

### Phase 3 — Customer and marketplace channels (3–6+ weeks, external approval dependent)

Add kiosk; official iFood connector; WhatsApp structured ordering; integration queues, duplicate protection, exception dashboard, and outage/reconnect reconciliation. Pilot one channel at a time.

**Exit:** each channel can be paused safely, incoming changes/cancellations are reflected, and staff know how to handle failures.

### Phase 4 — Delivery and phone ordering (3–6 weeks)

Add driver board, delivery handoff and cash reconciliation, then phone agent-assisted ordering. Pilot voice automation only after menu variants and confirmation handling work reliably.

**Exit:** dispatch is auditable, the customer confirms a phone order before submission, and calls can reach a person.

### Phase 5 — Tune and expand

Measure prep-time percentiles by station and channel, improve order release/batching, consider route suggestions, purchasing forecasts, and multi-location support only if the first site is stable.

Timeline ranges are directional for a small focused team and exclude hardware procurement, provider onboarding, fiscal setup, and iFood homologation delays.

## First pilot success measures

- Every incoming order appears once, with source, timestamp, and current status.
- Median and 90th-percentile time from acceptance to ready, by station and channel.
- Late orders and time spent waiting at each station.
- Order edits, cancellations, refunds, and channel-sync exceptions.
- Cash discrepancy at shift close and variance between theoretical and counted stock.
- Recovery time after loss of internet, server restart, or a disconnected kitchen screen.
- Staff feedback after a real rush; target fewer missed tickets and less time spent re-entering orders.

## Decisions to make before development

1. Is the first release for one restaurant location only?
2. Which city/state, legal business entity, tax regime, and accountant-approved fiscal flow apply?
3. Roughly how many orders per day and how many prep stations, cashier points, kiosks, and drivers?
4. Which payment terminal/Pix provider and receipt/fiscal hardware are already used?
5. Should the first release replace the current POS or coexist with it during a pilot?
6. What should be allowed when the internet is down: local orders only, cash sales, and/or queued WhatsApp orders? iFood and online payment availability cannot be guaranteed offline.
7. For WhatsApp and phone, do you want guided ordering with buttons first, or an AI voice/chat experience as an early priority?

## Official integration references

- [iFood Developer portal](https://developer.ifood.com.br/en-US/) — onboarding and homologation requirements.
- [iFood order events](https://developer.ifood.com.br/en-US/docs/food/guides/modules/order/events) — order lifecycle and delivery events.
- [iFood integration best practices](https://developer.ifood.com.br/en-US/docs/getting-started/documentation/best-practices) — retries, monitoring, rate limits, and fault handling.
- [Meta WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview) and [interactive messages](https://developers.facebook.com/docs/whatsapp/guides/interactive-messages) — messaging APIs and supported structured interactions.
- [Meta WhatsApp webhooks](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-whatsapp/) — inbound events and webhook operation.
- [São Paulo NFC-e contingency guidance](https://portal.fazenda.sp.gov.br/servicos/nfce/Paginas/Conting%C3%AAncia.aspx) — confirm the current local fiscal procedure with the accountant and chosen provider.

