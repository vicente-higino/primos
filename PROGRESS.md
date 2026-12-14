# Prototype progress

## Current milestone

**Milestone 1 — order domain and local demo data**

- [x] Initialize Git repository.
- [x] Add a React + TypeScript + Vite app in `app/`.
- [x] Define the first order and station workflow.
- [ ] Build the local order board and entry form.
- [ ] Add kitchen station views and order-time indicators.
- [ ] Record follow-up milestones for multi-device local server, integrations, cashier, and inventory.

## Prototype boundary

The first slice is a UI prototype stored in the browser's local storage. It is intended to explore restaurant workflows on one device. It is not yet a shared, multi-device on-site system; that needs a local backend/database in a later milestone.

## Change log

- 2026-12-13 — Initialized Git and scaffolded `app/` with React, TypeScript, and Vite. Dependencies are installed. No tests have been added or run.
- 2026-12-13 — Added the canonical order, line item, status, channel, and prep-station types; demo menu/orders; and browser-local persistence. Next: build the order board and entry flow.
