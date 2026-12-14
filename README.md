# Primos Restaurant Operations Prototype

This repository contains the initial single-device prototype for the restaurant operations system.

## Run locally

Requirements: Node.js and npm.

```powershell
cd app
npm install
npm run dev
```

Open the local address printed by Vite. Demo orders and changes are saved in that browser's local storage. Use **Restaurar demonstração** to reset the sample queue.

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

The next implementation milestone is replacing browser-only storage with a local backend and database while preserving the order workflow.
