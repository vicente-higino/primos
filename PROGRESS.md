# Prototype progress

## Current milestone

**Milestone 4 — shared demo data and local dev runtime**

- [x] Initialize Git repository.
- [x] Add a React + TypeScript + Vite app in `app/`.
- [x] Define the first order and station workflow.
- [x] Build the local order board and entry form.
- [x] Add kitchen station views and order-time indicators.
- [x] Add a local HTTP API and SQLite-backed order records.
- [x] Share one demo fixture between the browser and API; start both with `npm run dev`.
- [ ] Connect browser screens to the API and remove browser order storage.
- [ ] Add device pairing/access control before enabling LAN access.
- [ ] Add integrations, cashier, delivery dispatch, and inventory in separate milestones.

## Prototype boundary

The first slice is a UI prototype stored in the browser's local storage. It is intended to explore restaurant workflows on one device. It is not yet a shared, multi-device on-site system; that needs a local backend/database in a later milestone.

## Change log

- 2026-12-13 — Initialized Git and scaffolded `app/` with React, TypeScript, and Vite. Dependencies are installed. No tests have been added or run.
- 2026-12-13 — Added the canonical order, line item, status, channel, and prep-station types; demo menu/orders; and browser-local persistence. Next: build the order board and entry flow.
- 2026-12-13 — Added the Portuguese operator dashboard, manual order form, station filters, order lifecycle actions, elapsed/promised-time indicators, and local persistence. All remain single-browser prototype behavior. No tests have been added or run.
- 2026-12-13 — Added root run instructions and a clear list of prototype boundaries. Next milestone: shared local backend and database.
- 2026-12-14 — Added SQLite tables for orders, lines, and status history plus local health/list/create/advance API routes. API currently binds to loopback and is not connected to the dashboard; LAN exposure waits for access control. Node's built-in SQLite is a release-candidate API in current Node docs. No tests have been added or run.
- 2026-12-14 — Added first-run demo seeding, a reset-demo route, a Vite API proxy, and one command to start the API and browser app. Next: switch order screens from local storage to the API. No tests have been added or run.
- 2026-12-14 — Added root `AGENTS.md` with the product direction, data boundaries, LAN safety constraint, and incremental Git/progress workflow requested. Continuing the API-to-UI connection next.
- 2026-12-14 — Hardened order creation for concurrent clients by allocating order numbers on the API; demo fixture numbers remain fixed during seeding/reset. Next: switch the dashboard to API reads and writes.
