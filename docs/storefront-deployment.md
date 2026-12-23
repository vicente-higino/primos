# Online store: putting it on the internet

Nothing here was done or paid for. No domain, tunnel, server or DNS record was created. Each step needs the owner.

## How it is laid out

The store has its own listener in the Primos server, at `127.0.0.1:3080`. Only programs on that computer can reach it. A tunnel started by the restaurant's computer carries visitors to it, so no router port is opened.

Never point a tunnel or proxy at the listeners of the staff app (`API_PORT`, 443 or 80), and never reuse the couriers' tunnel.

## On one computer, for testing

1. **Gestão → Integrações → Loja online → Loja ligada**, on the server computer.
2. Publish and open the store.
3. Open `http://localhost:3080` there. Passkeys work at `localhost`, not at `127.0.0.1`.

Phones on the Wi-Fi cannot open it, on purpose. From source, run `npm run build` first. `PRIMOS_STORE_PORT` changes the port.

## With a domain

Requirements: a domain in the owner's Cloudflare account and a name just for the store, such as `pedidos.exemplo.com.br`. The restaurant's upload speed limits how many people load photos at once.

1. In Cloudflare, create a **new** tunnel for the store, with a public hostname pointing to `http://127.0.0.1:3080` and nothing else.
2. Install its connector on the server computer as Cloudflare instructs. It must be separate from the couriers' one.
3. In Integrações, set **Endereço da loja na internet** to the same name. The listener refuses any other name.
4. In Cloudflare, turn on HTTPS only and rate limiting for `/api/store/`. Do not cache `/api/store/`, except `/api/store/images/`.
5. Go through the [launch list](online-ordering.md#before-the-real-launch).

Primos does not create this tunnel. Automating it, as for couriers, waits for the owner's approval.

Costs: check Cloudflare's current plans and the domain's yearly price. None is quoted here.

## Running it

| | |
| --- | --- |
| Health | `GET /api/store/health` on the store's address. Situação shows whether it opened |
| Turn off | **Loja desligada** in Integrações closes the listener at once. The staff app is not affected |
| Restart | The listener opens again with the service. Requests and deadlines are kept |
| Updates | The store's files come in the same package as the server, so versions always match |
| Credentials | The tunnel's belong to Cloudflare's program. To replace them, create new ones in Cloudflare and reinstall the connector. Primos stores none |
| Data | Everything is in the restaurant's database. Cloudflare carries the traffic and sees it decrypted, so mention that in the privacy notice |
| Another computer | The address and the switch belong to one computer. A restored copy never brings them |

## A relay instead

Hosting a relay would keep the menu up while the restaurant is offline. It would need hosting, its own credentials and a rule for data kept outside. It was not built: with the door, an order the customer sees as received is already in the restaurant's database. See [why](storefront-architecture.md#why-a-listener-here-and-not-a-relay).
