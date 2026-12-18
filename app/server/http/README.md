# Hono API inventory

Node handles socket peer checks, TLS, static GET/HEAD outside `/api/` and shutdown in [index.ts](../index.ts). Both listeners use the same [Hono app](app.ts). The client contracts live in [api.ts](../../src/api.ts) and [domain.ts](../../src/domain.ts).

1. Health, pairing and public base map files are available before authentication. [Access middleware](auth.ts) requires pairing before login and logout, then resolves staff and applies device restrictions before protected routes.
2. Route modules use [context.ts](context.ts) to read at most 1,000,000 bytes and parse input through Zod 4. Objects strip unknown fields. Dynamic customization keys are preserved as string records. Reais inputs use decimal strings and menu prices remain numeric.
3. Services enforce transactional business rules. After commit, [live.ts](../live.ts) sends invalidations. The events route hands the Node response to the existing stream and returns the adapter's already-sent marker. The client reloads its snapshot on reconnect.

| Endpoint under /api | Access and inputs | Response |
| --- | --- | --- |
| GET health | Public | Database status, demo flag, terminals |
| GET map/info, map/tiles/:z/:x/:y | Public OSM data, numeric tile paths | Local bounds and revision or null, gzip vector tiles or 204 |
| POST addresses | Sales staff, including Cashier and Delivery. Search, reverse lookup, street and number, or save a named entrance with locality, number and point | Local candidates, empty list for no match, null if no index installed. Save appends an audited revision and returns `{ ok: true }` |
| POST pair | Public, socket IP throttle, code, optional device name and station or terminal | 201 device credentials |
| POST / DELETE session | Paired staff device, throttled login and secret / session header | Session / logout acknowledgment |
| GET events | Authorized device, staff session where required | SSE heartbeat and invalidations |
| GET queue / orders | Authorized device, scope by terminal and station | Snapshot / order list with kitchen privacy filtering. Kiosk receives only menu versions on queue |
| GET / POST inventory | General manager, before, kind, item / stock action | Inventory page / mutation result |
| POST customers | General sales staff, search or profile action | Matches or saved profile |
| POST areas | General manager, versioned plan | Save acknowledgment |
| GET / POST manager | General manager, access action | Dashboard / action result |
| POST delivery | Sales staff, courier administration requires manager | Dispatch acknowledgment |
| GET cash/history, POST cash | Cash permission, before cursor / drawer action | Shift history / acknowledgment |
| GET / POST menu | Sales or kiosk read, loopback general manager publish | Scoped catalog / published revision |
| POST demo/reset | General manager, demo and history guards | Demo orders |
| POST corrections | Sales staff, revision and correction action | Acknowledgment, manager required beyond new unpaid edits |
| POST orders | Sales or kiosk, order draft | 201 accepted order or kiosk summary |
| PATCH orders/:id/status | Sales, status and revision | Updated order |
| PATCH orders/:id/stations/:station | Preparation access or assigned KDS, status and revision | Scoped order |

After pairing, preserve Authorization Bearer device authentication, X-Staff-Session, terminalAllows and station restrictions. Never accept actor identity from a payload. Preserve JSON error envelopes, no-store headers, the 1,000,000-byte streamed body cap, authentication failures (401/403/428), throttling (429), invalid inputs (400), missing resources (404), state conflicts (409) and service failures (500/503). Keep authorization and business checks in the existing services. Each route has a single body reader and emits live changes only after commit.
