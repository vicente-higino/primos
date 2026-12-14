# Primos Restaurant Operations Prototype

This repository contains the initial single-device prototype for the restaurant operations system.

## Run locally

Requirements: Node.js 26 and npm. The local API uses Node's built-in SQLite support.

```powershell
cd app
npm install
npm run dev
```

Open the local address printed by Vite. `npm run dev` starts both Vite and the local API. The API creates `app/data/restaurant.sqlite` and loads the shared sample orders on first launch. Order changes now persist in that database and refresh across tabs connected to the same local API.

## Prototype features

- Portuguese order dashboard with sample orders from counter, kiosk, WhatsApp, and iFood.
- Manual order entry using the sample menu.
- Filters for Grill, Fryer, Drinks, and Packing stations.
- Order progression from new to preparing to ready to completed.
- Elapsed time, promised time, and overdue indicators.

## Current limitations

This is a UI and workflow prototype, not a production POS. It has no LAN access yet, real channel/payment/fiscal integrations, user authentication, stock ledger, or real menu administration. The API listens on this computer only until device pairing/access control is implemented. Labels indicate a local demo state; external services are not connected.

## Project notes

- [Restaurant system plan](RESTAURANT_SYSTEM_PLAN.md)
- [Progress log](PROGRESS.md)

The next implementation milestone is adding device pairing/access control before enabling use from kitchen tablets over the LAN.
