# Repository instructions

## Product direction

- Use [anti-ui-slop](https://github.com/github/awesome-copilot/blob/main/skills/anti-ui-slop/SKILL.md) for frontend components. Prioritize the operator's next action, readable tickets and accessible touch controls.

- Build a local-first restaurant operations system. The on-site service is the source of truth for orders created or handled in the restaurant.
- Keep provider-specific integrations behind adapters. Do not present iFood, WhatsApp, payment, phone, fiscal, or delivery integrations as working until they are actually connected and approved.
- The current UI is a prototype. Clearly label demo behavior and limits; do not imply production readiness.
- Operator-facing UI text should be in Brazilian Portuguese. Keep the interface usable on cashier screens, kitchen tablets, and smaller displays.
- Avoid runtime dependencies on remote fonts or assets; the restaurant should still display the interface without internet.

## Architecture

- `app/src/domain.ts` is the canonical browser-side order and station model. Keep API payloads compatible with it.
- `app/server/index.ts` is the local API and currently uses SQLite for the prototype. This is a temporary implementation: migrate persistence to PostgreSQL in the next milestone, before adding staff roles or cashier features. Preserve current orders, device records, order history, and station-ticket history during that migration. `app/server/dev.ts` runs the local API and Vite together; `app/server/devices.ts` manages paired devices.
- Server TypeScript is checked with `app/tsconfig.server.json` and runs through Node's native TypeScript support; use type-only imports and `.ts` extensions for local runtime imports.
- `app/shared/demo-orders.json` is the shared demo fixture. Keep seeded order examples in sync through this file rather than duplicating fixtures.
- The current SQLite file under `app/data/` is runtime data and must never be committed. Never commit database credentials or generated database files.
- The API defaults to `127.0.0.1`. Pairing creates per-device bearer tokens; listing and revocation are currently server-side CLI commands. Non-loopback binding must use TLS files whose certificate is trusted by each client. Do not recommend LAN operation without trusted TLS and a private restaurant network.
- Order statuses currently move forward as `new → preparing → ready → completed`. Keep those transitions explicit and auditable.
- Kitchen work is stored as per-order station tickets with `pending → preparing → ready` states. Packing cannot start before other assigned prep stations are ready; preserve that server-side check and audit station transitions.
- Node.js 26 is the current documented runtime requirement. PostgreSQL with Prisma ORM is the planned durable data layer. Use Prisma Migrate for schema changes and check current official documentation before implementing the migration or changing the database layer.

## Development workflow

- Make one coherent, reviewable change at a time. Commit each completed milestone with a clear conventional commit message; do not bundle unrelated modules into one large commit.
- Update `PROGRESS.md` in the same commit as the work it describes. Keep the next milestone and known limits current.
- Preserve user data and avoid destructive database migrations. Add a versioned migration before changing persisted schema.
- Keep `README.md` run instructions accurate. `cd app; npm run dev` starts the local API and Vite frontend.
- Do not add or run tests unless the user asks to test or verify the implementation. Report when verification has not been run.
- Do not add credentials, production customer data, or generated SQLite files to Git.

