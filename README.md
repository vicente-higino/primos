# Primos Restaurant Operations Prototype

This repository contains an incremental local-first prototype for the restaurant operations system.

## Run locally

Requirements: Node.js 26 and npm. The local API uses Node's built-in SQLite and TypeScript support; `npm run build` type-checks both the browser app and server.

```powershell
cd app
npm install
npm run dev
```

Open the local address printed by Vite. `npm run dev` starts both Vite and the local API. The API creates `app/data/restaurant.sqlite` and loads the shared sample orders on first launch. Order changes now persist in that database and refresh across tabs connected to the same local API. The first screen asks for a device name and the eight-digit pairing code printed by the API in the terminal.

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

Open `https://<the-certificate-name>:8443` from each tablet and pair it using the code printed by the server. The server refuses non-loopback binding without both TLS files. Make sure the certificate authority is trusted by every device and that the restaurant firewall limits access to the restaurant network.

## Prototype features

- Portuguese order dashboard with sample orders from counter, kiosk, WhatsApp, and iFood.
- Manual order entry using the sample menu.
- Filters for Grill, Fryer, Drinks, and Packing stations.
- Per-station ticket start/ready controls, with an order becoming ready only after its required stations finish.
- Packing stays blocked until grill, fryer, and drinks tickets for that order are ready.
- Order progression from new to preparing to ready to completed.
- Elapsed time, promised time, and overdue indicators.
- Per-device pairing tokens; the setup code is printed at server start.
- Device list/revocation from the server computer: `npm run devices -- list` and `npm run devices -- revoke <device-id>`.

## Current limitations

This is a UI and workflow prototype, not a production POS. Pairing creates a per-browser token for API access. Paired devices can be inspected or revoked from the server computer with `npm run devices -- list` and `npm run devices -- revoke <device-id>` in `app/`. LAN serving is available only with configured TLS files; the certificate must be trusted on every device. Role-based staff permissions, a device-management screen, channel/payment/fiscal integrations, stock ledger, and real menu administration are not implemented. Labels indicate a local demo state; external services are not connected.

## Project notes

- [Restaurant system plan](RESTAURANT_SYSTEM_PLAN.md)
- [Progress log](PROGRESS.md)

The next implementation milestone is migrating the current prototype persistence from SQLite to PostgreSQL with Prisma ORM, as specified in the system plan. The following milestones add authenticated Server-Sent Events for live order and kitchen-screen updates, a full-screen station-locked KDS mode, and product recipes/customizations with live ingredient demand. Preserve existing orders and station history during the database migration; then continue with role-aware staff workflows, cashier, delivery, and full inventory in separate commits.
