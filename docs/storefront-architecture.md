# Online store: architecture

How the customer-facing store is put together and why. For daily use see [online-ordering.md](online-ordering.md). For putting it on the internet see [storefront-deployment.md](storefront-deployment.md), and for its limits on access [storefront-security.md](storefront-security.md).

## What existed (audit, 2026-12-23)

| Fact | Authoritative record | How the store uses it |
| --- | --- | --- |
| Products, options, prices | `MenuRevision`, one published revision | Read. A customer copy is derived, never edited apart |
| Price and choice rules | `prepare()` in `src/recipes.ts` | The same function, in the browser for display and on the server for the truth |
| Availability | `Ingredient.available` and tracked balances | Read, reduced to available or not |
| Orders | `saveOrder` in `server/orders.ts` | Split into `createOrder(tx, …)`, called when an online order is accepted |
| Scheduled orders | `Order.heldUntil`, released to the kitchen at its time | Reused. Release now runs outside the iFood demo too |
| Orders waiting for staff | `MarketplaceOrder` (iFood) | Same shape: a request row, then a local order on acceptance |
| Discounts, points, cashback | `src/crm/engine.ts` through `server/crm/quote.ts` | Asked, never recalculated |
| Payment methods | `PaymentMethod`, planned for later through `checkPlan` | The store chooses which of them to offer |
| Delivery areas and fees | `DeliveryPlan`, versioned | Read. The store only adds whether an area sells online and its minimum |
| Streets | Local index in `server/maps.ts` | Read through a narrower route. No Google lookup, no learned customer positions |
| Map | Local tiles, `store/PinMap.tsx` | The same. Google's map in a frame (`server/store/map.ts`, `store/MapPicker.tsx`) once the owner saves a key, with the local one as fallback |
| Internet access | Courier tunnel, its own door and allowlist | Not touched |
| Files in the database | `FinanceFile` | Same approach for photos |
| Kiosk | `kioskMenu` hides stock and routes | Same idea, stricter |

Gaps: no customer accounts, no opening hours, no public price check, no photos, no table records, and scheduled orders were released only while the iFood demo ran.

## Pieces

```
Customer's phone
   │ HTTPS
   ▼
Cloudflare tunnel of its own (server/store/tunnel.ts, installed version only, opened from inside once the owner saves an address)
   │
   ▼
Store door: server/store/door.ts        127.0.0.1:3080, off until switched on
   │  own Hono app, own allowlist, own bundle (dist-store), no staff route or cookie
   ▼
server/store/*: check, submit, track, accounts
   │  the same PostgreSQL transaction rules as the counter
   ▼
Order, tickets, stock, printing, CRM, Financeiro
   ▲
Staff app ── /api/online/* on the existing listeners, behind staff login
```

| Boundary | Where |
| --- | --- |
| Public store screens | `app/store/`, built by `vite.store.config.ts` into `dist-store` |
| Public API | `server/store/public.ts`, all under `/api/store/` |
| Staff screens | `src/store/`, opened from Pedidos online and Gestão → Loja online |
| Staff API | `server/http/store.ts`, all under `/api/online/` |
| Submission and acceptance | `server/store/orders.ts` |
| Tracking | A projection made for customers, read with a secret only their browser holds |
| Customer login | `StoreAccount`, `StorePasskey`, `StoreEmailCode`, `StoreSession`. Nothing shared with `Staff` or `Device` |
| Sign-in codes | `server/store/emailCodes.ts`, sent through the `Sender` in `mail.ts`, today Resend |
| Notices to the browser | `server/store/notices.ts` decides what is told and when, `push.ts` encrypts and sends by Web Push. `store/public/sw.js` shows them. Rows of `StorePush` last as long as the order |
| The menu while the computer is off | `server/store/copy.ts` sends the public copy, `edge.js` runs in Cloudflare and answers with it. Off by default |
| Payment provider callbacks | `POST /api/store/notices/mercado-pago` in `public.ts`. Its signature only says which charge to look up; `server/store/charges.ts` asks Mercado Pago and decides |

## The Totem

The dedicated Totem shows the store's own pages (`store/Home.tsx`, `Product.tsx`, `Drawn.tsx` and `store.css`) inside the staff app, so a change to the store's look reaches both. `src/Kiosk.tsx` adds the stylesheet only while the Totem is on screen. `totem` in `store/api.ts` is decided by each build: there the pages keep their steps in memory, store nothing in the browser and send no counts. The flow, the cart and the payment screen are in `src/totem/`.

`server/store/totem.ts` answers `/api/totem` on the staff listener, only to a dedicated Totem. The menu is `storeItems` with the Totem's prices, and photos are fetched with the device's credential. Paying by QR code writes an `OnlineOrder` with `totem` set and follows the steps of [paid first](#the-life-of-an-order), with these differences:

- The order is accepted by itself the moment the money is confirmed, whatever the store's acceptance rule, and becomes an order of the Totem. If it cannot be made, it is refused and refunded at once.
- A Pix whose code cannot be made never goes on to the restaurant's own key. The customer chooses another way.
- The card's QR code opens Mercado Pago's page on the customer's phone, which does not go on to the store afterwards.
- While the code is on screen the provider is asked every few seconds. Going back asks once more before giving up.
- It stays out of Pedidos online, the store's indicators and its limits.

The last screen has a QR code of `/pedido#…` while `publicOrigin()` has an address. The secret is derived from the Totem and the order's random id, so a repeated request gives the same page. For an order to be paid at the counter, `saveTotemOrder` writes the order and an accepted `OnlineOrder` in one transaction. The page shows the order's number as its code, and cannot cancel, rate or repeat.

## Why a listener here and not a relay

A hosted relay would keep the store's pages up while the restaurant is offline. It would also hold customer data outside the restaurant, need hosting and credentials, and create a second place where an order can be waiting. The default for a restaurant that cannot be reached is to refuse new orders, so a relay would add risk without adding sales.

With the door, an acknowledged submission is already in the restaurant's own database. There is no window where an order was received and the restaurant does not have it. The cost is that the page does not open while the restaurant's internet is down, except for the menu a returning customer's browser kept, which cannot send orders, or with the copy below.

## The menu while the computer is off

Optional (owner request, 2026-12-25). A Worker in the owner's Cloudflare account stands in front of the tunnel and holds only what any visitor can see: the page, its files, the menu and one size of each published photo.

- **The restaurant answers first.** The Worker uses its copy only after no answer in 10 seconds or a status of 500 or more. A disconnected tunnel gives 530.
- **Orders never pass through it.** `/api/*` has a route without a Worker, so orders, accounts, tracking and payments go straight to the tunnel. Only `/api/store/menu` and `/api/store/images/*` are routed back to it.
- **A copy says so.** It carries `x-store-kept: 1`. The page then shows its time and keeps the cart in the browser. The published hours decide the message: during them it says there is no connection and offers the phone and WhatsApp, outside them it says **Fechado** and when the restaurant opens. A pause made after the copy is unknown there. The page itself is sent with status 503, so search engines come back later. The service worker never stores a copy over what came from the restaurant.
- **Nothing is queued.** An order made for a closed computer could reach the kitchen hours later.
- **Changes go out within about five minutes**, only what is new. Everything is checked at each start and every six hours, and what was deleted in the panel is made again.
- **It waits for the tunnel.** Until the tunnel answers at the address, the name may be someone's website, so no route is made. A route to another Worker is never changed.
- **Turning it off removes** the routes, the Worker and the copy. That needs the internet: with the connection down, the copy stays up until it returns.

## Signing in without a password

Passkeys came first: nothing to leak and nothing to send. They leave out browsers without support and whoever loses a phone whose keys were not synchronized. A code by e-mail covers both (owner decision, 2026-12-23). SMS and WhatsApp codes cost per message, and passwords would have to be stored, protected and recovered by e-mail anyway.

Passkeys belong to the store's address and stop working if it changes. Accounts with a confirmed e-mail survive that.

## The life of an order

| State | Meaning | Order exists? |
| --- | --- | --- |
| Editing, validating, sending | Only in the customer's browser | No |
| Uncertain | Sent, no answer. The browser asks again with the same secret | Unknown to the customer |
| `submitted` | Saved by the restaurant, waiting for an answer | No |
| `accepted` | Staff or the automatic rule accepted it. A number, tickets and stock exist | Yes |
| `rejected`, `expired`, `canceled` | Ended before acceptance | No |

The browser creates an id and a secret before sending, and keeps both until it has an answer. The id is the row's key, so sending twice cannot create two. The database keeps only a digest of the secret.

Acceptance locks the request, then runs `createOrder` in the same transaction. Two operators accepting together get one order. Stock, numbers, tickets, printing, benefits and reports happen only there.

An accepted order is priced with the menu revision and delivery plan the customer saw, so it costs what was agreed. Availability is checked against today. If an ingredient ran out meanwhile, the order stays in the list with the reason, for a person to decide.

## Configuration

`StoreState` holds the draft and the switches that act at once: open, paused, extra minutes, and `today`, the hours of one day. `hoursOf` takes `today`, so the store, checkout and bookings follow it, and the worker clears it. `src/store/status.ts` works out the status for customers and staff alike. `StoreVersion` holds what was published and never changes. Going back publishes an older version again as a new one.

Configuration refers to products and categories by the identities of the menu. It never holds a price. A price only for the store is set in Cardápio, in the same per-channel field the other channels have, and is published with the menu.

## Counting visits

`StoreCount` adds one to a counter per day, hour, event and subject. There is no visitor id, address or phone in it, so the funnel is a ratio between counters and not a path followed by a person.

## Limits of the design

- The door shares the server process. A flood of requests is limited per visitor and in total, and in production by Cloudflare, but it runs on the restaurant's computer.
- No views, triggers or functions, because a restore recreates only tables, enums and indexes.
- Photos live in the database, so every copy includes them. There is a total limit.
