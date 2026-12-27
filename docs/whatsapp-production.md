# WhatsApp ordering for real customers

**Release candidate, 27 December 2026. Off by default. Never run with a real customer, the real provider or the real model.** The [personal pilot](whatsapp-pilot.md) proved the idea with one tester. This is a separate path that shares none of its settings, keys, tables or relay database. The [simulation](whatsapp-demo.md) and the pilot are unchanged and still refuse anything but a demonstration database. This one refuses a demonstration.

## How a message becomes an order

1. Action Connect posts a signed event to the **relay**, on a machine of its own. The relay checks the HMAC of the raw body, the profile, the account, the sender and the age, encrypts the event and stores it. Groups, other numbers and events older than 72 hours are dropped before storage.
2. The restaurant's computer pulls from the relay. Nothing on the internet can open the restaurant's API. It checks the signature again and saves the message, its receipt and whatever it changes in one transaction. Only then does the relay forget the event.
3. PARAR, allergy, requests for a person, refunds, payments and complaints are recognized by fixed rules in that same transaction, before any model. So is a reply typed on the phone, which ends the agent's turn.
4. The agent waits 2.5 seconds, reads everything new together and takes a lease on the chat. Codes, greetings and short answers need no model. Otherwise the model turns the text into a validated form. It returns no price, total, recipient, code, permission or sentence.
5. The server checks each part against the menu and the customer's own words, finds the address in the local index, and prices the order with the rules of the counter: stock, packaging, linked flavours, areas, fees, automatic offers and payment methods.
6. The customer gets a summary and a code valid for 15 minutes. Any edit ends it. The code alone, still current, prices everything again. If nothing changed, the order, the kitchen slip and the message with its number are saved in one transaction. The summary's id is the order's id.
7. The outbox sends. Every message is saved before the provider is contacted, and its key is the `Idempotency-Key`. A lost answer is retried with the same key and body. After that a person decides.

| Part | File |
| --- | --- |
| What the relay lets in | `app/server/messaging/live/events.ts` |
| Rules for people, takeover, stop, erasure | `live/inbox.ts` |
| One answer for one chat | `live/agent.ts` |
| Cart, address, price, summary | `live/cart.ts` |
| Model form and cost | `live/model.ts` |
| Every sentence the customer can receive | `live/words.ts` |
| Outbox and provider | `live/send.ts`, `live/provider.ts` |
| Relay kit | `app/relay/` |

Lock order is always the chat, then its messages, then what `createOrder` locks.

## Checked against the provider's documentation

Read on 2026-12-26: the [guide](https://actionconnect.com.br/guia) and the [reference](https://actionconnect.com.br/docs) with its `openapi.json`.

- A repeated key with the same body gives the first answer for 24 hours. Primos stops retrying after 23. Another body gives 422.
- Webhooks are retried on 408, 429, 5xx and timeouts, seven times in about 51 hours, then kept in a dead-letter queue. **An endpoint failing for three days is turned off.** So events Primos does not use are answered 204.
- `account.connected` and `account.disconnected` carry `data.account.id`, not `data.account_id`. The pilot's relay answered them 400, so a disconnection never arrived. Fixed in both.
- Free text is refused 24 hours after the customer's last message. Primos sends no templates.
- In coexistence the WhatsApp Business app must be opened on the number's phone at least once every 14 days.

Not documented, so assumed: the body of `contact.opted_out` (two likely places are read), whether `message.echo` could repeat something sent through the API (the guide says only the phone), and what a repeated key gives after a 5xx. OpenAI's prices come from the [model page](https://developers.openai.com/api/docs/models/gpt-6-luna) and are constants in `live/model.ts`.

## Go or no-go

Automated, with stand-ins for both providers. Evidence is in PROGRESS.md.

- [x] Off by default. Refuses to turn on while incomplete, with a key shared with the test, or on a demonstration.
- [x] R$ 46.00 order of the pilot (#1057), "Ok" and "Confirmado" keep the code, old and expired codes, edits, price and stock changes, short cash.
- [x] Prompt injection, invented address, name or product, malformed answers, exhausted credit, monthly limit, timeouts.
- [x] Takeover, PARAR, stop and switch-off while the model thinks. Parallel confirmations, repeats, lost acknowledgments, crash after the order is saved.
- [x] Uncertain sends, delivery notices out of order, refused accounts, daily limit.
- [x] Restore, erasure, permissions, staff screens with mouse and emulated touch.

Only the owner can do these. **Any one missing is a no-go.**

- [ ] The restaurant owns its Meta portfolio and WhatsApp account and can remove Action Connect. Confirm in Meta's own screens.
- [ ] Privacy review: what goes to Action Connect, Meta and OpenAI, the legal basis, the wording of the consent question and the retention. Nothing here claims LGPD compliance.
- [ ] A domain and a machine for the relay, and who looks after it.
- [ ] New keys, none reused from the pilot. The webhook and tunnel of the pilot confirmed inactive.
- [ ] Spending: OpenAI project with a hard limit, Action Connect plan with a card, and the limits in Gestão.
- [ ] `node scripts/whatsapp-model.ts --pay` with the owner's key. **The real model has never seen this form.** Accept only if every ✖ is understood.
- [ ] The restaurant's own menu: ask for the ten best sellers, a half-and-half pizza and a combo, in **Equipe aprova cada resposta**.
- [ ] Delivery areas published, real addresses found in the local index, a location sent from a phone.
- [ ] Phone, linked phone and WhatsApp Web each stop the agent when somebody replies there.
- [ ] A real kitchen slip, and one order followed to the end.
- [ ] Roles reviewed: **Responder conversas**, **Controlar o atendente virtual** and **Resolver envios sem confirmação** were only for the simulation and now act on real customers.
- [ ] Someone answers **Precisam da equipe** during opening hours.

## Deployment

Each step needs the owner's explicit approval.

1. **Relay.** On a machine with Docker, apart from the restaurant's, point the domain at it and open ports 80 and 443. Copy `app/` there, copy `relay/relay.env.example` to `relay/relay.env` and fill it in. `LIVE_PHONES` starts with only the owner's number.

   ```sh
   docker compose --env-file relay/relay.env -f relay/compose.yml up -d --build --wait
   curl -i https://whatsapp.seudominio.com.br/health
   ```

   Expect 204. Any other path gives 404. Do not turn on access logs in the proxy. Do not put a CDN that keeps request bodies in front.
2. **Provider.** In Action Connect create a key restricted to the one profile, live, with write access. Create a webhook to `https://<domain>/action-connect`, limited to the profile and account, with these events: message.received, message.echo, message.sent, message.delivered, message.read, message.failed, message.held, contact.opted_out, account.connected, account.disconnected, account.token_expired, whatsapp.account.status_updated, whatsapp.account.alert_received, whatsapp.account.quality_updated. Put its secret in `relay.env` and start the relay again. Send the provider's test event.
3. **Primos.** Update as usual, which saves a copy first. The migration `202612260030_whatsapp_live` only adds tables. In **Gestão → Integrações → Atendente do WhatsApp** fill in everything with **Desligado**, save, and tap **Conferir conta**. Nothing is sent.
4. **Canary.** Only the owner's number, with **Equipe aprova cada resposta**. Then a week with up to five people who agreed, still approving. Then **Responde sozinho** for the same people.
5. **Everyone.** Turn it off, set `LIVE_PHONES=todos` on the relay, write **todos** in Gestão, and turn it on. This is a separate approval.

Watch each day of the canary: orders against what was asked, conversations handed over and why, uncertain sends, spending. Go back a step on any wrong item, price or address, any message sent twice, or any order nobody asked for.

## Rollback

From the quickest to the most complete. Orders already made stay, and none of these touches them.

1. **WhatsApp → Parar atendente.** Nothing else leaves Primos, at once. Open conversations go to the team, who use the phone.
2. **Integrações → Atendente virtual → Desligado.** Also stops reading. The relay keeps up to 72 hours of messages. On return, those older than ten minutes go to the team without an answer.
3. **Without Primos:** revoke the sending key in Action Connect. No message can leave, whatever runs.
4. **Provider:** pause the webhook, then `docker compose --env-file relay/relay.env -f relay/compose.yml down`. Never add `-v` before the queue is empty or given up.
5. **Previous version of Primos:** it ignores the new tables. Turn the agent off first. No migration has to be undone.

After restoring a copy the agent comes back stopped, with nothing queued and every chat waiting for the team. Conversations since the copy are missing there, but remain on the phone. **Compare the last orders with the phone before resuming**: an order made after the copy exists only in the customer's chat.

## Operation

| Sign | Meaning | Do |
| --- | --- | --- |
| Os créditos ou o limite da OpenAI acabaram | Every conversation that needs the model goes to the team. It tries again every five minutes | Add credit, or raise the project's limit |
| Limite mensal da OpenAI atingido | The limit in Gestão | Raise it knowingly, or wait for the next month |
| A chave de envio foi recusada, O número está desconectado, O plano… | Nothing leaves. Answers wait up to 5 minutes, order numbers up to 24 hours | Fix it at Action Connect, then **Conferir conta** |
| O relay não respondeu, Sem ler mensagens novas | Customers get no answer | `docker compose … ps` and `logs relay`. They hold no message or key |
| Mensagens paradas no relay | An event failed 20 times, often because a key differs | Correct it, then `docker compose … exec relay node server/messaging/relayServer.ts --live --retry-stalled` |
| Envio para conferir | It may or may not have arrived | Look on the phone. Never send again without looking |
| Qualidade do número | Meta's opinion of the number | Yellow: go back to approving. Red: stop |

The same warnings appear on every general screen and in **Gestão → Diagnóstico**. Nothing alerts anybody outside the restaurant. Monitor `/health` from another place.

**Costs.** Action Connect: R$ 29.90 per number each month with 10,000 sends, then R$ 10 per 10,000. Meta's own charges are separate. OpenAI: US$ 0.10 and US$ 0.50 per million input and output tokens, at most about US$ 0.0015 for each message read with the demonstration menu. Each call reserves its worst case before it is made, and a lost answer keeps the reservation. **Limits:** US$ 10 a month, 500 sends in 24 hours, 40 calls and 40 answers for each chat in an hour. Taxes and exchange are not included.

**Data.** The relay keeps encrypted events until they are pulled, at most 72 hours. Primos keeps conversations for 30 days (1 to 90) and receipts for 30. Action Connect keeps 90 days unless changed there. OpenAI gets what the customer writes, including a typed name or address, and the menu without prices, with `store: false`. It never gets the phone number, earlier messages, totals or codes. Card numbers are masked before they are saved. **Apagar conversa**, and anonymizing a customer, remove it from Primos only. Database copies keep what they had. A bare number stays for whoever refused AI, so the refusal lasts.

**Changing keys.** Turn the agent off and wait for **Mensagens paradas** and the queue to be empty. For the relay key, token or webhook secret, change both sides, start the relay again and turn it on. For the sending or OpenAI key, create the new one, save it, tap **Conferir conta**, and only then revoke the old one.

## Defaults chosen here, for the owner to confirm

- A confirmed order goes straight to the kitchen, unpaid. Payment is collected at the door or counter. Pix in advance is not offered in the chat, only in the online store.
- Orders are taken only within the store's published hours and with a drawer open.
- The customer is asked before the first use of AI.
- A message about an order in progress goes to the team, since a change could become a second order. So do files, large orders (over 60 units), coupons and complaints.
- Saved addresses, balances and the registered name are never shown to whoever writes. Points and automatic offers still count.
- Audio is answered with a request to write.
- The online store's minimum order and closed areas do not apply.

## Known limits

- One number for each restaurant. Interactive buttons, templates and notices of progress (ready, on its way) are not built.
- Combos whose parts need a choice are left to the team.
- An address missing from the local index needs a location or a person. The optional Google search is never used here.
- The `pg` driver warns about overlapping queries. It comes from Prisma 7.10, which loads three or more relations of one query at once inside a transaction. `pg` 8 queues them safely. Keep `pg` on version 8 until Prisma changes that.
