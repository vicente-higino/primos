# Development and tests

## Updating a source copy

Stop the API, then run these from `app` and restart it. `db:deploy` saves a backup before migrating. Reload every screen afterwards.

```powershell
npm ci
npm run db:deploy
npm run db:generate
npm run build
```

For schema development use Prisma Migrate on a separate development database with shadow database access. Commit reviewed migrations and run `npm run db:generate` after schema changes. On-site, back up PostgreSQL before deploying pending migrations with `npm run db:deploy`.

## Upgrading from SQLite

Stop the old API, back up the SQLite database including its WAL, and run `npm run db:import`. It reads schema version 4 from `app/data/restaurant.sqlite`, checks all six row counts and only commits to an empty database. Keep the source file for recovery. If reverting after new orders have arrived, reconcile those writes first.

## Run the built app on-site

Build the frontend, then start the local server:

```powershell
cd app
npm run build
npm start
```

By default the server listens on this computer only at `http://127.0.0.1:3001`. To serve kitchen tablets over a private LAN, provide a trusted TLS certificate whose name matches the address the tablets will use:

```powershell
$env:API_HOST = "0.0.0.0"
$env:API_PORT = "8443"
$env:API_TLS_CERT_PATH = "C:\restaurant-certs\primos.pem"
$env:API_TLS_KEY_PATH = "C:\restaurant-certs\primos-key.pem"
npm start
```

Open `https://<the-certificate-name>:8443` from each tablet and sign in. The normal server refuses non-loopback binding without both TLS files. For production, a publicly trusted certificate for a domain you control plus local DNS avoids manually installing a CA on each compatible device. DNS-01 validation allows renewal without exposing the app publicly. Make sure the certificate authority is trusted by every device and that the restaurant firewall limits access to the restaurant network.

## Shared HTTP phone testing without certificates (Windows)

To use the same subnet restriction with `npm run dev`, run this in PowerShell from `app/` with fictional data on a trusted private network:

```powershell
$env:API_ALLOW_HTTP = "1"
$env:API_HOST = "192.168.1.25" # Replace with this PC's private IPv4 address
npm run dev
```

The API listens on loopback and the selected address at `API_PORT` (default 3001). Vite stays local. Run `npm run build` first to serve the built UI at the printed LAN URL. With a single private IPv4 address, dev can pick it automatically if you omit `API_HOST`. For `npm start`, set both variables. Leave TLS paths unset. Stop the server and run `Remove-Item Env:API_ALLOW_HTTP, Env:API_HOST` to restore defaults.

With the local `db:start` cluster running, run `npm run build` and `npm run phone:http` in `app/`. For a Wi-Fi adapter use `npm run phone:http -- -InterfaceAlias Wi-Fi`. Stop other API processes first. Open the printed loopback URL on the PC and the LAN URL on the phone. Sign in on each browser. Use a trusted private network without guest isolation.

Use only fictional data. HTTP exposes staff credentials and orders to network interception. The same process serves the PC and same-subnet phone clients on port 8088 of one private interface. Both use the configured DATABASE_URL, shared SSE notifications and persistent devices. Press Ctrl+C to stop. No database is created, seeded or dropped. Tokens from the previous disposable phone demo require a new login.

## HTTPS phone testing over private Wi-Fi (Windows)

With PostgreSQL running, run `npm run build` and then `npm run phone` in `app/`. This serves the built interface and API together on port 8443 of the private Ethernet adapter. For a PC connected over Wi-Fi use `npm run phone -- -InterfaceAlias Wi-Fi`. Keep one API process running so all screens share live updates.

1. Connect the phone to the same trusted private network. Guest Wi-Fi may isolate devices.
2. Transfer only the printed `Primos-Phone.crt` file over a trusted channel such as USB. Install it as a trusted test CA on the phone. Never share the server key or the data directory. The signing key is discarded after issuance.
3. Open the printed HTTPS address and sign in. Stop if the browser shows a certificate warning. If the address changes or the 30-day certificate expires, remove the old test CA and install the new one.
4. Press Ctrl+C to stop serving and remove the test CA from the phone when finished. This command leaves the default localhost configuration unchanged.

## Changing the financial schema

Accounts, entries and bills have database rules in `202612220050_financial`. Keep new objects to tables, enums, indexes and checks, because a restore recreates only those. When a later migration changes these tables, also update the undo steps in `tests/data.integration.ts`, which rebuild an older copy.

## Live updates

Run one local API process for all screens. Each registered screen opens an authenticated SSE stream at `/api/events`. A connection or change notification triggers a fresh order snapshot. Writes still use HTTP. The stream carries no order details. Direct database edits and writes from a second process do not trigger notifications.

Heartbeats run every 15 seconds and check for revoked devices. Screens confirm every second one through `POST /api/presence`, which `server/presence.ts` keeps in memory and saves every ten minutes. On disconnect or 40 seconds of silence the board disables editing and retries automatically, with delays from 1 to 15 seconds. A successful snapshot restores editing.

## Online store

`app/store` is a separate client, built into `dist-store` by `npm run build` or `npm run build:store`. The server gives it to customers from its own listener and to managers as a preview under `/loja/`. It may import from `app/src` only what has no staff code: today the price rules, search, map style and `app/src/store`.

To open it from source, build, turn on the store in **Gestão → Integrações → Endereço da loja online** and open `http://localhost:3080`. `PRIMOS_STORE_PORT` changes the port.

`npm run demo:store` opens a fictional store at `http://localhost:5490` to try by hand, with codes by e-mail shown in the terminal instead of sent. It needs PostgreSQL 17 on PATH, makes a database of its own in the temporary folder and deletes it on Ctrl+C.

`npm run test:store` runs its browser tests against the real server: build first, use a fresh migrated `verify_*` database, `PRIMOS_TEST=1` and `PRIMOS_STORE_UNLIMITED=1`, which lifts the visitor limits in tests only. `PRIMOS_STORE_TEST_PORT` lets runs share the computer, each with its own database: `-- --project=desktop` and `-- --project=phone` can run at the same time, and the photo test needs a product without one (default 5480; the staff app uses that number plus 30000, and the stand-in for the e-mail provider plus 20000). With `PRIMOS_TEST=1` the server never contacts Resend: `PRIMOS_RESEND_URL` names a stand-in.

## Tests

From `app`, one command prepares and runs the tests, several at a time:

```powershell
npm test
```

```powershell
npm test -- changed
```

```powershell
npm test -- payments live:roles
```

```powershell
npm test -- changed --low
```

The first runs everything: only once per release, on the final version before publishing, or when the owner asks. For everyday work and merges use `changed`, which runs what the changes since `master` need, including uncommitted ones. Run it on the branch, before merging: on `master` it sees only uncommitted changes. After a failure, rerun only the suites that failed, by name, and do not repeat a run that passed on the same code. Names choose suites, and `--list` shows the choice without running it. It needs the PostgreSQL 17 tools on PATH and Google Chrome. It type checks, lints and builds, starts a PostgreSQL of its own on a free port, gives each part a fresh database, and erases them at the end. Logs and times stay in `node_modules/.tmp/tests` until the next run.

- `app/scripts/testPlan.ts` says which suites each file needs. Shared files, such as orders, payments, login, the database or shared components, get the suites of what uses them and a short check of orders, payments and login. The long simulations, the speed tests and the Windows package run only when their own area changes, so a defect elsewhere can show up first in the full set before a release. A new file needs a row there: check what imports it. Until then `changed` picks everything and a unit test fails.
- New test files are found by themselves. `whatsapp-eval` (paid), `installer.ps1` and `updates.ps1` (administrator) are never included.
- A part that fails runs again alone. If it then passes, it is listed as **UNSTEADY**: read the first log and fix the cause.
- The tests of the Windows package take ports from a block of their own (`tests/package-ports.ts`), from 16000 to 24000. Never let one choose ports from 3001: the installed Primos uses them.
- The four `-performance` suites run last with nothing beside them, since they measure time.
- Three browser parts, two programs and up to five light suites run at once, which suits 16 GB of memory. `PRIMOS_TEST_BROWSERS`, `PRIMOS_TEST_PROGRAMS` and `PRIMOS_TEST_LIGHT` change that. Nothing starts with less than `PRIMOS_TEST_SPARE_MB` (500) free.
- `--low` works with any choice and keeps the computer usable meanwhile: one part at a time, preparation included, below normal priority. It takes much longer. The `-performance` suites measure time, so leave them for a run without it.

The sections below describe each suite and how to run one by hand.

Unit tests and static checks need no database:

```powershell
node --test tests/*.test.ts
npm run lint
npm run build
```

### Browser tests

From `app`, run `npx playwright install chromium --only-shell` once after installing dependencies and again after Playwright upgrades. Run `npm run test:browser` to check Pedidos (ticket order, details, handoff, the ready-wait display and row status colours), Entregas (next-action order, courier filter and roster), courier settlement in the Caixa and the courier phone screen, plus Back and Forward between views, Gestão sections, Pedidos filters, the Caixa history and dialogs with scroll restore, the item editor's Retirar ingredientes and Adicionais headers, the missing-choice marks from Completar item and the order-wide note, with desktop mouse and emulated phone touch. The tests start Vite on loopback port 5397 and use fictional orders without the API or PostgreSQL. `npm run test:live` runs flows that need the API: point `DATABASE_URL` at a fresh, migrated `verify_*` database and set `PRIMOS_TEST=1`. It seeds fictional orders, starts the API on loopback port 35651 and a production build on 5298, and checks Receber e finalizar from Pedidos through the Caixa with desktop mouse and phone touch. `keyboard.spec.ts` walks Caixa, Cozinha, Cardápio and the Totem with the keyboard alone. `interface.spec.ts` checks that dialog actions, address results and keyboard focus stay reachable on short, narrow and landscape screens. `roles.spec.ts` creates and assigns Caixa noturno, changes it while its screen is open, and covers the approval PIN, ended sessions and revoked screens at phone, tablet and cashier sizes in both orientations. `payment-methods.spec.ts` registers a method, machines and a fee while another Caixa is open, splits a payment across a refresh, and covers deposits, Fiado and Cortesia. `financeiro.spec.ts` records expenses, installments and payments, repeats one after a lost answer, and opens every section of Financeiro at five sizes. `payment-taps.spec.ts` counts taps for each everyday payment and fails if one grows. `order-entry.spec.ts` keys in five common orders, fails if any takes more taps than its limit, and checks Repetir, Duplicar, the search and the keyboard shortcuts. Use a new database for each run. `benefits.spec.ts` counts taps with programs on and off and covers coupons, cashback, a lost answer and the Caixa. `customers-crm`, `crm-forms`, `promotions` and `crm-sizes` cover Clientes and Promoções. `courier-offline.spec.ts` covers couriers without signal, with a service worker and a browser profile kept between restarts. To run parts at the same time, give each its own database, `PRIMOS_HOME` folder and `PRIMOS_LIVE_PORT` (default 5298; the API uses that number plus 30353).

`tests/live/order-speed.spec.ts` counts what fourteen common orders cost in taps, fields, scrolling and screens, checks each saved order, and measures how Novo pedido answers with a large menu. It runs unchanged on an earlier version of the screen. Its times are only printed, since other parts run beside it. To compare them, run it alone on both versions, both tests together. See [order entry](order-entry.md).

### Integration tests

Feature integration tests require a separate empty migrated local database named `verify_*` with `PRIMOS_TEST=1` and its own DATABASE_URL. Use a fresh database per scenario, for example `node --test tests/corrections.integration.ts` from `app`. Never point these at the restaurant database.

Run each of these with `node --test tests/<name>.integration.ts`, on a fresh migrated `verify_*` database and with `PRIMOS_TEST=1`:

| Name | Covers |
| --- | --- |
| `frequent` | the most ordered products offered first in Novo pedido, and who may read them |
| `shortcuts` | combinations in Novo pedido: who pins, limits, suggestions, tickets and slips compared with items entered by hand, combos, price changes and missing ingredients |
| `remember` | saving delivery customers with orders |
| `machine-charges` | charging on card machines against a stand-in: connecting, one receipt per charge, lost answers, refusals, cancellations, answers only the machine knows and late money |
| `production` | ingredients made in the restaurant: recipes, batches, costs, CMV, forecast, undoing and merging |
| `couriers` | courier accounts created with their roster entry, rename, archive, settlement, batch dispatch, pay and the courier screen |
| `courier-actions` | courier steps sent twice, at once, late, out of order, after reassignment or cancellation, or with an ended session |
| `links` | linked option groups |
| `menu-sheet` | bulk menu edits, spreadsheet round trips, refused rows and files, linked options and rollback |
| `halves` | the pizza Sabores group and its menu upgrade |
| `pizza-drinks` | pizza drink lines on screens and slips with created, renamed, multiple and archived stations, additions, packing and earlier orders |
| `option-prices` | options and add-ons with a price of their own in a channel: linked sizes, orders, corrections, refusals and the spreadsheet |
| `flavours` | pizza flavours shared by every size: joining, prices and quantities per size, new flavours and refusals |
| `extras` | linked add-ons and removable option ingredients |
| `roles` | manager-defined roles |
| `access` | Caixa noturno's refused requests, permission changes in an open session, archiving, PIN approval and recovery, attempts sent at once, expired and ended sessions, revoked screens |
| `crash` | the real server ended in the middle of twelve operations, right before and right after each commit, then the same request again; copies cut while saved or sent. Each scenario needs a fresh database |
| `recovery` | the loss of the server: an encrypted copy opened by a second server process with an empty database, every table compared, and the first new order. Needs the PostgreSQL tools on PATH |
| `endurance` | an accelerated shift of 1,000 orders with repeats, dropped screens, copies and three crashes, against totals worked out apart. About two minutes. `PRIMOS_ENDURANCE_ORDERS` changes the number |
| `print-safety` | slips with a paused printer, a correction or cancellation on the way, backups, a clock set back and a print computer that vanishes |
| `health` | Diagnóstico: silent, returning and revoked screens, printers, failed copies and each role's sections. Needs the PostgreSQL tools on PATH |
| `approval` | counter approval |
| `settings` | integration settings |
| `setup` | creating the first manager |
| `times` | Tempos: queue, preparation and total per station, unusable samples, packing, reopened and canceled orders, the five-minute warning, periods and when the kitchen load turns on |
| `history` | the live order list's service-day limit and day history |
| `profit` | product contribution, sale prices and costs kept after later changes, estimates and gaps, refunds, iFood discounts, and peak hours against Financeiro |
| `profitability` | products by channel, packaging, pizzas, combos, returns, purchase prices, batches, losses, alerts and files on a fictional menu, compared with the CMV, the orders and the DRE |
| `profitability-performance` | the same reports over a year of 36,000 orders with real recipes. About 35 seconds |
| `financial-ledger` | accounts, transfers, the drawer, bills, reversals, recurrence, loans, owners, reconciliation, cash flow, goals and closed months |
| `financial-purchases` | orders, partial and refused deliveries, unit conversion, average cost, returns, credits, CMV, profitability and exports |
| `financial-access` | every financial route against each permission, payroll privacy, documents, the blind count and role changes |
| `financial-simulation` | 96 simulated days with an independent calculation of every total. About 45 seconds |
| `financial-performance` | response times of the main reports over a year of 36,000 orders |
| `financial-migration` | the financial migration on an old-style database, and the database's own rules |
| `financial-backup` | restoring financial records and documents. Needs the PostgreSQL tools on PATH |
| `crm-orders` | offers, coupons, points, cashback, cards, corrections, refunds, staff discounts and the reports, with races |
| `crm-loyalty` | tiers, referrals, birthdays, campaigns, limits, split payments, Fiado, deliveries and repeated requests |
| `crm-people` | registration, shared numbers, joining and undoing, timeline, segments, contact permissions and anonymizing |
| `crm-access` | every route and command of Clientes and Promoções against each permission, terminals, spreadsheets and restored copies |
| `screen-production` | batches recorded on a kitchen screen with a cook's PIN, refusals, repeats and the lock |
| `crm-totem` | automatic promotions on the Totem, and everything it may not ask for |
| `crm-review` | one case for each defect found by the independent review |
| `store-orders` | the online store from cart to handoff: menu changes, shortages, slots, limits, expiry, booked orders, automatic acceptance |
| `store-schedule` | publications at a set time: the draft kept, canceling, refusals and restored copies |
| `store-slips` | which slips end with a QR code of the store, and where it leads |
| `store-pix` | Pix before preparation: the kitchen hold, parts, late money, bookings, the key and restore |
| `store-charges` | Pix confirmed by a provider, against a stand-in of Mercado Pago: lost answers, false notices, late money, refunds and restore |
| `store-cards` | cards on the provider's own page, against the same stand-in: refusals, reviews, late approvals, disputes and refunds |
| `store-email` | sign-in by a code: guesses and requests sent at once, limits, address changes, sessions, a stand-in for the provider and restore. Needs the PostgreSQL tools on PATH |
| `manager-tunnel` | the managers' internet door against local stand-ins for Cloudflare and Access: forged, expired and foreign signatures, phone approval, roles, and what stays closed |
| `store-totem` | the Totem's menu, and Pix and cards by its QR code, from the code to the order or the refund |
| `store-whatsapp` | orders started in a WhatsApp chat: who owns the link, going back to the chat, finishing in the store, both at once, payments ahead and the six notices |
| `store-tunnel` | the store's own Cloudflare tunnel against a local stand-in: when it exists, what it opens, and that it never mixes with the couriers' |
| `store-security` | what the store's listener refuses, accounts, tables, photos, permissions, removed customers and restore |
| `store-simulation` | 500 online orders with lost answers, restarts and shortages against separate accounts. About 45 seconds |
| `store-performance` | 600 products with photos and many visitors at once |
| `crm-simulation` | 184 simulated days against a separate model. About 75 seconds |
| `crm-intelligence` | usual intervals, second purchase, value, products together, suggestions, loyalty results, audiences and who may see each |
| `crm-intelligence-performance` | the same reports over 40,000 orders. About half a minute |
| `crm-performance` | response times with 10,000 customers and 100,000 orders. About a minute |
| `receipts` | Caixa receipt items and their shift scope |
| `payments` | repeated and concurrent payments, lost answers, method corrections, reversals and closed shifts |
| `payment-migration` | the change from three fixed methods to rows, on a fictional old database: every receipt, refund, shift and day total before and after, and the database's own rules |
| `payment-settings` | methods, machines, accounts and fees: concurrent edits, methods turned off mid-sale, roles, rate changes and who sees fees |
| `payment-split` | split and other-method payments, races, fees, refunds, reconciliation, reports and closing |
| `payment-credit` | Fiado limits under concurrent sales, repayments, reversals and overdue debts, Cortesia approval, and the blind count |
| `delivery-payments` | receiving deliveries on the Delivery screen |
| `forecast` | shortage forecast from the real ledger: customizations, cancellations, returns to an earlier day, waste, counts, merged names, coverage, and that reading it writes nothing |
| `order-notes` | the order-wide note |
| `drafts` | unfinished orders: privacy between employees and screens, tab takeover, expiry and repeated submissions |
| `additions` | additions to paid orders and collecting the difference |
| `whatsapp-live` | real customers' WhatsApp, with stand-ins for Action Connect and OpenAI: conversations from first message to order |
| `whatsapp-second` | the second reading of the whole conversation: the same order twice, two different ones, one read back, and the model failing |
| `whatsapp-options` | the menu shapes only the restaurant has: a meat counted by burger, with dearer ones, and pizzas with several drinks, when the model forgets or invents one |
| `whatsapp-holdout.ts`, by hand | the real model on a copy of the restaurant's menu, with sentences written beforehand. Replays the recording for free, and asks the model only with `WA_QUALITY_KEY` and the owner's approval. `WA_HOLDOUT_SET=treino` makes the forms from the expected orders instead, whole and damaged, to test the server alone |
| `scripts/whatsapp-compare.mjs`, by hand | the same conversations with other models, side by side. Without `--pay` it only shows what was recorded. `--pay --limit 2` asks the models up to US$ 2 in all, and needs the owner's approval each time |
| `whatsapp-stock` | products, flavours, add-ons and ingredients that ran out: what the customer hears, what stays in the order, and what happens between the summary and the confirmation |
| `whatsapp-texts` | the messages the team may change: consent and greetings still recognised, rules, history, races and permissions |
| `whatsapp-answers` | answers of the team for common questions: before, inside and after an order, closed, what is refused, races and permissions |
| `whatsapp-performance` | the agent's daily figures and the corrections of the team: what counts, privacy, permissions, and days kept after the conversations are erased |
| `whatsapp-quality` | fictional conversations from the first message to the order: the 200 of the paid evaluation of 2026-12-28 with the answers the model gave then, and new ones with a stand-in. Compares items, removals, add-ons, payment, delivery, total and handoffs. About 35 seconds |
| `whatsapp-attendant` | 979 fictional conversations with a simulated model, five sets frozen. The suite rejects new failures and still scores known faults. About two minutes here. See the [fifth review](whatsapp-production.md#fifth-holdout-review). The [fourth holdout](whatsapp-production.md#fourth-holdout-review) on `1d832e4` had 118/164 clean, 10 wrong orders, 17 missed handoffs raw (125, 9, 16 reviewed). With `--second` the raw figures were 125, 1, 17 (131, 1, 16 reviewed). Both failed stage 1. |
| `whatsapp-reliability` | the same under races, crashes, repeats, takeovers, refusals, limits and lost answers |
| `whatsapp-payments` | Pix and cards paid in the chat, against the stand-in of Mercado Pago: codes, refusals, late money, shortages, expiry, races and refunds |
| `whatsapp-store-session` | invitations to put an order together in the store: one open in each chat, one browser, two hours, returns sent twice, replacement, erasing |
| `whatsapp-tunnel` | the webhook's tunnel and listener, against a stand-in for Cloudflare |
| `whatsapp-connect` | connecting Action Connect with one key, against a stand-in for its API |
| `whatsapp-access` | its permissions, settings, restore, erasure. Needs the PostgreSQL tools on PATH |
| `ifood` | the simulated iFood order flow |
| `hono` | handler checks |
| `http` | the built app, listener, authorization, concurrent writes and SSE |

**Fifth offline WhatsApp sample**

The [fifth holdout review](whatsapp-production.md#fifth-holdout-review) covers 187 unseen conversations on `75d97ca`, frozen and measured at `c90473b`. To replay offline from `app` with the local test database available, use `node scripts/whatsapp-quality.mjs --attendant reserva5` and add `--second` for a perfect second reading. Set `WA_QUALITY_OUT` to a different file per run. Preserve the original two files under ignored `data/wa-attendant/`. The 107 ordering conversations yielded 108 orders, including two return visits and one stalled conversation.

| Reading | Clean, raw → reviewed | Wrong orders | Missed transfers | Needless transfers, raw → reviewed | Needless questions, raw → reviewed | Questions/order, raw → reviewed |
| --- | --- | ---: | ---: | --- | --- | --- |
| First only | 149 → 150 | 9 | 8 | 5 → 4 | 18 → 20 | 2.30 → 2.31 |
| With second | 155 → 156 | 0 | 8 | 5 → 4 | 18 → 20 | 2.39 → 2.40 |

Both failed stage 1 on missed food safety reports. The simulated model supplies the intended form. The server and scripted customer can still make mistakes. The second reading always supplies the intended items and nine choices prevented wrong orders. `openFifth` in `tests/whatsapp-attendant.integration.ts` recognizes the observed failures without changing the score. Leave the sample and its digest unchanged.

The `http` listener test defaults to loopback port 35637. To include the private HTTP test listener on port 8088, set `PRIMOS_TEST_PHONE` to the server's private IPv4 address on a trusted test subnet for that run. Use only fictional data.

`node --test tests/manager.integration.ts` checks the São Paulo day cutoff in reports. It uses an isolated temporary payment table.

Run `node --test tests/pins.integration.ts` for point-only changes to deliveries.

### Browser scripts

These scripts drive several connected screens, or change the menu and areas directly, so each starts its own API. Run `npm run build` first, then `node tests/<name>.browser.ts` from `app`, each on its own fresh migrated `verify_*` database with `PRIMOS_TEST=1`. They use the project's Playwright with the installed Google Chrome and serve `dist` on loopback port 35626. Set a different `API_PORT` for each to run up to about five at once; more can time out. Screenshots go to `app/data`.

| Name | Covers |
| --- | --- |
| `area-points` | delivery area editing with mouse and touch: selecting, moving, inserting and removing points, undo, saving and reopening |
| `areas` | drawing and publishing an area, choosing it on a phone without a map, its price, and past orders after it is turned off |
| `corrections` | a correction and a cancellation reaching the kitchen screen, and a manual refund in the Caixa |
| `customers` | saving a customer, ordering for them and repeating with a new address and price |
| `details` | delivery and payment details changed on the Delivery, Caixa and general screens |
| `dialogs` | closing dialogs by tapping outside, dragging out, Escape, while saving and in older browsers |
| `editing` | ready and paid orders edited from Pedidos, Caixa and Delivery, followed by Chapa and Embalagem |
| `entrances` | entrances saved by staff and offered on other screens. Needs the map bundle |
| `flavours` | joining pizza flavours, editing several at once and making a new size, with mouse and touch |
| `group-board` | linked groups in Cardápio at five sizes |
| `ingredients` | removals and add-ons without layout movement at six sizes, in orders, corrections, costs, the Totem and combos |
| `inventory` | stock, purchases, counts and sold-out products |
| `maps` | offline address lookup, area quotes and reopening on another screen. Needs the map bundle |
| `outage` | the server stopped and back, answers lost in the kitchen, Wi-Fi drops, lost slips settled from Pedidos, a tab from before an update, and Dados and Diagnóstico at four sizes, with every address outside refused |
| `quantities` | quantity rules of linked groups, from Cardápio to the saved order |

`maps` and `entrances` use sample OSM street and house data from the December 2026 extract. Recheck them after a map refresh. `ingredients` and `quantities` each assert one known layout problem (see Known issues in [PROGRESS.md](../PROGRESS.md)). They fail once it is fixed, and a comment there says what to remove.

### Simulated shift

With the same fresh database and PRIMOS_TEST setup as `npm run test:live`, run `$env:PRIMOS_SHIFT='1'; npm run test:live -- --project=desktop` from `app` in PowerShell. Clear the switch with `Remove-Item Env:PRIMOS_SHIFT` afterwards. This run owns its drawer from opening to close and signs in its own touch phone alongside desktop Chromium. Use another fresh database for the regular suite.

The 24-order scenario uses 12 pickups, six dine-in orders and six deliveries. It verifies live updates, reconnect, touch preparation, station print filtering, packing interlocks, a duplicate charge race, an addition, a paid cancellation, a partial refund, settlement, counted close and agreement between both reports. It is a correctness simulation with API-driven submissions, not a capacity benchmark.

### Printing tests

`node --test tests/printers.test.ts` exercises layout and an ESC/POS loopback receiver. On Windows, `tests/print-agent.integration.ts` runs the real installer and agent from a temporary folder with the final print step replaced. Run it, `tests/print-events.integration.ts`, `tests/print-worker.integration.ts` and `tests/hono.integration.ts` separately with `node --test`, each on a fresh migrated verify_* database with PRIMOS_TEST=1. This flag disables Windows discovery, physical connections and output. The live suite covers configuration, capture, uncertainty and reprints. The mixed shift also verifies dedicated routing, privacy and closing totals.
