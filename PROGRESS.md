# Prototype progress

## Current milestone

**Milestone 2 — first usable single-device prototype**

- [x] Initialize Git repository.
- [x] Add a React + TypeScript + Vite app in `app/`.
- [x] Define the first order and station workflow.
- [x] Build the local order board and entry form.
- [x] Add kitchen station views and order-time indicators.
- [ ] Replace browser-only storage with a shared local server/database.
- [ ] Add integrations, cashier, delivery dispatch, and inventory in separate milestones.

## Prototype boundary

The first slice is a UI prototype stored in the browser's local storage. It is intended to explore restaurant workflows on one device. It is not yet a shared, multi-device on-site system; that needs a local backend/database in a later milestone.

## Change log

- 2026-12-13 — Initialized Git and scaffolded `app/` with React, TypeScript, and Vite. Dependencies are installed. No tests have been added or run.
- 2026-12-13 — Added the canonical order, line item, status, channel, and prep-station types; demo menu/orders; and browser-local persistence. Next: build the order board and entry flow.
- 2026-12-13 — Added the Portuguese operator dashboard, manual order form, station filters, order lifecycle actions, elapsed/promised-time indicators, and local persistence. All remain single-browser prototype behavior. No tests have been added or run.
- 2026-12-13 — Added root run instructions and a clear list of prototype boundaries. Next milestone: shared local backend and database.
