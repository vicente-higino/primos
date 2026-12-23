# Primos

A local-first operations system for the restaurant: orders, kitchen screens, cashier, deliveries, menu, stock and printing. It runs on a PC in the restaurant and keeps working without internet. This is still a prototype, with [these limits](#limits).

The on-site Node.js server runs a [Hono API](app/server/http/README.md) with Zod 4 request validation. The React client, kitchen screens and order terminals share the same local PostgreSQL database through Prisma. The server streams change notifications over SSE and clients reload authorized snapshots.

## Guides

- [Install on Windows, updates, HTTPS and backups](docs/windows.md)
- [Using Primos](docs/using-primos.md)
- [WhatsApp and iFood simulations](docs/whatsapp-demo.md)
- [Online store](docs/online-ordering.md)
- [Financial management](docs/financial-management.md)
- [Offline maps](docs/maps.md)
- [Development and tests](docs/development.md)
- [API inventory](app/server/http/README.md)

Planning: [progress and next steps](PROGRESS.md), [on-site checks](ON-SITE-CHECKS.md), [system plan](RESTAURANT_SYSTEM_PLAN.md).

## Run from source

Use Node.js 26, npm and PostgreSQL 17. The Windows helper requires PowerShell 7.4+ and the PostgreSQL bin directory on PATH. Run these commands from the repository root.

```powershell
cd app
npm ci
npm run db:start
npm run db:deploy
```

The helper creates a dedicated cluster in `app/data/pg17` on 127.0.0.1 port 55432. It writes a generated application URL to `app/.env` and the separate administrator password to `app/data/pg-admin.local`. Restrict both to the server operator. For an existing PostgreSQL installation, skip `db:start` and set `DATABASE_URL` to a dedicated empty database owned by the application role before deploying. Use the public schema.

### Load data once

`npm run db:demo` loads fictional orders. It only resets demo databases without cashier or tracked ingredient history. To bring in the old SQLite data instead, see [Upgrading from SQLite](docs/development.md#upgrading-from-sqlite).

### Start every day

```powershell
# From app, start the helper cluster if stopped
npm run db:start
npm run dev
```

Open the address printed by Vite. Sign in with a staff account. Use the same browser profile and origin to keep its device registration. Existing registrations still work. If port 3001 is occupied, add `API_PORT=3301` to `app/.env` before starting both processes. Stop the app before `npm run db:stop`. For external clusters, manage PostgreSQL independently.

On a database without staff accounts, the first screen creates the manager. See [Staff accounts](docs/using-primos.md#staff-accounts).

## Browser tests

From `app`, install the browser once and again after Playwright upgrades, then run the checks. They use fictional orders and need no database. See [all tests](docs/development.md#tests).

```powershell
npx playwright install chromium --only-shell
```

```powershell
npm run test:browser
```

## Command-line backup

`npm run db:backup` saves the database in `DATABASE_URL` to `app/data/backups/<base>-<date>-<time>.dump` and keeps the 30 newest copies it made, apart from the daily ones (other files in the folder are never deleted). `npm run db:deploy` saves one first, labelled `before-deploy`. To bring a copy back, run `npm run db:restore -- data/backups/<file>.dump`. It recreates a deleted database, or fills one that has no tables, and refuses one with tables. Add a name, for example `npm run db:restore -- data/backups/<file>.dump primos_copia`, to restore into a new database alongside. Restoring needs the admin password in `app/data/pg-admin.local`. Copies hold customer data and stay on this PC; use Gestão → Dados for encrypted copies outside it.

## Limits

- iFood and WhatsApp are simulations. Card, Pix and voucher payments are recorded by hand, with no provider connected, and no fiscal documents are issued. [Payment methods, fees, Fiado and deposits](docs/payments.md).
- The online store is off and has no internet address until the owner sets one up. It takes no online payment. [Limits](docs/online-ordering.md#limits).
- Financeiro is managerial. It is not accounting, payroll, tax or banking software, and it never moves money.
- Other screens need HTTPS with a certificate each device trusts. [Plain HTTP](docs/development.md#shared-http-phone-testing-without-certificates-windows) is for fictional data only.
- Thermal printers, physical tablets and the real HTTPS domain still need [on-site checks](ON-SITE-CHECKS.md).
