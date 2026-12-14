# Primos Restaurant Operations Prototype

This repository contains the initial single-device prototype for the restaurant operations system.

## Run locally

Requirements: Node.js 26 and npm. The local API uses Node's built-in SQLite support.

```powershell
cd app
npm install
npm run dev
```

Open the local address printed by Vite. `npm run dev` starts both Vite and the local API. The API creates `app/data/restaurant.sqlite` and loads the shared sample orders on first launch. The dashboard still reads/writes browser storage until the next integration change.

## Prototype features

- Portuguese order dashboard with sample orders from counter, kiosk, WhatsApp, and iFood.
- Manual order entry using the sample menu.
- Filters for Grill, Fryer, Drinks, and Packing stations.
- Order progression from new to preparing to ready to completed.
- Elapsed time, promised time, and overdue indicators.

## Current limitations

This is a UI and workflow prototype, not a production POS. It has no shared backend, multi-device synchronization, real channel/payment/fiscal integrations, user authentication, stock ledger, or real menu administration. Browser storage is local to one device and browser profile. Labels indicate a local demo state; external services are not connected.

## Project notes

- [Restaurant system plan](RESTAURANT_SYSTEM_PLAN.md)
- [Progress log](PROGRESS.md)

The next implementation milestone is connecting the interface to the local API and SQLite database. The API currently binds to `127.0.0.1`; LAN access will be added after device pairing/access control is in place.
