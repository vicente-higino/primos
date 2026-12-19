# Hono API inventory

Node handles socket peer checks, TLS, static GET/HEAD outside `/api/` and shutdown in [index.ts](../index.ts). Both listeners use the same [Hono app](app.ts). The client contracts live in [api.ts](../../src/api.ts) and [domain.ts](../../src/domain.ts).

1. Health, pairing and public base map files are available before authentication. [Access middleware](auth.ts) requires pairing before login and logout, then resolves staff and applies device restrictions before protected routes.
2. Route modules use [context.ts](context.ts) to read at most 1,000,000 bytes and parse input through Zod 4. Objects strip unknown fields. Dynamic customization keys are preserved as string records. Reais inputs use decimal strings and menu prices remain numeric.
3. Services enforce transactional business rules. After commit, [live.ts](../live.ts) sends invalidations. The events route hands the Node response to the existing stream and returns the adapter's already-sent marker. The client reloads its snapshot on reconnect.

| Endpoint under /api | Access and inputs | Response |
| --- | --- | --- |
| GET health | Public | Database status, demo flag, terminals |
| GET map/info, map/tiles/:z/:x/:y | Public OSM data, numeric tile paths | Local bounds and revision or null, gzip vector tiles or 204 |
| POST addresses | orders.create, including Cashier and Delivery terminals. Search, reverse lookup, street and number, or save a named entrance with locality, number and point | Local candidates, empty list for no match, null if no index installed. A number lookup prefers staff entrances, then a position learned from an earlier delivery (`source: "order"`). Save appends an audited revision and returns `{ ok: true }` |
| POST pair | Public, socket IP throttle, code, optional device name and station or terminal | 201 device credentials |
| POST / DELETE session | Paired staff device, throttled login and secret / session header | Session / logout acknowledgment |
| GET events | Authorized device, staff session where required | SSE heartbeat and invalidations |
| GET queue / orders | Authorized device, scope by terminal and station | Snapshot / order list with kitchen privacy filtering. Kiosk receives only menu versions on queue |
| GET / POST inventory | General screen, stock.manage, before, kind, item / stock action. Opening takes an untracked catalog `id` or a new name and unit | Inventory page with tracked `items` and untracked `catalog` names / mutation result |
| POST customers | orders.create, including Cashier and Delivery terminals. Search by name or phone, exact phone lookup, or save a profile with up to 12 named addresses and optional points | Matches, `{ customer }` or null, or saved profile |
| POST areas | General screen, delivery.areas, versioned plan | Save acknowledgment |
| GET / POST manager | General screen with reports.view, staff.manage, devices.manage or audit.view. Account and role actions re-check staff.manage, device actions devices.manage, inside the transaction | Sections allowed by the role / action result |
| POST manager/pairing | General screen, devices.manage. Each reveal is audited in Registro | `{ pairingCode }` for this server session |
| POST delivery | delivery.dispatch; courier administration requires delivery.couriers | Dispatch acknowledgment |
| GET cash/history, POST cash | cash.operate, cash.allShifts or (history only) reports.view, before cursor / drawer action; move and reverse require cash.correct | Shift history / acknowledgment |
| GET / POST menu | orders.view, orders.create or kiosk read, menu.edit on loopback general screen to publish. Portions may carry `ingredientId`; the server resolves every portion to a catalog ingredient and creates untracked rows for new names | Scoped catalog, plus ingredient names and units when `canEdit` / published revision |
| GET / POST ingredients | menu.edit, ingredients.availability or an assigned KDS screen. `availability` (id, available) needs ingredients.availability or a KDS screen; `edit` (id, name, unit, menuVersion), `create` (name, unit), `merge` (id, into, menuVersion) and `hide` (id, hidden) need menu.edit on the loopback general screen; edit and merge republish the menu. `highlight` (id, station, highlighted) picks the ingredients a station's queue summary shows: an assigned KDS screen only for its own station, otherwise ingredients.availability or menu.edit. Writes are audited and bump the stock version, so kitchen screens reload the list | Ingredient names, units, availability, tracked flag, highlighted stations and products using each, without balances or costs |
| POST demo/reset | General screen, staff.manage, demo and history guards | Demo orders |
| POST corrections | orders.editOpen or orders.editAny for edits. orders.cancel or orders.refund otherwise, or an approval (another employee's login and PIN with that permission, throttled). Delivery terminals: delivery orders only, no shift. A cancel may list units per line returned to stock unused, capped by the order's consumption. Revision and correction action | Acknowledgment |
| POST pin | General screen, orders.cancel or orders.refund, current password and 4–8 digit PIN, throttled | Acknowledgment |
| POST orders | orders.create or kiosk, order draft. A delivery `draft` may carry `cep` as 00000-000. A staff order with a street, a house number and a confirmed pin records that position as a learned entrance in the order transaction, unless staff saved an entrance for that number. Staff screens and Cashier and Delivery terminals may link a customer and, for deliveries, set `remember` to create the profile or add or refresh the address in the order's transaction. A prepaid delivery may carry `payment` (method, tendered) to record a receipt in the open shift in the same transaction: Pix and card need orders.create, cash needs cash.operate on the shift opener's account or cash.allShifts. No open shift is a 400. Kiosk orders cannot do any of these | 201 accepted order or kiosk summary |
| PATCH orders/:id/status | orders.create, status and revision | Updated order |
| PATCH orders/:id/stations/:station | kitchen.advance or assigned KDS, status and revision | Scoped order |

After pairing, preserve Authorization Bearer device authentication, X-Staff-Session, terminalAllows and station restrictions. Never accept actor identity from a payload. Preserve JSON error envelopes, no-store headers, the 1,000,000-byte streamed body cap, authentication failures (401/403/428), throttling (429), invalid inputs (400), missing resources (404), state conflicts (409) and service failures (500/503). Keep authorization and business checks in the existing services. Each route has a single body reader and emits live changes only after commit.
