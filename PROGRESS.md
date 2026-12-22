# Prototype progress

Current state and open work. Finished milestones, verification notes and the full history are in [PROGRESS-archive.md](PROGRESS-archive.md). Physical checks are in [ON-SITE-CHECKS.md](ON-SITE-CHECKS.md).

## Now

LAN testing can opt into HTTP with `API_ALLOW_HTTP=1` on one private interface. See [development setup](docs/development.md#shared-http-phone-testing-without-certificates-windows). Use fictional data only. Physical LAN testing remains open.

The core system is built and checked in software: orders, kitchen stations, cashier, deliveries, menu, stock, reports, printing, backups, the Windows installer and signed updates. The current release is [0.7.6](https://github.com/vicente-higino/primos/releases/tag/v0.7.6), published on 2026-12-22. Its download passed both signature checks. The owner's first update of an installed copy, from 0.5.0 to 0.7.0, failed and went back to 0.5.0: PostgreSQL could not start for about a minute.

A taken database port is the likely cause, not yet confirmed in that PC's database log. Port 55440 is in the range Windows lends to any program. 0.7.1 has the fix: the launcher starts PostgreSQL on another free port for that run, and new installs choose one from 15440. Checked with the built package, a taken port, and 0.5.0 before and after it on the same data. Not checked: the real installer, service and updater (`tests/updates.ps1` needs an administrator). The service crash at 19:06 on 2026-12-21 is unexplained.

Up to 0.7.1, **Procurar atualizações** disappears once a version is found, so a newer one is offered only after the service restarts. A failed update also stays on screen after a newer version is installed by hand. 0.7.2 fixes both. The owner's PC went from 0.5.0 to 0.7.1 with the setup file on 2026-12-21. An update from inside Primos has not yet succeeded there; 0.7.6 is the next chance to check it.

The restaurant still runs the source copy over plain HTTP.

## Next: move the restaurant to the installed version

1. [ ] Set up HTTPS with the owner's Cloudflare domain and token (Milestone 14). [Steps](docs/windows.md#other-screens-over-https).
2. [ ] Set up the couriers' internet address with the same domain and test a phone on mobile data (Milestone 55). [Steps](docs/windows.md#couriers-on-mobile-data).
3. [ ] Install on a Windows PC without development tools (Milestone 54).
4. [ ] Choose the folder for copies outside the PC. Give the service's Windows account write access and check it on a synced and a network folder.
5. [ ] Rehearse a restore with a copy of the restaurant data on another PC (Milestone 30).
6. [ ] Do the [on-site checks](ON-SITE-CHECKS.md), including the printer and the internet unplugged.
7. [ ] Move the restaurant data, then register screens and print agents again at the new address. [Steps](docs/windows.md#moving-the-current-restaurant-data).
8. [ ] Decide on code signing. Unsigned, Windows may warn about an unknown publisher.

## Decisions in force

- **Plain HTTP on the restaurant network until HTTPS is running (2026-12-20).** The owner's uncommitted edits in `app/server/dev.ts` and `app/server/index.ts`, with `API_HOST=0.0.0.0` in `app/.env`, make this work. Do not revert or commit them. Accepted risk: passwords, device tokens and customer data cross the Wi-Fi unencrypted. Keep `npm run phone:http` for test data only.
- **One cash drawer (2026-12-21).** The owner declined several open drawers for now. Staff with `cash.operate` can receive deliveries on the Delivery screen, whoever opened the drawer.
- **Staff stay signed in after closing the tab (2026-12-21).** On a shared screen the last employee stays signed in until **Sair** or 12 hours without use.
- **Embalagem only gathers orders from two or more stations (2026-12-21)**, plus items routed only there.
- **Live WhatsApp, OpenAI and iFood connections are deferred.** Only simulations exist.

## Known issues

- Every station's median work time was 0 min on the restaurant database (2026-12-19), because staff tap **Iniciar preparo** and **Pronto** together. Load-aware deadlines stay off until that changes.
- Pizza's short drink line ("Com …") recognizes only the original Pizza and Bebidas stations. Products move between stations one at a time.
- The menu cannot be imported from a spreadsheet.
- Couriers without signal must wait and tap again. Actions are not stored on the phone.

## Open work by area

### Interface checks

- [ ] Verify each migrated area at phone, tablet and cashier sizes in both orientations, with the on-screen keyboard and keyboard-only navigation. Done so far: fixture renders of Pedidos, Cozinha, KDS, order entry, Caixa, Cardápio and the Totem at desktop and phone sizes; Entregas, Estoque, Gestão, delivery address and map entry, customer book and corrections with live API data at five sizes, with a keyboard-only pass and reduced height (2026-12-22). Keyboard-only passes of Caixa, Cardápio, Cozinha and the Totem are done too (2026-12-22, `tests/live/keyboard.spec.ts`). Still open: physical devices with a real on-screen keyboard.
- [ ] Browser (not yet done): create a custom role (for example "Caixa noturno" without `cash.correct`), assign it and confirm hidden actions and refused API calls on another device, then archive the role. Phone, tablet and cashier sizes.
- [ ] Browser and on-site review of PIN setup and approval on phone, tablet and cashier screens.
- [x] Keyboard-only navigation and reduced height in delivery customer lookup (Milestone 41), emulated on 2026-12-22. A real on-screen keyboard is still an on-site check.
- [ ] Returning stock to the old per-size row when cancelling an order placed before the ingredient merge (Milestone 42).

### iFood (Milestone 31)

Simulation finished. Orders go out with the restaurant's own couriers. Research is in [RESTAURANT_SYSTEM_PLAN.md](RESTAURANT_SYSTEM_PLAN.md).

- [ ] 31.3 Real adapter against iFood's test store. Blocked until the owner registers on the developer portal. Confirm the order payload, event codes, POST or PUT, and whether couriers must validate a delivery code.
- [ ] 31.5 iFood sales and fees in Financeiro (online payments do not appear there yet), store pause, and price and availability sync.

### WhatsApp (Milestones 32 and 33)

The [simulation](docs/whatsapp-demo.md) is finished through 32.8a and 33.8. Repeat the [fictional evaluation](docs/whatsapp-demo.md#evaluating-fictional-conversations) after changes. No Action Connect or OpenAI account is connected.

- [ ] **32.4b External verification and deployment (deferred by owner).** Verify Action Connect's claimed Meta Tech Provider authorization in Meta's own signup and confirm the restaurant owns its WhatsApp assets. Test a separate business number first. Use Embedded Signup in coexistence mode, a restricted server-only key and verified account/profile IDs. Keep the provider behind an adapter. Evaluate incremental retrieval completeness before relying on polling. Default to an isolated public HTTPS relay, signed raw-body HMAC verification, bounded payloads, encrypted short-lived queue, authenticated outbound retrieval and deletion after local commit. Never expose the restaurant API. Acknowledge durable webhook writes within five seconds. Deduplicate IDs, monitor retries, dead letters, disconnected accounts, quality and token expiry. Review retention, access, billing and opt-outs before rollout.
- [ ] **32.5c Live Coexistence and recovery (deferred).** Back up chats, relink supported companion phones and switch Windows desktop to WhatsApp Web. Test primary, secondary and Web echoes, attachments, location, history, missed events, reconnect and disconnection without losing phone access. Normalize message.received and message.echo. Echo or staff takeover pauses bot replies and cancels unsent conversational work until explicit resume. Reconcile before sending after outages. Add assignment, takeover audit and replay controls with dedicated permissions.
- [ ] **32.6b Live transactional notifications (deferred).** Queue confirmations, pickup ready and actual courier departure in the order/dispatch transaction. Send only after commit. Keep preparation/completion optional and cancellations staff-confirmed. Use durable send keys and provider Idempotency-Key, reconcile uncertain outcomes before the 24-hour dedup window expires, distinguish queued, held, sent, delivered, read and failed. Suppress obsolete messages, respect consent, approved templates outside the service window, Retry-After and stop on opt-out. Add management switches, costs, health and failure recovery. Messaging outages must never block restaurant operations.
- [ ] **32.7b Live guided ordering (deferred).** Map provider interactions to validated customer choices, authenticate the customer before exposing saved addresses or order history, verify delivery of the quoted summary and confirmation, and keep staff acceptance separate. The current simulator plays both roles locally.
- [ ] **32.8b Live assistance (deferred).** Review permission and withdrawal, access, retention, media deletion and any transcription or language provider before handling real messages. Verify recognition on representative Portuguese orders, clarify ambiguity and preserve human handoff, local pricing and explicit acceptance.
- [ ] **33.9 Controlled pilot, deferred.** Obtain owner approval, review data handling, consent, withdrawal and deletion, verify Action Connect media access and phone echoes on each supported device. Recheck [Responses](https://developers.openai.com/api/docs/models/gpt-6-luna), [transcription](https://developers.openai.com/api/docs/models/gpt-transcribe), pricing and retention. Add server-only secrets, short-lived validated media, strict structured output, store=false, preflight spend reservations and actual usage reconciliation. Start in shadow mode on a test number, then staff-approved replies within WhatsApp rules. Verify rollback to manual operation before expanding.

Provider references include the [API guide](https://actionconnect.com.br/guia), [terms](https://actionconnect.com.br/termos), [Meta Coexistence rules](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users) and [pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing). Recheck before connecting. The quoted platform fee is R$ 29,90 per number per month with 10,000 sends per organization, then R$ 10 per additional 10,000. Meta charges and hosting are separate. Trial starts on first connection.

### On hold until the owner is satisfied with the core

- [ ] AI telephone ordering
- [ ] Integrated payments and fiscal issuance

## Recent changes

- 2026-12-22 — Gestão → Hoje now opens with Operação agora. Counts kitchen orders once, flags deadlines within five minutes, expands overdue tasks by station and shows ready deliveries without a courier, low stock, print issues (10 s) and the latest local copy (60 s), subject to permissions. Existing server data only. Browser fixtures passed on desktop and emulated touch (14 shell checks, then both dashboard cases after spacing and station detail changes), client TypeScript passed. Next check on physical screens with the restaurant printer and backup folder. Unreleased.

Newest first. Move older entries to the archive.

- 2026-12-22 — Eight improvements across Caixa, Entregas, Cozinha and Pedidos (owner request). **Registrar saída de todos** records the change each cash order takes, which it used to lose. **Fechar caixa** lists what stays unpaid, and shows the expected cash and the difference only after the count is confirmed; employees without `cash.allShifts` do not see the expected cash during the shift. Closed shifts print the closing summary and older receipts. Failed deliveries and returns offer common reasons as buttons. Station screens play a sound for new tickets (on by default there, off in Cozinha). **Histórico → Todos os dias** searches closed orders of every day. Financeiro shows pay per courier for the period. **Iniciar preparo** keeps the keyboard's place. No migration. Not released. Checked with the integration, unit, browser and live suites, and the simulated shift. The package, installer, update and Windows print-agent tests were not run. Not checked: how loud the sound is on a kitchen tablet, or printing on paper.
- 2026-12-22 — Agent instructions: test by risk, and build small, clear improvements on open requests (owner decisions). The post-edit check now also covers files changed through shell commands, which it used to miss. No app change.
- 2026-12-22 — `settings.spec.ts` "removes only the review" no longer fails after `messaging.spec.ts`. It mistook a longer message with the same words for its own; removing a review always worked. Test change only.
- 2026-12-22 — Interface checks of Entregas, Estoque, Gestão, addresses and map, Clientes and corrections with live data. Fixed: Estoque dialogs cut off **Salvar** and **Voltar** on short screens; address results opened out of sight behind the action bar; the correction dialogs' buttons scrolled out of reach; choosing a customer or an address, or reviewing a correction, lost the keyboard position; "Fechar" broke mid-word beside long customer names; Gestão's section buttons pushed the content off the first phone screen; "Gestão" wrapped alone to a second menu row on tablets. The stock movement type is now tap buttons, unit costs always show cents, and a correction says "Prazo mantido" when the shown time does not change. No server change. Released in 0.7.6. `packing.spec.ts` now also passes after the tests that publish a menu. Checked with `tests/live/interface.spec.ts`, the live and browser suites, with desktop mouse, keyboard and emulated touch, not on physical devices.
- 2026-12-22 — Every signed-in employee can change their own password with **Senha** in the account menu, after typing the current one (owner request). The screen in use stays signed in and the account's other screens are signed out. Five wrong attempts per account block it for 10 minutes, and **Registro** records the change without the password. It also works on the Caixa and Delivery terminals and on couriers' phones, so `POST /api/password` joined the internet door's short route list. The account panel no longer runs off the left edge on phones when a long login wraps the bar. No migration. Released in 0.7.6. Checked with `tests/password.integration.ts`, the tunnel, approval, setup, access, role and HTTP suites, and browser flows with desktop mouse and emulated phone touch. Not checked on a physical phone.
- 2026-12-22 — Caixa and Entregas have print buttons (owner request). Caixa prints the receipt while receiving, right after a payment and from the shift's receipts. Entregas prints a courier slip with customer, phone, address, deadline, courier and amount to collect. Both use the browser print dialog, like Pedidos, not the printer queue. Older shifts in Histórico de turnos have no print button. Released in 0.7.6. Checked with `tests/browser/thermal.spec.ts` with mouse and emulated touch, not on a physical printer.
- 2026-12-21 — Automatically printed station slips list each combo item with its own changes indented below it, and a change shared by two items, such as "Sem maionese", now prints under both (owner request). Slips and screens share `itemBlocks` in `app/src/kitchen.ts`. Network printers print × as x instead of ?. Slips already queued keep their old text. Released in 0.7.5. Checked with the print, packing, correction and iFood integration tests, unit tests and the browser suite, not on a physical printer.
- 2026-12-21 — Tickets show each combo item in its own block with only its own changes highlighted, and the combo's own options in a last block (owner request). Applies to kitchen screens, order details and the paper opened from **Imprimir comanda**. No server change. Released in 0.7.5. Checked with the browser suite at desktop and emulated phone sizes, not on a physical tablet or printer.
- 2026-12-21 — **Entregas** on general screens has **Nova entrega** for roles that can register orders (owner request). It opens on Dados as Telefone and Entrega, returns to Entregas after saving with a confirmation, and leaves the Pedidos channel and type as they were. The dedicated Delivery screen now shows the same confirmation. No server change. Released in 0.7.5. Checked with `tests/live/entregas.spec.ts` and the browser suite, with desktop mouse and emulated phone touch. Not checked on a physical phone.
- 2026-12-21 — A motoboy who uses the phone screen is set up once (owner request). In Gestão → Equipe, adding an account or changing its role to a courier role also registers the motoboy or links one already on the roster, in the same transaction. Accounts show their motoboy, or **Sem motoboy ligado**. In Entregas → Motoboys, **Login no celular** offers the free courier accounts as buttons instead of a text box. No migration. Released in 0.7.5. Checked with `tests/couriers.integration.ts` (one database per scenario), the role, access, approval and tunnel suites, and browser flows with desktop mouse and emulated phone touch. Not checked on a physical phone.
- 2026-12-21 — **Abrir Primos** in the clock icon and the desktop and Start menu shortcuts open the HTTPS address saved in Gestão, or the local one when none is set or its name does not lead to this computer, as in an internet outage (owner request). Released in 0.7.4. Checked with `tests/network.integration.ts`, the courier tunnel suite and the built package. Not checked with a real domain or an installed copy.
- 2026-12-21 — Icon beside the Windows clock that shows whether Primos is running and opens, restarts, stops or starts it, and an app icon made from the restaurant's logo for setup, shortcuts, browser tabs and phone home screens (owner request). Below 48 px the icon is only the logo's red P. Released in 0.7.3. Checked: package suite, setup compile, menu and icon states against a fake server, one icon per user. Not checked, because they need an administrator: `tests/installer.ps1`, which now also covers the service commands, the move to a new version and removal, and the Windows prompt itself.
- 2026-12-21 — 0.7.0: import only chosen parts of a copy, keep this computer's connection settings when restoring, and the page footer at the bottom.
- 2026-12-21 — The page footer stays at the bottom of the screen on short views and follows the content on long ones (owner request). It now also shows on Cardápio. Checked on all nine manager views at desktop and emulated phone sizes, not on physical devices. Released in 0.7.0.
- 2026-12-21 — **Restaurar → Escolher partes** in Gestão → Dados imports only the menu, customers or delivery areas from a copy (owner request). Orders, stock balances, staff, screens, printers and keys stay. No migration. Released in 0.7.0. Checked with `tests/partial.integration.ts` under a database role without superuser rights, and in the live browser flow with desktop mouse and emulated phone touch. Not tried yet in the installed package or with a copy of the restaurant's own data.
- 2026-12-21 — A restore keeps this computer's HTTPS address, network card, courier address and Cloudflare token, and never takes them from the copy, so a rehearsal on another PC cannot move the live domain (owner request). Other integration keys saved here win too; the copy fills in missing ones. The review lists what stays. No migration. Released in 0.7.0. `tests/data.integration.ts` failed on master since 0.5.0 because its "older copy" did not undo the newest migration; repaired.
- 2026-12-21 — README split into a short entry page and guides in `docs/`. History moved from this file to the archive.
- 2026-12-21 — 0.6.0: payments on the Delivery screen, and staff stay signed in after closing the tab.
- 2026-12-21 — 0.5.0: couriers on mobile data, and a choice of network card for the HTTPS address.
- 2026-12-21 — 0.4.0: HTTPS for other screens, and editable stations.
- 2026-12-21 — 0.3.0: first published release, with signed updates from Gestão.
