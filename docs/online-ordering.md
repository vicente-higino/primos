# Online store

How to set up and run the restaurant's own online store: a menu customers open by a link or QR code, and the orders they send. It is off after an update. Nothing reaches the internet until the owner sets that up ([deployment](storefront-deployment.md)).

Other guides: [branding](storefront-branding.md), [security and privacy](storefront-security.md), [architecture](storefront-architecture.md).

## Opening it for the first time

1. **Gestão → Loja online → Identidade**: name, phone, address, colour and photos. [Branding](storefront-branding.md).
2. **Horários**: when it takes orders. A closing time before the opening time ends on the next day. Dates under **Feriados e datas especiais** replace the week's hours.
3. **Venda**: delivery, pickup or tables, and the payment methods of each. They are the ones in Gestão → Pagamentos. Fiado is never offered.
4. **Entrega**: which areas of Entregas sell online and their minimum. Fees and times stay in **Entregas → Áreas**.
5. **Produtos**: what appears, order, descriptions, photos, highlights and suggestions.
6. **Situação → Ver prévia**, then **Publicar**, then **Abrir a loja**. The screen lists what is missing.

Each part saves to a draft. Customers see a change only after **Publicar**. **Voltar a esta** publishes an earlier version again.

**Publicar → Programar** keeps the draft as it is and publishes it at the chosen time. Later changes stay in the draft. If the computer is off at that time, it publishes when Primos starts. Publishing something else first, or going back to a version, cancels it, and so does restoring a copy. If the store is open and could not open with what was scheduled, nothing changes and **Situação** says why.

Prices are the menu's. For a price only for the store, edit **Loja online** in the product's channel prices in Cardápio.

## Answering orders

**Pedidos online** lists requests, and a notice with sound appears on every general screen.

| Action | What happens |
| --- | --- |
| **Aceitar pedido** | It becomes an order with number, tickets, slips and stock. The time counts from now |
| **+10, +20, +30 min** | Added to what the customer was told |
| **Falar com o cliente** | Marks what to confirm. The customer does not see it |
| **+5 min para responder** | More time before the request expires |
| **Recusar** | Asks for a reason. The customer reads the message; the internal note stays here |

**Aceitos** shows only orders still in progress. **Abrir pedido** opens the order right there, with the same dialog as Pedidos. Finished and canceled orders are in **Histórico**, with refused and expired requests of the last 30 days; tap one for its details.

Until someone accepts, there is no order: no number, ticket, stock or sale. Without an answer in time the request expires and the customer is told.

An accepted order keeps the price the customer saw, even if the menu changed meanwhile. If something ran out, **Aceitar** explains what is missing. **Combinei com o cliente** accepts without a removable ingredient; if the product itself is gone, refuse.

**Mesmo telefone de…** only says the number matches a profile. It does not prove who is ordering, and the order is not tied to that profile.

Automatic acceptance is off. **Gestão → Loja online → Venda** has one choice for ordinary orders and another for those started in WhatsApp and finished in the store (owner request, 2026-12-31). Neither changes the other. Turned on, it accepts what has no problem and leaves the rest for a person. **Aceitar à mão por 1 hora** suspends both. The second only matters while [**Montar pedido**](whatsapp-production.md#putting-an-order-together-in-the-store) is on.

After acceptance everything is as with any order: Cozinha, Entregas, Caixa, corrections and refunds. If a customer asks to cancel, a notice appears; cancel it in Pedidos.

## Help by WhatsApp

With a WhatsApp number in **Identidade**, the customer's order page shows **Falar no WhatsApp** under **Precisa de ajuda?**. It offers the usual problems at that point of the order, such as **Está demorando** before delivery and **Faltou um item** after it. Each one opens WhatsApp with a message already written: the problem, order code and number, time, items, total and payment. The customer completes and sends it; Primos sends nothing. The address, name and phone are left out, so look the order up by its code or number.

## App and notices

The store can be installed like an app. On Android and computers, **Instalar neste aparelho** appears in **Minha conta** and on the order's page when the browser allows it. The home page also invites to install, until the customer closes it on that device; never at a table or inside the app. On iPhone and iPad the customer uses **Compartilhar → Adicionar à Tela de Início**. After one visit the menu opens without signal, but ordering needs the restaurant.

On the page of an order in progress, **Receber avisos do pedido** turns on notices for that device, also with the page closed. The next orders from it have them too, until **Desligar**. There is nothing to set up in Gestão.

- Told: order confirmed, Pix to pay and its deadline, ready for pickup, out for delivery, refused, unanswered, canceled, and a problem with the delivery. Preparing and delivered are not.
- Never offers or promotions.
- iPhone and iPad give notices only to the installed app. An order made in Safari does not appear in it, so the customer installs first and orders there.
- They need the store's internet address with HTTPS, and stop if the address changes, until the customer opens the store again.

## Busy nights

The top of Pedidos online says whether the store is open, closing, closed, paused or full, until when, and when it opens again. Delivery and pickup appear apart when they differ. It follows the published hours by itself.

**Fechar mais cedo hoje**, **Fechar mais tarde hoje** and **Abrir agora** change only today's hours, for whoever can pause. They end by themselves, or with **Voltar ao horário normal**. Accepted and scheduled orders stay.

Also there: **Pausar** everything, only delivery or only pickup, for a time, until the next opening or until you resume; and extra minutes for new orders. Orders already accepted keep their time.

Limits in **Venda** stop new orders by themselves: orders in progress, per interval, items and value. The store then says the kitchen is full.

## Scheduled orders

Turn on **Aceitar pedidos agendados** in Horários. Choose the notice, how many days ahead, the length of each window and how many orders fit. The kitchen receives the order in time to be ready for the start of the window, also if the computer was off. It appears in **Agendados** until then.

If something runs out before the day, staff see it as with any order and talk to the customer. Nothing is swapped automatically.

## Payment

The customer chooses how to pay at the door or counter, and how much change is needed. That is a plan, not a payment. Money is recorded in the Caixa or the courier's settlement, as always. Paying now, by Pix or card, is optional and described below. [Payments](payments.md).

### Pix agora

Lets customers pay by Pix before preparation, straight to the restaurant's key, after the order is accepted. It is off until someone with **Gerenciar formas de pagamento** fills in **Gestão → Loja online → Pix agora** and the store is published. The screen shows how the key was understood; a phone needs +55 or the DDD in parentheses. After publishing or changing the key, make a small test Pix and check that it reaches the right account.

1. Accept the order as usual. The customer's page then shows the QR code and the code to copy, with the exact amount.
2. The kitchen does not receive the order yet. In Pedidos it says **Aguardando Pix**.
3. The customer taps **Já paguei**. A notice appears for whoever works at the Caixa. It proves nothing, and neither does a screenshot.
4. Look for the money in the bank's app, by amount, time, payer and order code. Not every bank shows the code.
5. In the Caixa, open the order in **Pix para conferir** and tap **Pix recebido**. The payment is recorded with your name and the kitchen starts. The promised time counts from then.

The Caixa must be open to record it. If the money does not come, tap **Não pagou: cobrar na entrega** or **na retirada**, and the kitchen starts, or cancel the order in Pedidos. Nothing is cancelled by itself when the time ends, because the money may have arrived late: the order goes to **Precisam de atenção**. To cancel one already paid, return the Pix in the bank's app and record the refund in Primos.

### Pix confirmed by Mercado Pago

Optional and off by default. The customer pays the Pix while ordering, Mercado Pago confirms it, and the restaurant receives the order already paid. An order it does not accept is refunded by itself. The owner confirmed real payments and refunds, by hand and automatic, on 2026-12-25. With another account, make a small real payment and refund first.

1. In Mercado Pago's developer panel, create an application for online payments with the Orders API and copy its production access token. The account needs a Pix key registered. The test token also starts with `APP_USR-`: copy the one shown under **Produção**.
2. On the server computer, open **Gestão → Integrações → Mercado Pago**. Save the access token and an e-mail of the restaurant, then tap **Conferir conta**. Mercado Pago requires a payer's e-mail for each charge; it gets this one, never the customer's. If it refuses the account's own e-mail, use another one of the restaurant.
3. Choose **Confirmado pelo Mercado Pago** and save. **Pix agora** must also be on and published, with the restaurant's own key as the reserve.
4. For faster confirmation, add the address shown there under Webhooks, event **Order**, and save the secret signature it gives. It needs the store on the internet. Without it, Primos asks every 20 seconds while a customer has something to pay, and at once when the customer comes back to the page.

These rules are the same for the Pix and for cards:

- Until the payment is confirmed, nobody in the restaurant sees the order. What the customer says or brings back proves nothing; only Mercado Pago's answer counts.
- Paid, it appears in **Pedidos online** as **Já pago**, and the time to answer starts then. Automatic acceptance also waits for it. Accepting starts the kitchen. No open Caixa is needed.
- **Refused by the restaurant, not answered in time, or canceled by the customer before the answer: the whole amount goes back by itself.** Nobody approves it again, so whoever has **Recusar pedidos online** can cause it. Mercado Pago may keep its fee.
- After acceptance, canceling or refunding needs someone with **Registrar reembolsos**, as with any order, and the money goes back through Mercado Pago.
- **Pedidos online → Pagamentos para devolver** shows what needs a person: an order paid twice, a refund Mercado Pago refused, a dispute, or money from before a restored copy. Someone with **Registrar reembolsos** taps **Devolver**, or **Já resolvi fora do Primos**, which only closes the notice. The Mercado Pago account needs enough balance.
- **Gestão → Pagamentos online** has the [history of every payment](payments.md#history-of-online-payments), paid or not.
- Restoring a copy never brings the token to another computer, and never sends a refund by itself.

Only for the Pix: if Mercado Pago refuses or does not answer within about a minute, the order goes on as in [Pix agora](#pix-agora). The restaurant accepts, the customer pays to its own key and the Caixa confirms. Only one of the two codes is ever shown.

### Cartão agora

Optional and off by default. The customer pays by credit or debit card on Mercado Pago's own page while ordering. The restaurant receives the order already paid, and an order it does not accept is refunded by itself. Primos never sees the card. Real card payments were confirmed on 2026-12-25 too. With another account, make a small real purchase and refund first.

1. Save the access token and the restaurant's e-mail as in steps 1 and 2 above. The switch there is only for the Pix.
2. In Gestão → Pagamentos, create a method such as "Cartão online" in a card category, with its fee and account, for **Entrega** and **Levar**.
3. In **Gestão → Loja online → Cartão agora**, turn it on, choose that method, the installments and the time to pay, then publish. It needs **Gerenciar formas de pagamento**.

- The rules above apply. The customer taps **Pagar com cartão** at checkout and goes straight to Mercado Pago's page. When a refund reaches the customer depends on their bank.
- A refused card charges nothing. The customer can tap **Tentar de novo** while there is time. If two pages end up paid, one counts and the other goes to **Pagamentos para devolver**.
- Mercado Pago may examine a payment before deciding. The order waits up to an hour more and then ends. An approval after that goes back by itself.
- Without Mercado Pago there is no card. The restaurant's own Pix key cannot take its place.
- A cardholder can dispute a purchase with the bank after the food was delivered, and the restaurant may lose the money. With notices set up, a dispute appears in **Pagamentos para devolver**; answer it in Mercado Pago. Without them, watch the Mercado Pago panel.
- Who pays the interest of installments is set in the Mercado Pago account.

A booked order waits for its time, and for the Pix to the restaurant's own key. Going back to an earlier version of the store keeps the current key.

## Accounts and loyalty

Ordering needs no account. Whoever wants one creates it with a passkey, the fingerprint, face or screen lock of their device. There is no password.

Once [sending is set up](storefront-deployment.md#codes-by-e-mail), customers can also create an account or sign in with a six-digit code sent to their e-mail. It gives them a way in on any device and after a lost phone. The code lasts 10 minutes and works only in the browser that asked. In **Minha conta** they add, change or remove the address; a new one counts only after its own code. The last way to sign in cannot be removed. Until sending is set up, the store does not mention e-mail.

A device stays signed in for 60 days after the last visit.

An account shows points, rewards, cashback and coupons only after it is linked to a customer profile: in **Clientes → profile → Permissões → Conta na loja online**, tap **Gerar código** and hand it over after checking who is asking. It lasts 30 minutes and works once. The same code recovers access after a lost phone; the old devices are signed out, and the old account ends together with its e-mail, which the customer can confirm again in the new one. A matching e-mail or phone never links a profile. **Desvincular conta** cuts access at once.

Offers for the store use the channel **Loja online** in Promoções. For free delivery over a value, create a promotion of that kind.

The cart then says how much is missing in items, and when delivery is already free. Before the address is known it shows only what holds in every area the store serves; the checkout shows the rest once the address is set. It stays hidden while the minimum order is not met, when the offer needs something else, such as a payment method not chosen yet, and while a fixed margin limit is on, because the next item's cost is unknown.

## Tables

Off by default. Create tables in **Links e QR → Mesas** and print each QR code. When a party sits down, tap **Abrir mesa** in Pedidos online and tell them the four-digit code. The QR code alone only shows the menu. Closing the table, or five hours, ends their access. After eight wrong codes the table must be opened again. Payment is at the Caixa. There are no shared tabs or split bills.

## Links, QR codes and results

**Links e QR** makes QR codes for the store, a category, a product, a table or a named link, in PNG, SVG or print. They need the store's internet address. Named links count visits, orders and sales, so a flyer can be told from Instagram. That shows where visits came from, not that the flyer caused the sale.

**QR code nas vias impressas**, on the same screen, ends the payment receipt, the packing slip or both with a QR code of the store. It can open the home page or a named link, which counts the visits from paper. Both are off by default and start when the store is published. iFood orders never get one. The code needs the store's internet address and the store switched on in Integrações. With it on, **Testar** in Impressoras prints one too.

- Printers of a computer with the print agent print the code only after its installer is downloaded and run again. Until then the slip has the address in text.
- **Imprimir comprovante**, which uses the browser's print window, has no code.

**Indicadores** separates requests from sales. **Recebido** is money recorded in the Caixa less refunds, for orders sent in the period. Visits are counted without identifying anyone, so conversion is one count divided by another. **Avaliações** stay inside Primos.

## When something fails

| Situation | What the customer sees | What to do |
| --- | --- | --- |
| Restaurant without internet | The page does not open, or shows the saved menu and refuses to send | Nothing. The counter works as usual |
| Answer lost on the way | "Não sabemos se o pedido chegou", with **Verificar agora** | Nothing. The same order cannot enter twice |
| Computer restarted | Requests are still there, with their deadline | Answer them |
| Code by e-mail does not arrive | A message if the sending failed, or a new code after a minute | Check the key, the sender and the quota in Resend. Passkeys and orders without an account keep working |
| Store must stop now | — | **Pausar**, or **Fechar a loja** in Situação |
| Copy restored | Store closed, everyone signed out, waiting requests expired | Check Situação and open it again |

## Before the real launch

- [ ] Owner approves the internet address and its cost ([deployment](storefront-deployment.md))
- [ ] Privacy notice, terms, cancellation and delivery texts written and reviewed by a professional
- [ ] Company name, CNPJ, address and contact filled in
- [ ] Hours, holidays, areas, minimums and payment methods checked by the owner
- [ ] Real photos with permission to use them
- [ ] Who may accept, refuse, pause and publish, in Funções
- [ ] Test orders by phone on mobile data: delivery, pickup, scheduled, refused, canceled
- [ ] Printed slips, courier screen and Caixa checked with those orders
- [ ] Sound heard at the counter
- [ ] Unplug the internet during an order, and check both sides
- [ ] A copy restored on another computer opens with the store closed

## Limits

- CEP is a typed field. It does not find the street, because the local street data has no CEP.
- Without an exact house position the customer marks the map. Uncertain places are never given an area.
- No live courier position, and no message by WhatsApp, SMS or push. The only e-mail is the sign-in code. Notices appear on the tracking page.
- Tracking from another device needs the page's address, which holds the secret. Do not post it.
- A customer without an account can follow orders only on the device that sent them.
