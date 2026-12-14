# Primos Restaurant Operations Prototype

This repository contains the initial single-device prototype for the restaurant operations system.

## Run locally

Requirements: Node.js 26 and npm. The local API uses Node's built-in SQLite support.

```powershell
cd app
npm install
npm run dev
```

Open the local address printed by Vite. `npm run dev` starts both Vite and the local API. The API creates `app/data/restaurant.sqlite` and loads the shared sample orders on first launch. Order changes now persist in that database and refresh across tabs connected to the same local API. The first screen asks for a device name and the eight-digit pairing code printed by the API in the terminal.

## Prototype features

- Portuguese order dashboard with sample orders from counter, kiosk, WhatsApp, and iFood.
- Manual order entry using the sample menu.
- Filters for Grill, Fryer, Drinks, and Packing stations.
- Order progression from new to preparing to ready to completed.
- Elapsed time, promised time, and overdue indicators.

## Current limitations

This is a UI and workflow prototype, not a production POS. Pairing creates a per-browser token for API access. Paired devices can be inspected or revoked from the server computer with `npm run devices -- list` and `npm run devices -- revoke <device-id>` in `app/`. The API still listens on this computer only. Do not expose it to a LAN until production serving, HTTPS, and access controls are configured. Channel/payment/fiscal integrations, stock ledger, and real menu administration are not implemented. Labels indicate a local demo state; external services are not connected.

## Project notes

- [Restaurant system plan](RESTAURANT_SYSTEM_PLAN.md)
- [Progress log](PROGRESS.md)

The next implementation milestone is production serving with TLS and carefully controlled LAN access for kitchen tablets.
