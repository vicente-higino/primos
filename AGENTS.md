# Repository instructions

## Product direction

- Use [anti-ui-slop](https://github.com/github/awesome-copilot/blob/main/skills/anti-ui-slop/SKILL.md) for frontend components. Prioritize the operator's next action, readable tickets and accessible touch controls.
- Design every new or changed interface for touch first, including staff and management tools. Aim for tap targets of at least 48 × 48 CSS pixels with space between actions. Keep destructive actions apart from frequent controls.
- Keep primary actions and focused fields reachable on phones, tablets and cashier screens in both orientations, including when the on-screen keyboard opens. Use appropriate input modes, clear labels and visible feedback. Preserve keyboard navigation and focus indicators. Never require hovering or dragging to complete a task.
- Avoid drop-down menus for short, frequently changed choices (about two to six options, such as channel, order type, payment method or collection). Show every option as a tap button with `ChoiceGroup` in `app/src/ui.tsx` or the same pressed-button pattern. For lists that can grow (couriers, areas, item options), pass `maxButtons={6}` so longer lists fall back to a select. Keep a native select for long lists and rarely changed settings.

- Build a local-first restaurant operations system. The on-site service is the source of truth for orders created or handled in the restaurant.
- Keep provider-specific integrations behind adapters. Do not present iFood, WhatsApp, payment, phone, fiscal, or delivery integrations as working until they are actually connected and approved.
- The current UI is a prototype. Clearly label demo behavior and limits; do not imply production readiness.
- Operator-facing UI text should be in Brazilian Portuguese. Keep the interface usable on cashier screens, kitchen tablets, and smaller displays.
- Avoid runtime dependencies on remote fonts or assets; the restaurant should still display the interface without internet.
- Keep map tiles and fonts local, and look up addresses in the local index first. The only remote geocoder is the opt-in Google adapter in `app/server/geocoder.ts` (owner decision, 2026-12-19). It runs only when a key is saved in Gestão → Integrações, for a chosen street and house number whose exact position or CEP the local data and earlier orders lack, or for a map tap whose street the local index finds without a house number (owner request, 2026-12-20). It sends only street, number, district, city and CEP, or for a map tap only the tapped coordinates, never names, phones or order data. Label its results as online and demo. Do not add other remote geocoders. Base tiles are public, customer addresses and pins are protected. Rebuild the ignored map bundle with `app/scripts/maps.ps1`. Keep manual address and delivery-area selection available.

## Architecture

- For the planned server refactor, use the [Hono server skill](https://hono.dev/docs/agents/) and [Zod skill](https://github.com/anivar/zod-skill) with Zod 4. Follow the staged migration in PROGRESS.md. Keep the existing React client and Node.js runtime.

- `app/src/domain.ts` is the canonical browser-side order and station model. Keep API payloads compatible with it.
- `app/server/index.ts` owns Node listeners, socket peer checks, TLS, static assets and shutdown. Register API routes in `app/server/http/app.ts` after Hono access middleware unless explicitly public. Use the verified device, staff and permission context. Keep station and terminal restrictions in place.
- Validate untrusted JSON, path parameters and queries with Zod 4 in `app/server/http/`. Use the bounded body reader and safe parsing helpers in `context.ts`. Never forward parser errors, raw bodies or credentials. Keep the [HTTP inventory](app/server/http/README.md) current.
- Use the shared Prisma client in `app/server/db.ts` for PostgreSQL, including the device CLI. Keep order and station transitions transactional in `app/server/orders.ts`. SQLite is read only by the legacy importer.
- Server TypeScript is checked with `app/tsconfig.server.json` and runs through Node's native TypeScript support; use type-only imports and `.ts` extensions for local runtime imports.
- `app/shared/demo-orders.json` is the shared demo fixture. Keep seeded order examples in sync through this file rather than duplicating fixtures.
- Keep app/data, database dumps, credentials and generated Prisma clients out of Git. Preserve imported history and restrict reset to demo databases.
- USB printers on other computers use the print agent in `app/agent/` (owner request, 2026-12-21). It is Windows PowerShell 5.1, connects out to the server and has its own credential for `/api/print-agent/*` only. Keep the queue, retries and routing on the server. Hand each slip over once and treat silence afterwards as uncertain, never as a failure to retry.
- The API defaults to `127.0.0.1`. Staff login registers each browser with its own bearer token; managers can review and revoke devices in Gestão or use the local device CLI. While no staff account exists, `/api/setup` lets the first visitor create the Gerente account; keep it closed once any account exists. Keep access changes audited and never expose device tokens, session hashes or password hashes in responses. Normal non-loopback binding must use TLS files whose certificate is trusted by each client. The sole HTTP exception is the explicit `phone:http` test launcher on a trusted private subnet. It shares the PC test database and SSE process. Use only fictional data in HTTP mode.
- Integration keys and limits are edited in Gestão → Integrações, not environment variables (owner request, 2026-12-21). Declare each one in `app/src/settings.ts` and read it through `settingValues()` in `app/server/settings.ts`. Accept changes only from loopback, keep values encrypted, and never return or audit a secret. `DATABASE_URL` and listener options stay outside, since the server needs them to start.
- Full copies and restores live in `app/server/backups.ts` and `app/server/restore.ts`, from loopback only (owner request, 2026-12-21). Always save the current data before replacing it. Encrypted copies outside the PC are in `app/server/outside.ts`; their destination and derived key stay in `outside.json` under `dataDirectory`, never in the database, a response or a log. Never recreate a missing destination folder when sending. A restore must never bring back revoked devices, sessions or print-agent credentials, or print old slips. When a migration adds credentials, outgoing queues or database objects other than tables, enums and indexes, update the restore and its test.
- Keep Prisma connections in UTC. Daily sales use America/Sao_Paulo payment dates and exclude reversed receipts. Run the PostgreSQL day-boundary check when verifying reporting changes.
- PostgreSQL menu revisions are authoritative for new orders. Keep `app/src/catalog.ts` as a one-time seed and original demo fixture reference. Preserve published revisions, product and option identities, and previously accepted order snapshots. Check the submitted menu version in the order transaction.
- Publish order changes through `app/server/live.ts` only after a successful commit. Keep the authenticated SSE stream free of customer data and credentials. Reload snapshots on reconnect.
- Normal order progress is `new → preparing → ready → completed`. An audited manager edit before handoff can reopen `ready → preparing`. Recheck affected stations and packing, and account for ingredients already consumed.
- The Windows package (`app/scripts/package.ts`, `app/server/launcher.ts`) must run without Node.js or PostgreSQL installed. Keep everything that must survive an update under `dataDirectory` from `app/server/paths.ts`, never in the program folder. When the server imports a new library, add it to the list in `package.ts` and rerun `tests/package.integration.ts`. `app/installer/` holds the Inno Setup script and the service host, which is C# 5 because Windows' own compiler builds it. Test installs with `tests/installer.ps1`, which uses the name `PrimosTeste`. Never test against the `Primos` service or `%ProgramData%\Primos`.
- Kitchen work is stored as per-order station tickets with `pending → preparing → ready` states. Packing cannot start before other assigned prep stations are ready; preserve that server-side check and audit station transitions.
- Node.js 26 is the current documented runtime requirement. PostgreSQL with Prisma ORM is the durable data layer. Use Prisma Migrate for schema changes and check current official documentation before implementing the migration or changing the database layer.

## Concurrent agents

- Assume other agents are working in this repository. Before editing, check `git status --short --branch`, `git worktree list` and `git config --local --get-regexp '^branch\..*\.description$'` for existing work and task owners.
- Give each task one owner. Use a dedicated `codex/<short-task>` branch and a separate Git worktree by default. Reuse your own assigned worktree when resuming. Never switch branches in another agent's checkout.
- Claim the task before editing. For example, run `git config --local branch.codex/order-notes.description "Active | agent A | add order notes | order form and ticket tests"` with your actual branch, agent or session identifier, task and expected files or areas. These claims are visible across worktrees in one clone. For separate clones, use the shared task tracker or coordination thread.
- If scopes overlap, agree on ownership or split the work before touching the disputed files. Continue independent work meanwhile. Use distinct test ports and database names. Never stash, discard, stage or commit another agent's edits.
- Recheck status and review the staged diff before committing. Stage only your own files or hunks. Preserve concurrent entries in `PROGRESS.md`. At handoff, update the claim to paused, blocked or complete and report the branch, commits, checks and remaining work. Leave other agents' branches and worktrees intact.

- After committing and verifying the task, merge your branch into the local default branch (currently `master`). Confirm the target with `git symbolic-ref --short refs/remotes/origin/HEAD`. Coordinate with the owner of its checkout, review incoming commits and check for overlapping edits before merging. If integration would disturb other work, keep the branch and report the blocker. Verify the merged result before marking the task complete. Push only when requested.
- Always clean up after a merged and verified task: remove your own worktree with `git worktree remove`, delete the merged branch with `git branch -d` and unset its `branch.<name>.description` claim. If you linked `node_modules` or `generated` into the worktree, delete those links first so removal cannot touch the main checkout. Never remove other agents' worktrees or branches. Keep a worktree only when its branch is blocked or unmerged, and say so in the handoff.

## Claude Code subagents

- Claude Code sessions may delegate to the project agents in `.claude/agents/` without asking (owner request, 2026-12-21): `explorer` (Haiku) for broad searches, `fixer` (Sonnet) for well-understood patches and `checker` (Sonnet) to review a patch against its callers. The main session plans, reads their summaries, reviews the final diff and commits.
- Do single lookups and small edits directly, since each agent starts without context. Give every agent the absolute worktree path. Run one fixer at a time per set of files.
- `.claude/hooks/check-edit.mjs` lints and type checks after each Edit or Write. It does not run tests; run the relevant ones before committing.

## Development workflow

- Always use this project's Playwright installation (`@playwright/test` in `app/package.json`) for browser tests. Run `npm run test:browser` from `app/`. If dependencies or browsers are missing, follow the setup in `README.md`. Never use a global Playwright installation, a temporary copy or another project's dependencies.

- Make one coherent, reviewable change at a time. Commit each completed milestone with a clear conventional commit message; do not bundle unrelated modules into one large commit.
- Update `PROGRESS.md` in the same commit as the work it describes. Keep the next milestone and known limits current.
- Plan for the five-hour usage limit. Check available usage indicators before long tasks and at each checkpoint. If the remaining allowance is unavailable, track elapsed time and save progress frequently. Usage can run out before five hours elapse.
- When the allowance runs low or four hours and thirty minutes of work have elapsed, save a checkpoint before starting another long step. Commit completed changes and record unfinished work, verification status, blockers and the next action in `PROGRESS.md`. Save partial edits on disk and list any uncommitted files in the handoff. Never wait for a final warning to save work.
- Preserve user data and avoid destructive database migrations. Add a versioned migration before changing persisted schema.
- Keep `README.md` run instructions accurate. `cd app; npm run dev` starts the local API and Vite frontend.
- Test new features and fixes by default. Run relevant checks and add or update regression tests where useful. For UI changes, exercise the affected flow in a browser with desktop mouse input and mobile touch input. Use fictional data and a fresh, isolated `verify_*` database for tests that need PostgreSQL. Report results, distinguish emulation from physical devices, and explain any gaps.
- Do not add credentials, production customer data, or generated SQLite files to Git.

