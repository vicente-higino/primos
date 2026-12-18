# HTTP migration inventory

Keep the listener's peer check ahead of routing. Preserve HTTP and HTTPS listeners, static GET/HEAD fallback outside /api/, shutdown and the shared pairing and SSE state. The client contracts live in src/api.ts and src/domain.ts.

| Endpoint under /api | Access and inputs | Response |
| --- | --- | --- |
| GET health | Public | Database status, demo flag, terminals |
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
