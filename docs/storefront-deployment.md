# Online store: putting it on the internet

Nothing here was done or paid for. No domain, tunnel, server or DNS record exists until the owner saves an address on the installed Primos.

## How it is laid out

The store has its own listener in the Primos server, at `127.0.0.1:3080`. Only programs on that computer can reach it. A tunnel started by the restaurant's computer carries visitors to it, so no router port is opened.

Never point a tunnel or proxy at the listeners of the staff app (`API_PORT`, 443 or 80), and never reuse the couriers' or the managers' tunnel.

## On one computer, for testing

1. **Gestão → Integrações → Endereço da loja online → Loja ligada**, on the server computer.
2. Publish and open the store.
3. Open `http://localhost:3080` there. Passkeys work at `localhost`, not at `127.0.0.1`.

Phones on the Wi-Fi cannot open it, on purpose. From source, run `npm run build` first. `PRIMOS_STORE_PORT` changes the port.

## With a domain

Requirements: a domain in the owner's Cloudflare account and a name just for the store, such as `pedidos.exemplo.com.br`. The restaurant's upload speed limits how many people load photos at once.

Go through the [launch list](online-ordering.md#before-the-real-launch) first: saving the address puts the store on the internet at once.

1. On the installed Primos, in **Gestão → Integrações → Cloudflare**, save a token with **Zone → DNS → Edit**, **Zone → Zone → Read** and **Account → Cloudflare Tunnel → Edit** for that domain. It is the same one the screens and couriers use.
2. In **Loja online**, choose **Loja ligada**, enter a name directly below the domain in **Endereço da loja na internet** and save.
3. Primos creates the tunnel and its DNS record, and shows the address when it answers, usually within a minute.
4. In Cloudflare, add rate limiting for `/api/store/`. Do not cache `/api/store/`, except `/api/store/images/`.

The tunnel is separate from the couriers' one: other credentials, other program, and it knows only the store's listener. The same name cannot be used for both. A DNS record Primos did not create is never changed. A visit without HTTPS is sent to the secure address.

**Loja desligada** takes the store off the internet at once, and its copy too when there is internet, and keeps the name for later. Clearing the address also removes the DNS record. The empty tunnel stays in the account for the next time.

### The menu while the computer is off

Optional. Without it, new visitors get Cloudflare's error page while this computer or its internet is off.

1. **Integrações → Cloudflare** lists what the token needs. In Cloudflare, edit it and add **Account → Workers Scripts → Edit**, **Account → Workers KV Storage → Edit** and **Zone → Workers Routes → Edit**.
2. In **Endereço da loja online**, choose **Mostrar o cardápio** and save. The store must be published and its address working.
3. Wait for **Cópia do cardápio conferida em**. The first copy can take a few minutes on a slow uplink.
4. Test outside opening hours: stop the Primos service, open the address on a phone over mobile data, then start it again.

When this was written, [Workers' free plan](https://developers.cloudflare.com/workers/platform/limits/) allowed 100,000 requests a day, and [its storage](https://developers.cloudflare.com/kv/platform/limits/) 1,000 writes a day and 1 GB. Primos sends the menu at most about 288 times a day. Past the request limit Cloudflare can refuse visits, also with the computer on. In the Worker's routes, choose **Fail open**, so visits then go straight to the restaurant.

Uninstalling Primos does not remove the copy. Choose **Loja não abre** first, or delete the Worker whose name starts with `primos-loja-` and the KV namespace of the same name.

### Codes by e-mail

Optional. Lets customers sign in with a code, besides passkeys. Nothing was signed up for or sent: the owner does these steps.

1. Create an account at [Resend](https://resend.com). When this was written, search results gave its free plan as 100 messages a day and 3,000 a month. Check [its limits](https://resend.com/docs/knowledge-base/account-quotas-and-limits).
2. Add your domain there and create the DNS records it shows, in Cloudflare. Wait until it says the domain is verified.
3. Create an API key that can only send.
4. On the server computer, in **Gestão → Integrações → Códigos por e-mail da loja (Resend)**, save the key and a sender of that domain, such as `loja@exemplo.com.br`. Keep **Limite de códigos em 24 horas** below the plan's daily quota.
5. Within a few seconds **Minha conta** offers the e-mail. Create an account with an address of your own, also on another provider, and look in the spam folder.
6. Mention Resend in the privacy notice.

### Google's map

Optional. Without it, customers see the local map.

1. In [Google Cloud](https://console.cloud.google.com), choose a project with billing on and enable **Maps JavaScript API**.
2. Create a key only for this. Under application restrictions choose **Websites** and add the store's address, such as `https://pedidos.exemplo.com.br/*`. Under API restrictions choose only **Maps JavaScript API**. Never use the key of the address search: this one is visible to every visitor.
3. Set a daily quota for map loads there. It is the only limit that also covers use outside the store.
4. On the server computer, in **Gestão → Integrações → Mapa da loja (Google)**, save the key. **Limite de mapas por dia** starts at 300, about 9,300 a month. When this was written Google's [free monthly amount](https://developers.google.com/maps/documentation/javascript/usage-and-billing) was 10,000 loads.
5. Open the store, choose **Entrega** and **Marcar no mapa**. If the local map appears, with © OpenStreetMap under it, Google refused the key or did not answer.
6. Mention Google in the privacy notice.

To go back to the local map, clear the key and save.

In 0.9.5 the map does not open while Cloudflare's **Rocket Loader** is on, and customers get the local one after about ten seconds. Later versions mark the script the way Cloudflare documents for leaving it alone. If the local map still appears, turn Rocket Loader off for the store's address.

Removing the key or the sender hides the option at once. Accounts keep their address, but those without a passkey cannot sign in again until it returns.

### Running from source

The source version creates no tunnel. To test one there, make it by hand in Cloudflare, pointing only to `http://127.0.0.1:3080`, and save the same name in Integrações. The listener refuses any other name.

Costs: check Cloudflare's current plans and the domain's yearly price. None is quoted here.

## Running it

| | |
| --- | --- |
| Health | `GET /api/store/health` on the store's address. Situação shows whether it opened |
| Turn off | **Loja desligada** in Integrações closes the listener at once. The staff app is not affected |
| Restart | The listener opens again with the service. Requests and deadlines are kept |
| Updates | The store's files come in the same package as the server, so versions always match |
| Credentials | In the data folder, under `https`, in files starting with `store-tunnel`. To replace them, delete the tunnel in Cloudflare and tap **Tentar de novo** or restart Primos: it makes another |
| Data | Everything is in the restaurant's database. Cloudflare carries the traffic and sees it decrypted, so mention that in the privacy notice |
| Another computer | The address and the switch belong to one computer. A restored copy never brings them |

## Why orders are not taken while offline

[The menu can stay up](#the-menu-while-the-computer-is-off), but orders cannot. With the door, an order the customer sees as received is already in the restaurant's database. See [why](storefront-architecture.md#why-a-listener-here-and-not-a-relay).
