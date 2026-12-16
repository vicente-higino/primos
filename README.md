# Primos Restaurant Operations Prototype

This repository contains an incremental local-first prototype for the restaurant operations system.

## Run locally

Use Node.js 26, npm and PostgreSQL 17. The Windows helper requires PowerShell 7.4+ and the PostgreSQL bin directory on PATH. Run these commands from the repository root.

```powershell
cd app
npm ci
npm run db:start
npm run db:deploy
```

The helper creates a dedicated cluster in `app/data/pg17` on 127.0.0.1 port 55432. It writes a generated application URL to `app/.env` and the separate administrator password to `app/data/pg-admin.local`. Restrict both to the server operator. For an existing PostgreSQL installation, skip `db:start` and set `DATABASE_URL` to a dedicated empty database owned by the application role before deploying. Use the public schema.

### Initialize once

- **Upgrading from SQLite** — Stop the old API, back up the SQLite database including its WAL, and run `npm run db:import`. It reads schema version 4 from `app/data/restaurant.sqlite`, checks all six row counts and only commits to an empty database. Keep the source file for recovery. If reverting after new orders have arrived, reconcile those writes first.
- **Fresh demonstration** — Run `npm run db:demo` instead. Only demo databases allow the reset command. Imported databases retain their paired devices and history.

### Daily startup

```powershell
# From app, start the helper cluster if stopped
npm run db:start
npm run dev
```

Open the address printed by Vite. Pair new screens with the eight-digit code printed by the API. Existing paired screens need the same browser origin to reuse their token. If port 3001 is occupied, add `API_PORT=3301` to `app/.env` before starting both processes. Stop the app before `npm run db:stop`. For external clusters, manage PostgreSQL independently.

For schema development use Prisma Migrate on a separate development database with shadow database access. Commit reviewed migrations and run `npm run db:generate` after schema changes. On-site, back up PostgreSQL before deploying pending migrations with `npm run db:deploy`.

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

Open `https://<the-certificate-name>:8443` from each tablet and pair it using the code printed by the server. The normal server refuses non-loopback binding without both TLS files. For production, a publicly trusted certificate for a domain you control plus local DNS avoids manually installing a CA on each compatible device. DNS-01 validation allows renewal without exposing the app publicly. Make sure the certificate authority is trusted by every device and that the restaurant firewall limits access to the restaurant network.

## Shared HTTP phone testing without certificates (Windows)

With the local `db:start` cluster running, run `npm run build` and `npm run phone:http` in `app/`. For a Wi-Fi adapter use `npm run phone:http -- -InterfaceAlias Wi-Fi`. Stop other API processes first. Open the printed loopback URL on the PC and the LAN URL on the phone. Pair each browser using the same terminal code. Use a trusted private network without guest isolation.

Use only fictional data. HTTP exposes pairing credentials and orders to network interception. The same process serves the PC and same-subnet phone clients on port 8088 of one private interface. Both use the configured DATABASE_URL, shared SSE notifications and persistent devices. Press Ctrl+C to stop. No database is created, seeded or dropped. Tokens from the previous disposable phone demo require another pairing.

## HTTPS phone testing over private Wi-Fi (Windows)

With PostgreSQL running, run `npm run build` and then `npm run phone` in `app/`. This serves the built interface and API together on port 8443 of the private Ethernet adapter. For a PC connected over Wi-Fi use `npm run phone -- -InterfaceAlias Wi-Fi`. Keep one API process running so all screens share live updates.

1. Connect the phone to the same trusted private network. Guest Wi-Fi may isolate devices.
2. Transfer only the printed `Primos-Phone.crt` file over a trusted channel such as USB. Install it as a trusted test CA on the phone. Never share the server key or the data directory. The signing key is discarded after issuance.
3. Open the printed HTTPS address and pair with the terminal code. Stop if the browser shows a certificate warning. If the address changes or the 30-day certificate expires, remove the old test CA and install the new one.
4. Press Ctrl+C to stop serving and remove the test CA from the phone when finished. This command leaves the default localhost configuration unchanged.

## Dedicated kitchen displays (Milestone 12)

After upgrading, run `npm run db:generate`, `npm run db:deploy` and `npm run build` in `app/` before restarting the server.

1. Open the same server address in two separate browser profiles or devices. Pair one as **Painel geral de pedidos** for order entry.
2. On the kitchen device choose **Função desta tela** and select **KDS · Chapa**, **Fritura**, **Bebidas**, **Cachorro-quente**, **Pizza** or **Embalagem**. Enter the terminal pairing code. Use **Tela cheia** where supported. Browser fullscreen may require another tap after reload.
3. Work from the earliest deadline. Tap **Iniciar preparo**, then **Marcar como pronto**. Packing shows which stations must finish first. Offline screens pause actions and reload the queue after reconnecting.

The station is stored with the device token on the server. Reloading retains it. Existing devices remain general boards. To change a persistent device, revoke its token from the server CLI and pair again. The assignment restricts API actions for that token. It does not lock the operating system or provide staff roles. Anyone with the server pairing code can register a new general board.

## Recipes and demand (Milestone 13)

In **Novo pedido**, add a product and expand **Personalizar**. Changes apply to every unit in that row. Choose **Outra versão** to add a differently prepared unit. The server uses the sample catalog in `app/src/recipes.ts` to validate options, set the total and route each product. It stores the selected ingredients and portions with new lines. For example, the sample Smash uses one patty and the combo uses two. Replace sample portions and prices with restaurant values before operational use.

Open **Ingredientes da fila** to see active ingredient quantities in units, grams and milliliters. The general board includes new, preparing and ready orders until completion. Each KDS counts unfinished tickets at that station. Packing covers the contents of its routed lines. The Chapa screen shows the patty count per line and across the queue. Older lines use estimates for recognized menu names and the sample onion removal. Unknown legacy products cannot contribute to the totals. These calculations never deduct inventory. Cancellation and inventory posting are future work.

## Prototype features

- Portuguese order dashboard with sample orders from counter, kiosk, WhatsApp, and iFood.
- Manual order entry using the sample menu.
- Filters for Chapa, Fritura, Bebidas, Cachorro-quente, Pizza and Embalagem.
- Per-station ticket start/ready controls, with an order becoming ready only after its required stations finish.
- Packing stays blocked until every assigned prep station is ready. The sample Cachorro-quente and Pizza each route to their own station and then Packing.
- Order progression from new to preparing to ready to completed.
- Elapsed time, promised time, and overdue indicators.
- Per-device pairing tokens; the setup code is printed at server start.
- Device list/revocation from the server computer: `npm run devices -- list` and `npm run devices -- revoke <device-id>`.

## Live updates

Run one local API process for all screens. Each paired screen opens an authenticated SSE stream at `/api/events`. A connection or change notification triggers a fresh order snapshot. Writes still use HTTP. The stream carries no order details. Direct database edits and writes from a second process do not trigger notifications.

Heartbeats run every 15 seconds and check for revoked devices. On disconnect or 40 seconds of silence the board disables editing and retries automatically, with delays from 1 to 15 seconds. A successful snapshot restores editing. Unpaired screens still check server health every five seconds.

## Current limitations

This is a UI and workflow prototype, not a production POS. Pairing creates a per-browser token for API access. Paired devices can be inspected or revoked from the server computer with `npm run devices -- list` and `npm run devices -- revoke <device-id>` in `app/`. LAN serving with actual orders requires configured TLS files; the certificate must be trusted on every device. Role-based staff permissions, a device-management screen, channel/payment/fiscal integrations, stock ledger, and real menu administration are not implemented. Labels indicate a local demo state; external services are not connected.

## Project notes

- [Restaurant system plan](RESTAURANT_SYSTEM_PLAN.md)
- [Progress log](PROGRESS.md)

Milestones 10 and 11 added PostgreSQL with Prisma and live updates via SSE. KDS browser checks passed. Recipes and ingredient demand are in progress. Local HTTPS with Caddy follows.
