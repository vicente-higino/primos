# Prototype progress

## Current roadmap

**Overnight session 2026-12-19: Milestone 46 steps 1–3 (Gestão → Tempos, data-quality flags, measured-time hints in Cardápio and Áreas) are built and browser-checked on test data. The owner should review Tempos with real orders and the provisional defaults recorded under Milestone 46.** **Milestone 43 (Ingredientes tab with availability) is software verified and its migration is applied to the restaurant database. Restart the API to use it.** **Milestone 42 (ingredient catalog and merged pizza toppings) is software verified and its migration is applied to the restaurant database. The next API start adds the one-time menu upgrade revision.** **Milestone 41 (delivery customer lookup and saving) is software verified.** Restart the API, then review it on the real Delivery and Caixa screens. Milestones 39 (manager-defined roles) and 40 (counter PIN approval) are software verified and their migrations are applied to the restaurant database.** Restart the API, then review Funções and the approval flow in a browser and on site. Milestone 38 (Tailwind CSS 4 and MUI interface) is migrated and awaits operator review on real cashier, kitchen and phone screens. Milestones 35–37 are software verified and await on-site operator review of address entry and delivery entrances. Milestones 26, 25, 27 and 24 are software verified. Milestones 28–34 and 14 remain on hold for owner review. Milestone 46 (times from real order data) is planned and waits for the owner's answers to its open questions. Milestone 47 (Google Maps fallback for missing house numbers) works with the owner’s key and stays off where no key is set. Physical restaurant Wi-Fi testing remains open.

### Earlier milestones

- [x] Initialize Git repository.
- [x] Add a React + TypeScript + Vite app in `app/`.
- [x] Define the first order and station workflow.
- [x] Build the local order board and entry form.
- [x] Add kitchen station views and order-time indicators.
- [x] Add a local HTTP API and SQLite-backed order records.
- [x] Store one demo fixture in JSON and seed the API; start the API and Vite with `npm run dev`.
- [x] Connect browser screens to the API and remove browser order storage.
- [x] Require a paired device token for order API routes.
- [x] Add schema-versioned migrations and a terminal pairing code.
- [x] Serve the built interface and API from one local process.
- [x] Require TLS files for non-loopback binding.
- [x] Add command-line inspection and revocation for paired devices.
- [x] Track kitchen station tickets separately from the overall order.
- [x] Gate Packing until the other routed stations finish.
- [x] Move an order to ready only after all station tickets are ready.
- [x] Convert the API, dev runner, and device CLI to TypeScript with strict server type-checking.
- [x] Replace unsupported SQLite transaction calls with explicit atomic transactions.
- [x] Add inventory in a separate milestone. Provider integrations remain deferred.

### Milestone 10 — PostgreSQL cutover (complete)

- [x] Replace the prototype's SQLite persistence with the PostgreSQL architecture specified in `RESTAURANT_SYSTEM_PLAN.md`.
- [x] Preserve existing runtime data while migrating orders, order lines, devices, order events, station tickets, and station events.
- [x] Adopt Prisma ORM with versioned PostgreSQL migrations.
- [x] Configure local PostgreSQL through DATABASE_URL and ignore credentials.
- [x] Keep the current API and browser order contract working over PostgreSQL.
- [x] Use parameterized ORM operations by default; keep any necessary raw SQL narrowly scoped and documented.
- [x] Document local setup and check build, lint, migration status and imported reads.
- [x] Verify API writes, concurrent kitchen transitions, pairing, revocation and demo reset in a separate demo database.

### Milestone 11 — Live order updates (complete)

- [x] Add an authenticated SSE endpoint that notifies connected screens about order and kitchen-ticket changes.
- [x] Replace five-second client polling with event-driven refreshes while retaining snapshot reload on connect/reconnect so missed events are recovered.
- [x] Handle heartbeats, disconnects, reconnects, and multiple connected devices; keep order mutations on the existing HTTP API.
- [x] Verify order create, status, station-ticket, and demo-reset updates arrive on other connected screens.

### Milestone 12 — Dedicated KDS station screens

- [x] Add a full-screen, touch-friendly kitchen display mode for tablets and browser-connected monitors.
- [x] Pair each KDS device with a specific station and keep its queue locked to that station across reloads.
- [x] Show actionable station tickets with clear timers, priorities, modifiers, and Start/Ready actions.
- [x] Use SSE updates from Milestone 11 and recover the queue after reconnects.

- [x] Verify station isolation, timers, Packing, reload and reconnect in separate browser sessions.
- [ ] Repeat on physical kitchen screens and restaurant Wi-Fi before rollout.

### Milestone 13 — Recipes, modifiers, and live ingredient demand (software verified)

- [x] Define each product's base recipe as ingredient quantities with explicit units and portion sizes.
- [x] Support customization groups and options such as remove, add, and extra; map each choice to recipe and price changes.
- [x] Roll up required ingredient quantities from accepted, active orders (for example, 14 patties needed now); exclude canceled and completed orders.
- [x] Show customizations clearly on KDS tickets and update demand totals when orders change.
- [x] Keep active demand separate from the inventory consumption ledger so order edits/cancellations do not create duplicate stock movements.

- [x] Replace the seven-item prototype with the 29 visible iFood products and use the same catalog in order entry and the API.
- [ ] Confirm portion weights, in-store pricing, repeated extras and inferred station assignments with the restaurant. Recheck demand when cancellation and inventory posting are introduced.

### Menu management

- [x] Use Prisma Migrate to store the menu in PostgreSQL with stable product and option IDs. Import the current 29 products once, preserving existing orders and subsequent menu edits.
- [x] Add a Portuguese editor for simple products, categories, availability, archiving, channel prices and prep times.
- [x] Add combo composition and creation of new modifier groups.
- [x] Edit base recipes, quantities, units, primary station and existing option prices, including pizza halves.
- [x] Edit required choices, option ingredients, secondary routing and selection limits.
- [x] Load the published menu from the local API. Use it for server-side validation, pricing, routing and demand. Remove runtime dependencies on hardcoded menu data.
- [x] Preview and publish versioned changes, record revisions and notify screens via SSE. Require review of stale carts and preserve accepted orders’ prices, recipes and tickets.
- [x] Verify price changes, sold-out status and new products across independent desktop and phone-sized browser sessions without restarting.
- [x] Exercise a phone-sized browser on the private LAN listener with external browser requests blocked. Verify live publication, combo order entry, routing, demand and sold-out propagation.

### Pre-rollout device check

- [ ] Repeat on the physical PC and phone over restaurant Wi-Fi with external internet disconnected.

### Order management and kitchen supervision

- [x] Prioritize actionable tickets by deadline, defer blocked packing and exclude finished prep from ingredient demand. All 9 Node tests passed.
- [x] Make **Pedidos** the attendant view for order entry, customer details, totals, fulfillment status and finalizing ready orders. Show station progress read-only. Move preparation controls and ingredient demand to the kitchen views.
- [x] Make **Cozinha** the supervisor view across all stations. Show workload, bottlenecks, overdue tickets, preparation priorities, timing, modifiers and ingredient demand. Allow starting and completing station tasks. Hide prices, order entry and finalization.
- [x] Keep **KDS** locked to one station with its own queue and local demand. Preserve server-side station restrictions and Packing dependencies.
- [x] Verify the same order across three screens from entry through preparation to handoff. Check live updates, reconnects and the controls visible on each screen.

### Milestone 17 — Staff roles and cashier workflows

- [x] Add account tooling and an additive Prisma migration for staff, audit fields, shifts and payments.
- [x] Require staff sign-in on general devices and restrict actions by role. Preserve separate KDS pairing.
- [x] Open, reconcile and close a drawer. Record manual payments against accepted totals and require payment for handoff.
- [x] Verify permissions, concurrency, financial totals, restart persistence and UI workflows.

### Milestone 18 — Cashier corrections and history

- [x] Preserve original payments and order events. Add manager reversal, withdrawal and deposit APIs, net drawer totals and scoped history.
- [x] Add correction forms and a read-only shift history browser.
- [x] Verify permissions, balancing, re-payment, races, restart and existing workflows. Deploy the verified migration.

### Milestone 19 — Manager panel (Painel do gerente)

- [x] Add manager-only APIs, daily receipt totals, public session IDs and a durable log for access changes.

- [x] Show daily sales by payment method, open orders, overdue kitchen tickets and current drawer status.
- [x] Let managers review shift history, discrepancies, reversals, withdrawals and adjustments using the records from Milestone 18. Link each entry to its operator and timestamp.
- [x] Manage staff accounts, roles and paired devices, including session and device revocation. Record who made each change.
- [x] Enforce manager access on the server. Verify that other roles and KDS devices cannot access the panel or its API, and reconcile displayed totals against the cashier history.

### Milestone 20 — Delivery and motoboy dispatch (Entregas)

Scope for the restaurant's own delivery team

- [x] Add dispatch and courier tables, role checks, order locking, delivery events and cashier settlement guards.

- [x] Capture the customer's phone, delivery address, reference point, delivery fee and promised arrival time in Pedidos. Include the fee in the order total.
- [x] Show preparation progress and late deliveries in Entregas. Assign or reassign a motoboy and record departure only after Embalagem finishes.
- [x] Track dispatch, delivery, failed attempts and returns separately from kitchen status. Record the operator, courier, time and reason for exceptions.
- [x] Distinguish prepaid orders from payment on delivery. Track change and money collected by each courier, reconcile with Caixa and prevent duplicate payments.
- [x] Verify prepaid, cash-on-delivery and failed deliveries across Pedidos, Cozinha, Entregas and Caixa, including reconnects and restart recovery. Keep dispatch usable on-site without external provider integrations.

### Milestone 21 — Touch-friendly order entry (Novo pedido)

- [x] Rework the entire order flow for dine-in, pickup and delivery across all order channels. Use a full-screen workspace with the menu and cart side by side on wide displays and an easily reachable cart on phones.
- [x] Make frequent actions easy to tap. Target at least 48 × 48 CSS pixels, separate neighboring controls, show selected and disabled states clearly and preserve keyboard navigation and visible focus.
- [x] Make it easy to choose a channel and order type, enter customer details, browse categories, search products and adjust quantities. Use appropriate mobile keyboards for phone numbers, fees, arrival time and change.
- [x] Provide large, labeled controls for required choices, combos, pizza halves, ingredient removals, extras and kitchen notes. Show price changes, selection limits and missing choices next to the relevant item.
- [x] Keep the total and submit action reachable without covering fields or the last cart item. Support reviewing and editing separate versions of the same product, recovering from accidental removal and preventing duplicate submissions.
- [x] Verify complete orders with phone, tablet and cashier touch emulation, including portrait and landscape, reduced viewport height for the on-screen keyboard, rapid taps, unavailable products and reconnects. Check totals, delivery fees and KDS instructions against the submitted order.

- [ ] Follow up on site with physical touchscreens, native mobile keyboards and restaurant Wi-Fi.

### Milestone 22 — Dedicated order stations (Caixa, Delivery and Totem)

- [x] Extend device pairing with three dedicated full-screen modes. Like a KDS, each device opens directly into its assigned workflow after reload or restart, without general dashboard tabs. Keep general staff screens and existing kitchen assignments available. Require manager authorization to change modes.
- [x] **Caixa** — Let staff take counter orders, customize items, choose dine-in, pickup or delivery, find unpaid orders, record payments and change, and manage the current shift. Return to the counter screen after each sale.
- [x] **Delivery** — Open directly into delivery order entry with phone, address, reference, fee, arrival estimate and payment or change details. Show the delivery queue, kitchen progress, courier assignment, dispatch and collection status on the same station.
- [x] **Totem de autoatendimento** — Let customers choose dine-in or pickup, browse and customize items, review the total and confirm once. Use kiosk pricing and show an order number with instructions to pay at Caixa. Keep the order unpaid until staff record payment. Clear customer data after completion, cancellation or inactivity.
- [x] Enforce device permissions on the server. Require staff login for Caixa and Delivery, and restrict Totem to the public menu and its own order submission and confirmation. Block access to other orders, staff controls and private data.
- [x] Use the same local orders, menu, pricing rules, kitchen routing and live updates across all devices. Verify concurrent orders, KDS instructions, payment reconciliation, reconnects, duplicate prevention, kiosk privacy and station reassignment with emulated touch displays.

### Milestone 23 — Touch-friendly controls across the remaining screens

- [x] Rework device pairing, staff login, navigation, filters, dialogs and error recovery for touch.
- [x] Make order lookup and handoff in Pedidos, station filters in Cozinha, KDS ticket actions and ingredient demand easy to use during a rush.
- [x] Improve payment, shift history, corrections and closing in Caixa, plus dispatch, courier management and settlement in Entregas. Separate frequent actions from reversals and other high-impact controls.
- [x] Adapt Cardápio and Gestão for smaller screens, including recipes, option groups, combos, routing, reports, staff accounts and paired devices.
- [x] Review Novo pedido and the dedicated stations from Milestones 21 and 22 for remaining gaps. Apply the same touch standards to shared components without disrupting working flows.
- [x] Verify representative tasks in portrait and landscape on phone, tablet and cashier layouts. Check 48 × 48 CSS pixel targets, spacing, keyboard focus, on-screen keyboard clearance, long lists, rapid taps and visible feedback. Record physical-device results separately from emulation.

- [ ] Check tap comfort, native keyboards and Wi-Fi on the restaurant’s physical devices.

### Milestone 26 — Order editing, cancellations and refunds (software verified)

- [x] Let authorized staff correct items, quantities and customizations or cancel an order. Show the revised total before confirmation and notify affected kitchen and delivery stations.
- [x] Record reasons, staff attribution and before-and-after totals. Reconcile manual refunds with Caixa and preserve the original payment history.

### Milestone 25 — Delivery areas, fees and time estimates (Áreas de entrega) (software verified)

- [x] Let managers set the restaurant's default delivery fee in reais and default time to arrival in minutes.
- [x] Let managers draw, name, edit and disable delivery areas on a map. Each area can override the fee and time independently or use the restaurant defaults.
- [x] In Pedidos, match the delivery location to an area and show the selected area, fee, estimated arrival and updated total before submission. Flag ambiguous or out-of-area locations for review.
- [x] Keep saved areas and defaults available on-site for manual selection when maps or address lookup are offline. Preserve the accepted fee and promised arrival on existing orders when settings change.
- [x] Verify default and area-specific pricing, boundary addresses, offline selection and reconciliation with Caixa.

### Milestone 27 — Customer database and order history (software verified)

- [x] Find returning customers by name or phone, maintain delivery addresses and review previous orders.
- [x] Let staff start a new order from a previous one and review current prices, customizations and availability before submitting.

### Milestone 24 — Inventory management (Estoque) (software verified)

- [x] Register ingredients, units, costs, minimum stock, suppliers, purchases and receipts.
- [x] Track available and reserved stock. Calculate consumption from recipes and customizations, accounting for edits and cancellations.
- [x] Alert staff to low stock and automatically mark products unavailable when ingredients run out.
- [x] Record waste, spoilage and manual adjustments. Reconcile physical counts and report discrepancies.
- [x] Calculate product costs and estimated profit margins.

### Milestone 36 — Hono server and Zod 4 validation (software verified)

Replace manual HTTP dispatch and unchecked request casts in `app/server/index.ts`. Keep Node.js 26, the React client, Prisma, PostgreSQL and existing API contracts. No database migration is expected. See the [HTTP inventory](app/server/http/README.md).

1. [x] **Capture current behavior.** Inventory methods, paths, request headers, bodies, query strings, response shapes, status codes and permissions using the server, `app/src/api.ts` and terminal rules. Record public, paired, KDS, kiosk, cashier, delivery and staff access separately. Keep changes to development binding and TLS independent from the routing work.
2. [x] **Introduce Hono on Node.** Check compatible stable versions of `hono`, `@hono/node-server` and `zod@4` and commit the lockfile. Export an app factory from `app/server/http/app.ts` without opening sockets. Keep startup, static GET/HEAD, TLS, the private phone listener, SSE and shutdown in Node initially. Route only GET /api/health through the adapter first. Assign each request to exactly one handler before reading its body. Roll back one route group by restoring its previous handler in Git.
3. [x] **Centralize request handling.** Preserve the actual socket peer checks, pairing and login throttles, device authentication, session expiry, station and terminal restrictions and role checks in their current order. Pass verified identities through typed Hono context. Keep protected routes denied by default. Preserve the 1,000,000-byte streamed body limit, Portuguese error messages and existing 401/403/404/409/428/429/503 behavior. Never log request secrets or expose raw validation errors.
4. [x] **Add Zod 4 schemas per route group.** Parse unknown bodies, path parameters and query values once with `safeParse`. Pass parsed output to typed handlers. Use discriminated unions for action commands, explicit unknown-field policies and precise decimal-string validation for reais. Preserve optional versus null fields, order revisions, option keys and client compatibility with `app/src/domain.ts`. Keep authorization, current menu pricing, stock checks, packing, payment and refund rules inside existing services and transactions.
5. [x] **Move routes in reviewable commits.** Start with pairing and sessions, then queue and order reads, menu, customers and areas, order creation and station/status changes, dispatch, cash and corrections, inventory, management and guarded demo reset. Remove each superseded validator only after checking parity. Keep a single shared Prisma client and emit live changes only after commit.
6. [x] **Finish streaming and cutover.** Preserve the authenticated /api/events stream, heartbeat, revocation, disconnect cleanup, snapshot reload and customer-free notifications. Verify real socket behavior for both listeners, static asset handling and shutdown before retiring the legacy dispatcher. Update README.md and AGENTS.md to match the final structure.

**Verification plan** — When verification is requested, compare old and new responses using isolated fixtures, Hono CLI or `app.request()` for handler checks and actual listeners for network checks. Cover malformed, oversized and stale submissions, denied device/role combinations, duplicate writes, concurrent kitchen and cash operations, SSE reconnects, PostgreSQL reporting boundaries and existing browser workflows. Use disposable databases and record outcomes per phase.

References for implementation include the [Hono Node adapter](https://hono.dev/docs/getting-started/nodejs), [Hono agent guidance](https://hono.dev/docs/agents/), [Zod parsing and type inference](https://zod.dev/basics) and [Zod skill](https://github.com/anivar/zod-skill).

### Milestone 35 — Offline maps and delivery order entry (software verified)

- [x] Replace the fixed Jardim América map with MapLibre GL JS and locally hosted vector tiles covering metropolitan Rio de Janeiro. Load tiles as users pan and zoom. Bundle styles, fonts, icons and attribution locally. Include streets, buildings, parks, waterways and landmarks where data permits. Document map data imports and updates.
- [x] Build a local address index for search and reverse geocoding. Keep customer addresses and coordinates on the restaurant network. Support accent-insensitive search and distinguish duplicate street names by neighborhood and municipality.
- [x] Rework **Novo pedido** and **Editar pedido → Dados** across Pedidos, Caixa and Delivery, including dedicated terminals. Show the address and map together with touch-friendly controls. Reuse the map for managing delivery areas.
- [x] **Map to address** — Tapping the map or moving the pin fills the street, neighborhood and municipality. Suggest the house number only when supported by the data. Flag approximate matches and let staff confirm or correct the address, number, complement and reference.
- [x] **Address to map** — Typing an address offers local matches. Selecting one centers the map and moves the pin. Refine the pin when the number changes. Clear stale coordinates when the street changes, ignore outdated search results and preserve manually entered complements and references.
- [x] Recalculate the delivery area, fee, ETA, total and cash change after either input changes. Flag overlaps, addresses outside coverage and conflicts with a manual fee or promised time before saving. Keep manual entry and area selection available if a match is missing.
- [x] Preserve existing area boundaries, rates, saved profiles and historical orders. Save the confirmed address and coordinates together. Reopening or repeating an order must show the correct location without silently changing the original.
- [x] Verify both directions in Chrome phone, tablet and PC layouts with external network requests blocked. Pan beyond the old map, check ambiguous and missing addresses, cross a fee boundary, save and reopen on another device, and confirm delivery details stay off kitchen screens.

### Milestone 37 — House numbers and delivery entrances (software verified)

Pedidos, Caixa and Delivery share the same offline address editor. Jardim América has only one mapped number in this extract. Use manual placement and save numbered gates locally. Physical devices and real-world accuracy still need on-site review.

- [x] Extend the local import and lookup to retain available numbered buildings, entrances and address ranges. Assess coverage around the restaurant and document source limitations. Keep customer addresses and searches on the restaurant network.
- [x] Locate a selected street and house number within its neighborhood and municipality. Where explicit source ranges support interpolation, offer an estimated position with a clear label and confirmation. Keep manual placement available when a number is missing or ambiguous.
- [x] Support numbers with suffixes, such as 12A, and addresses marked sem número. Keep number, complement and reference separate when editing, reopening and repeating an order. Preserve existing free-text addresses during any structured-data migration.
- [x] Let authorized staff save and correct a confirmed delivery entrance for reuse by street, number and locality. Store these confirmations locally, audit changes and preserve them across map imports. Keep private locations out of public base tiles and kitchen screens.
- [x] Display available house numbers at close zoom with touch-friendly selection of an entrance. Show whether a location comes from a mapped number, an estimate or a staff confirmation. Changing the street or number must invalidate stale lookup results and require review where needed. Recalculate the area, fee, ETA and cash change while preserving explicit fee overrides and the original promised time until staff choose otherwise.
- [x] Verify exact and missing numbers, suffixes, sem número, duplicate streets, ambiguous entrances, supported ranges, rapid typing, manual corrections and map refreshes. Cover offline phone, tablet and PC layouts, saving and reopening on another device, repeated orders and historical snapshots.

### Milestone 38 — Tailwind CSS 4 and MUI interface (migrated, device review pending)

gluestack-ui was evaluated first and rejected: v5 supports only Expo and React Native CLI, and v4 reaches the web only through React Native for Web, documented for Next.js. MUI 9 renders ordinary DOM elements, so native forms, dialogs, input modes and the map keep working. Each area was migrated in its own commit.

Conventions:

- Theme tokens live in `app/src/theme.ts` (MUI, CSS variables on). Tailwind reads the same colors through `@theme inline` in `app/src/index.css`: `accent`, `ink`, `muted`, `rule`, `ok`, `danger`, `canvas`, plus `font-brand` and a `short:` variant for screens up to 480 px tall.
- Layer order is `theme, base, mui, components, utilities`. Tailwind preflight and a small base layer in `index.css` sit lowest, MUI overrides them, and Tailwind utilities override MUI. MUI CssBaseline is not used. There are no per-screen stylesheets; MapLibre's own CSS is the only other stylesheet.
- MUI buttons default to the outlined neutral style; use `variant="contained" color="primary"` for the main action. Buttons and fields are at least 48 px tall and focus shows a 3 px blue ring.
- Use `Field`, `SelectField`, `PlainInput`, `PlainSelect`, `Modal`, `Stepper`, `PageHeading`, `FilterGroup`, `FilterButton`, `Summary`, `Empty`, `Brand` and `ScreenCard` from `app/src/ui.tsx`, shared class lists from `app/src/styles.ts`, and `TopBar`, `ViewNav`, `Page`, `Notice` and `PageFooter` from `app/src/Shell.tsx`. Use `Notice` for page-level errors, warnings and updates; it keeps its action beside the message and wraps it below on phones. Labels sit above fields; selects stay native for phone pickers. Pass native input attributes such as `inputMode` and `enterKeyHint` through `input`.
- Native `<dialog>` stays for modals through `Modal`; keep `openDialog` for keyboard height, backdrop taps and Escape.
- Build splits MUI/Emotion and React into their own chunks. The lazily loaded map chunk still exceeds Vite's 500 kB warning, as before.

- [x] Install Tailwind CSS 4.3.5 with the Vite plugin, MUI 9.6.0 and Emotion 11. No remote fonts or assets.
- [x] Shared theme, CSS layers and legacy scoping. Migrate SearchField, FullscreenButton, device pairing, staff sign-in and the queue loading screen.
- [x] App shell: header bar, navigation, connection status, operator area, page notices, sale action and footer. The phone navigation grid now takes its column count from the visible views instead of `:has()` selectors.
- [x] Order and kitchen boards: OrdersBoard, KitchenBoard, the KDS station screen and the ingredient demand panel. Shared `PageHeading`, `FilterGroup`, `FilterButton`, `Summary` and `Empty` live in `ui.tsx`; class lists such as `card` and `actionLine` live in `styles.ts`.
- [x] Order entry: new order and repeat dialogs, MenuPicker and its options, DeliveryFields, AreaPicker, AddressEditor, CustomerBook and OrderCorrection. Native `<dialog>` stays: `Modal` in `ui.tsx` wraps it with `openDialog`, which already handles the on-screen keyboard height, backdrop taps and Escape. MUI Dialog would replace that tested behaviour without a gain. Options use MUI checkboxes and native selects.
- [x] Caixa (CashBoard, ShiftStatement) and Entregas (DeliveryBoard). Amount fields show input errors through `Field`'s `error` state.
- [x] Cardápio (MenuManager, MenuComposition) and Estoque (StockBoard, StockDialog, StockCosts). Compact unlabeled inputs use `PlainInput` and `PlainSelect` with an `aria-label`.
- [x] Gestão (ManagerPanel, AccessPanel), delivery areas (AreaManager), map controls (LocalMap, VectorMap) and the Totem (Kiosk). Map height follows its mode; address suggestions take a compact size in order forms.
- [x] Remove the legacy layer, enable Tailwind preflight as the single base reset, and split the main bundle into app, MUI and React chunks, each under 200 kB minified.
- [ ] Verify each migrated area at phone, tablet and cashier sizes in both orientations, with the on-screen keyboard and keyboard-only navigation. Done so far: fixture renders of Pedidos, Cozinha, KDS, order entry, Caixa, Cardápio and the Totem at desktop and phone sizes. Still open: Entregas, Estoque, Gestão, delivery address and map entry, customer book and corrections with live API data; physical devices; keyboard-only passes.

### Milestone 39 — Manager-defined roles and permissions (software verified, browser review pending)

Today four roles (Gerente, Caixa, Atendente, Cozinha) are a PostgreSQL enum. `permissions()` in `app/src/staff.ts` turns them into four flags (`sell`, `prepare`, `cash`, `manage`). About a dozen server and client checks also compare `role === "manager"` or `"kitchen"` directly: cash shift scope and corrections, the customer-free kitchen view, terminal sign-in, later order edits and the manager session check in `server/manager.ts`. Managers can assign a role but cannot change what it allows.

Goal: managers create, rename and archive roles in Gestão and choose each role's permissions from a catalog. The server enforces every check from the employee's current permissions. Existing accounts keep exactly the access they have today.

Design decisions:

- **Permissions are a fixed catalog in code; roles are data.** Every permission needs server code that enforces it, so managers compose roles from the catalog rather than inventing new permission names. The catalog lives in a shared `app/src/permissions.ts` with Portuguese labels, a description and an area grouping. A new capability is added in code together with its check.
- **Roles, not per-person exceptions.** Each account has exactly one role. One-off grants would make "who can refund?" hard to answer and audit. If the owner needs an exception, create a role for it. Per-person grants stay out of scope unless the owner asks.
- **Catalog**, grouped as Gestão shows it:
  - Pedidos: `orders.view` (queue with customer data), `orders.create`, `orders.editOpen` (new unpaid orders), `orders.editAny` (after preparation starts or payment), `orders.cancel`, `orders.refund`.
  - Cozinha: `kitchen.view`, `kitchen.advance` (start and finish station tickets from the general board).
  - Entregas: `delivery.dispatch` (assign, depart, deliver, fail, return), `delivery.couriers`, `delivery.areas`.
  - Caixa: `cash.operate` (open own shift, receive, close own shift), `cash.allShifts` (operate and view every shift), `cash.correct` (reversals, sangria and suprimento).
  - Cardápio e estoque: `menu.edit` (still limited to the loopback server screen), `stock.manage`.
  - Gestão: `reports.view` (Hoje and Turnos), `staff.manage` (accounts and roles), `devices.manage` (pairings and sessions), `audit.view`.
- **Derived behaviour instead of role names.** No `orders.view` means the customer-free kitchen view, which replaces `role === "kitchen"`. Cashier terminals require `cash.operate`. Delivery terminals require `orders.create` and `delivery.dispatch`. Paired KDS and Totem access stays device-based and unchanged. Dedicated terminals can only narrow permissions, as today.
- **A locked Gerente role.** A seeded system role holds every permission and cannot be edited, renamed, archived or deleted. It is the recovery path, together with the local `npm run staff` CLI. At least one enabled account must always hold `staff.manage`, re-checked inside the serialized management transaction (this replaces "at least one manager").
- **No self-escalation.** Only `staff.manage` holders change roles or accounts. Nobody changes their own account or the role they are assigned to; another holder must do it. Granting `staff.manage`, `cash.correct`, `orders.refund` or `devices.manage` asks for a second confirmation that names the risk.
- **Immediate, consistent effect.** The server already loads the employee on every request, so changes apply to the next request. A versioned role update and the account check run in one transaction, and an edit based on an old version is rejected. Screens receive a credential-free SSE notice and reload their snapshot so menus and buttons match. Removing permissions does not end sessions; requests that need them are refused.
- **Archive, do not delete, roles in use.** A role with assigned accounts can be archived: no new assignments, current holders keep access until moved. Unused roles can be deleted. Names are unique, case-insensitive, 2 to 40 characters; up to 30 roles.
- **Audit.** Role creation, rename, permission changes (as an added and removed list), archive, delete and account assignment are recorded in `ManagementEvent` with the actor and device, and shown in Registro.

Data and migration (additive, Prisma Migrate):

- [x] Add `Role` (`id`, `name`, `nameKey`, `permissions text[]`, `system`, `archivedAt`, `version`, `createdAt`) and a nullable `Staff.roleId`. Seed Gerente (system, all permissions), Caixa, Atendente and Cozinha with permission sets that match today's behaviour exactly. Backfill `roleId` from the enum, then make it required. Keep the old `role` column unread for one release for rollback, and drop it in a later migration after on-site review.
- [x] Mapping: Caixa = `orders.view`, `orders.create`, `orders.editOpen`, `delivery.dispatch`, `cash.operate`. Atendente = the same without `cash.operate`. Cozinha = `kitchen.view`, `kitchen.advance`. Gerente = all. Unknown stored permission names are ignored and reported in Registro, never granted.

Server:

- [x] Resolve `{ login, role: { id, name }, permissions }` in `server/access.ts` and expose a typed `can(permission)` on the Hono context. Replace `operator(c, "sell" | "cash" | "manage")` and every role comparison with catalog permissions, including `server/cash.ts`, `server/manager.ts`, queue, orders, corrections, settlement, catalog, inventory, delivery and areas routes.
- [x] Zod 4 schemas for `createRole`, `updateRole` (name, permissions, version), `archiveRole`, `deleteRole` and `role` assignment by `roleId`. Keep the bounded body reader and never echo raw input. Update the HTTP inventory.
- [x] `npm run staff` accepts a role name, lists roles and can always assign Gerente.

Client:

- [x] Replace `permissions()`, `roles` and `canOperateShift` with checks against the session's permission list. Navigation, notices and buttons hide what the employee cannot do; the server still enforces.
- [x] New Gestão tab **Funções**: role list with account counts, and an editor with permission checkboxes grouped by area, each with a one-line Portuguese explanation. Includes duplicate-role, a before and after summary before saving, and the extra confirmation for sensitive permissions. Touch-first with 48 px targets, MUI checkboxes and keyboard support. Equipe uses the live role list.

Verification:

- [x] Unit tests: permission resolution (system role complete, unknown names ignored), access flags and terminal sign-in by permission. Seeded role sets match the former enum's access, checked against the migrated copy and the route mapping.
- [x] Isolated PostgreSQL: migration backfill on a copy of real data, the last `staff.manage` holder under concurrent edits, self-escalation and forged permission names refused, and audit entries written. A permission change applies on the next request without a restart (`tests/roles.integration.ts`).
- [ ] Browser (not yet done): create a custom role (for example "Caixa noturno" without `cash.correct`), assign it and confirm hidden actions and refused API calls on another device, then archive the role. Phone, tablet and cashier sizes.

Implementation notes:

- Migration `202612180002_custom_roles` was generated with `prisma migrate diff` from the schema change, then reordered so existing accounts are backfilled before `roleId` becomes required. It is not yet applied to any database.
- Gestão tabs follow the role: Hoje and Turnos need `reports.view`, Equipe and Funções `staff.manage`, Dispositivos `devices.manage` and Registro `audit.view`. `/api/manager` returns only the allowed sections.
- Known limit: a role without `orders.view` sees only the kitchen board, so stock, cash or Gestão permissions need it too. The Funções editor warns about this.
- Existing unit and integration tests were updated to the role API and pass.

Open decision for the owner: whether any job needs per-person exceptions.

### Milestone 40 — Manager PIN approval at the counter (software verified, migration applied)

Let a cashier or attendant complete a one-off cancellation or refund when a manager confirms in person, without changing anyone's role.

- [x] Each account holding the action's permission can set a personal 4–8 digit approval PIN, stored as a scrypt hash, separate from the password, after re-entering the password. Repeated or sequential digits are refused. Equipe shows PIN status and **Limpar PIN**, which also unlocks it.
- [x] When an employee lacks `orders.cancel` or `orders.refund`, the correction review asks for the approver's login and PIN and confirms with **Confirmar com aprovação**, for that single action only. The server checks the approver's current permission immediately before the correction transaction, which re-checks the order revision and amount. Self-approval is refused.
- [x] Throttle failed PINs per approver and device: five failures lock the approver for 15 minutes, and ten failures on one screen block attempts there for 10 minutes. Errors never say whether the login, PIN or permission was wrong, and PINs are never returned or logged.
- [x] Record the requester, approver, device, action, order and amount in the audit log and the order correction (`approvedBy`). Order history shows "aprovado por" and Registro lists **Aprovação no balcão**.
- [x] Touch-first numeric entry with `inputMode="numeric"`, hidden digits, clear errors and the PIN field cleared after a failure. PIN setup is the **PIN** button beside **Sair** on general screens.
- [x] Owner decision: allow cancellations and refunds on dedicated Caixa and Delivery terminals, by permission or approval. Caixa and Delivery terminal screens offer **Cancelar pedido**. Delivery terminals stay limited to delivery orders without drawer access. Refunds still start from Pedidos → Histórico on general screens, because terminals list only open orders.
- [ ] Browser and on-site review of PIN setup and approval on phone, tablet and cashier screens.

### Milestone 41 — Delivery customer lookup and saving (software verified)

Owner request: delivery entry had no way to reuse old customer data, no lookup and no way to save. The Milestone 27 customer book existed, but only on general screens, only when opened on purpose, and it saved addresses without their map pins.

- [x] Look up the phone typed in **Dados da entrega**. At 10–11 digits with DDD, an exact match shows **Usar cadastro**, which links the profile, fills the name and fills the first saved address if none was typed. Payment and change details are kept.
- [x] Show a linked customer's saved addresses as tappable rows with label, address, reference and pin status. **Outro endereço** clears the address for manual entry. The customer book uses the same rows instead of a drop-down.
- [x] Save from the order form. With no profile for the phone, **Salvar cliente para os próximos pedidos** (on by default) creates it. A new address for a linked customer offers **Adicionar este endereço ao cadastro**, with **Casa**, **Trabalho** or a custom name. A changed reference or pin offers to update the saved address and keeps its name. The order is blocked until the name is filled or a duplicate address name is changed.
- [x] The server saves the profile in the order transaction (`remember` on POST orders). It locks a linked profile `FOR UPDATE`, rechecks its version and name, refuses a phone that already has a profile, and caps profiles at 12 addresses. A failed order saves nothing.
- [x] Store the map point with each saved address in the existing `Customer.addresses` JSON, so reuse puts the pin back and recalculates the area and fee. No schema migration. Editing an address in the book drops its stale pin.
- [x] Open customer search, phone lookup, profile saving and linked orders to Cashier and Delivery terminals with `orders.create`. The Totem stays blocked from customers.
- [x] Unit checks for the saving rules (`tests/customers.test.ts`) and terminal access. Isolated PostgreSQL suite `tests/remember.integration.ts`: new profile with pin, duplicate phone refused without saving the order, name and DDD required, failed order rolls back the profile, added and refreshed addresses, duplicate address name, stale version, two concurrent additions to one profile (one wins, no deadlock), two concurrent creations of one phone (one profile), Totem refusal, and HTTP lookup, search, saving and linking from a Delivery terminal.
- [x] Browser pane on a disposable database, as a Delivery terminal at 375×812 and 1024×768: new customer saved with the first order, phone match and **Usar cadastro** (also with +55), saved address rows, **Outro endereço**, duplicate address name caught inline, **Trabalho** chip, customer book with history, reference change offering an update, a map pin saved with a new address and restored on reuse without reconfirmation. Tap targets 48 px, no horizontal overflow, no console errors.
- [ ] Not checked: reduced height for the on-screen keyboard, keyboard-only navigation, Caixa terminal in the browser (covered by the same code and terminal rules), physical devices.
- Known limits: lookup and saving cover delivery orders only, because pickup and dine-in have no phone field. Phones without DDD are neither looked up nor saved. A failed lookup offers nothing rather than guessing. Changing the phone after linking keeps the link, and the new phone applies only to that order. Tapping the map runs the reverse lookup, which replaces a typed street with the nearest mapped one, so pinning a saved text-only address on the map offers a new address rather than refreshing the old one.

### Milestone 42 — Ingredient catalog and pizza toppings merged across sizes (software verified, migration applied)

Owner request: reduce duplicated ingredients. Recipe portions were free text matched to stock only by name and unit. The seed menu's 831 portion rows made 135 stock keys for 59 real names. Pizza toppings were one item per size, and a misspelled name silently dropped out of stock tracking. Owner decisions: a half pizza's topping scales with area (Média 1 porção, Família 1.778, Gigante 2.25), and no real stock has been registered yet.

- [x] Migration `202612180004_ingredient_catalog` adds `Ingredient.tracked` (false by default) and marks existing rows tracked. An untracked row names an ingredient for recipes but never reserves stock or blocks a sale.
- [x] Recipe portions carry `ingredientId`. Publishing resolves every portion: a known ID wins and its name and unit replace the portion's, otherwise it matches by name and unit or creates an untracked row. Names that differ only in case or accents in one list are refused as duplicates. The seed resolves before revision 1. On startup, a menu without IDs gets one new revision with them stamped; earlier revisions are untouched.
- [x] Stock matches by `stockRef`: the ID, or name and unit for order snapshots older than the catalog. Reservations, consumption, returns, opening reservations, availability badges and cost estimates only use tracked rows.
- [x] GET menu returns ingredient names and units to editors. Estoque opening accepts an untracked catalog row by ID, and other stock actions refuse untracked rows.
- [x] The recipe editor suggests catalog names while typing. A known name adopts its unit and links its ID. Choosing another unit or typing a new name shows "Novo ingrediente", created on publish. Estoque → Novo ingrediente lists the untracked catalog rows the current menu uses and opens them by ID; "Outro ingrediente" still registers a new name.
- [x] Pizza toppings use one ingredient per topping with the size in the amount (`halfScale` in `catalog.ts`: Gigante 2.25, Família 1.778, Média 1 porção per half), for halves and add-ons. The seed builds them this way. On existing menus the startup upgrade renames "Calabresa · ½ Gigante 45cm" style portions to the base name and scales the amount, in the same single revision that stamps IDs. Old per-size stock rows are kept and no longer used. The seed menu now has 78 ingredient keys instead of 135; most of the rest are separate drink and sweet flavours.
- [x] Fixes found while verifying. Untracked catalog rows no longer count as stock for the demo reset guards (`restoreDemoOrders` and the reset route) or the low-stock alert, which had reported 78 ingredients at or below minimum. Opening an ingredient by name in Estoque takes over the untracked row with that name and unit instead of failing on the unique key.
- [x] New suite `tests/catalog.integration.ts`. The seed links every portion without an extra revision. A recreated pre-catalog menu upgrades in exactly one revision, with every portion linked, no per-size names, Gigante Calabresa at 2.25 and the same ingredient for every size. A second start changes nothing, and earlier revisions are kept. Opening by name adopts the catalog row and a duplicate opening is refused. An order placed before the upgrade keeps its reservation on the old per-size row and consumes from it. A new Gigante half reserves 2.25 Calabresa, and untracked Mussarela does not block the sale or mark the pizza out of stock.
- [x] Verification: 32 unit tests, and the catalog, inventory, corrections, returns, http and hono suites each on its own fresh migrated `verify_` database. The inventory suite now uses the opened ingredient's ID instead of assuming ID 1. Type check, lint and build passed. Browser pane at 375×812 on a disposable database: no false low-stock notice. Existing recipe rows are linked. A new name shows the "Novo ingrediente" note, and lowercase "catupiry" adopts porção and clears it. Publishing a new name adds it to Estoque's list, which has one Calabresa and no per-size rows. Opening Mussarela by ID reserved 3.556 for an active demo Família pizza. Tap targets 48 px, no horizontal overflow. All test databases were dropped.
- [ ] Not checked: returning stock to the old per-size row when cancelling an order placed before the upgrade (consumption is covered); keyboard-only navigation; physical devices.
- Known limits: the same name and unit now means the same stock item across stations, so pizza and fryer "Cheddar · porção" share a row even though the portions differ (grams would fix this and need the owner's weights). Catalog ingredients cannot be renamed yet. Pizza halves and sizes still hold separate copies of the flavour list.

### Milestone 45 — Pairing code in Gestão (software verified)

Numbered Milestone 43 in its original commits; renumbered to avoid clashing with the Ingredientes milestone.

Owner request: show the pairing code in the manager panel so a new screen can be paired without reading the server console.

- [x] `POST /api/manager/pairing` returns the current server session's code to staff with `devices.manage` on a general screen. Each reveal is recorded in Registro as "Código de pareamento exibido". The code itself is never logged.
- [x] Gestão · Dispositivos has a "Parear nova tela" card. The code stays hidden until "Mostrar código" is tapped, shows in groups of four and hides itself after 2 minutes or when the page changes.
- [x] `createApp` takes the plain code and hashes it for `/api/pair`. The integration suites pass the code directly.
- [x] Verification: 32 unit tests and all 15 integration suites passed, each on its own fresh migrated `verify_` database. Type check, lint and build passed (existing Vite chunk size warning). Browser pane on a disposable demo database at 1024×768 and 375×812: the revealed code matched the server's, Ocultar hides it, Registro lists the reveal, buttons are 48 px tall and nothing overflows. From the same screen, a Caixa account got 403 without the code, no staff session 428 and no device token 401. All test databases were dropped.
- [ ] Not checked: the 2-minute auto-hide, a Caixa or Delivery terminal calling the route (the general-screen check covers it), keyboard-only navigation, physical devices.
- Known limits: the code still changes on every API restart and cannot be rotated from Gestão. Anyone who sees it can pair a general screen until the restart. Revoke unknown screens in Dispositivos.

### Milestone 43 — Ingredientes tab with availability (software verified, migration applied)

Owner request: an **Ingredientes** list in Cardápio, like Produtos. It should be searchable and editable, with Disponível / Esgotado. Marking an ingredient Esgotado blocks the products that depend on it, with exceptions. Owner decisions (2026-12-18):
- Block a product only where the ingredient can't be left out: in its fixed recipe and not removable, or needed by every option of a required choice. Extras and choices that use it are greyed out. Where it is removable, the product stays on sale and goes out "Sem <ingrediente>" automatically.
- The kitchen can mark ingredients too: a new permission, `ingredients.availability`, plus assigned KDS screens.

Steps, one commit each:
- [x] Server. Migration `202612180005_ingredient_availability`. Additive migration adds `Ingredient.available` (default true) and grants `ingredients.availability` to roles holding `kitchen.advance` or `menu.edit`. Add the permission in `src/permissions.ts`. `withAvailability` takes the set of ingredients marked Esgotado and lists missing removable ingredients on the item instead of blocking it. A shared `applyShortages` adds the "-name" removals, used by `priceOrder` and `previewLine`. New orders using an Esgotado ingredient are refused; edits check only new lines. `GET/POST /api/ingredients` handles availability (permission or assigned KDS) and edit (name, plus unit while untracked; `menu.edit` on loopback; publishes a menu revision with the new name). Writes are audited in `managementEvent`, then `bumpStock` and `ordersChanged` run after commit. Update the HTTP README.
- [x] Cardápio: **Produtos | Ingredientes** tabs. New `src/IngredientBoard.tsx` with search, rows (name tap and Editar open the editor, unit, "Usado em N produtos", Estoque tag, green Disponível / red Esgotado), and an editor dialog (name, unit buttons disabled when tracked, products using it). The same pending and version guard as product rows.
- [x] Kitchen and order entry: a collapsible **Ingredientes em falta (N)** panel with search and toggles in KitchenBoard and KDS. MenuPicker and the Totem show missing removable ingredients as removed, disabled and labelled "em falta".
- [x] Verification: type check, lint, build, 32 unit tests, and the inventory, catalog, http and hono suites on fresh databases. Browser checks at 375×812 and 1280×800: Cebola out keeps X-tudo on sale "Sem cebola"; Calabresa out greys out the half and refuses the order; Hambúrguer out hides burgers; rename; toggling from a kitchen login and from KDS; 403 without the permission. Applying the migration to the restaurant database waits for the owner.
- Known limits to record: combos stay blocked when a component's ingredient is out even if it is removable there. Esgotado doesn't change Estoque balances. Renaming changes the removal key, so repeat orders with the old removal get flagged.

Server step verified: type check, lint, 32 unit tests, and the inventory, catalog, corrections, returns, hono and http suites on fresh databases. A scratch check on a fresh database confirmed four rules. Cebola crua out keeps X-tudo on sale and saves the line with "-Cebola crua". Hambúrguer out blocks burgers and refuses the order. Calabresa out greys out that pizza half, refuses it and still sells other halves. A rename republishes the menu with the new name and removal label, and refuses a clashing name. Each change is audited. KDS screens may GET and POST `/api/ingredients` (auth allowlist). The migration is not applied to the restaurant database. Cardápio tab: type check, lint and build passed; not yet checked in the browser. Browser check (2026-12-19, disposable database, 375×812 and 1280×800):
- Ingredientes tab: search ("cebola" → 2 of 78), the in-falta count, and green/red states (read with animations off, because a hidden browser pane freezes them).
- Editor: lists the 9 products using Cebola crua. Renaming Alho picado to Alho triturado republished the menu with the new name. After Mussarela was opened in Estoque, its units were locked with "Controlado no estoque" and the Estoque tag showed.
- Cebola crua Esgotado: X-tudo stayed sellable, its removal chip was selected, disabled and labelled "em falta" (counter 1/14), and order #1052 saved with "-Cebola crua" and the ticket line "Sem cebola crua".
- Hambúrguer Esgotado: Sanduíches showed only Cachorro quente and Misto quente.
- Calabresa Esgotado: Calabresa and the other flavours containing it were disabled "esgotado" in the pizza halves, and the pizza stayed on sale.
- Cozinha panel: no Editar; restored Hambúrguer. A KDS screen paired to Chapa restored Calabresa, and its rename attempt got 403. Without pairing: 401. An Atendente account got 403 on read and toggle. The migration granted the permission to the Cozinha role.
- 48 px targets, no horizontal overflow, no console errors. Test databases dropped.

Fixed during the check: the "em falta" label sat inline after the name and was struck through. It now sits under the name without strike-through.

Not checked: the Totem (it shares MenuPicker and kioskMenu passes `missing`), physical devices, keyboard-only use. Migration applied 2026-12-19. Next action: restart the API and review the Ingredientes tab, the kitchen panel and order entry on site.

### Milestone 44 — Add, merge and hide ingredients (software verified, migration applied)

Owner request: add ingredients from the Ingredientes tab, merge duplicates and hide unused ones. Defaults chosen in the session, since the owner gave no specific rules:
- **Novo ingrediente:** name and unit, refused if that name and unit exist (case and accents ignored). A hidden ingredient with that name is shown again instead.
- **Juntar:** same unit only, and the source must have no Estoque balance or reservations. Active orders holding a reservation block the merge until they finish. Recipes move to the target, amounts are added where one list used both, and removal labels follow. The source is hidden and remembered as merged, so typing its old name later links to the target.
- **Ocultar:** only when no published recipe uses the ingredient. Hidden ingredients leave the recipe suggestions. "Ocultos" lists them with **Mostrar**, and using the name in a recipe shows it again.

- [x] Server. Migration `202612190001_ingredient_archive` (additive) adds `archivedAt` and `mergedIntoId`. `resolveIngredients` follows merges and un-hides reused names. New `createIngredient`, `setIngredientHidden` and `mergeIngredient` in `server/menu.ts`, routed as `create`, `hide` and `merge` on POST `/api/ingredients` (`menu.edit` on loopback), audited, with a stock version bump. Estoque refuses opening a merged name. Verified: type check, lint, 32 unit tests, and the inventory, catalog, corrections, hono and http suites on fresh databases. A scratch check covered every rule above, including the reservation refusal, a merge adding 1 + 0.5 porção and the old name resolving to the target.
- [x] Ingredientes tab: **Novo ingrediente** button and dialog, **Ocultos** filter with **Mostrar**, and in the editor **Juntar com…** and **Ocultar ingrediente**, kept apart from frequent controls.
- [x] Browser check (2026-12-19, disposable database, 375×812 and 1280×800). Created Rúcula; "rucula" was refused with "Já existe…" in the dialog. Hid Rúcula from the editor (Ocultar appears only when unused): "Ocultos 1" listed it with Mostrar, which restored it. The list returns to Ativos once nothing is hidden (fixed during the check; it stayed on an empty Ocultos view). Merged Ovo ralado into Ovo after the confirmation: the Juntar list offered only the 34 other porção ingredients, and Ovo ralado left the list. The editor keeps Juntar and Ocultar below Publicar behind a divider. 48 px targets, no overflow; on desktop the button sits beside the search. Test databases dropped.
- [x] Migration `202612190001_ingredient_archive` applied to the restaurant database on 2026-12-19.

### Milestone 46 — Times from real order data (all four steps built and checked on test data; owner review with real orders pending)

Owner request (2026-12-19): adjust preparation, order and delivery times from how earlier orders actually went. Today every time is set by hand: Preparo per product in Cardápio, Trajeto per area in Gestão, and 20 minutes when no product has a Preparo time. The data is already stored: `StationTaskEvent` timestamps each station step (`pending → preparing` is waiting, `preparing → ready` is work), `OrderEvent` each order status, and `DeliveryEvent` each dispatch state next to the area and promised `arrival` on `Delivery`.

Rules for every step:
- Measured times never change a deadline, Preparo or Trajeto on their own. A manager accepts each change, which publishes a new menu revision or area plan and is audited. Accepted orders keep the deadline they were promised.
- Group by the restaurant's day in America/Sao_Paulo, leave out canceled orders and orders edited after the kitchen started, and show how many orders each figure is based on. Show no suggestion below a minimum sample.
- Reports show stations, products and areas, never customer names, phones or addresses.

Steps, one commit each:
- [x] Report. A Gestão page comparing planned and actual times, with the share of late orders: per station (waiting and work separately), per product from tickets holding a single product, and per delivery area (Em rota to Entregue, and promised against actual arrival). Filters for period and day part (lunch, dinner). Read only.
  - Done 2026-12-19 (overnight session): **Gestão → Tempos** (`reports.view`), GET `/api/manager/times` in `server/times.ts`, shared types in `src/times.ts`. Tap filters: Período (7 dias, 4 semanas, 90 dias), Horário (dia todo, almoço, jantar) and Dias (todos, seg a sex, sáb e dom). Each figure shows the median, the time 9 in 10 orders stayed within (90th percentile), the planned median, the late share and the sample size, with "poucos dados" below 20. Medians instead of averages, so a forgotten Pronto does not skew a figure. Products use orders with a single product line and compare order created → ready with the Preparo that order was promised with (`promisedAt − createdAt`), so older menu revisions are compared with their own Preparo. Stations: waiting = task created → Iniciar preparo, work = → Pronto, late = Pronto after the order deadline. Areas: last Em rota → Entregue against the order's Trajeto (`estimatedMinutes`), late = Entregue after the promised arrival; grouped by area id with its latest name. Excluded and counted: canceled orders, orders with a correction between the first Iniciar preparo and ready, and orders reopened from ready. No customer fields are read.
  - Filter labels: 7, 28 and 90 dias; Dia todo, Almoço, Jantar (hint gives the 16h split); Todos, Seg–sex, Sáb–dom.
  - Verified: client and server type checks, lint, and the report run on a disposable `verify_times` database (all migrations, demo orders and 30 fictional timed orders over 10 days, including one canceled and one edited during preparation) for three filter combinations; counts, exclusions and medians matched the inserted data. Not checked in a browser or on a touch screen yet.
- [x] Data quality. Measure how often tickets are marked ready in bursts or long after they were done, and drop outliers. Decide with the owner whether the figures can be trusted before step 3.
  - Done 2026-12-19 (overnight session). Any measured time over 2 hours (`outlierMinutes`) is treated as a forgotten tap: it is left out of every figure and shown as "N acima de 2 h fora da conta". Each station shows the share of Pronto taps made less than 20 seconds (`burstSeconds`) apart from another at the same station ("marcados em lote"); at 30 % or more the station is flagged "tempos pouco confiáveis". Medians already damp single late taps.
  - Browser check (2026-12-19, disposable database, since dropped; API on 127.0.0.1:3093, Vite on 5193, your own dev server on 5173 left untouched) at 1024×768 and 375×812: Gestão → Tempos loads, Jantar recalculated the figures, the 200-minute test ticket was dropped and counted, one canceled and one edited order were left out and named, small samples showed "poucos dados". 48 px filter buttons, no overflow, no console errors after the fixture was fixed. Not checked on a touch device.
  - **Owner decision still needed before step 3:** look at Tempos with real orders and say whether the figures look right. If many stations show "marcados em lote", staff are tapping Pronto late and step 3 would suggest wrong times. The outlier cap and burst window are guesses; adjust them in `src/times.ts`.
- [x] Suggestions. "Pizza Média: 31 min measured, 25 configured · 84 pedidos" in Cardápio and Áreas de entrega, with **Aplicar** and **Ignorar**. Applying publishes the new value through the existing menu or area flow.
  - Done 2026-12-19 (overnight session), built ahead of the owner's trust decision because nothing changes without a manager publishing. The product editor (under Preparo) and the area editor (under Trajeto) show "Medido em 28 dias: X min em geral, 9 em 10 até Y min · N pedidos" (`src/MeasuredHint.tsx`, data from `src/measuredTimes.ts`). **Usar N min** only copies the value into the field; the existing Publicar alterações / Salvar flow publishes and audits it as a new menu revision or area plan, so accepted orders keep their deadline. Rule (`suggestion` in `src/times.ts`): suggest the 90th percentile rounded up (about 9 in 10 orders meet the promise), only with at least 20 orders, only when it differs from the current value by at least 2 minutes and 10 %, and never for a product whose station is flagged "marcados em lote". **Ignorar** is simply not tapping Usar; a persistent dismissal would need a schema change and was left out. GET `/api/manager/times` now also allows `menu.edit` and `delivery.areas` (still no customer data).
  - Browser check (2026-12-19, disposable database with 25 fictional X-tudo orders, since dropped): the X-tudo editor showed "25 min em geral, 9 em 10 até 30 min · 25 pedidos" with **Usar 30 min**; tapping it filled Preparo, Publicar created menu revision 2 with Preparo 30 and the same product id, and on reopening the measurement stayed with no button. Found and fixed during the check: after any publish every product carries `components: []`, so a "not a combo" test hid the hint; the hint now shows for every saved product. The area hint uses the same component and was type-checked but not opened in a browser.
  - Noticed, not changed: published products store `components: []` even when they are not combos. The editor treats only the "Novo combo" draft by that field, so nothing visible broke, but code that tests `item.components` for truthiness would misread products.
- [x] Load-aware deadlines (optional, owner decision). Add the current backlog at each routed station to the deadline at order time, so Preparo stays the time for a single item and a rush moves the promise instead of every product's Preparo.
  - Owner decision 2026-12-19: build it with a **30-minute cap** (`backlogCap` in `src/times.ts`). Other choices made in the session: open work per station = pending tickets × the station's median work time (Iniciar preparo → Pronto, last 28 days, from the Tempos figures) + tickets in preparation at half that. A station adds nothing until it has at least 20 measured tickets and under 30 % of Pronto taps marked in bursts, so **nothing changes until enough real data exists**. The delay is the busiest station on the order's line routes, rounded up and capped, added to Preparo inside the order transaction (`server/load.ts`, `server/orders.ts`); delivery arrival moves with it. Accepted deadlines are never recalculated, and corrections keep their rule (added work takes its own Preparo, no backlog). Kiosk orders get the same server deadline. The queue snapshot carries `load` (minutes per station, no customer data) for screens with orders.create and no assigned station, and Novo pedido previews "Cozinha cheia +N min" next to Pronto / Chegada. Station medians refresh at most every five minutes.
  - Verified on a disposable `verify_load` database (menu seed and 25 fictional X-tudo tickets with 6-minute work, since dropped): eight X-tudo orders saved through `saveOrder` in a row were promised 20, 26, 32, 38, 44, 50, 50 and 50 minutes, and moving one ticket to preparation lowered the Chapa load from 48 to 45 minutes. Client and server type checks and lint passed. The Novo pedido preview was not opened in a browser.
  - Known limits: stations are treated as one ticket at a time, so a station that cooks several at once (Pizza oven) is overestimated until the cap; a per-station capacity setting would fix that. Packing tickets added by delivery routing are not on product lines and are not counted. Two orders saved at the same instant do not see each other.
- Open questions for the owner, **answered provisionally in the overnight session of 2026-12-19 because the owner was away; change any of them freely**: minimum sample 20 orders (`minimumSample` in `src/times.ts`); default period 4 weeks, with 7 and 90 days as options; lunch and dinner split at 16h (`dinnerFrom`) and shown as a filter rather than separate configured times; weekends as a filter too. Whether lunch, dinner or weekends need their own Preparo is left to the owner after looking at the report.
- Known limits before starting: a ticket holding several products cannot be split into per-product times exactly. Times depend on staff tapping Iniciar preparo and Marcar como pronto when it happens. Delivery travel time depends on staff recording Em rota and Entregue on time.

### Milestone 47 — Google Maps address lookup (fallback working, off by default)

Owner request (2026-12-19): when the offline map lacks a house number, fetch it from Google and save the pin on the OpenStreetMap map. The owner chose this after being told it goes against Google’s terms and sends customer addresses off site. AGENTS.md allows this one adapter.

Terms checked 2026-12-19: Geocoding API coordinates may be cached for at most 30 consecutive days, and Geocoding content must not be used with a non-Google map. Primos does both on purpose. Google could suspend the key. Customers on EEA billing accounts face stricter rules. Sending addresses to Google may need a customer privacy notice under the LGPD; the owner decides that.

- [x] Adapter `app/server/geocoder.ts`, off unless `GOOGLE_MAPS_API_KEY` is set. Only for a number lookup on a chosen street when staff, learned and index data lack the exact number. Sends street, number, district, city and CEP. Strict match on number, street and distance, a 4-second timeout and a daily cap. Logs Google’s status only.
- [x] Interface: "Posição do Google Maps (online, demonstração)". Staff confirm the pin, and the saved order teaches the position.
- [x] Tried with the owner’s key on a disposable database (2026-12-19): unmapped numbers, an impossible number, no internet, a bad key, the daily cap, and the browser flow from lookup to learned position.
- [ ] Owner review of cost and of the LGPD notice before live use.
- [x] Fewer requests (overnight session 2026-12-19): number lookups wait 700 ms after typing instead of 250 ms, and the server keeps Google answers (found or not found, never network failures) in memory for a day, at most 500, so retyping a number or a repeat address asks once. A CEP completed after the number looks the number up again, only while the position is an estimate or approximate; exact and hand-adjusted pins stay.
- Possible later: a Gestão switch and audit for turning it on, and a Google attribution check.

## Deferred until the owner is satisfied with core functionality

Keep these milestones on hold until the owner confirms readiness to continue.

- [ ] **Milestone 28** — Financial reports and profitability
- [ ] **Milestone 29** — Thermal printers and receipt printing
- [ ] **Milestone 30** — Backup, recovery and offline resilience
- [ ] **Milestone 31** — iFood integration
- [ ] **Milestone 32** — Automated WhatsApp ordering
- [ ] **Milestone 33** — AI telephone ordering
- [ ] **Milestone 34** — Integrated payments and fiscal issuance

### Final rollout preparation

**Milestone 14 — Local HTTPS with Caddy (deferred until final rollout preparation)**

Keep using `npm run phone:http` with test data during development. Complete the following before live restaurant use.

- [ ] Run Caddy on the restaurant server with an internal CA and a stable local name or reserved LAN address. Proxy to the loopback API and keep PostgreSQL private.
- [ ] Document one-time CA trust on each managed device, secure CA key backup, renewal, recovery and device removal.
- [ ] Verify pairing, SSE, reconnects and offline operation over trusted HTTPS on the private network. Keep HTTP phone testing isolated from actual orders.

## Prototype boundary

The API uses local PostgreSQL with Prisma. SQLite is retained for one-time imports. Paired screens reload on SSE notifications and reconnect. One API process serves all screens. Production serving is implemented; normal LAN binding requires TLS files, the opt-in phone launcher shares PC test data over HTTP and devices must be paired. Kitchen work is tracked per station, with Packing waiting for other routed prep stations. The local server is TypeScript with strict type checking. Certificate trust setup is an operator task. General, Caixa and Delivery screens require staff accounts. KDS and customer kiosks use restricted device access. One shared drawer records manual payments only. Local staff record delivery events and courier collections manually. External ordering, payment processing, fiscal issuance and remote driver tracking remain future work.

## Change log

- 2026-12-19 — Milestone 47 follow-up (overnight session, owner away): fewer Google requests and a lookup when the CEP comes last. `app/server/geocoder.ts` keeps each answered lookup in memory for 24 hours (bounded at 500 entries, keyed by the address sent and the street point); network failures and the daily cap are not cached, and cached answers do not count against the cap. The address editor waits 700 ms after the last keystroke before a number lookup (was 250 ms). Completing the CEP after the number runs the number lookup again when the pin is still an estimate or approximate, so Google can place it with the CEP; staff, learned, Google and hand-adjusted pins are kept. Client and server type checks and lint passed. Not checked in a browser or against Google. Known limit: the cache empties when the API restarts.

- 2026-12-19 — Address lookups fill the CEP (owner request). A number lookup on a chosen street returns the CEP of the newest earlier delivery to that number (`withKnownCep` in `app/server/entrances.ts`, a JSON query on delivery address parts) or else Google’s postal code. Google is now also asked when the position is known but no CEP is, keeping the local pin. The editor fills an empty CEP field and keeps one typed by staff. Picking a search result runs the number lookup when the CEP is empty, except for a chosen staff gate. AGENTS.md, README and the HTTP inventory say so. Checked against Google: Rua Jornalista Geraldo Rocha 150 returned a Google pin with CEP 21240-080, 75 (mapped offline) kept its pin and got 21240-080, and 160 with a typed CEP kept the typed one in the editor. On a disposable `verify_cep3` database, since dropped, a fictional delivery to 75 with CEP 21240-080 supplied that CEP to a new lookup of 75 and none to 76. The JSON query also ran read-only on the restaurant database. Client and server type checks and lint passed. Not checked in the browser. Known limits: a CEP filled from Google is not labeled separately from one typed earlier; staff gates chosen from search do not get a CEP; earlier orders match the number exactly as typed.

- 2026-12-19 — Applied migration `202612190003_learned_entrances` to the restaurant database at the owner’s request, without a backup (owner’s choice). Found while diagnosing an owner report that the Google lookup did not work: without the `origin` column, number lookups failed on the server and delivery orders with a street, number and confirmed pin could not be saved. Prisma reports the schema up to date. Counts unchanged: 45 orders, 7 deliveries, 0 entrances. The server lookup path then returned Google’s position for Rua Jornalista Geraldo Rocha 150 against that database, with no writes. Sample checks of seven nearby streets (Doutor, Professor, Avenida, Estrada, Coronel, Travessa) all met the adapter’s number, street and distance rules. The owner’s dev server had exited by then and was not restarted. `app/dist` predates the CEP and Google changes, so screens opened on the API port need `npm run build`.

- 2026-12-19 — Tried Milestone 47 with the owner’s Google key. Fixed the adapter reading the key when the module loads, which could run before `app/.env` is loaded; it now reads the key and daily limit at each lookup. Direct calls on Rua Jornalista Geraldo Rocha (Jardim América), whose numbers the offline map lacks: 100 found 91 m from the street point in about 1 s, 120 with CEP 21240-010 found 65 m away in 0.5 s, and 98765 was rejected, keeping the local point. A daily limit of 1 skipped the second lookup. No internet and a bad key (REQUEST_DENIED) kept the local point and logged only the status. Without a key no request was made. Number 75, already in the offline map, made no request. Browser pane at 768×1024 on a disposable `verify_google` database, since dropped: "jornalista geraldo rocha, 100" then choosing the street showed "Posição do Google Maps (online, demonstração)" with the pin at Google’s point. Confirming and saving stored that point on the order and as a learned entrance. A second lookup of 100 returned "order" with no Google request. The API log never contained the key. Server type check and lint passed.

- 2026-12-19 — Milestone 47: Google Maps fallback for missing house numbers (owner decision). The owner chose the automatic lookup after being told it goes against Google’s terms (30-day coordinate caching, no use with non-Google maps) and sends customer addresses off site. AGENTS.md now allows this one adapter. `app/server/geocoder.ts` calls the Geocoding API only when `GOOGLE_MAPS_API_KEY` is set, only from a number lookup on a chosen street, and only when staff, learned and index data have no exact number (an estimate counts as missing). It sends street, number, district, city and CEP. It accepts a result only with the same street number, a matching street name and within 3 km of the street, with a 4-second timeout and a daily cap (`GOOGLE_GEOCODER_DAILY_LIMIT`, default 300). It logs only Google’s status, never the address or key. The editor shows "Posição do Google Maps (online, demonstração)". Choosing a search result whose number the offline map lacks now runs a number lookup. The CEP is sent when complete. Confirmed orders teach the position as before. Client and server type checks and lint passed. Not tried against Google (no key here) or in the browser. Known limits: CEP typed after the number does not trigger a new lookup. Typing a number slowly can spend one request per digit.

- 2026-12-19 — Planned Milestone 47, optional Google Maps address lookup (owner request), deferred. It records the conflict with the local-only address rule and Google’s terms (30-day coordinate caching, no use with non-Google maps), and lists the decisions and steps needed. Planning only. No application changes or tests run.

- 2026-12-19 — Orders that use a saved customer address or a repeated order without editing it now keep their address parts and teach the position (owner request, following the browser check). The client sends only the address text and pin in that case, so the server reads the street, district, city, number and CEP back from the text (`partsOf` in `app/server/entrances.ts`) when an order or correction arrives without parts. Free-text addresses that do not match that format still store none. A correction that leaves the address alone no longer clears the stored parts. Client and server type checks and lint passed. Browser pane at 375×812 on a disposable `verify_cep2` database (a fictional customer with a saved address and pin, no learned entrances), since dropped: "Usar no pedido" with the address untouched saved the order with `cep 21240-010`, street, district and number 75 in its address parts and recorded one learned entrance at the saved pin. No console errors from that load. Correction paths were not exercised in the browser.

- 2026-12-19 — An order that uses a saved customer address or a repeated address without editing now stores its address parts too. `partsOf` in `server/entrances.ts` reads street, number and CEP back from the saved text and pin when the client sends no draft, so the CEP is kept in the parts and the confirmed pin teaches the house-number position, closing the gap found in the CEP browser check. Used by new orders and address corrections. Server type check and lint passed. No browser or database check run. (Found uncommitted in the working tree at the start of the overnight session and committed as found.)

- 2026-12-19 — Browser check of CEP and learned house numbers, on a disposable `verify_cep` database (all migrations including `202612190003_learned_entrances`, demo orders, a Gerente test account, open drawer) with the API on 127.0.0.1:3092 and Vite on 5192, since dropped. At 768×1024: the CEP field opens the numeric keypad, formats 21240010 and 21240-010 as 21240-010, drops letters and is flagged until complete. Picking Rua Jornalista Geraldo Rocha (Jardim América), number 75, CEP 21240-010, then moving the pin with Ajustar entrada kept the CEP. The saved order stored `cep` in its address parts and "…, CEP 21240-010" in its address text, the customer profile saved the same text, and one learned entrance (`origin = order`) was recorded at the adjusted pin. At 375×812: Número and CEP share a row with Complemento below. Searching "jornalista geraldo rocha, 75" offered "Posição de pedido anterior", and choosing it placed the pin at the learned point (-22.814671, -43.323839) instead of the index point about 50 m away, with "Posição de um pedido anterior. Confira a entrada." Using the saved customer address refilled street, number 75 and CEP. The repeat order kept one entrance row and one saved address. No console errors. Found: an order that uses a saved customer address without editing it stores no address parts (as before this change), so its CEP lives only in the address text and it teaches no position. One fast-typing run in the CEP field dropped the last digit right after a number lookup finished; it did not reproduce. Not checked at 1366 px or on a touch device.

- 2026-12-19 — Delivery addresses take a CEP, and confirmed delivery pins teach house-number positions (owner request). The owner first asked for a Google Maps lookup of each address. That would send customer addresses to a remote geocoder against the local-first rule, so the owner chose to keep lookup local. A CEP field (numeric keypad, formatted 00000-000, optional) sits beside Número in the address editor. It is stored in the order’s address parts and closes the address text ("…, Bairro · Cidade, CEP 01234-567"), so labels, customer profiles and repeat orders keep it. Older addresses without a CEP still parse, and adding a CEP refreshes the same saved customer address. When a staff order or an address correction saves a delivery with a street, a house number and a confirmed pin, the server records that position (`DeliveryEntrance.origin = order`) in the same transaction, unless staff already saved an entrance for that number. An unchanged position adds no row. The next lookup of that number starts there, labeled "Posição de um pedido anterior. Confira a entrada." Staff entrances always win. Migration `202612190003_learned_entrances` adds the `origin` column with default `staff`; it is additive and not applied to any database. Known limits: the CEP is not checked against the street or used for search, because the local index has no CEP data. A wrong pin that staff confirmed is learned too, until someone saves a corrected entrance. Prisma validate, client and server type checks and lint passed. No browser or database check run.

- 2026-12-19 — Browser check of the client state refactor, on a disposable `verify_state` database (demo orders, menu v1, a Gerente test account) with the API on 127.0.0.1:3091 and Vite on 5191, since dropped. Pairing as a general board led to the staff login, then the full board. Novo pedido kept its order, name, Telefone and Retirada after closing and reopening. Saving cleared the order but kept Telefone · Retirada. Pedidos, Cozinha, Entregas, Caixa, Cardápio, Estoque and Gestão all rendered live data, and elapsed minutes advanced. Stopping the API showed "Servidor indisponível" and disabled Novo pedido after the 40-second stream watchdog. The screen reconnected automatically after a restart and kept the order being entered. Revoking the device with the CLI returned the tab to pairing and cleared its token, for the general board, Chapa KDS and Totem each. The Chapa KDS showed DEMONSTRAÇÃO, updated live when a ticket started, and "Reconectar agora" reconnected at once while the automatic retry was waiting. The Totem took a kiosk order (#1053). With the order POST response dropped in the page, the stream still confirmed the sale, closed Novo pedido and cleared the order. Console errors were only the expected 428, 401 and 502 responses. Run on a 1024×768 pane only, not on a phone size or touch device.

- 2026-12-19 — Client state refactor, no new dependency and no intended behaviour change. A new `LiveProvider` (`app/src/LiveProvider.tsx`) owns the server connection, the 30-second clock, the staff lock screen and the first-load card. Paired screens read the snapshot, `online`, `clock` and errors through `useLive()` (`app/src/live.ts`) instead of props. `watchOrders` now passes one `QueueSnapshot` object instead of ten arguments. The order being keyed in Novo pedido is one reducer (`app/src/sale.ts`). Unpairing unmounts the paired workspace instead of resetting about 25 values by hand. Small row and ticket components still take `online` and `clock` as props. Client and server type checks, lint and `vite build` passed. No browser check run: pairing, unpairing, the lock screen, reconnect, a lost-POST confirmation and the kiosk still need a check on a screen.

- 2026-12-19 — Browser check of today's ordering and deadline changes, on a disposable `verify_prep` database (demo orders, Gerente, open drawer) with the API on 127.0.0.1, since dropped. Repeat taps: Pizza Média twice gave one line ×2 ("+ Mais um · 2 no pedido"); after choosing a flavour the next tap made a second line; Cachorro quente three times gave one line ×3. Deadlines, after publishing Preparo 10 min (Cachorro quente) and 25 min (Pizza Média): pizzas plus cachorros saved with deadline +25 min and "Pronto ~" matched. A delivery cachorro with Trajeto 30 saved deadline +10 and arrival +40, matching "Chegada ~". Adding a pizza to that delivery in a correction showed "prazo 04:57 → 05:13 · chegada 05:27 → 05:43", and the database matched to the second. Removing a cachorro from another order showed "Prazo mantido." and kept the deadline. No console errors from the app. README now describes prep-based deadlines, Trajeto and correction delays. Run on a 1024×768 pane only, not on a phone size.

- 2026-12-19 — A correction that adds items recalculates the order deadline (owner request). Added work means units the kitchen has not seen: a new product or option set, or more of one. It is matched by recipe rather than line id, because the editor gives lines new ids. Notes and fewer units add nothing. The added work starts at the correction and takes its own Preparo time (20 minutes if none is set). The deadline becomes the later of that and the old deadline, so it never moves earlier. The server applies this in the correction transaction (`correctedDeadline` in `app/src/recipes.ts`). A delivery's agreed arrival moves back by the same delay, unless an address change in the same correction sets a new estimate, which then starts from the new deadline. The correction review shows "prazo HH:MM → HH:MM" and the arrival change, with "Avise o cliente." for deliveries, or "Prazo mantido." A scratch run of the matching rule (same items with new ids, fewer units, one more unit, a new flavour, a product without Preparo) gave the expected results. Client and server type checks and lint passed. No browser or database check run.

- 2026-12-19 — Delivery arrival adds the prep time (owner request). The area and store minutes are now travel time. A new delivery arrives at the order's kitchen deadline plus the travel time, computed on the server from the published Preparo times (`arrivalTime` in `app/src/delivery.ts`). Novo pedido's "Chegada ~" preview uses the same sum. When a correction moves the address and asks for a new estimate, the travel starts at the deadline, or now if the order is already packed or late. Labels now say so: "Trajeto (min)" in Gestão's area editor and the manual delivery field (formerly "Prazo" and "Chegada em"), and "N min de trajeto" in the area summary and Entregas history. `tests/areas.browser.ts` follows the new label. Known limits: area times entered before this change were meant as the full wait, so arrivals are now later by the prep time until the owner lowers them. Client and server type checks and lint passed. No browser or database check run.

- 2026-12-19 — Order deadlines come from the products' Preparo times instead of a fixed 20 minutes (owner request). An order is due after its slowest product: its own Preparo (min) from Cardápio, or for a combo without one, its slowest component. Orders where no product has a Preparo time still get 20 minutes. The server sets the deadline in the order transaction from the published menu (`prepMinutes` in `app/src/recipes.ts`), for kiosk orders too. The client value is only its preview. Novo pedido shows "Pronto ~HH:MM" in its summary for orders that are not deliveries. Known limits: corrections keep the original deadline even when they add slower items. Delivery arrival ("Chegada em") still comes from the delivery area and does not add the prep time. Client and server type checks and lint passed. No browser or database check run.

- 2026-12-19 — Repeat taps now merge pizzas, cachorros and other products with required choices too (owner report). The rule from the previous entry skipped lines with a required choice still missing, and those products start that way. An untouched line now merges whether or not its choices are made, and a choice made afterwards applies to the whole quantity. To get different flavours, choose the first one before tapping again or lower the quantity. Type check and lint passed. No browser check run.

- 2026-12-19 — Tapping a product again while ordering adds one to its existing line instead of a new line (owner request). This applies in Novo pedido, the kiosk and order corrections. Only a plain line merges: same product, no option changes, no kitchen note and no required choice still missing. Once a line is customised, the next tap starts a new version as before. The card reads "+ Mais um · N no pedido" while it would merge, and a merge keeps the operator on the menu. The 100-line limit no longer blocks a tap that only raises a quantity. Known limit: explicitly picking an option's default value counts as a change. Type check and lint passed. No browser check run.

- 2026-12-19 — The kitchen ingredient strip shows a checked ingredient only while an order in the queue needs it, instead of a grey 0 (owner request). The hint to pick ingredients appears only when the station has none checked. "Em falta" still lists Esgotado ingredients with no orders, and the dialog's Todos and Em falta filters still list every station ingredient so Esgotado can be marked ahead of time. Type check and lint passed. No browser check run.

- 2026-12-19 — Cardápio's Ingredientes tab lists ingredients checked for any station's queue summary first (the ones marked "Resumo: …"), then the rest, each group A to Z (owner request). Picks are made in the editor dialog, so the list re-sorts after saving without moving a row being tapped. Type check and lint passed. No browser check run.

- 2026-12-19 — The kitchen Ingredientes dialog lists the station's checked ingredients first, then the rest alphabetically (owner request). The order is taken when the dialog opens, when the list first loads and when the filter changes, so a row stays put while it is being checked. Type check and lint passed. No browser check run.

- 2026-12-19 — Redesigned the kitchen ingredient panels (owner request). The two collapsible panels, "Ingredientes da fila" and "Marcar ingredientes em falta", are replaced on KDS screens and Cozinha by an always-visible strip under the queue counts: the station's checked ingredients with their queue totals, one "Em falta" item naming the Esgotado ingredients, and an "Ingredientes" button. The button opens one dialog (`app/src/KitchenIngredients.tsx`) that lists, per ingredient, the summary checkbox, the queue total and Disponível / Esgotado, filtered as Na fila, Todos or Em falta, with search past six items. Without edit rights the dialog shows totals only; in Cozinha · Todas it has no checkboxes. Summary picks now bump the stock version too, and kitchen screens reload the ingredient list when it moves, so picks and Esgotado marks reach every screen live. Cardápio's Ingredientes tab is unchanged. Client and server type checks and lint passed. No build or browser check run.

- 2026-12-19 — Kitchen tickets show the totals of the ingredients their station checked (owner request). The fixed "N hambúrgueres no total" line on Chapa tickets is now one line per checked ingredient, such as "Hambúrguer · 2 no total" or "Bacon · 40 g no total", on KDS screens and Cozinha cards. Each kitchen screen loads the ingredient list once for its summary and tickets (`app/src/queuePicks.ts`), so a checkbox change updates that screen's tickets at once. Until the list loads, or for Cozinha users who cannot load it, tickets show no totals. Client type check and lint passed. No build or browser check run.

- 2026-12-19 — Cardápio's ingredient editor sets the queue summary stations too (owner request). "Editar ingrediente" has a "Resumo da fila na cozinha" checkbox for each of the six stations, saved at once without republishing the menu, through the same audited `highlight` action as the kitchen panel. The Ingredientes list shows "Resumo: …" under ingredients picked for any station. Client and server type checks and lint passed. No build or browser check run.

- 2026-12-19 — Applied migration `202612190002_ingredient_queue_highlight` to the restaurant database at the owner's request, after a backup to ignored `app/data/backups/primos-before-202612190002.dump` (28 tables). Prisma reports the schema up to date. Counts and an ingredient checksum (id, name, unit, version, availability, hidden) unchanged: 78 ingredients (2 tracked, none Esgotado), menu version 59, 42 orders, 69 audit events. Hambúrguer (un) is on Chapa; no other ingredient is highlighted and none has a null list. The API was not running. No browser check of the checkboxes yet.

- 2026-12-19 — Each kitchen station picks the ingredients its "Ingredientes da fila" summary shows (owner request). The summary used to show only a fixed hambúrguer count. Every row in the panel now has a checkbox for the current station: a KDS screen for its own station, Cozinha (with ingredients.availability) for the filtered station. Checked ingredients show their queue total in the summary line. "Todas" shows every station's picks and has no checkboxes. Choices are stored per ingredient on the server and audited, without bumping the stock version. Merging keeps the union of both ingredients' stations. Migration `202612190002_ingredient_queue_highlight` adds `Ingredient.highlightStations` and keeps Hambúrguer on Chapa. Known limits: other screens pick up a change when they reload, reconnect or open the panel; Cozinha users without ingredients.availability cannot load the list, so they see no summary items; ingredients from old orders without a catalog match have no checkbox. Server and client type checks and lint passed. Migration not applied to any database; no build, browser or database check run.

- 2026-12-19 — Fixed duplicated "Ingredientes da fila" panels when switching Cozinha station filters (owner report). The ingredient panel added on 2026-12-19 shared its React key with the demand panel beside it, so React kept stale copies. Each panel now has its own key. Browser pane at 375×812 on a disposable database: two rounds through all 7 filters showed at most one of each panel. Database dropped. No tests run.

- 2026-12-19 — Kitchen ingredient panel shows only relevant ingredients (owner request). Ingredients carry the stations where recipes prepare them. A KDS screen lists only its own (Chapa 19 of 78; Fritura 4, Bebidas 11, Cachorro-quente 18, Pizza 29, Embalagem 18), and Cozinha follows its station filter, with "Todas" listing every ingredient a product uses. Ingredients no product uses never appear in the kitchen. Cardápio still lists everything. Type check, lint and build passed. Browser pane at 375×812 on a disposable database: Chapa KDS showed its 19, Cozinha Todas 78 and Fritura 4, no overflow. Test databases dropped. No migration.

- 2026-12-19 — Applied migration `202612190001_ingredient_archive` to the restaurant database at the owner's request, after a backup to ignored `app/data/backups/primos-before-202612190001.dump`. Prisma reports the schema up to date. Counts unchanged: 78 ingredients (2 tracked, none Esgotado, none hidden or merged), menu version 55, 40 orders, 56 audit events. The API was running during the additive change and still answered /api/health with 200. It was not restarted.

- 2026-12-19 — Milestone 44 software verified in the browser: add, hide, show and merge ingredients from the Ingredientes tab. Fixed the list staying on an empty Ocultos view. The migration is not applied to the restaurant database.

- 2026-12-19 — Milestone 44 server step: create, merge and hide ingredients, with the rules and checks recorded in the milestone. The migration is not applied to the restaurant database.

- 2026-12-19 — Applied migration `202612180005_ingredient_availability` to the restaurant database at the owner's request, after a backup to ignored `app/data/backups/primos-before-202612180005.dump`. Prisma reports the schema up to date. Counts unchanged: 78 ingredients (all Disponível), menu version 55, 40 orders, 54 audit events. `ingredients.availability` was added to Cozinha and Cópia de Gerente (and to the Gerente system role, which already holds every permission); Caixa and Atendente did not get it. The API was not running and was not restarted.

- 2026-12-19 — Milestone 43 software verified in the browser on a disposable database, at phone and desktop sizes, as recorded in the milestone. Fixed the "em falta" removal chip: the label is now under the name and not struck through. The migration is not applied to the restaurant database.

- 2026-12-18 — Milestone 43 kitchen and order entry. **Marcar ingredientes em falta** is a collapsible panel on Cozinha (for roles with `ingredients.availability`) and on KDS screens; it loads the list only when opened. Novo pedido and the Totem show missing removable ingredients as removed, disabled and labelled "em falta", and the preview applies the same removals as the server. Type check, lint and build passed. No browser check yet.

- 2026-12-18 — Milestone 43 Cardápio tab: **Produtos | Ingredientes**. New `IngredientBoard` with search, the in-falta count, rows with green Disponível and red Esgotado, name and Editar opening an editor (name, unit buttons locked when tracked, products using the ingredient), and a per-row error. The shared green and red choices moved to `styles.ts`. Type check, lint and build passed. No browser check yet.

- 2026-12-18 — Milestone 43 server step: ingredient availability with automatic removal of removable ingredients, order refusal where an Esgotado ingredient is still needed (new lines only on edits), the `ingredients.availability` permission, KDS access and `/api/ingredients` for listing, toggling and renaming. Verified as recorded in the milestone. Started at the owner's request with the 5-hour allowance near 90%.

- 2026-12-18 — Planned Milestone 43 (Ingredientes tab with availability) with the owner's decisions recorded above. Checkpoint only: the 5-hour usage allowance was at 90%, so no code was started. Next action: the server step.

- 2026-12-18 — Cardápio: tapping the price also opens the product editor (owner request). Like the name, it is a 56 px tall target left out of the Tab order, and the two share one style. Type check, lint and build passed. Browser pane on a disposable database: tapping the X-tudo price opened its editor, the target measured 61×56 px at 375×812 and 110×56 px right-aligned at 1280×800, there was no overflow, and the database was dropped. No tests run.

- 2026-12-18 — Cardápio: tapping a product name and its details opens the product editor, like **Editar** (owner request). The name area is a 56 px tall target, left out of the Tab order so keyboard users still have a single stop, the labelled Editar button. Type check, lint and build passed. Browser pane at 375×812 on a disposable database: tapping X-tudo opened its editor, there was no horizontal overflow, and the database was dropped. No tests run.

- 2026-12-18 — Fixed a brief "Falta componente" warning, and the row height jump it caused, when switching a product from Esgotado to Disponível in Cardápio. While publishing, the row showed the new choice but checked components against the old availability. The check now uses the shown value. Browser pane at 375×812 on a disposable database: a MutationObserver over two Esgotado/Disponível round trips saw no warning text, the row stayed 129 px tall, and the menu reached version 5. The database was dropped. No tests run.

- 2026-12-18 — Cardápio rows now offer only **Disponível** (green when pressed) and **Esgotado** (red when pressed), at the owner's request. Archiving is rare and retires a product, so it moved back into the product editor as **Arquivar produto**, a checkbox at the bottom with an explanation, applied on publish. An archived product shows "Arquivado · fora do cardápio" in red under its name with neither button pressed, and tapping Disponível restores it. `ChoiceGroup` options can set a pressed `tone` (`ok` or `danger`); white text has about 7:1 contrast on both. Type check, lint and build passed. Browser pane at 375×812 on a disposable database: X-tudo marked Esgotado in red, Big primo archived from the editor and restored from the row, no horizontal overflow. The database was dropped. No tests run.

- 2026-12-18 — Verified Milestone 45 (pairing code, then numbered 43). Unit tests, all 15 integration suites, build and a browser pass of the pairing card at desktop and phone sizes passed, including the Registro entry and refusals for Caixa, a missing session and an unpaired request. Auto-hide timing and physical devices were not checked.

- 2026-12-18 — Cardápio: **Disponível / Esgotado / Arquivado** moved out of the product editor onto each product row (owner request), so availability changes with one tap. Each tap publishes the product right away with the usual version check. All rows are disabled until the new revision arrives, so quick taps never send a stale version. Errors show under the row. "Sem estoque" and "Falta componente" now appear as a warning under the product name. **Editar** is a separate 48 px button. Fixed in `ChoiceGroup`: a pressed button kept a grey label while disabled (offline or while publishing), so pressed labels now stay white everywhere. Type check, lint and build passed. Browser pane on a disposable database at 375×812, 320×640, 768×1024 and 1280×800: marking X-tudo Esgotado and back published versions 2 and 3, pressed states were correct, the editor no longer shows the choice, there was no horizontal overflow and the smallest button was 48 px. No tests run, and none were added.

- 2026-12-18 — Milestone 45 (pairing code, then numbered 43). Managers with `devices.manage` can show the pairing code in Gestão · Dispositivos; each reveal is audited and the code hides after 2 minutes. Server and client type check and lint passed. No tests or browser checks run.

- 2026-12-18 — Applied migration `202612180004_ingredient_catalog` to the restaurant database at the owner's request, after a backup to ignored `app/data/backups/primos-before-202612180004.dump`. Prisma reports the schema up to date. Row counts unchanged (2 ingredients, 19 stock movements, 40 orders, menu version 4), and both existing ingredients (the mineral waters) are tracked. The API was not running and was not restarted. Its next start writes menu version 5, linking every portion and merging the pizza toppings.

- 2026-12-18 — Milestone 42 software verified. Fixed three issues found by the checks: untracked catalog rows blocked demo reset and raised a false low-stock alert, and opening an existing catalog name in Estoque failed. Added `tests/catalog.integration.ts` for the one-time upgrade and stock across it. Unit tests and six integration suites passed on fresh databases, plus a browser pass of the recipe editor and Estoque opening at 375×812. Next: `npm run db:deploy` on the restaurant database and an owner review of the half-pizza portions.

- 2026-12-18 — Milestone 42 pizza merge. One stock ingredient per topping, with half-pizza amounts scaled by area (owner decision), in the seed and through the one-time startup upgrade for existing menus. Type check, lint and build passed. No tests run. Next: run the tests and a browser check, then apply the migration to the restaurant database.

- 2026-12-18 — Milestone 42 editor and Estoque screens. Recipe rows suggest and link catalog ingredients and flag new names; Estoque opening lists the catalog rows the menu uses. Type check, lint and build passed. No tests or browser checks run. Next: the pizza merge.

- 2026-12-18 — Milestone 42 server change (owner request to reduce duplicated ingredients). Recipe portions reference catalog ingredients by ID, new names become untracked catalog rows, and stock matches by ID with a name-and-unit fallback for older orders. Additive migration `202612180004_ingredient_catalog`, not yet applied to the restaurant database; the next API start applies the ID backfill as one new menu revision after `npm run db:deploy`. Server and client type check and lint passed. No tests or browser checks run. Next: editor and Estoque screens, then the pizza merge.

- 2026-12-18 — Converted the remaining short, frequently used drop-downs to tap buttons (owner request). Converted: item choice groups in the order menu (for example Refrigerante), pizza add-ons by half (Nenhum, 1ª metade, 2ª metade, inteira, four per row on phones), Editar pedido → **Forma de pagamento**, Cardápio → **Disponibilidade**, and Entregas → **Escolher motoboy** and **Área de entrega**. `ChoiceGroup` gained per-option details and disabling, a hint, a compact layout and `maxButtons`, which falls back to a select beyond six options. So pizza flavours (17) stay selects, and couriers or areas switch to a select if there are more than six. Kept as selects: staff roles, screen pairing, recipe stations and units, default option, combo products, stock ingredients and products, courier and category filters, and map vertex editing. Fixed mid-word breaks in narrow buttons. Type check, lint, build and 32 unit tests passed. Browser pane at 375×812 on a disposable database: pizza choices and add-ons, courier assignment, payment method in Editar pedido and availability in the product editor, with 48 px or larger targets and no overflow. Not checked: Área de entrega with real overlapping areas. The Playwright browser scripts in `app/tests/*.browser.ts` still use `selectOption` for Tipo and Área de entrega and need updating before they can run again.

- 2026-12-18 — **Canal** and **Tipo** in Novo pedido → Dados are tap buttons instead of drop-downs (owner request). Canal lists Balcão, Telefone, WhatsApp, iFood and Totem, most frequent first; Delivery terminals hide Totem and Caixa hides Canal, as before. Added `ChoiceGroup` in `ui.tsx` for short, frequently changed choices, and recorded the rule in AGENTS.md: tap buttons for about two to six options, native selects for long lists and rare settings. Type check, lint and build passed. Browser pane on a general screen at 375×812 and 1024×768 with a disposable database: 48 px targets, no overflow, choosing Telefone and Entrega shows the delivery fields. No tests run.

- 2026-12-18 — Delivery orders can be marked **Já pago** at entry (owner request), for Pix paid online or payment in person at the counter. **Pago com** offers Pix, Cartão and, for staff with drawer access, Dinheiro with **Valor recebido** and change. The server records the receipt in the open Caixa shift in the order's transaction (`payment` on POST orders), so the order shows as paid and can leave without passing through Caixa. Owner decision: anyone who takes orders, including Delivery terminals, may record Pix or card. Cash needs the drawer operator or cash.allShifts. No open shift refuses the order. **No caixa** is removed from new orders (owner request). New deliveries start with no Recebimento choice and must pick one. Editar pedido still shows it for older orders. 32 unit tests and 14 isolated integration suites passed, including the new `tests/prepaid.integration.ts`. It covers the receipt and totals, cash change and shortfall rollback, prepaid-only, the Totem, cash permission, double payment, no open shift, and Delivery terminal HTTP with and without drawer access. Browser pane at 375×812 on a disposable database: no default choice, blocked submission, Já pago with Pix default, cash change R$ 29,50, order shown as Pago, the receipt in shift 1 and Editar pedido locked. Physical devices and keyboard-only use not checked.

- 2026-12-18 — **Recebimento** in delivery details is no longer a drop-down (owner request). Four 56 px choices in two columns: **No caixa** (pago antes da saída), **Dinheiro** (na entrega, com troco), **Pix** and **Cartão** (na entrega). The selected one is filled dark. Choosing cash shows **Troco para**, and tapping the current choice again keeps the change amount. On paid orders in Editar pedido the choices are disabled, the unselected ones dimmed, with the existing hint to reverse the payment first. Type check, lint and build passed. Browser pane check at 375×812 on a disposable database: choice, change field, 56 px targets, no overflow. The disabled state was checked by computed style only.

- 2026-12-18 — Verified Milestone 41. 32 unit tests passed. The new `remember` integration suite and all 12 existing integration suites passed, each on a fresh migrated `verify_` database that was dropped afterwards. Playwright is not installed, so the browser check used the desktop app's browser pane against a local test server with fictional data, as a Delivery terminal at phone and cashier sizes. It covered saving, phone match, saved addresses, duplicate names, the customer book, reference refresh and pin save and reuse. No defects found. The on-screen keyboard height, keyboard-only navigation and physical devices were not checked.

- 2026-12-18 — Implemented Milestone 41, delivery customer lookup and saving (owner request). Typing a phone with DDD finds the saved profile, saved addresses are tappable rows with their map pins, and the order form can save a new customer, add an address or refresh a saved one in the order transaction. Customer lookup and the customer book now work on Caixa and Delivery terminals. No migration: pins go in the existing address JSON. Client and server type checks, lint and build passed. No tests or browser checks were run. The uncommitted development binding and TLS edits in `app/server/dev.ts` and `app/server/index.ts` are not part of this change.

- 2026-12-18 — Receipts in **Recebimentos** follow the Caixa list pattern (owner request). Each receipt is a tappable row showing method, who recorded it and status. It opens a dialog with the amount, tender and change, any reversal, the order items and **Estornar recebimento**. The reversal form opens inside that dialog. Type check, lint and build passed. No browser check.

- 2026-12-18 — Order items now appear in the cancel and refund reviews and under each receipt in **Recebimentos** (Resumo do turno). Receipts show items when the order is in the current snapshot. Type check, lint and build passed. No browser check.

- 2026-12-18 — Caixa dialogs list the order's items with choices and kitchen notes, scrolling when long (owner request). Type check, lint and build passed. No browser check.

- 2026-12-18 — Caixa lists now open dialogs (owner request). Tapping an order to receive opens its payment form with Editar and Cancelar. Tapping another open order opens Editar and Cancelar, with Cancelar set apart. Tapping a completed order opens the refund review directly. A successful payment closes the dialog and shows the confirmation on the panel. Type check, lint and build passed. No browser check.

- 2026-12-18 — Caixa no longer uses drop-down lists (owner request). **Pedidos a receber**, the other open orders list and **Reembolsar pedido concluído** use one tappable list on general and dedicated Caixa screens. Each row shows the number, customer, order type and amount, with a 56 px target. Tapping again clears the selection, and long lists scroll inside the panel. Type check, lint and build passed. No browser check. Usage was near the five-hour limit.

- 2026-12-18 — Added refunds to Caixa, including the dedicated Caixa terminal (owner request). **Reembolsar pedido concluído** lists completed orders with a refundable balance and opens the existing refund review, with counter approval when needed. The approval suite now covers an approved refund on a Caixa terminal. Unit tests and the approval, corrections and http suites passed. Lint and build passed. No browser check. No migration. Session usage was near the five-hour limit after this step.

- 2026-12-18 — Added per-item stock returns when cancelling a prepared order (owner request). The cancel review shows **Devolver ao estoque** with a counter per order line. The server validates the counts against each line and returns the recipe ingredients of those units from the order's snapshot as `return` movements, capped by the order's net consumption. Prepared and discarded food stays consumed. Before preparation the choice has no effect, and the reservation is released as before. The new returns suite passed, with 31 unit tests and the inventory, corrections, details, approval, hono and http suites on fresh databases. Lint and build passed. No migration needed. No browser check.

- 2026-12-18 — At the owner's request, allowed cancellations and refunds, by permission or counter approval, on dedicated Caixa and Delivery terminals. Caixa and Entregas now show **Cancelar pedido**, kept apart from frequent actions. The approval suite covers an approved cancel on a Caixa terminal and the delivery-only limit on a Delivery terminal. 31 unit tests and the approval, corrections, roles, hono and http suites passed on fresh databases. Lint and build passed. No browser check. No migration needed.

- 2026-12-18 — Applied migration 202612180003_counter_approval to the restaurant database after a backup in app/data/pre-milestone-40-*.dump. Row counts, staff records and the six existing corrections are unchanged. New PIN and approver columns start empty, and Prisma reports the schema up to date. Restart the API to run Milestones 39 and 40.

- 2026-12-18 — Implemented and verified Milestone 40, counter PIN approval. Migration 202612180003 adds the PIN columns and `OrderCorrection.approvedBy`. It is additive and generated with `prisma migrate diff`. Also fixed a Milestone 39 bug where cancellations required the edit-any permission. 31 unit tests and 11 integration suites passed, each on a fresh migrated database. The new approval suite covers refusal without approval, PIN setup rules, self and unauthorized approvers, the five-failure lock and clearing, approval records and audit entries, no approval for permission holders, and the per-screen throttle. Lint and build passed. The migration is not applied to the restaurant database. Browser checks were not run.

- 2026-12-18 — Applied migration 202612180002_custom_roles to the restaurant database after a backup in app/data/pre-milestone-39-*.dump. Results match the earlier test copy: manager → Gerente, attendant → Atendente, staff login, hash and status columns unchanged, and other tables' row counts unchanged. Prisma reports the schema up to date. The running API predates Milestone 39 and must be restarted.

- 2026-12-18 — Milestone 39 software verification. A read-only dump of the restaurant database was restored into an isolated `verify_` database and migrated. Both accounts moved to the matching roles (manager → Gerente, attendant → Atendente) with unchanged login, password hash and status columns. Every other table kept its row count, and the only new data is the four seeded roles. `prisma migrate diff` shows the schema matches, apart from a pre-existing `Order.menuVersion` foreign key difference that the unmigrated copy also has. 31 unit tests passed. Nine existing integration suites passed, each on its own fresh migrated database (hono, http, corrections, details, areas, customers, inventory, manager, pins). The new roles suite passed. It covers creation, forged and duplicate names, enforcement, next-request effect, stale versions, the locked Gerente, self-edits, terminal sign-in, the kitchen privacy view, archive and delete, the last-manager guard (including two concurrent removals) and audit entries. Lint passed. All test databases and the dump were removed. The migration is not applied to the restaurant database. Browser checks of Funções were not run.

- 2026-12-18 — Implemented Milestone 39. Added the permission catalog, the Role table and migration seeding Gerente (locked), Caixa, Atendente and Cozinha with unchanged access. Server and client checks now use permissions, and Gestão has a Funções editor with sensitive-permission confirmation. Role and account commands are audited and validated with Zod. The CLI accepts role names. The README and HTTP inventory are updated. Client and server type checks and lint passed. The migration has not been applied, and no tests or browser checks were run. Planned Milestone 40 for manager PIN approval at the counter.

- 2026-12-18 — Planned Milestone 39 for manager-defined roles: a code-defined permission catalog, roles stored in PostgreSQL with a locked Gerente role, behaviour-preserving migration of the four existing roles, server checks by permission, a Funções editor in Gestão and auditing. Planning only. No application changes or tests run.

- 2026-12-18 — Milestone 38 migration complete. Gestão, delivery areas, map controls and the Totem now use MUI and Tailwind. App.css, Areas.css, Kiosk.css and ManagerPanel.css were removed, and Tailwind preflight replaced the legacy layer. Vendor code is split into MUI and React chunks; the main app chunk is 193 kB. Build and lint passed. Fixture pages were rechecked after the reset, and h3 and list spacing were restored. Coordinate fields keep the full keyboard so the minus sign stays available. Screens that need live API data, physical devices and keyboard-only navigation are not yet verified. No tests were run.

- 2026-12-18 — Milestone 38 Cardápio and Estoque migrated. Removed MenuManager.css, Stock.css and dead App.css rules. Build and lint passed. Rendered the seed catalog list and product editor at 1366×900. Estoque was not rendered, because it needs inventory records from the API. No tests were run. Next are Gestão, the maps and the Totem.

- 2026-12-18 — Milestone 38 Caixa and Entregas migrated. Removed CashBoard.css, DeliveryBoard.css and the matching App.css rules. Build and lint passed. Rendered Caixa with a fictional open drawer, receipts and a reversal at 1366×900. Entregas was not rendered, because it needs delivery records from the API. No tests were run. Next are Cardápio and Estoque.

- 2026-12-18 — Milestone 38 order entry migrated, including the Totem's use of the picker. Removed OrderEntry.css, CustomerBook.css and the matching App.css and Areas.css rules. Build and lint passed. The seed catalog was exercised on a temporary page at 1366×800 and 375×812: adding items, removal and extras panels, required pizza halves, page switching and the checkout bar. Delivery fields, the customer book and corrections were not rendered, because they call the running API. No tests were run. Next are Caixa and Entregas.

- 2026-12-18 — Milestone 38 boards migrated: Pedidos, Cozinha, the KDS station screen and the ingredient panel. Removed KitchenDisplay.css and the board rules in App.css. Build and lint passed. Rendered the demo fixture on a temporary page at 1366×900 and 375×812, covering late tickets, kitchen notes, filters and the phone grids. No tests were run. Next is order entry.

- 2026-12-18 — Milestone 38 app shell migrated: top bar, view navigation, terminal title, connection status, operator area, page notices, sale action and footer. Removed their legacy CSS; `.queue`, `.online` and `.brand` remain for the menu editor and Totem. Build and lint passed. Checked the shell components on a temporary page with fictional data at 1366×768, 820×1180, 375×812 and 340×700. Covered 2, 4 and 7 navigation items and 48 px touch targets. The live app was not checked with a staff session. No tests were run. Next are the order and kitchen boards.

- 2026-12-18 — Started Milestone 38 with Tailwind CSS 4 and MUI after gluestack-ui proved unsupported on Vite web. Added the shared theme, CSS layer order and field components. Migrated search, fullscreen, pairing, sign-in and loading screens; other screens keep their CSS in the legacy layer. Build and lint passed. The main chunk is now 549 kB and triggers Vite's size warning alongside the map chunk. The pairing screen was checked in the browser pane at desktop and 812×375 for field heights, label association and the focus ring. Staff sign-in was not viewed. No tests were run. Next is the app shell.

- 2026-12-18 — Milestone 37 software checks passed. Build (Vite map chunk size warning), lint, 31 unit tests, nine isolated PostgreSQL integration suites and ten Chrome scenarios passed. Rechecked entrance and details scenarios after final UI changes. Verified installed street index hash against rebuilt bundle. Browser checks used simulated device sizes. Restart API and reload clients before on-site review. Deferred milestones remain on hold.

- 2026-12-18 — Added number suffixes, Sem número, pin adjustment, named gate selection and correction, dispatch labels and manual fee handling. Offline Chrome at 390, 768 and 1366 px verified shared entrances, corrected coordinates and previous revisions. Added tests for parity, reindexing and conflicting mapped entrances.

- 2026-12-18 — Applied additive migration 18 to the isolated template and local Primos database. Verified schema status and TypeScript build. Installed rebuilt tiles with 267 entrance records and 4,880 range segments across the extract. Kept previous bundle in data/maps-before-37. Jardim América still has only one mapped number.

- 2026-12-18 — Started Milestone 37. Baseline Jardim América coverage was one number on 75 indexed street entries. Extended the importer, number refinement and close-zoom labels. Type checking passed. A staged rebuild is running.

- 2026-12-18 — Scheduled Milestone 37 next for expanded house-number coverage, number and entrance confirmation, local corrections and reuse. Planning only. No application changes or tests run.

- 2026-12-18 — Milestone 35 software verification complete. Build and lint passed, with a Vite size warning for the lazy-loaded map and worker. All 29 unit tests, nine isolated PostgreSQL integration scenarios and nine Chrome workflows passed. Simulated offline clients at 390×844, 768×1024 and 1366×768 used real local tiles and address data. Rehearsed a staged rebuild with identical street index checksum. Installed map data stays under app/data/maps outside Git. Device hardware and restaurant Wi-Fi remain unverified. Deferred milestones remain on hold.

- 2026-12-18 — Number lookup uses the street and locality across index rebuilds. Verified 29 unit tests, all nine PostgreSQL integration scenarios, and the offline map workflow at 390, 768 and 1366 px. Confirmed a point-only edit preserves history, requires an area decision and can revise the arrival promise. Final browser rerun and import rehearsal in progress.

- 2026-12-18 — Shared address form supports local suggestions, reverse and number lookup, confirmation, manual fallback and preserving the original promised time unless changed. Point-only corrections now update coordinates and zone. Build, lint, 26 unit and eight integration tests passed. The area browser check passed after updating the map selector. Dedicated map browser checks are in progress.

- 2026-12-18 — The shared map now uses dynamic vector tiles with bundled Noto Sans, styles and worker. Built and inspected the area editor in Chrome. Fixed worker loading and confirmed local tile requests and street labels. Next, synchronize order fields and persist point-only edits.

- 2026-12-18 — Imported the OSM France Rio state extract into ignored app/data/maps. Generated 16,048 tiles, 69,548 street/locality entries and 2,846 reverse lookup cells. Four incomplete administrative boundaries were skipped. Checked server types, duplicate streets, accent-insensitive matches and a mapped number. UI integration is next.

- 2026-12-18 — Milestone 36 software verification complete. Build, lint, 26 unit tests, eight isolated PostgreSQL integration scenarios and eight Chrome scripts passed on the final code. The private listener shared snapshots and SSE over a virtual adapter. Physical phone and restaurant Wi-Fi checks remain open. Existing uncommitted development host and TLS edits are outside the migration. Next is Milestone 35 for offline maps and delivery entry.

- 2026-12-18 — Passed Hono handler checks, private-interface menu restrictions, stale publication and duplicate kiosk requests. Preserved generic order write failures. Temporary HTTPS checks verified HSTS, static asset HEAD, SSE heartbeat, stream closure and listener shutdown using SIGTERM.

- 2026-12-18 — Retired the legacy dispatcher. Build, lint, 26 unit tests, seven PostgreSQL scenarios and the separate private virtual-interface phone listener check passed. Chrome and shutdown verification in progress.

- 2026-12-18 — Six PostgreSQL integration scenarios and the new HTTP baseline passed on separate fresh databases, including simultaneous payments and tickets, SSE reconnect and session revocation.

- 2026-12-18 — Order and settlement routes type-check with parsed inputs, typed transition failures and server-side pricing. Runtime integration checks are in progress.

- 2026-12-18 — Added queue projections, loopback-only publishing, customer and area schemas. Server type checking passed before cutover.

- 2026-12-18 — Prepared typed device and staff context, throttled access routes and a streamed input limit. Server type checking passed. Listener cutover remains pending.

- 2026-12-18 — GET /api/health runs through the Hono factory and Node adapter. Pairing and staff login use Zod 4 input schemas in the existing Node dispatcher. Build and lint passed. Runtime parity and automated tests remain unverified. Next, extract shared authentication and body handling and move pairing and session routes to Hono.

- 2026-12-18 — Moved Milestone 36 before 35, inventoried the HTTP surface and pinned Hono 5.0.3, @hono/node-server 2.1.13 and Zod 4.6.7. Next, switch health to the Hono adapter.

- 2026-12-17 — Installed the Hono skill bundle and Zod skill locally and planned Milestone 36. Milestone 35 remains next. No runtime dependencies or server code changed in this planning step.

- 2026-12-17 — Scheduled Milestone 35 next for metropolitan offline maps and two-way map and address selection in delivery orders. Preserved the existing deferred milestone numbers. Planning only.

- 2026-12-17 — Refined the shared delivery map with layered roads, screen-sized labels, a distance scale, matching area colors and a delivery pin. Added pan, pinch, fit, direct area selection and numbered boundary editing with undo. Existing saved areas and local street data are unchanged. Build, lint and diff checks passed. Reviewed Chrome previews of fictional areas and pins at phone and desktop sizes. Automated scenarios and physical touch gestures were not tested.

- 2026-12-17 — Caixa accepts Entrega under Novo pedido → Dados → Tipo on dedicated and general screens. Consumo no local stays the default. Counter-origin deliveries use the regular delivery validation and queue. The general Caixa tab stays open after entry. Build, lint and diff checks passed. Browser and automated tests were not run for this change.

- 2026-12-17 — Editar pedido → Dados now supports order-specific customer contact, delivery address, reference, area, fee, collection, cash change and payment preferences. Confirmed paid corrections preserve an audit trail and validate cash tender. Build, lint, 26 unit tests, six PostgreSQL scenarios and eight Chrome suites passed on disposable data. Chrome verified phone, tablet and desktop layouts, live updates, reloads, ready-state preservation, changed items, price overrides, receipt replacements and change. Physical device and external payment processing checks were not performed.

- 2026-12-17 — Applied the additive order contact and preferred payment migration. Details-only corrections preserve kitchen, inventory and original food prices. A confirmed manager payment method correction reverses and replaces an unrefunded receipt in its open shift, preserving the payment date. Build and six isolated PostgreSQL scenarios passed, including reporting day boundaries. Next, connect the shared editor and check browser workflows.

- 2026-12-17 — Editar pedido opens the shared new-order cart directly from Pedidos, Caixa and Entregas, including dedicated terminals. Paid orders remain accessible to managers and revised totals clear stale cash tender. Customer and delivery details stay fixed. Build, lint, 26 unit tests, isolated inventory and corrections integration checks and all seven Chrome suites passed. Verified ready edits, blocked handoff until repacking, live kitchen updates, cash amount reset, ingredient removal, delivery fee and tender, and paid increase protection. Browser viewports covered 320–1366 px. Physical devices remain untested.

- 2026-12-17 — Managers can reopen ready orders for preparation. Packing and affected stations reset, and prior consumption offsets new reservations. Cashier and Delivery terminals accept item edits only, with delivery-only scope and no drawer adjustments on Delivery. Build, 26 unit checks and isolated PostgreSQL inventory and correction scenarios passed. Next, expose the shared editor and exercise it in Chrome.

- 2026-12-17 — Gestão → Equipe now accepts manual passwords (8–128 characters) or editable random passwords on creation, reset and reactivation. Blank fields and CLI requests retain server generation. Manual passwords are hashed without returning them or logging them in access events. Build, lint and diff checks passed. Browser and sign-in tests were not run.

- 2026-12-17 — Managers can receive payments and settle courier collections on any open shift. Caixa and the API share the same owner-or-manager rule. Receipts identify the signed-in operator and use the opener for historical records. Applied the additive payment recorder migration to local PostgreSQL and regenerated Prisma Client. Build, lint and diff checks passed. A live cashier-to-manager payment was not exercised.

- 2026-12-17 — Added frame-by-frame ingredient regression checks. Chrome measured no change in the monitored controls’ positions or sizes across 312 taps and clicks in the cart, corrections, costing, kiosk and a combo crossing R$100. Tested 320×568, 390×844, 844×390, 768×1024, 1024×768 and 1366×768 using browser emulation, without physical devices. Build, lint, 26 unit tests and six browser suites passed.

- 2026-12-17 — Shared dialogs now dismiss on outside clicks and taps with a fallback for older browsers. Kiosk cancellation and inactivity prompts return to the order. Required recovery prompts and in-progress saves remain protected. Chrome checks passed for mouse, touch, inside clicks, dragging out, Escape, the fallback and a delayed save.

- 2026-12-17 — Stabilized ingredient removal across order entry, corrections, combos, kiosk and stock costing. Buttons keep their names and use a strike-through for removed ingredients. The editor shows a removal count and the collapsed line retains the kitchen summary. Unified pressed and hover feedback across selection controls. Source review and Git whitespace check only. Browser behavior remains unverified.

- 2026-12-17 — Final upgrade check for 26 → 25 → 27 → 24. Captured a private backup under ignored app/data, restored it to an isolated PostgreSQL 17 cluster and verified original column checksums and row counts before and after migrations 012–015. Applied the same migrations to the idle local database and repeated the comparison. All 17 original tables matched. Prisma reports all 15 migrations current. Application reads returned 19 orders and 29 products. Removed the temporary cluster. No test orders or accounts were added to the shared database. No development remains in the authorized milestones. Next is owner review of correction policy, delivery boundaries, recipe units and real starting balances before physical device testing. Deferred work remains on hold.

- 2026-12-17 — Milestone 24 software verified. Managers can register and count stock, buy and receive partial quantities, review movements and estimate product margins including chosen options. Fixed a mobile filter overflow and kept the receiving field visible on rotation. Corrected a browser assertion to await each screen’s independent refresh. Final build, lint, 26 unit tests, all four isolated integration and Chrome scenarios and the São Paulo reporting cutoff passed. Touch emulation covered 320–1280 px including reduced height. Physical hardware remains unverified. Upgrade preservation check pending.

- 2026-12-17 — Milestone 24 inventory checkpoint. Migration 015, stock movements, reservations through packing, receipt costing, low-stock manager alerts, menu availability, suppliers, purchasing and counts are implemented. Build, lint, 26 unit checks, PostgreSQL day cutoff and isolated last-unit race, customization, edit, cancellation, receipt and discrepancy checks passed. Next implement the Estoque workspace, verify in Chrome and rerun regression checks. The shared database is untouched.

- 2026-12-17 — Milestone 27 verified. Added opt-in profile linking, normalized phone and name search, multiple addresses and immutable order contact snapshots. Repeat orders use current channel prices and flag changed or unavailable choices. No automatic merging of historical orders. Build, lint, 24 unit tests, two isolated PostgreSQL checks and Chrome profile, history, repeat, price and address changes and KDS exclusion passed. Migration 014 tested in isolation. Next is inventory.

- 2026-12-17 — Milestone 25 verified. Added immutable delivery plans, local street search, tap and coordinate polygons, explicit coverage review and authoritative quotes. The bundled ODbL extract covers Jardim América and surroundings only. House numbers require a pin or manual choice. Manual pricing remains until first publication. Build, lint, 22 unit tests, isolated PostgreSQL day cutoff, plan race and cashier reconciliation checks passed. Chrome verified 1130 px drawing, 375 px pin matching and manual selection with the map blocked, disable and retained order details. Migration 013 tested in isolation. Next is Milestone 27.

- 2026-12-17 — Milestone 26 verified. General boards support edits with current pricing, cancellations, partial and full manual refunds and order history. Manager approval is required after prep starts or for paid orders, cancellation and refunds. Ready orders cannot be edited. Build, lint, 20 unit tests, isolated PostgreSQL corrections and reporting tests and Chrome touch checks (375, 1024 and 1280 px) passed. Verified live KDS correction and cancellation notices, shift statement and refund. Shared database remains unchanged. Next is Milestone 25.

- 2026-12-17 — Milestone 26 API checkpoint. Added correction snapshots, version guards, transactionally rerouted tickets, cancellation and manager refunds in the current shift. Build, lint, 20 unit checks, an isolated PostgreSQL corrections test and the São Paulo cutoff check passed. Migration 012 applied only in isolation. Next implement Pedidos controls and verify in Chrome.

- 2026-12-17 — Preserved milestone numbers and reordered the next work to 26, 25, 27, then 24. Saved the remaining roadmap for owner review after inventory. Milestone 14 stays at final rollout.

- 2026-12-17 — Made touch-first design a repository guideline and scheduled the remaining interface work for Milestone 23. Moved inventory to Milestone 24 and delivery areas to Milestone 25.

- 2026-12-17 — Scheduled dedicated Caixa, Delivery and self-service Totem screens for Milestone 22. Moved inventory and delivery areas to Milestones 23 and 24. Planning only.

- 2026-12-16 — Started Milestone 10. Generated the Prisma 7 client and deployed the initial schema on an isolated PostgreSQL 17 cluster. Import and API cutover follow.
- 2026-12-16 — Imported a read-only SQLite snapshot into empty PostgreSQL tables in one transaction. Matched 5 orders, 9 lines, 5 devices, 17 tickets, 13 order events and 34 station events. Original file retained.

- 2026-12-13 — Initialized Git and scaffolded `app/` with React, TypeScript, and Vite. Dependencies are installed. No tests have been added or run.
- 2026-12-13 — Added the canonical order, line item, status, channel, and prep-station types; demo menu/orders; and browser-local persistence. Next: build the order board and entry flow.
- 2026-12-13 — Added the Portuguese operator dashboard, manual order form, station filters, order lifecycle actions, elapsed/promised-time indicators, and local persistence. All remain single-browser prototype behavior. No tests have been added or run.
- 2026-12-13 — Added root run instructions and a clear list of prototype boundaries. Next milestone: shared local backend and database.
- 2026-12-14 — Added SQLite tables for orders, lines, and status history plus local health/list/create/advance API routes. API currently binds to loopback and is not connected to the dashboard; LAN exposure waits for access control. Node's built-in SQLite is a release-candidate API in current Node docs. No tests have been added or run.
- 2026-12-14 — Added first-run demo seeding, a reset-demo route, a Vite API proxy, and one command to start the API and browser app. Next: switch order screens from local storage to the API. No tests have been added or run.
- 2026-12-14 — Added root `AGENTS.md` with the product direction, data boundaries, LAN safety constraint, and incremental Git/progress workflow requested. Continuing the API-to-UI connection next.
- 2026-12-14 — Hardened order creation for concurrent clients by allocating order numbers on the API; demo fixture numbers remain fixed during seeding/reset. Next: switch the dashboard to API reads and writes.
- 2026-12-14 — Switched the dashboard to API-backed loads, order creation, status changes, demo reset, and five-second refresh. Browser order storage is removed; connection failures are shown and writes are disabled. Next: add safe device pairing before LAN access. No tests have been added or run.
- 2026-12-14 — Added connection health/error UI, disabled writes when the API is offline, and removed the browser-only order store. New order IDs have a fallback for non-secure LAN browser origins. Next: device pairing/access control. No tests or build have been run.
- 2026-12-14 — Added schema-versioned device storage, an eight-digit session pairing code, per-device bearer tokens, pairing UI, and basic attempt throttling. API data routes now require a paired token. LAN bind remains disabled by default; HTTPS and device revocation remain open. No tests or build have been run.
- 2026-12-14 — Added local `devices` commands to list or revoke paired browser tokens. Next: serve the built interface over TLS for a controlled LAN deployment. No tests or build have been run.
- 2026-12-14 — Added production static serving, TLS certificate/key configuration, non-loopback TLS enforcement, and basic response security headers. Documented build/start and tablet pairing. No build or tests have been run.
- 2026-12-14 — Added versioned station-ticket and station-event tables, per-station start/ready actions, Packing dependency enforcement, and aggregate order-ready handling. The kitchen filters now show pending work and station progress. No build or tests have been run.
- 2026-12-14 — Updated the run guide to reflect the current local-first, multi-screen architecture and the next milestone. No build or tests have been run.
- 2026-12-14 — Fixed the existing frontend build error caused by a TypeScript parameter property under `erasableSyntaxOnly`; server TypeScript migration follows separately.
- 2026-12-14 — Converted the local API, development runner, and device CLI from JavaScript modules to strict TypeScript. Added a dedicated server TypeScript project and updated Node entry scripts. Replaced unsupported `DatabaseSync.transaction()` calls with explicit nested-safe transactions, including atomic demo restore. Verified production build, lint (four existing React warnings), and API health/pair/order-list smoke flow on Node 26.4.0; no test suite is configured.
- 2026-12-14 — Corrected the upcoming roadmap: replace prototype SQLite with PostgreSQL, preserving existing operational records, before beginning staff roles or cashier features. SQLite remains the current prototype database until that milestone is implemented.
- 2026-12-14 — Added authenticated Server-Sent Events as Milestone 11 after PostgreSQL, to replace five-second screen polling with reconnect-safe live order and kitchen updates.
- 2026-12-14 — Added Milestone 12 for a full-screen, touch-friendly KDS mode that binds each paired kitchen device to one station and uses the SSE update stream.
- 2026-12-14 — Added Milestone 13 for product recipes, ingredient-aware customization options, active-order demand totals, and clear modifier display on kitchen tickets.
- 2026-12-16 — Applied anti-ui-slop to pairing, the order board, station tickets and manual entry. Consolidated navigation and filters, clarified timing and packing dependencies, and inspected desktop and tablet renders with demo data. Station locking and SSE remain planned.
- 2026-12-16 — Localized sample menu labels, demo customer descriptions and the onion removal note while preserving stored data. Kept order actions in reach when scrolling the menu.
- 2026-12-16 — Switched the API and device CLI to Prisma, protected imported orders from demo reset, and serialized station updates per order. Build, lint and migration status passed. Read back 5 orders, 9 lines, 17 tickets and 5 devices through Prisma. Pinned the migration CLI's Effect dependency to a patched version. No API workflow tests run.
- 2026-12-16 — Verified Milestone 10 on a disposable PostgreSQL database migrated from scratch. Two paired devices exercised order creation, duplicate conflicts, concurrent station updates with and without Packing, completion, event counts, demo reset and CLI revocation. Removed the temporary database.
- 2026-12-16 — Added paired GET /api/events streams and post-commit order notifications. Heartbeats recheck device access every 15 seconds. Browser migration and multi-screen checks pending.
- 2026-12-16 — Completed Milestone 11. Paired screens use authenticated SSE with snapshot recovery, a 40-second silence timeout and bounded retry delays. Build and lint passed. Two simulated devices running the frontend stream client against a disposable PostgreSQL API verified creation, station changes, completion, reset, missed-order recovery and active stream revocation. Physical tablet and LAN checks remain outstanding.
- 2026-12-16 — Added optional Windows phone testing via `npm run phone` on one private LAN address with a 30-day test certificate. Confirmed startup on port 8443. Phone trust, pairing and real-device SSE checks remain pending.
- 2026-12-16 — Added certificate-free HTTP phone testing on a private subnet using a disposable PostgreSQL demo database. The LAN health endpoint reported demo mode and a connected database. Phone pairing and SSE on physical devices remain unverified.
- 2026-12-16 — Opened Milestone 12 and scheduled Caddy with local HTTPS for Milestone 14. Retained certificate-free testing with the disposable HTTP demo.
- 2026-12-16 — Applied the additive device-station migration and regenerated Prisma. Added station assignment at pairing, scoped queue snapshots, server-side write restrictions and station labels in the device CLI. Existing devices remain general boards. KDS interface and device verification pending.
- 2026-12-16 — Added KDS pairing, deadline-ordered tickets with notes and elapsed time, full-screen control where supported, and offline recovery through SSE. Station transitions now require starting before marking ready. Frontend and server build passed. Physical display and end-to-end checks are outstanding.
- 2026-12-16 — Changed phone:http to serve both loopback and private LAN from one API process, sharing PostgreSQL, pairing and SSE. Removed the disposable database lifecycle. Existing PC test records persist.
- 2026-12-16 — Added Cachorro-quente and Pizza to the shared station model, pairing, filters, KDS and menu. Each sample item routes to its dedicated station and Packing. Applied the additive PostgreSQL migration and built the app. End-to-end phone checks pending.
- 2026-12-16 — Verified Milestone 12 in four independent Chrome sessions at 390, 768, 1024 and 1280 px. Fixed offline detection and rechecked missed-order recovery, reload, notes, timing, fullscreen, station isolation, Packing gates and live completion. Physical device verification is outstanding.
- 2026-12-16 — Added sample portions to seven products, server-side validation, pricing and routing, and a nullable JSONB ingredient snapshot for each new line. Existing orders retain their stored totals. Legacy quantities are estimated from the sample catalog. Applied Prisma migration and built successfully.
- 2026-12-16 — Added line variants, grouped customization options, KDS instructions and live demand by queue. Build and lint passed. Chrome checks covered different burgers on one ticket, persisted choices, server pricing and validation, per-line patty counts, seven double combos adding 14 patties, and demand removal on station readiness and checkout. No inventory writes or cancellation workflow.
- 2026-12-16 — Recorded the 29 visible Primos Lanches iFood products in a local catalog with all 48 pizza half-prices, ingredient portions, option groups and station mappings. Direct listing review only. No live provider connection. Order entry cutover follows.
- 2026-12-16 — Switched order entry, server pricing, demo fixtures and KDS tickets to the local iFood snapshot. Added search, variants, 140-character notes, half-pizza placement, required choices and limits. Pizza drinks route to Bebidas with multiplied quantities. Preserved existing orders. TypeScript/Vite build passed. No automated or real-device tests run for this cutover.
- 2026-12-16 — Moved Milestone 14 to pre-launch preparation. Staff roles and cashier workflows follow Milestone 13. Shared HTTP testing remains available during development.
- 2026-12-16 — Scheduled Milestone 15 for database-backed menu management immediately after Milestone 13. Milestone 14 remains deferred until pre-launch.
- 2026-12-16 — Added five-hour usage-limit guidance to AGENTS.md with frequent checkpoints and a handoff for unfinished work.
- 2026-12-16 — Verified Milestone 13 against the captured iFood catalog. Corrected the optional drink on medium pizzas. Node checks cover all 29 prices and routes, 768 half combinations, extras, removals and demand. A disposable database and Chrome sessions verified stored orders, mixed pizza pricing, beverage quantity, packing and checkout. Build and lint passed. Physical portions and in-store policies remain for restaurant review.
- 2026-12-16 — Applied the versioned menu migration and imported 29 products into PostgreSQL as revision 1. The idempotent seed assigns product and option IDs. Added validated single-product revisions with publishing device and time. API and UI cutover pending.
- 2026-12-16 — Cut over order entry and pricing to published PostgreSQL revisions. Added loopback general-board publication, SSE menu refresh, product IDs, channel pricing, stale order guards and historical snapshots. Repeated full catalog and Chrome pizza checks on a disposable database. Editor UI pending.
- 2026-12-16 — Added the local general-board Cardápio editor. Build, lint, catalog checks and disposable Chrome/PostgreSQL workflows passed. Verified stale carts, channel prices, sold-out enforcement, new recipe routing, historical snapshots, restart persistence and conflicting edits. Loopback publishing is temporary pending staff roles.
- 2026-12-16 — Extended menu revision validation, pricing and route generation for bounded group choices, quantity-based combos and ingredient/option destinations. Standard component choices are included and upgrades multiply by quantity. Sold-out components disable combos. Build, lint and five Node checks passed. Editing and ordering controls follow.
- 2026-12-16 — Added Portuguese combo, route and choice editors with ingredient controls and new checkout controls for multi-select groups and component-specific customizations. Existing database/Chrome workflows passed, including restart and conflicting publishers. Dedicated combo and routing browser checks follow.
- 2026-12-16 — Completed Milestone 15 software checks. Verified custom options, multi-station combos, ingredient removal, quantity limits, blocked invalid submissions, offline browser operation over the LAN listener, preserved accepted orders and all six station transitions. Adjusted checkout to distinguish included amounts from upgrades. Test products stayed in disposable databases. Physical restaurant phone and Wi-Fi checks remain pending.
- 2026-12-16 — Scheduled the Pedidos and Cozinha split as Milestone 16, ahead of staff roles and cashier work. Dedicated KDS screens remain station-specific.

- 2026-12-16 — Completed Milestone 16. Build, lint, 9 Node tests and Chrome checks against disposable PostgreSQL databases passed. Verified entry, search, filters, read-only progress, station-specific lines, packing restrictions, KDS authorization, reconnection after a missed update and ready handoff. Checked 320–1280 px layouts, all 29 products, six routes, combos, menu conflicts and restart persistence. A physical restaurant Wi-Fi check remains open.

- 2026-12-16 — Milestone 17 database and CLI checkpoint. Applied migrations on disposable PostgreSQL, initialized demo orders, created and listed all four roles. Server type check passed. Shared database deployment pending.

- 2026-12-16 — Enabled device-bound employee sessions, server-side role checks and order event attribution. Build, lint and disposable Chrome/API tests passed for all roles, restricted KDS, session binding and kitchen data isolation. Drawer and payments pending.

- 2026-12-16 — Implemented a single drawer with one owner, manager close, one full manual payment per order, tendered cash, change and closing differences. Eleven Node tests and browser checks passed, including concurrent openings, duplicate collection, stale closes, paid handoff, role revocation and menu/KDS regressions. Pending shared upgrade, restart check and investigation of a pg deprecation warning.

- 2026-12-16 — Completed Milestone 17 software verification. Separated the payment lookup in transactional order updates and confirmed the pg driver warning no longer appears. Restart retained the employee session, drawer, payment and handoff audit. Shared PostgreSQL migration 006 preserved 15 orders, 48 order events, 104 station events, 8 devices and 3 menu revisions. No test accounts or payments were seeded on the shared database. Create personal accounts with the server CLI. Physical phone and restaurant Wi-Fi verification is still pending.

- 2026-12-16 — Milestone 18 API checkpoint. Build, lint and 11 Node tests passed. Upgraded an isolated pre-007 database with an existing cash receipt and checked exact preservation and active payment uniqueness. Shared upgrade and browser verification pending.

- 2026-12-16 — Added Portuguese correction controls and paginated shift history. The order lock checks the handoff state again before reversal. Build, lint, 13 Node tests and isolated Chrome/PostgreSQL checks passed for audited reversals, cash-to-Pix re-payment, completed orders, balance differences, withdrawals, simultaneous writes, staff access, 11 closed shifts, mobile layouts and restart persistence. Shared upgrade pending.

- 2026-12-16 — Completed Milestone 18 verification. Backed up the shared local database under ignored app/data, checked the backup catalog, deployed migration 007 and compared row counts and checksums for all original payment fields, shifts, orders, order and station events, devices, menu revisions and staff. All matched, including the three existing receipts. Existing browser checks passed for accounts, checkout, 29 menu products, combos, six stations, KDS and SSE recovery. No physical restaurant Wi-Fi or payment-provider test was performed.

- 2026-12-16 — Milestone 19 API checkpoint. Migration 008 applied to isolated PostgreSQL. Build, lint, manager snapshot and permissions checks passed for all four staff roles and KDS. Checked self-lockout protection and credential exclusion. Interface and shared deployment pending.

- 2026-12-16 — Found a three-hour receipt drift near the local day boundary. Migration 009 converts earlier PostgreSQL timestamp values to the instants the Prisma adapter exposed. New connections use UTC. Restored an isolated backup, applied 008 and 009, then verified identical application-level checksums for all original fields across 13 models. Daily reporting matched R$101 over two shifts and excluded the prior-day payment.

- 2026-12-16 — Built Gestão with Hoje, Turnos, Equipe, Dispositivos and Registro. Verified manager-only access, secret exclusion, payment breakdowns, open orders, late work, staff changes, session expiry display, live revocation, device renaming, pairing revocation, audit attribution and 320–1280 px layouts. Build, lint, 13 Node tests, the PostgreSQL cutoff test and all five earlier Chrome suites passed. Shared deployment pending.

- 2026-12-16 — Completed Milestone 19 software verification. Restored a private test copy first, backed up the idle shared PostgreSQL database, deployed migrations 008 and 009, and confirmed all pre-existing app-visible values across 13 models matched, including timestamps. Reconciled the three shared test receipts against daily totals by method. Physical restaurant Wi-Fi verification remains open.

- 2026-12-17 — Milestone 20 API checkpoint. Build, lint, 15 Node tests and isolated PostgreSQL/API checks passed for fee validation, courier availability, kitchen privacy, packing, prepaid dispatch, failed attempts, returns, retry, settlement and concurrent collection. UI and shared deployment pending.

- 2026-12-17 — Added Entregas, order entry, courier management, shift breakdown and dashboard counts. Walked a cash delivery through independent Chrome profiles, including failed attempt, return, reassignment, missed update, restart, settlement and audit history. Verified 320–1280 px layouts. A restored copy retained the same app-visible checksums across all 14 existing models. Shared database upgrade pending.

- 2026-12-17 — Completed Milestone 20 software verification. Build, lint, 15 Node tests, the PostgreSQL reporting check, both delivery suites and six existing browser suites passed. Prepaid, cash, Pix and card deliveries reconciled with no closing difference. Backed up the shared test database, deployed 202612170001_delivery and verified checksums across all 14 original models. Earlier deliveries retain manual handoff. Physical phone and restaurant Wi-Fi verification remain pending.

- 2026-12-17 — Started Milestone 21. Guarded rapid submissions, reused the order ID on retry and accepted stream confirmation after response loss. Prevented Enter in text fields from sending an order. Layout and verification pending.

- 2026-12-17 — Replaced the small order dialog with a full-screen catalog and cart, compact phone navigation, customer and delivery details, touch quantity and extra controls, and undo for the last removed line. Build, lint and 15 unit tests passed. Browser verification is in progress.

- 2026-12-17 — Touch checks exposed an undo bug that restored zero units. Fixed it by retaining the original cart line and added tests for independent versions, quantity, position and capacity. Shared channel labels with Pedidos and fixed search sizing. Build, lint and 17 tests passed. Final browser rerun pending.

- 2026-12-17 — Verified Milestone 21. Build, lint, 17 unit tests and the PostgreSQL reporting check passed. Nine Chrome scenarios used disposable databases across 320–1280 px. Confirmed a R$75 pickup with two customized and one plain burger after undo, reconnect and a lost response, R$88.50 pizza, R$98 combo and R$26.75 delivery. Checked KDS instructions, stale and unavailable products, permission boundaries, manager reports, cashier shifts, dispatch, restarts and handoff. Physical devices and native keyboards remain unverified. Drafts are in memory only.

- 2026-12-17 — Migrated local PostgreSQL with an optional order terminal assignment independent of KDS routing. Restricted terminal API operations, isolated kiosk menu and receipt data, and added mode labels to device management. Build passed. Pairing UI, dedicated screens and browser verification follow.

- 2026-12-17 — Added Caixa and Delivery pairing and dedicated staff views without dashboard navigation. Caixa filters unpaid orders and selects the new sale for payment. Delivery opens a delivery-only form and dispatch queue. Build passed. Kiosk UI and end-to-end tests pending.

- 2026-12-17 — Added the customer kiosk flow for dine-in or pickup, public menu customization, cash-desk payment instructions, receipt and inactivity resets. Added tests for device permissions, pricing and kiosk data isolation. Build, lint and unit checks passed. Browser checks running.

- 2026-12-17 — Completed Milestone 22 with a shared full-screen control and documented pairing, access and reset behavior. Local schema is current. Build, lint, 19 unit tests, PostgreSQL reporting and ten isolated Chrome scenarios passed. Tested simultaneous counter, delivery and kiosk submissions, a dropped kiosk response and retry, payment, kitchen notes, device permissions, cancellation, inactivity, 320–1280 px layouts, restart, revocation and reassignment to Delivery. Physical hardware, Wi-Fi and OS kiosk lockdown remain unverified. The pre-existing dev API on port 3301 needs a restart to serve the new pairing functions.

- 2026-12-17 — Started Milestone 23 with shared 48 px controls, grouped pairing choices, staff password visibility, responsive navigation and a reusable search field with a full-size clear action. Build passed. Workflow updates and browser checks follow.

- 2026-12-17 — Reworked Pedidos search and filter reset, kitchen station targets, ingredient lookup, and KDS layout on short screens. A brief action lock prevents a second tap from instantly completing a started task. Build passed. Browser checks pending.

- 2026-12-17 — Added cash amount shortcuts with explicit payment confirmation, searchable payments and a return control for shift history. Delivery staff can search by number, customer, address or phone and reset filters. Separated high-impact controls. Build passed, running cashier and dispatch browser checks.

- 2026-12-17 — Replaced sticky product editor actions with a scrollable form between the heading and publish bar. Enlarged recipe and routing labels, added appropriate numeric keyboards, confirmed group deletion, and added search to staff, device and audit lists. Changed the shift-history return control to a navigation link. Build, lint, 19 unit checks and the PostgreSQL reporting test passed. Browser verification continues.

- 2026-12-17 — Milestone 23 verified. Build, lint, 19 unit tests, PostgreSQL reporting and ten Chrome regression scenarios passed using disposable browser test databases. Extra touch checks measured visible controls and checkbox labels from 320 to 1280 px, tested keyboard focus and reduced-height recipe editing, and exercised searches, cash shortcuts and navigation. The shift-history return link passed the read-only check. A second click 100 ms after starting prep left the ticket in preparing. No physical touchscreen or native software keyboard was available.
