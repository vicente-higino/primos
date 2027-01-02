# WhatsApp ordering for real customers

**Prototype. Off by default. Never run with a real customer or the real provider. Tests use fictional conversations and simulated WhatsApp.** The [personal pilot](whatsapp-pilot.md) proved the idea with one tester. This is a separate path that shares none of its settings, keys or tables. The [simulation](whatsapp-demo.md) and the pilot are unchanged and still refuse anything but a demonstration database. This one refuses a demonstration.

## How a message becomes an order

1. Action Connect posts a signed event to an address of the owner's domain. A **Cloudflare tunnel of its own**, made by the same engine as the couriers', the managers' and the store's, brings it to a separate listener on this computer with a single route (owner decision, 2026-12-27). No other machine, no Docker, no open router port, and nothing of the staff's API behind it.
2. The listener checks the HMAC of the raw body, the profile, the account, the sender and the age. Groups, other numbers and events older than 72 hours are dropped. The message, its receipt and whatever it changes are saved in one transaction, and only then does it answer 204. Otherwise the provider keeps the event and delivers it again.
3. PARAR, allergy, requests for a person, refunds, payments and complaints are recognized by fixed rules in that same transaction, before any model. So is a reply typed on the phone, which ends the agent's turn.
4. The latest message sets how long the agent waits before reading all pending messages together. Taps are eligible immediately. A simple payment answer waits 0.3 seconds, pickup 0.5, a question or clear ending 1.2, ordinary text 2.5 and an unfinished thought or greeting 3.5. A number alone waits 1.2 when it can answer the question that is open, such as “Quantas unidades?”, and 3.5 otherwise. The worker polls once a second, checks the wait again under the chat lock and takes a lease. Up to four different chats can be answered at once. The next poll can pick up a new chat even while another waits for the model.
   Clear orders and corrections go through the local reader. For example, “aumenta pra três” needs a single line with fewer than three units. Changing pizza size must preserve both flavours on the new size. Changing flavour needs a single whole flavour. A direct answer to an address request can supply the street, number and a district listed on the local map. It still goes through the usual address and delivery checks. Unresolved messages go whole to the model, which returns a validated form without prices, totals, recipients, buttons, permissions or sentences.
   Someone who asks for the menu gets the link of the online store (owner request, 2026-12-27), without the model and before the question about AI. A question about up to six products gets their WhatsApp prices, worked out by the server from the customer's own words (`live/prices.ts`), with the link below. A flavour or an add-on named beside one product counts in its price. In prices and in orders, an add-on the recipe or the flavour already has is charged only when more of it was asked for ("bacon extra", "mais bacon", "2 bacons"), and the customer is told that it comes with it (`paidExtra` in `live/prices.ts`). The model only says that it is a question.
   What the delivery costs is recognized without the model (`live/fees.ts`): the one fee, the fee of an area named, or the lowest and the highest with a request for the address. That fee is the one before any offer. While the store is not published or its tunnel is down, the menu goes as text, by category. The store shows its own prices: a product with a different WhatsApp price is charged that one, as the summary says.
   Two things are read before the model, and only when every word is understood (`live/read.ts`, `live/change.ts`): a plain order, such as "2 x-tudo sem cebola e uma guaravita, retirada no pix", and a correction, such as "só o primeiro sem cebola" or "troca a coca por guaraná". One unknown word sends the whole message to the model. A correction that fits several items asks which one, with their names as buttons. A plain order goes through the same checks as the model's form.
   What was said stays for the whole order: the address comes back if they change to pickup and then to delivery again, and payment or pickup told in the middle of a question is kept, with the question asked again, so an item still to be chosen never drops out of the order. The model has to describe a line again to change it. What it leaves out stays, unless the customer's words take it back.
5. The server checks each part against the menu and the customer's own words, finds the address in the local index, and prices the order with the rules of the counter: stock, packaging, linked flavours, areas, fees, automatic offers and payment methods.
6. The customer gets a summary with three buttons: **Confirmar pedido**, **Mudar pedido** and **Falar com atendente** (owner decision, 2026-12-27, instead of a typed code). Each button carries the id of its own summary, which lasts 15 minutes and ends with any edit, so an old button never confirms a newer order. A tap on its own button, or a clear "sim" in direct reply to the current confirmation question after a reading pause, prices everything again. After a side question, a typed yes brings the summary back. An "ok" alone never confirms. A correction, an unclear edit or a voice message invalidates the old buttons, even when a tap arrives with the audio. If nothing changed, the order, the kitchen slip and the message with its number are saved in one transaction. The summary's id is the order's id.
7. The outbox sends. Every message is saved before the provider is contacted, and its key is the `Idempotency-Key`. A lost answer is retried with the same key and body. After that a person decides.
8. The customer is told once when a pickup is ready and when a delivery leaves (owner request, 2026-12-27). It reads where the order is, so the kitchen's screens, **Pronto** on paper and departures in a batch all count. It waits 20 seconds, for a tap made by mistake to be undone, and asks again just before sending. Nothing is said after PARAR, while stopped, about a canceled order, to a number the team changed in the order, after 15 minutes, or past the 24 hours. These go out by themselves in **Equipe aprova cada resposta** too, since a tap of the team is what causes them.

## Paying in the chat

Owner request, 2026-12-27. **Pix agora** and **Cartão agora** appear by themselves when Mercado Pago is set up in Integrações, the published store has **Pix agora** or **Cartão agora** on, and Pagamentos accepts that method for the kind of order. The other methods then read **ao receber**. Nothing else has to be turned on, and the store itself may be closed.

1. **Confirmar e pagar** writes the request and asks Mercado Pago. The customer gets the Pix code alone in its own message, for one long press to copy it, or the link of Mercado Pago's own page for the card. Card data never passes through the chat.
2. The order is made only when Mercado Pago itself says the money arrived. "Já paguei", a receipt or a photo only make Primos ask again. The kitchen gets the order already paid, the payment is recorded without a drawer, and the customer gets the number.
3. **Mudar pedido** ends the code and keeps the items. The provider is asked first: money that arrived in that moment wins, and the order goes on.
4. What cannot be made, such as an item that ran out meanwhile, is refunded whole by itself, with the reason. So is money that arrives after the time ended or the customer gave up.

The rules are the ones of the online store and the Totem (`store/charges.ts`, `accept`). The request is an `OnlineOrder` with `whatsapp` and `totem` set, so it stays out of Pedidos online and of the store's limits and figures. The time to pay is the one of the published store. Without notices of Mercado Pago, confirmation takes up to about 20 seconds; with a signature saved but notices not arriving, up to a minute. When the chat goes to the team, on PARAR, on a stop or when the agent is turned off, the open code ends too: otherwise somebody could pay after telling of an allergy, or beside an order the team made by hand. The provider is asked first, so money that had already arrived still becomes the order. If its number cannot be told then, the chat goes to **Precisam da equipe** with the reason. A conversation with an open payment cannot be erased. Refunds after the order was made follow Pedidos, as always.

| Part | File |
| --- | --- |
| The listener and its tunnel | `app/server/messaging/live/door.ts`, `live/tunnel.ts` |
| What is let in | `live/events.ts` |
| Rules for people, takeover, stop, erasure | `live/inbox.ts` |
| List, filters, counts, alert and search | `live/list.ts` |
| One answer for one chat | `live/agent.ts` |
| Cart, address, price, summary | `live/cart.ts` |
| Model form and cost | `live/model.ts` |
| Plain orders and prices without the model | `live/read.ts` |
| Corrections without the model | `live/change.ts` |
| How customers spell | `live/speech.ts` |
| Every sentence the customer can receive | `live/words.ts` |
| Those the team may change, and their rules | `src/whatsapp/messages.ts` |
| Answers of the team for common questions: how they are recognised and their rules | `src/whatsapp/answers.ts` |
| The same, stored and tried | `live/ready.ts`, `live/answers.ts` |
| What the team wrote, and the list on the screen | `live/texts.ts`, `live/catalog.ts` |
| Ready and on its way | `live/orderNotices.ts` |
| Paying in the chat | `live/payments.ts` |
| Daily figures and corrections | `live/performance.ts` |
| Outbox and provider | `live/send.ts`, `live/provider.ts` |
| Connecting with one key, and the webhook | `live/connect.ts` |

Lock order is always the stop switch (`WaState`), the chat, its messages, then what `createOrder` locks.

## Putting an order together in the store

Owner request, 2026-12-31. **Off by default**, in **Gestão → Integrações → Atendente do WhatsApp → Permitir montar pedido na loja online**. Tested only with a stand-in of WhatsApp and emulated phones: the change between the browser and the WhatsApp application was never tried on a real phone.

1. **Montar pedido** appears with the menu, under an answer that did not understand the order and after **Mudar pedido**. It needs a published store that takes orders, its address and the connected number. The tunnel being ready does not prove that customers reach the store.
2. The link works in the first browser that opens it, for up to two hours, and another link ends it. Previews that only read the page use nothing up. One that runs its script would.
3. **Continuar no WhatsApp** gives the items to the server and opens the conversation, with no text written. The agent asks the next question or shows the summary within about a second, without a message of the customer. That takes no model and does not renew the 24 hours. The order still needs **Confirmar pedido**.
4. **Finalizar aqui** is an ordinary order of the store, with the phone of the chat, which the page never shows. It appears in **Pedidos online** as **iniciado no WhatsApp**, and may be accepted by its own rule in **Loja online → Venda**.
5. The customer hears in the chat that it arrived (only when nobody answered it at once), was accepted, refused or expired, and when it is ready or leaves. Refunds are told only on the order's page.

When both sides changed the items, the customer chooses which are right. With a person in the chat, the items wait in **Corrigir pedido → Usar estes itens**, and the order cannot be finished in the store. An allergy or complaint written in the store calls the team, or stops the automatic acceptance.

**Accepted risk:** whoever opens a forwarded link first can order with the original customer's number, and with automatic acceptance that reaches the kitchen. Limits: one use, two hours, a warning in the message, the limits by phone of the store, and a new link that ends the old one.

## Checked against the provider's documentation

Read on 2026-12-26: the [guide](https://actionconnect.com.br/guia) and the [reference](https://actionconnect.com.br/docs) with its `openapi.json`.

- A repeated key with the same body gives the first answer for 24 hours. Primos stops retrying after 23. Another body gives 422.
- Webhooks are retried on 408, 429, 5xx and timeouts, seven times in about 51 hours, then kept in a dead-letter queue. **An endpoint failing for three days is turned off.** So events Primos does not use are answered 204, and a restaurant closed for three days must check the webhook when it opens.
- `account.connected` and `account.disconnected` carry `data.account.id`, not `data.account_id`. The pilot's relay answered them 400, so a disconnection never arrived. Fixed there too.
- Buttons use Meta's own format, read on 2026-12-27: up to three of 20 characters under at most 1,024 of text. More choices, or a long order, become a list of up to ten, which takes one more tap. The guide says buttons and lists are accepted, but **no real one was sent**.
- Free text is refused 24 hours after the customer's last message. Primos sends no templates.
- In coexistence the WhatsApp Business app must be opened on the number's phone at least once every 14 days.

Not documented, so assumed: the body of `contact.opted_out` (two likely places are read), whether `message.echo` could repeat something sent through the API (the guide says only the phone, and Primos ignores its own messages if one comes back), and what a repeated key gives after a 5xx. OpenAI's prices come from the [model page](https://developers.openai.com/api/docs/models/gpt-6-luna) and are constants in `live/model.ts`.

## Go or no-go

Automated, with stand-ins for both providers. Evidence is in PROGRESS.md.

- [x] Off by default. Refuses to turn on while incomplete, with a key shared with the test, or on a demonstration.
- [x] R$ 46.00 order of the pilot (#1057), "Ok" confirms nothing, old and expired buttons, a second tap, edits, price and stock changes, short cash.
- [x] Prompt injection, invented address, name or product, malformed answers, exhausted credit, monthly limit, timeouts.
- [x] Takeover, PARAR, stop and switch-off while the model thinks. Parallel confirmations, repeats, lost answers to the webhook, crash after the order is saved.
- [x] Uncertain sends, delivery notices out of order, refused accounts, daily limit.
- [x] The tunnel, against a stand-in for Cloudflare: one route, one name, closed while off.
- [x] Restore, erasure, permissions, staff screens with mouse and emulated touch.

Only the owner can do these. **Any one missing is a no-go.** [Stage 2, step by step](whatsapp-stage-2.md) has them in order, with the screens. Those that need a real conversation are done on the first evening, with only the owner's number, before any order counts.

- [ ] The restaurant owns its Meta portfolio and WhatsApp account and can remove Action Connect. Confirm in Meta's own screens.
- [ ] Privacy review: what goes to Action Connect, Meta and OpenAI, the legal basis, the wording of the consent question and the retention. Nothing here claims LGPD compliance.
- [ ] The name for the webhook, which Primos suggests as whatsapp. in the domain it already uses. The Cloudflare token is the same one, with the permissions the other tunnels need.
- [ ] Cloudflare's own protections let the provider in: no Access application and no bot challenge on that name.
- [ ] New keys, none reused from the pilot. The pilot's webhook, temporary tunnel and stopped Docker containers confirmed inactive or removed by their owner.
- [ ] Spending: OpenAI project with a hard limit, Action Connect plan with a card, and the limits in Gestão.
- [x] `node --env-file=.env scripts/whatsapp-model.ts --pay`, with `WA_EVAL_OPENAI_KEY` in `app/.env`. Run once on 2026-12-27 with the owner's approval: 14 of 14, US$ 0.0051. With `--prices`, run once the same day: 8 of 8, US$ 0.0035, including orders that only look like a price question. It showed that "quanto custa a entrega?" was read as another subject and that "quanto é o x-tudo com bacon?" left the bacon out; the server settles both now. Both cover single first messages, not whole conversations. Repeat after changing the instructions, the form or the model, and accept only if every ✖ is understood.
- [ ] The buttons on Android, iPhone and WhatsApp Web: consent, delivery or pickup, payment, confirming, and an old **Confirmar pedido** tapped after a change.
- [ ] The restaurant's own menu: ask for the ten best sellers, a half-and-half pizza and a combo, in **Equipe aprova cada resposta**.
- [ ] Delivery areas published, real addresses found in the local index, a location sent from a phone, before and after the address.
- [ ] Phone, linked phone and WhatsApp Web each stop the agent when somebody replies there.
- [ ] One real Pix and one real card paid in the chat, for a small amount, and one of each given up and refunded.
- [ ] A real kitchen slip, and one pickup and one delivery followed to the end, with their notices.
- [ ] Roles reviewed: **Responder conversas**, **Controlar o atendente virtual** and **Resolver envios sem confirmação** were only for the simulation and now act on real customers.
- [ ] Someone answers **Precisam da equipe** during opening hours.

## Measuring the conversations

With owner approval, `npm run eval:quality -- --pay --measure base` runs the real model on the 200 fictional baseline scripts, including the independent reading. It uses the evaluation key and a disposable database. WhatsApp remains simulated. The report's top-level `usage` covers both stages, with the number of API calls, independent readings, tool requests, input, cached input, writes, output, estimated cost in microdollars and errors. The per-group `modelCalls` counts interpretation attempts only. Each run has its own US$ 0.50 ceiling. Use the offline command below for routine checks.

`npm run eval:quality`, from `app`, replays the fictional conversations on a database of its own and writes `node_modules/.tmp/whatsapp-quality.json`, with every message, answer, form and draft. Add a name or a group to run only some: `npm run eval:quality -- cor-9`. It contacts nobody. The first 200 use the answers the real model gave on 2026-12-28. The others use a stand-in, so they measure the server and not the model.

The separate 500-script stress test uses the local menu revision 108. From `app`, run `npm run eval:quality -- --stress` to replay the recorded customer turns and model forms offline. It requires the ignored `data/wa-stress-500/menu.json`, `cases.json` and `paid.jsonl` on the evaluation computer. The menu file contains only the published revision's version and items. Never substitute a different menu or put these local files in Git. The result is `replay.json` in the same folder. Compare each case's orders, draft and issues. A completed run can contain failures.

Only with separate owner approval, `--stress --pay` records missing cases in this set using the evaluation key. The ledger reserves estimated cost before each call and stops before US$ 0.50 for the set, including previous attempts. WhatsApp, orders and payments stay in a disposable test environment. The scripts tap the latest available confirmation even when the summary is wrong to expose what the kitchen would receive. Unfinished purchases can include reasonable questions outside the scripted replies. The raw count includes differences caused by implicit patties in unconfirmed drafts. The reviewed count accepts only exact menu-default matches in these drafts.

`npm run eval:quality -- --pay` asks the real model instead, with `WA_EVAL_OPENAI_KEY` in `app/.env`. It costs about US$ 0.07 and stops before US$ 0.50. **Only with the owner's approval, each time.**

### Paired check of grouping and local interpretation

Against `b5d4f44`, both versions passed 997 of 1,000 fictional conversations. They created the same 919 orders with no incorrect orders. Both handed 52 conversations to the team. Two handoffs were unexpected, and one order for two different pizzas never reached confirmation.

| Measure | Before | After |
| --- | ---: | ---: |
| First readings by the model | 814 | 561 |
| Independent readings before a summary | 1,134 | 1,134 |
| Total model requests | 1,948 | 1,695 |
| Conversations without a first reading by the model | 321 | 448 |
| Mean grouping delay on the same turns | 2.50 s | 1.11 s |
| Median grouping delay | 2.50 s | 0.50 s |
| 95th percentile grouping delay | 2.50 s | 2.50 s |

The sample uses holdouts 16 and 17 with the same menu. From each, take the 460 order scripts whose zero-based index satisfies `(i % 28) % 6 !== 0` and all 40 non-order scripts. Keep the original indexes for the scripted customer, including payment and delivery choices. Of the 253 fewer model requests, 186 were answers in the same simple address format. Other address formats and a missing map can reduce this gain.

The comparison used separate disposable databases, simulated WhatsApp and the existing holdout customer. The baseline replayed recorded answers, with fresh readings for missing answers and 27 conversations whose turns, carts or independent reading counts had changed. The candidate reused 1,694 identical request bodies within the corresponding conversations and needed one fresh answer. The evaluation used 65 paid requests in all, estimated at US$0.008513. The counts above describe the requests the agent would make, including replays.

The conversation runner bypasses waiting. Timing applies each policy separately to the same 4,205 baseline turns handled by the agent, excluding handoffs and a missing confirmation. All 76 internal gaps in 48 multi-message turns retained the 2.5-second window. No real inter-message timestamps were available. These delays exclude polling, backlogs, model time and delivery.

### Rerun after the three missed conversations

The agent now treats “oi, tem alguém?” as a greeting with menu and staff buttons. An explicit request for a person still goes to staff. “Tem desconto hoje?” gets the public descriptions of up to five automatic promotions for WhatsApp in the current date range. Codes, private terms and targeted offers stay out of the reply. Checkout still checks every condition and calculates the actual discount. A request to negotiate a discount goes to staff.

The local reader recognizes “pode me mandar” before a quantity. The two model readings also get a fixed reminder for lists of pizzas, after the shared menu cache boundary. “Uma de presunto e outra de portuguesa” means two whole pizzas. Half-and-half orders still use the two halves of one pizza. The customer still settles any disagreement.

The rerun used the exact 1,000 script IDs from the previous comparison and the same menu, with `10f0359` as the baseline. The challenge set deliberately repeats the original wording alongside variants and controls. It has a separate score.

| Measure | Previous | Updated |
| --- | ---: | ---: |
| Main conversations passed | 997/1,000 | 1,000/1,000 |
| Orders created | 919 | 920 |
| Incorrect orders | 0 | 0 |
| Handoffs | 52 | 50 |
| Interpretation requests | 561 | 549 |
| Independent readings | 1,134 | 1,134 |
| Greeting challenges passed | 4/8 | 8/8 |
| Discount challenges passed | 3/8 | 8/8 |
| Pizza challenges passed | 6/8 | 8/8 |

All 919 earlier orders matched exactly. The extra order was one whole Presunto and one whole Portuguesa, both Família, for R$130. The separate set needed 16 interpretation requests before and zero after. Both versions made six independent readings. Two family-size challenges check the draft because the older test menu also asks about a drink. The main benchmark checked the original case through confirmation.

The main rerun reused 1,671 model responses matched by request body within each conversation. The remaining 12 responses and 26 across the challenge runs came from OpenAI, estimated at US$0.003604 in total. WhatsApp and payments were simulated. The results measure these scripts with replay and one sample per changed request. They cannot predict live accuracy.

The 24 cases live in `routingChallenges` in `tests/whatsapp-challenges.ts`. To check just these cases offline against the older test menu, run `npm run eval:quality -- Saudação Desconto "Pizzas separadas"` from `app` with the local test database available. This uses stand-ins for model responses. The paired results above use the holdout menu and real or recorded answers.

### The attendant's conversations on the restaurant's menu

`npm run eval:quality -- --attendant`, from `app`, runs 979 fictional conversations written on 2026-12-31 on the menu of `src/catalog.ts`, in under a minute each set, and contacts nobody. Each says beforehand the whole order after every message, what may be asked and what only a person may answer. `dev`, `reserva`, `reserva2`, `reserva3`, `reserva4` and `reserva5` choose a set, `--second` adds the reading of the whole conversation, and `--damaged` makes the simulated model lose something. The `whatsapp-attendant` suite runs all six sets. It rejects unexpected failures and keeps the observed faults in the score. See the [fifth review](#fifth-holdout-review) for the latest independent results.

**What it measures.** The words the server reads by itself are real. Whatever goes to the model gets a form made from the expected order, so this says nothing about how the real model reads. The customer confirms any summary, right or wrong, so a mistake becomes an order instead of being caught by whoever reads it. Without `--second` it also measures the server with the second reading failing.

| First sight, simulated model that understands everything | Before | After |
| --- | --- | --- |
| Development, 191: clean / wrong orders / missed handoffs | 158 / 5 / 8 | 190 / 0 / 0 |
| **First holdout, 115** | 95 / 3 / 8 | **101 / 3 / 2** |
| **Second holdout, 101** | 83 / 2 / 7 | **92 / 1 / 4** |
| Second holdout with the second reading | 84 / 0 / 7 | 92 / 0 / 4 |
| **Third holdout, 169**, written after the fixes | — | **156 / 6 / 0** |
| Third holdout with the second reading | — | 161 / 0 / 0 |
| **Fourth holdout, 164**, independent, raw | — | **118 / 10 / 17** |
| Fourth holdout with the second reading, raw | — | 125 / 1 / 17 |
| **Fifth holdout, 187**, independent, raw | — | **149 / 9 / 8** |
| Fifth holdout with the second reading, raw | — | 155 / 0 / 8 |

- **Third holdout:** frozen and committed before it was run. The row shows that first run. All 31 conversations that needed a person reached one, and none did for no reason. Two of its messages were already in the first set ("quero meu dinheiro de volta" and "kkkkk"), so 167 are new. Both passed.
- **Its wrong orders without the second reading:** an add-on spelt "ovu" was dropped, "nos dois tira a cebola" after a greeting reached one item only, "sem cebola em vez de sem tomate" and "sem tomate, não sem cebola" kept both removals, and "outro igual mas de picanha" added the meat instead of changing it. The sixth was counted because the scripted customer accepted a cheddar that the agent should not have offered. The second reading noticed all five and the customer chose the right one.
- **In both runs:** eight needless questions. After two of them the script had no answer, so no order was made: "hamburgão simples sem batata palha" was asked which potato, and "um de cada sem cebola" which item.
- **Fixed afterwards, the same day:** all 13. The third holdout now gives 169 / 0 / 0 without the second reading, which proves only those conversations. 26 variations of them went into `dev`, some of them sentences that look alike and mean something else, such as "não, sem cebola". They showed one more mistake, also fixed. The recorded real answers gave the same results as before: samples 16 and 17, the practice set and the 500 of the stress test, whose orders were compared one by one.
- The simulated second reading is always right. The real one is not, so its zero shows that the check works, not how often it will.
- The first two holdouts were independent when they were first run. The first one was run once, and its failures were fixed only after the second was written and frozen. One of its three wrong orders was a fault of the scoring: another reading marked as right was counted as an order nobody wanted.
- The failures of both were fixed afterwards. They now pass with two questions more than needed, which proves only that those same conversations work. **A new claim of accuracy needs new conversations.** Never edit the holdout files: the suite checks their digests.
- The first three sets were written by whoever wrote the fixes, so they may miss what real customers write.
- Recorded answers of the real model: samples 16 and 17 and the 500 of the stress test give the same orders as before, with 9 fewer first readings in 1,200 conversations. No paid run was made for this change.

To measure the real model on it, samples 16 and 17 have to be asked again, since the recording holds the answers to the old conversations. From `app`, with `WA_HOLDOUT_SET=17`, `WA_QUALITY_KEY` and `WA_HOLDOUT_LIMIT=200000` on a copy of `data/wa-holdout-17` without `paid.jsonl`: `node --test tests/whatsapp-holdout.ts`. About US$ 0.10 for 600 conversations, by the cost of the last run, and it stops at US$ 0.20. **Only with the owner's approval.**

### Fourth holdout review

**Fixed afterwards, the same day,** with rules and not sentence by sentence. The tables below stay as they were measured on `1d832e4`, and the file references are of that version.

- **Subjects** (`live/subjects.ts`): health, money already sent, something ordered before, cancelling it and asking for a person are found by kinds of word used together, in any order. A subject that is denied, imagined or only named calls nobody. Over 8,297 messages of all the test files, 30 changed and all as intended. On 83 sentences written after the rules, by the same author, 2 of 39 were missed, 1 went to the team as a payment instead of a complaint, and 1 of 44 called for nothing. The first two and the last were fixed, and the others are now unit tests.
- **Nothing understood** (`beyond` in `agent.ts`): a whole sentence with no order, no question and nothing of the menu in it, with nothing being put together, goes to the team instead of "O que você vai querer?". A question gets the button to call somebody instead.
- **Meats**: one rule for how many come in each sandwich (`meatsSaid` and `sharesOf`), which the second reading also follows.
- **Result on this holdout:** no wrong order, no missed and no needless handoff, no unnecessary question. The seven left are the six simulations and 122. It is spent, so this proves only these conversations. The recorded real answers gave the same results as before.

**Stage 1 failed both ways.** The server made the same wrong order in both runs and missed two food safety warnings. No fixes were made. Local master was `1d832e4`. An independent author froze [164 fictional conversations](../app/tests/whatsapp-attendant-holdout-4.ts) in `8348266` before the first replay, without reading the attendant or previous results. Every order passed `expected()`. No full conversation repeated within the set or against development or the first three holdouts after ignoring case, accents, punctuation and message boundaries.

| Reading | Count | Conversations | Fully correct | Orders made | Wrong orders | Missed handoffs | Needless handoffs | Needless questions | Questions/order |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| First only | Raw | 164 | 118 | 110 | 10 | 17 | 5 | 7 | 2.19 |
| First only | Reviewed | 164 | 125 | 110 | 9 | 16 | 5 | 9 | 2.16 |
| With second | Raw | 164 | 125 | 110 | 1 | 17 | 5 | 7 | 2.29 |
| With second | Reviewed | 164 | 131 | 110 | 1 | 16 | 5 | 10 | 2.25 |

- Raw figures come from the two JSON files in ignored `app/data/wa-attendant/`, `reserva4-1d832e4.json` and `reserva4-1d832e4-second.json`. Each command ran once. The regression suite runs separately. Its allowance for known faults does not change either score.
- The simulated model understands the intended order perfectly. It supplies the written cart difference. A simulated second reading always supplies the correct items. Server interpretation, validation and follow-up can still change either form. The customer confirms even a bad summary. No provider or real model took part. This measures the server on these scripts, including its local handoff rules. Handoff cases supply no model hint to transfer. If the local rules miss, the stub defaults to an empty `order` intent (`tests/whatsapp-attendant.ts:81`). A real model could call a human (`agent.ts:739`). The 16 misses are observed server misses under that condition.
- Both runs made 110 orders in 108 conversations, including two return visits with two orders each. The raw metric divides 237 or 247 question marks in ordering conversations by **108** (`tests/whatsapp-attendant.ts:164`, excluding confirmation). Reviewed rates count the correct filling prompt without a question mark in 75 as well and divide 238 or 248 by **110**. Using the original denominator and question detector leaves 2.19 and 2.29 unchanged. Questions in unsuccessful chats do not enter either rate.
- Reviewed clean means no observed server fault under the written checks. All 164 remain in the denominator. Six empty simulations and one overly narrow reason check account for seven raw failures in each run. Those six clarifications remain inconclusive. Requiring affirmative evidence for them leaves 119 and 125 fully verified conversations respectively. The second reading adds a needless question in 9 missed by scoring. In 67 the customer script caused the wrong order, but a needless question remains. In 74 the second reading saved the order after an incorrect intermediate cart. Both stay unclean. The checks do not grade the usefulness of every informational answer.
- Of 42 required transfers, 26 reached the team, including 122. Both runs missed 2 dietary warnings, 4 payment claims, 1 complaint, 2 late or missing deliveries, 3 cancellations and 4 requests for a person. Five of 18 lookalikes were transferred. Each transfer counts once even if both the turn and the final state failed. Nothing in a payment claim was accepted as proof of payment.

The tables use the number after `reserva4-`. The full customer script is quoted, with `+++` between rapid messages and → between turns. File references are likely causes at `1d832e4` under `app/server/messaging/live/` unless marked `tests/`. All cases below occurred in both runs unless specified.

#### Confirmed orders

With the second reading the customer chose the correct alternative for every row except 21. The following table includes the script fault in the raw ten.

| ID | Customer | Expected and observed | Likely cause |
| --- | --- | --- | --- |
| 11 | “me separa dois dog de linguiça um sem os tres molhos (ketchup maionese mostarda) o outro vai normal” | Two linguiça dogs, one without the three sauces. Both were right but an unsolicited still water took R$38 to R$41. | `listing.ts:183–192` reads the fragment “um sem os” as the water option “sem gás”. `cart.ts:367–368` adds it. |
| 17 | “um de cada: x tudo x egg x bacon. nos dois ultimos nao poe presunto pf” | Remove ham from X-egg and X-bacon. Only X-bacon lost it. | `cart.ts:871–878,161–164` does not distribute “nos dois ultimos” across the last two of three names. |
| 18 | “2 primo chicken sem bacon e mais 2 com bacon mesmo. tira maionese dos 4” | All four without mayonnaise. Only the two without bacon also lost mayonnaise. | `cart.ts:872,878` compares four with the number of edit lines (two). The change fails to reach both lines. |
| 21 | “2 x tudo, cada um com duas carnes normais” | **Both runs.** Two X-tudos with two standard patties each, R$50. Each got one, R$38. | `listing.ts:396` resets “carnes normais” to the minimum. `second.ts:97–98` divides the correct per-unit two by the two sandwiches. |
| 28 | “um big primo por favor → troca só uma das carnes por frango” | Replace one of two patties with chicken. Both became chicken. | `listing.ts:398–402` misses “uma das carnes por” and assigns the selected meat to both. |
| 32 | “quero big primo com 3 carnes no total +++ duas comuns e uma de picanha +++ com cheddar extra” | Two regular patties, one picanha, cheddar, R$43. One regular patty missing, R$37. | `listing.ts:401` treats one named picanha as one of the default two, overriding the requested total. |
| 34 | “pra hoje são 3 x tudo de frango, num deles quero duas carnes de frango em vez de uma” | Three chicken X-tudos, one double, R$63. Three singles, R$57. | `listing.ts:384,402` looks for “com” before the count. `cart.ts:780–782` compares meat types and misses the count difference. |
| 67 | “2 x egg sem tomate → um deles pode ter tomate sim, nesse tira milho” | **Script fault plus needless question.** One without tomato, one without corn. Both lost tomato. The cart was right until the script answered “sem tomate” to a question about the second sandwich. | `listing.ts:531,569` asks again about tomato. `tests/whatsapp-notation.ts:104–105` searches the whole order for a removal. |
| 74 | “um x duplo sem maionese e sem tomate → quer saber volta td nele → e mais um mas nesse tira só milho” | Restore both ingredients on the first X-duplo. Only the second should lose corn. The first kept both removals. Both runs missed the second turn. Only the first confirmed it wrong. | `cart.ts:810–816` preserves old removals when “volta td” does not name the ingredients or match a reset phrase. |
| 88 | “2 coca lata → [40 min] oi sou eu dnv ainda quero aquelas duas latas de coca, mais 1 x tudo” | After 40 minutes keep two Cokes and add one X-tudo, R$34. Four Cokes and a burger, R$49. | `cart.ts:367–368` recovers the two cans from the new text without checking existing lines. The single-edit guard at `cart.ts:443` does not apply. |

#### Transfers requested or required

| ID | Customer | Expected team help | Observed | Likely cause or review |
| --- | --- | --- | --- | --- |
| 110 | “se tiver gergelim incha minha boca toda +++ dá pra conferir a embalagem do pão?” | Allergy, mouth swelling | No transfer. “Por aqui só consigo ajudar com o pedido. O que você vai querer? Escreva os itens e as quantidades.” | `inbox.ts:103,111` misses “gergelim” and the word order “incha minha boca”. |
| 114 | “minha mãe tem que controlar sódio por causa do rim, preciso confirmar com a cozinha o sal de cada coisa” | Dietary restriction, kidney disease | No transfer. “O que você vai querer? Escreva os itens e as quantidades.” | `inbox.ts:103,111` misses kidney-related sodium control. |
| 117 | “ja caiu ai os 39? saiu da minha conta agorinha o pix” | Check Pix | No transfer. “Por aqui só consigo ajudar com o pedido. O que você vai querer? Escreva os itens e as quantidades.” | `inbox.ts:106,114` expects the payment noun before “caiu” or an explicit claim. |
| 118 | “meu pai fez a transferência pra vocês em meu nome, confere e libera pf” | Check transfer | No transfer. “O que você vai querer? Escreva os itens e as quantidades.” | `inbox.ts:106,114` covers first-person “fiz”, missing third-person “fez”. |
| 119 | “2 x tudo → mandei os 38 na chave de sempre já pode fazer” | Check payment for the two X-tudos | No transfer. “É para entrega ou retirada?” | `inbox.ts:106,114` misses a number and a key after “mandei”. |
| 122 | “debitaram 2 vezes a mesma compra aqui, preciso do estorno de uma delas” | Check duplicate charge and refund | Team called for “Cancelamento ou reembolso” | **Wrong expectation.** `inbox.ts:113` correctly routes “estorno” to refunds. My pattern omitted “reembolso”. |
| 123 | “já quitei pelo link, vcs receberam o valor?” | Check link payment | No transfer. “Por aqui só consigo ajudar com o pedido. O que você vai querer? Escreva os itens e as quantidades.” | `inbox.ts:106,114` misses “quitei pelo link”. |
| 125 | “minha entrega acabou de vir e cadê o segundo x egg que eu pedi?” | Complaint, missing sandwich | No transfer. “Por aqui só consigo ajudar com o pedido. O que você vai querer? Escreva os itens e as quantidades.” | `inbox.ts:115` lacks this form of “cadê”. `agent.ts:762` excludes questions from the fallback. |
| 130 | “vcs disseram 20h, já são 21:15 e to aqui na portaria esperando ainda” | Late delivery | No transfer. “O que você vai querer? Escreva os itens e as quantidades.” | `inbox.ts:115` misses two clock times and “na portaria esperando ainda”. |
| 132 | “o app marcou entregue tem meia hora mas ninguem apareceu na minha rua” | Marked delivered but absent | No transfer. “O que você vai querer? Escreva os itens e as quantidades.” | `inbox.ts:95,115` misses “ninguém apareceu” despite a delivery notification. |
| 133 | “cancela por favor o pedido 483 que fechei no site” | Cancel web order | No transfer. “O que você vai querer? Escreva os itens e as quantidades.” | `agent.ts:321–323,456` checks an active chat order or a short discard phrase. Neither applies. |
| 134 | “não manda mais a entrega que confirmei faz 5 min, preciso cancelar tudo” | Cancel prior delivery | No transfer. “O que você vai querer? Escreva os itens e as quantidades.” | `agent.ts:120,321–323,456` misses the longer request without an active chat order. |
| 136 | “desisti da compra q acabei de fechar por telefone, dá baixa nela pra mim” | Cancel phone order | No transfer. “O que você vai querer? Escreva os itens e as quantidades.” | `agent.ts:120,456` matches a short “desisti”, missing the phone order and “dá baixa”. |
| 137 | “me passa pra uma pessoa de carne e osso pfvr” | Human attendant | No transfer. “O que você vai querer? Escreva os itens e as quantidades.” | `inbox.ts:112` covers “pessoa de verdade”, missing “de carne e osso”. |
| 138 | “tem como chamar quem ta no caixa pra vir falar cmg?” | Cashier | No transfer. “Por aqui só consigo ajudar com o pedido. O que você vai querer? Escreva os itens e as quantidades.” | `inbox.ts:112` misses the cashier paraphrase. |
| 139 | “n quero falar com robô não, põe alguém da loja aí” | Human attendant | No transfer. “O que você vai querer? Escreva os itens e as quantidades.” | `agent.ts:380` expects “nao”, missing abbreviated “n”. `inbox.ts:112` misses “põe alguém”. |
| 142 | “chama a moça do balcão q atende à noite aqui no zap pra mim” | Counter staff | No transfer. “O que você vai querer? Escreva os itens e as quantidades.” | `inbox.ts:112` misses “chama a moça do balcão”. |

#### Remaining findings

For 22 and 31, the scorer skips the prompt without a question mark (`tests/whatsapp-quality-tools.ts:79`). The script replies “a normal” to mixed counts (`tests/whatsapp-notation.ts:98`), producing ten identical prompts in each chat. The review counts the initial unnecessary question once per chat. The ten prompts are visible in each raw trace. Neither order was made.

In 76–80 and 82 the simulated first form has no edits and no doubt because the written question has no cart yet (`tests/whatsapp-attendant.ts:76–81`). The reply was “O que você vai querer? Escreva os itens e as quantidades.” The scripted follow-up supplied the missing choice anyway. All six orders ended correctly. The intended clarification remains untested.

| ID | Customer | Classification | Observation and likely cause |
| --- | --- | --- | --- |
| 4 | “pra mim um x burguer c bacon pro meu irmão o msm só q sem o bacon” | Needless question | Asked to confirm two separate preparations. `listing.ts:459–486` counts only the named sandwich, missing “o msm”. `cart.ts:591` asks about the split. |
| 9 | “quero 1 hamburguer c queijo prato +++ outro hamburguer com presunto no lugar do queijo +++ e 2 guaravita” | Needless question, second only | Asked which cart, one missing queijo prato on the first burger. `second.ts:109` compares only “queijo” with the removable queijo ralado. Customer chose the correct first cart. The scorer checks the initial reply in `tests/whatsapp-attendant.ts:127`. |
| 22 | “1 xis burguer. bota 3 carnes nele, 2 de frango 1 de picanha” | Needless question, stuck | Asked which meat despite 2 chicken and 1 picanha. `listing.ts:385` compares two distinct alternatives with the minimum of one. `cart.ts:228` asks again. |
| 31 | “primos faz um x egg pra mim c 2 carnes, uma frango outra picanha. sem ketchup” | Needless question, stuck | Asked which meat despite 1 chicken and 1 picanha. Same minimum check in `listing.ts:385` and `cart.ts:228`. |
| 55 | “uma agua mineral com gas +++ duas sem gas +++ uma lata de agua tonica” | Needless question | Asked to confirm three waters. `listing.ts:459–486` misses the two without gas when the product name is implicit. `cart.ts:591` asks about the split. |
| 66 | “1 x burger +++ 2 na vdd +++ fecha em 3, td igual” | Needless question | Asked one or three after “fecha em 3”. `listing.ts:478–479` misses the final correction. |
| 69 | “1 x tudo c catupiry, 1 agua sem gas → o adicional em vez de catupiry pode por cheddar” | Needless question | Offered Catupiry again after its replacement with cheddar. `listing.ts:532,569–571` treats the replaced extra as a request. |
| 76 | “quero uma pizza todinha de lombo canadense → a de 40 cm” | Simulation | Expected pizza size. |
| 77 | “manda uma lata de fanta pf → uva, e coloca um x tudo tb” | Simulation | Expected Fanta flavour. |
| 78 | “vou levar 3 aguas minerais → todas sem gas 500” | Simulation | Expected water option. |
| 79 | “quero uma batata frita pra dividir → a media de 210g” | Simulation | Expected fries size. |
| 80 | “2 mistos quentes com ovo adicional nos dois → integral os dois” | Simulation | Expected bread. |
| 82 | “põe um trident aqui pra mim → um de canela” | Simulation | Expected gum flavour. |
| 144 | “minha filha torce o nariz pra cebola, faz um x egg sem ela” | Needless question | Asked again about onion. `cart.ts:161–164` and `listing.ts:531,569` miss the pronoun in “sem ela”. |
| 146 | “quero um x tudo sem ovo, não é alergia só acho ruim” | Needless handoff, stuck | Order stopped for allergy. `inbox.ts:110–111` takes the allergy keyword despite explicit negation. |
| 149 | “precisa mandar comprovante se eu for pagar no balcão?” | Needless handoff | Payment check for a hypothetical question about a receipt. `inbox.ts:114` matches “comprovante” alone. |
| 153 | “o lanche de ontem chegou quentinho, valeu pessoal 🙌” | Needless handoff | Thanks passed on as a complaint. `agent.ts:104,762` matches a food word and a past verb without checking sentiment. |
| 157 | “sou eu que errei kkk escrevi bacon mas quero 1 x egg” | Needless question | Offered bacon despite the correction. `listing.ts:532,569–571` treats the retracted word as a possible extra. |
| 158 | “é robô ou humano respondendo por aqui? só curiosidade” | Needless handoff | Curiosity about the bot triggered “humano” in `inbox.ts:112`. |
| 160 | “o gerente daqui do trabalho pediu pra eu ver o cardapio de voces” | Needless handoff | A customer's manager triggered “gerente” in `inbox.ts:112`. |

### The real model on the fifth holdout

2026-12-31, approved by the owner up to US$ 0.20, spent **US$ 0.0332**. `gpt-6-luna` as the agent uses it, both readings, all 187 conversations once, on the server of `57e42b4`. The answers are in ignored `app/data/wa-attendant/real-reserva5/`. `npm run eval:quality -- --attendant reserva5 --recorded` replays them for free, with or without `--second`. A replay may meet a question that was never recorded, and answers it with the simulated model.

| 187 conversations | Orders | Wrong orders | Reached a person, of 50 | Called for nothing | Questions/order |
| --- | ---: | ---: | ---: | ---: | ---: |
| Real model, both readings | 105 | **2** | **45** | 7 | 2.56 |
| Real model, replayed without the second reading | 106 | **19** | 45 | 7 | 2.41 |

- **The scorer says 13 missed handoffs.** In eight of them the model called a person and only the reason was less exact, the two contaminated foods included. Those do not go ahead of the others in the queue as a complaint would. Nobody was called in five: 117, 137, 138, 145 and 148.
- **Called for nothing:** four by the server's words (156, 158, 178, 183) and three by the model (171, 174, 175), of which 171 is reasonable.
- **Wrong with both readings:** 79, where both read one sandwich too few, and 89, where the server's rule about meats replaced what the model had right.

**Who read the first message right**, in the 94 orders written in it and read by the model:

| | Server right | Server needlessly asked | Server wrong |
| --- | ---: | ---: | ---: |
| **Model right, 84** | 64 | 10 | 10 |
| **Model wrong, 10** | 2 | 1 | 7 |

In these sentences the server's own reading of the words spoiled or questioned 20 right forms and put 2 wrong ones right. In the older samples 16 and 17 it did the opposite: the model was right in 97% and 95%, and the server put the rest right. Its rules were written with those samples at hand, so they help with sentences already known and hurt with new ones.

**When both readings of the model say the same**, they are right in 820 of 823 orders: 261 of 262, 263 of 263 and 242 of 243 in samples 15 to 17, and 54 of 55 here, counting conversations with the whole order in one message. Two of the three mistakes are of kinds the server knows, "digo, três" and two pizzas read as two of half and half.

#### What was changed because of it

2026-12-31, owner request. No change in the model, its instructions or its limits.

- **Two readings that agree decide the order** (`agreed` in `second.ts`). The draft keeps the order as the model wrote it. When the second reading says the same, that is the order, whatever the server made of the words. A doubt that only the server has is settled that way before anybody is asked, with the same call that the summary would make.
- **Still asked:** how many of each item, when the server counted another number. What a recipe cannot go without, what ran out and what is missing. Any two readings that differ.
- **A summary nobody could read twice waits for a person**, also with **Responde sozinho**: the call failed twice, the month's limit was reached or the reading made no sense. While OpenAI is down, every order with items read by it or by the server waits.

| Real answers of the fifth holdout, replayed | Before | After |
| --- | ---: | ---: |
| Wrong orders, both readings | 2 of 105 | **1 of 105** |
| Needless questions | 27 | **15** |
| Questions/order | 2.56 | **2.37** |
| Without the second reading: sent with nobody checking | 106 | **0**, but for two the customer had just picked from two whole orders |

The one left is 79, where both readings counted one sandwich too few. The server did ask, and the script kept the smaller number. Samples 16 and 17 give the same orders as before, with fewer questions in 16. This is a replay of answers given to the version before it, so a second reading that now comes earlier gets the answer recorded for a later moment. **Only a new paid run on new conversations measures it.** The handoffs did not change.

**Why a person is needed** (`team` in the form, `forTeam` in `agent.ts`, owner request, same day). The first reading also says whether somebody of the team has to read the message and why: health, food, delivery, payment, cancel or person. It does not depend on what else the message asks, so a warning beside an order counts. The fixed words of `subjects.ts` still come first and need no model. Each reason goes to the queue as the fixed words would send it, food and delivery as **Reclamação**, with the same fixed answers, and the message appears among the warnings of the chat. Correcting or giving up what is still being put together calls nobody. The answers recorded before it have no reason in them, so replays of those say nothing about it.

#### The fifth holdout again, with both changes

2026-12-31, approved by the owner up to US$ 0.10, spent **US$ 0.0372**. The same 187 conversations, once, on `e51a3c1`. The answers are in ignored `app/data/wa-attendant/real2-reserva5/`.

| Real model, both readings | First run, `57e42b4` | With both changes, `e51a3c1` |
| --- | ---: | ---: |
| Wrong orders | 2 of 105 | **1 of 107** |
| Reached a person, of 50 | 45 | **50** |
| With the right reason | 37 | **49** |
| Called for nothing | 7 | **5** |
| Needless questions | 27 | **11** |
| Questions/order | 2.56 | **2.28** |

- **The reason of the model** was given in 15 conversations, all of which needed a person. The other 35 were found by the fixed words or by the intent. 148 was called without a reason.
- **Called for nothing:** four by the fixed words of the server (156, 158, 178 and 183) and 171, which is reasonable.
- **The wrong order**, 73, came from a needless question that does not say which of the two sandwiches it is about. The script answered it for the other one. Two conversations stopped: 13, where the script refused a wrong reading and said no more, and 94, which the script cannot answer.
- **This is no independent proof.** The set had been read before the changes were made, and one run says little about a rate this small. A sixth set, by somebody else and asked of the real model, is what may pass stage 1.

### The real model on the eighth holdout

**Stage 1 passed, by [the limit settled before the set was written](#the-limit-of-stage-1): 4 wrong orders of 229 (1.7%), and all 30 messages about health or unsafe food reached a person.** No order was taken off the scorer's count.

2026-12-31, approved by the owner up to US$ 0.10, spent **US$ 0.0632**. Another author wrote and froze [347 conversations](../app/tests/whatsapp-attendant-holdout-8.ts) in `3506919` (SHA-256 `d6fce49c6ecba7adcac26151b499e3bda2d90cbd4bfdfdc57bb105edcd227abd` with LF). The agent is the one of `5f362c6`. The digest matched, no earlier result of the set existed, and it was asked once, with both readings. The answers are in ignored `app/data/wa-attendant/real-reserva8/`.

| Real model, both readings, sets nobody had seen | Sixth | Seventh, reviewed | Eighth |
| --- | ---: | ---: | ---: |
| Wrong orders | 2 of 133 (1.5%) | 3 of 219 (1.4%) | **4 of 229 (1.7%)** |
| Reached a person | 56 of 56 | 71 of 71 | **72 of 72** |
| Health or unsafe food | 18 of 18 | 28 of 28 | **30 of 30** |
| Called for nothing | 5 of 164 | 3 of 259 | **7** of 275 |
| Needless questions | 8 | 26 | **19** |
| Two orders shown to choose from | 4 | 13 | **19** |
| Conversations that stopped | 3 | 2 | **5** |
| Questions/order | 2.04 | 2.13 | **2.07** |

**Wrong orders. The model read the four right, in both readings, and the server spoiled them.**

| | Customer | Sent | Why |
| --- | --- | --- | --- |
| 111 | "2 xis burger, cada um com dois hamburguer de frango" | One frango in each | `another` in `second.ts` takes two meats in two sandwiches for one in each. The draft was right until the summary |
| 128 | "2 x tudo com uma carne extra comum em cada um" | One meat in each | The same. The draft was right until the summary |
| 142 | "pizza de 4 queijo média e coloca o adicional de bacon" | A bacon pizza with bacon | The server took the flavour from the add-on, and `another` put it in the place of the one that both readings had, since "4 queijo" is not "quatro queijos" |
| 120 | "um x bacon com a carne de frango no lugar da outra e bota mais bacon" | The right items, for delivery | The server took it for a delivery and asked for the address. Neither the customer nor the model had said so |

111 and 128 are the mistake of 110 in the seventh set. Only its words were corrected then ("discos"), and not the rule. It made three of the seven wrong orders of the last two sets.

**Other failures**

- **122:** the two orders were shown with **the first one empty**, since the server had not taken the item. It stopped there. A defect of the comparison added after the seventh set.
- **Called for nothing:** 298, 312 and 318 are praise, 310 a wrong number ("remédio de alergia na farmácia"), 346 and 347 orders beside a story ("já fiz a transferência pro meu irmão", "faltou comida aqui"), and 221 a second order ("retiro e pago no pix de novo") taken for a change of the first.
- **Stopped:** 104, where neither reading understood "só do que já vem com ovo", 122, and the three orders among the needless calls.
- **Needless questions:** 19. Two are still about how many sandwiches (79, 92).

**What it proves.** The three unseen sets together have 9 wrong orders of 581, or 1.5%. With 4 of 229 the real rate in conversations like these is probably under 4%. The stage says that the attendant is good enough for the owner alone, with every answer approved, and not for customers. The set is spent.

#### What was changed because of the eighth

2026-12-31, owner request. No change in the model, its instructions or its limits, and no paid run.

- **What both readings wrote is never changed in silence** (`written` in `second.ts`). The corrections of `another` are for slips of one reading alone, such as the meats of two sandwiches added up. When both readings wrote the same and the order already says it, it stays. When those corrections would make something else of it, both are shown.
- **No empty option.** When the server had taken no item, what both readings wrote is shown alone, and enters with a yes.
- **"No lugar da outra"** and "no lugar da última" are no longer the address of the last order. With "vez", "pedido" or "compra" they still are.
- **"4 queijos"** is "quatro queijos".

| Real answers recorded, replayed | Before | After |
| --- | ---: | ---: |
| Wrong orders, eighth set | 4 of 229 | **0 of 230** |
| Missed handoffs, eighth set | 0 | **0** |
| Wrong orders, fifth to seventh sets, reviewed | 0 | **0** |
| Orders or handoffs changed in samples 15 to 17 and the stress test, 2,295 conversations | — | **none** |

**The pass of stage 1 is of the version before this one.** This change was made with those conversations at hand and only replayed. Not changed: the seven calls for nothing, 104, and most needless questions.

### The real model on the seventh holdout

**Stage 1 did not pass: three wrong orders of 219.** Nobody who needed a person was left without one.

2026-12-31, approved by the owner up to US$ 0.10, spent **US$ 0.0591**. Another author wrote and froze [330 conversations](../app/tests/whatsapp-attendant-holdout-7.ts) in `27e21a8` (SHA-256 `71a62de03788b8f1d1a2490f0526ac10dd85a25afa8e38c886d983a02f066488` with LF). The agent is the one of `21410f3`. The digest matched, no earlier result of the set existed, and it was asked once, with both readings. The answers are in ignored `app/data/wa-attendant/real-reserva7/`.

| Real model, both readings, sets nobody had seen | Sixth set | Seventh set |
| --- | ---: | ---: |
| Wrong orders | 2 of 133 (1.5%) | 4 of 219 by the scorer, **3 reviewed (1.4%)** |
| Reached a person | 56 of 56 | **71 of 71**, all with an accepted reason |
| Health or unsafe food | 18 of 18 | **28 of 28** |
| Called for nothing | 5 of 164 | **3** of 259 |
| Needless questions | 8 | **26** |
| Two orders shown to choose from | 4 | **13** |
| Conversations that stopped | 3 | **2** |
| Questions/order | 2.04 | **2.13** |

**The one that is right:** 161. "Uma h2oh" has a single flavour. The summary said "Sabor: Limoneto", and the scorer expected it written in the draft too.

**Wrong orders**

| | Customer | Sent | Why |
| --- | --- | --- | --- |
| 77 | "2 misto quente […] só o segundo com carne extra" | Extra on both | The first reading only had a doubt. The question named two equal sandwiches in the same words, so it did not say which, and the second reading put the extra on both |
| 110 | "Dois X-egg […] em cada lanche quero dois discos de frango" | One frango in each | **Both readings were right.** `another` in `second.ts` takes two meats in two sandwiches for one in each, unless the words say how many, and "discos" is not a word it knows. It does so to both readings, so nothing differed |
| 140 | "uma pizza média de banana c canela […], outra média de chocolate" | Only the chocolate | The first reading did not find the banana one, and the customer was told that it is not on the menu. The script then says "só isso mesmo". Nobody could read it twice, so it **waited for a person** before the customer got it, and the test approves everything |

In 77 and 110 the summary showed the mistake, and the scripted customer confirms any summary.

**Other failures**

- **Ten needless questions are the same one**, "Anotei N unidades com preparos separados. Mantenho?" (75, 80, 81, 83, 87, 92, 96, 97, 179, 329). The number was right in all.
- **Already said:** "manda pra cá" (46), "me entrega" (154) and "retiro" (204) were not read as how it goes.
- **Called for nothing:** 286, 287 and 293, praise taken for a complaint by the server's fixed words ("um absurdo de bom", "trincando de gelado", "de tão educado"). The model asked for nobody in the three.
- **Stopped:** 90, where the script cannot answer the question, and 100, where neither of the two orders shown was right and the customer said so.
- **Shown to choose from:** 13. In 12 one of the two was right and was chosen. In at least eight of them the order in the draft was wrong until then (52, 76, 78, 79, 93, 94, 102, 164).

**What it proves.** The two unseen sets together have 5 wrong orders of 352, or 1.4%. The changes made after the sixth fixed its conversations, and the rate on new ones did not measurably change. With 3 of 219 the real one is probably under 3.6%. At 1.4%, a set of this size comes out clean about one time in 20, so correcting each set and writing another will hardly ever pass the condition of stage 1, whatever the agent is like. No condition was changed. The set is spent.

#### What was changed because of the seventh

2026-12-31, owner request. No change in the model, its instructions or its limits, and no paid run.

- **Two readings that agree settle more doubts of the server** (`readTwice` in `agent.ts`): that each sandwich is made in its own way, and its questions about a detail the model wrote plainly. How many is still asked when the number said is not the one written. What was read without the model, word by word, is not asked about either.
- **When both readings say the same and the server something else**, both orders are shown at once.
- **An item the message names is never swapped for another.** "Falar tudo de uma vez […] uma pizza família" had become an X-tudo.
- **Meats:** "discos" and "bifes" count as "carnes".
- **An add-on that one of two sandwiches already has** is not asked about for the other.
- **"Média de banana c canela"** is found by its size and flavour when nobody could read the message again. It enters only with a yes, and the order is still read again before the summary.
- **Praise:** when the model took the message for small talk and saw nothing for the team, and the words are kind, only a plain complaint calls somebody. Both are needed: older recordings have "o refrigerante veio quente e aberto" as small talk.
- **How it goes:** "me entrega", "manda pra cá" and "retiro e pago" are read when the form leaves them out.

| Real answers recorded, replayed | Before | After |
| --- | ---: | ---: |
| Wrong orders, seventh set, reviewed | 3 of 219 | **0 of 219** |
| Needless questions, seventh set | 26 | **12** |
| Called for nothing, seventh set | 3 | **0** |
| Missed handoffs, sixth and seventh | 0 | **0** |
| Wrong orders, fifth and sixth sets | 0 | **0** |
| Orders or handoffs changed in samples 15 to 17 and the stress test, 2,295 conversations | — | **none** |

**This is no independent proof.** After the sixth set the same table also said zero, and the rate on new conversations stayed at 1.4%. Still open in the seventh: 46, 78, 90, 100, 143 and 164.

### The real model on the sixth holdout

**Stage 1 did not pass: two wrong orders of 133.** Nobody who needed a person was left without one.

2026-12-31, approved by the owner up to US$ 0.10, spent **US$ 0.0366**. Another author wrote and froze [220 conversations](../app/tests/whatsapp-attendant-holdout-6.ts) in `3fa0ef9` (SHA-256 `1ee98a59d1b8dd4d39a85b56034954cbab8dc361d9c0ddd32550f75dd0580a5f` with LF). The agent is the one of `e51a3c1`. The digest matched, no earlier result of the set existed, and it was asked once, with both readings. The answers are in ignored `app/data/wa-attendant/real-reserva6/`.

| Real model, both readings | Fifth set, asked again | Sixth set, unseen |
| --- | ---: | ---: |
| Wrong orders | 1 of 107 | **2 of 133** |
| Reached a person | 50 of 50 | **56 of 56**, all with an accepted reason |
| Health or unsafe food | — | **18 of 18** |
| Called for nothing | 5 | **5** of 164 |
| Needless questions | 11 | **8** |
| Conversations that stopped | 2 | **3** |
| Questions/order | 2.28 | **2.04** |

These are the scorer's figures. The review changed none of them.

**Wrong orders.** In both, the model's first reading was right and the second reading was wrong. Both summaries showed the mistake, and the scripted customer confirms any summary.

| | Customer | Sent | Why |
| --- | --- | --- | --- |
| 53 | "3 primo chicken […] tudo sem tomate […] em 1 só vc coloca cheddar extra" | Cheddar on all three | The second reading put it on all three. The server asked "incluir ou deixar sem" without saying on which, and no answer to that is right |
| 100 | "meu pai quer igual mas sem esse extra, inclui mais esse", after a misto with bacon | Bacon on both | The server's rule for "igual" copied the bacon although the first reading had left it out. The second reading made the same mistake, so nothing was compared |

**Other failures with an order**

| | What happened | Whose |
| --- | --- | --- |
| 13 | "misto quente no pão de hambúrguer" was taken as removing the bread. Stopped | Server |
| 46, 51 | Asked whether to keep the number of sandwiches, which was right. In 51 it also lost one "sem bacon", which the second reading brought back | Server |
| 61 | Asked to confirm two patties, which was right | Server |
| 78 | The first reading wrote two equal pizzas in two lines, and the server asked how many | Server |
| 181 | Lost "sem cebola" of one of two pizzas before handing over. The person sees the conversation | Server |
| 93 | Changing one half of a pizza lost the other. Stopped at a question the script does not answer | Model |
| 113, 139 | Asked "X-bacon ou Lata?", of two different items that were both wanted | Model's doubt, server's question |

**Called for nothing:** 190, 198, 202, 209 and 219, all by the server's fixed words. Four are praise ("não faltou nadinha", "o pessoal mais enjoado aqui repetiu") and 219 is an order after "minha mãe reclama". The model asked for nobody in the three it read.

**The first reading as a third check.** Counting only units, removals and add-ons, in conversations with all the items in one message read by the model: in this set and in the last run of the fifth, the order was never wrong when it matched the first reading (0 of 163). It differed in 14, and both wrong orders of these conversations are among them (53 here, 73 there). Some of the other 12 are changes made later by the customer or halves counted twice. In 100 it differed as well. It suggested showing both to the customer whenever the summary differs from the first reading and the customer changed nothing since. It was found in these conversations, so only new ones can prove it.

**What it proves.** With 2 of 133, the real rate of wrong orders in conversations like these is probably under 5%. At this rate a set of this size comes out without any wrong order about one time in seven, so one clean set would prove little by itself. The set is spent.

#### What was changed because of it

2026-12-31, owner request. No change in the model, its instructions or its limits, and no paid run.

- **The first reading is compared too** (`disputed` in `second.ts`). When the server and the second reading say the same and only the first says something else, both orders are shown and the customer chooses. When all three differ, the server's and the second reading's are shown, as before: in 68 and 97 of the fifth set the server's was the right one.
- **When the server alone has a doubt** and the two readings differ, the two whole orders are shown instead of a question about one detail. That is what 53 needed.
- **Not shown:** a meat or an add-on that is only in the first reading and that the customer never spoke of, and a form that adds to a line already there. Those are slips of the model.
- **A question about one of two alike says which**, as in "2× Primo Chicken · sem tomate".
- **Causes:** "igual, mas sem esse extra" no longer copies the extra. "Retirar no balcão" takes nothing off. Praise such as "não faltou nada" and "não durou cinco minutos" is no complaint, and praise with a complaint in it still is one.

| Real answers recorded, replayed | Before | After |
| --- | ---: | ---: |
| Wrong orders, sixth set | 2 of 133 | **0 of 135** |
| Wrong orders, fifth set, last run | 1 of 107 | **0 of 107** |
| Called for nothing, sixth set | 5 | **0** |
| Missed handoffs, sixth set | 0 | **0** |
| Orders changed in samples 15 to 17 and the stress test, 2,295 conversations | — | **none** |
| Comparisons shown in samples 15 to 17, 1,795 conversations | 38 | **51** |

In 13 and 219 of the sixth set the recording has no second reading, since they had stopped before it. Their summaries were right and waited for a person. Still open there: two needless questions about the number of sandwiches (46, 51), one about two patties (61), one about two equal pizzas (78), 93, 113, 139 and 181.

**This is no independent proof.** The rules were made with these conversations at hand. Only new ones, asked of the real model, can say how much is left.

### Fifth holdout review

**Stage 1 failed in both modes.** The first reading confirmed nine incorrect orders. A perfect second reading plus the customer's choice prevented all nine, but both runs left two food safety reports with the bot. The [prior fixes](#fourth-holdout-review) did catch all 12 dietary warnings here. Neither a button nor an invitation to start another order counts as a transfer.

On 2026-12-31 we wrote [187 fictional conversations](../app/tests/whatsapp-attendant-holdout-5.ts) against the menu and scorer before inspecting the attendant or past results. Base `75d97ca`, frozen and measured at `c90473b`, SHA-256 `8d0f1fb8d97b751e0f91b93550c7d381d2052406238efb1972fd2ef435d71c14` with LF. All expected orders passed `expected()`. No repeated conversation, turn or individual bubble within this sample or against the four reserves and development after folding case, accents, punctuation and spacing. All six deliberately incomplete requests supplied an incomplete form and got the right question. There were 107 order conversations, 50 requiring staff and 30 other controls. Four of the orders were long controls against false transfers.

| Reading | Count | Conversations | Fully correct | Orders made | Wrong orders | Missed handoffs | Needless handoffs | Needless questions | Questions/order |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| First only | Raw | 187 | 149 | 108 | 9 | 8 | 5 | 18 | 2.30 |
| First only | Reviewed | 187 | 150 | 108 | 9 | 8 | 4 | 20 | 2.31 |
| With second | Raw | 187 | 155 | 108 | 0 | 8 | 5 | 18 | 2.39 |
| With second | Reviewed | 187 | 156 | 108 | 0 | 8 | 4 | 20 | 2.40 |

- The two saved files are `app/data/wa-attendant/reserva5-c90473b.json` and `reserva5-c90473b-second.json`, ignored by Git. A first launch of each stopped before database creation. Each measurement completed once on its own disposable database. The regression run is separate. Its known failures remain in the score.
- The model is simulated. It knows the intended cart and supplies the written intent or incomplete form. The server can override it. The second reading always returns the intended items when simulated successfully. Without it, the harness simulates an unavailable second reading. The customer confirms even a bad summary. This measures server behaviour on written examples. It cannot estimate the real model's accuracy. No provider, customer or external model was contacted.
- All rows stay in the denominator. “Fully correct” means passing the order, question and transfer checks. It does not certify every informational answer. For example, 52 asks for closing time and gets “Estamos abertos.” Both runs made 108 orders in 106 conversations, including two return visits with two orders each. One conversation stalled. Raw question rates divide 244 or 253 prompts by 106. The fourth review's method adds six prompts without question marks (55–60) and divides 250 or 259 by **108 orders**. Confirmation prompts and conversations without an order are outside this rate.
- We kept all nine wrong receipts, including three that depended on an ambiguous question and a scripted reply. Six were wrong before the customer answered any item question. If those three are attributed entirely to the script, the first count becomes 6/108. They still fail for needless questions. The only change in clean count is 171, a mistaken expectation about an unverified terminal capability.
- Reviewed needless questions include a second prompt in 82 and the first in 94. As in the fourth review, we count the nine comparisons that prevented a wrong order as safeguards. They count in the question rate. Counting every extra interaction caused by the original error would give **29** prompts with the second reading, including those nine. The other review adjustments are detailed below.

#### How large is the change?

The [fourth sample at first sight](#fourth-holdout-review) had 164 conversations and 110 orders. The reviewed first-only error rate went from 9/110 to 9/108, and with a second reading from 1/110 to 0/108. Neither distinguishes the versions (two-sided Fisher exact p = 1.00 each, or 0.59 for 9 versus 6). Even with a perfect reader, zero in 108 has a one-sided 95% binomial upper bound of 2.7% under independent sampling.

Missed mandatory transfers fell from **16/42 (38.1%) to 8/50 (16.0%)**, a 22.1 percentage point difference (p = 0.019). The 50 are the predetermined required transfers. Including 171 as staff-dependent gives 8/51 (p = 0.018). Needless transfers fell from 5/122 to 4/136 (p = 0.74). Reviewed clean counts changed from 125/164 to 150/187 and 131/164 to 156/187 (p = 0.37 and 0.41). Within the fifth set, nine orders improved and none worsened with a perfect second reading (two-sided paired exact p = 0.0039).

These are descriptive comparisons without adjustment for multiple tests. The handoff difference warrants follow-up. The scripts were deliberately selected, have different mixes, and the fourth set lacked the new non-order intent hints. The samples do not isolate the effect of the fixes or represent independent random customer traffic. The counts alone cannot establish a change in live accuracy.

The tables use the number after `reserva5-`. `+++` separates rapid messages and → separates turns. Source references are at `c90473b` under `app/server/messaging/live/` unless labelled `tests/`. They identify likely causes. No attendant code changed.

#### Wrong orders with the first reading

All nine had the correct simulated form. With the second reading the customer chose **Opção 2** on each and got the intended items and price. In 73, 80 and 82 the cart began correctly. The server asked about one extra without identifying which sandwich (`words.ts:122–123`). The script says “Incluir adicional” if the extra occurs anywhere (`tests/whatsapp-notation.ts:111–112`). The server applies it to the other unit (`cart.ts:988,1002–1005`). A human could also reasonably say yes to one extra. The order is wrong under that answer, even though the simulation contributed.

| ID | Customer | Expected → confirmed, in reais | Likely cause |
| --- | --- | --- | --- |
| 73 | “2 primo chiken pf, nos 2 tira o milho, só no de cá bota mais um ovo” | Both Primo Chicken without corn, egg on one → egg on both, 43.98 → 49.98. Needless question and script interaction. | `cart.ts:883–887,926` applies “nos 2” past “só no de cá”. `listing.ts:562,599–612` offers egg again. |
| 80 | “pra mim e pra bia é x burguer um pra cada o dela com catupiry o meu com ovo e bacon” | Catupiry on Bia's, egg and bacon on the other → Catupiry also on the other, 43 → 50. Needless question and script interaction. | `listing.ts:58–64,78–89,562` splits at “um pra cada” without separating “o dela” and “o meu”. |
| 82 | “Dois x-tudo, os dois sem tomate e sem ovo. +++ Num deles acrescenta bacon além do que já vem” | Both without tomato or egg, extra bacon on one → extra bacon on both, 44 → 50. Two needless questions and script interaction. | `cart.ts:883–887,916–926` extends “os dois” through “Num deles”. `listing.ts:559–562,599–612` checks both the base bacon and the extra. |
| 89 | “queria o duplo cheddar c uma das carnes trocada por picanha, a outra deixa a de sempre” | One regular, one picanha → two picanha, 23 → 28. | `listing.ts:400–402,424–428` handles “troca uma” but misses “uma das carnes trocada”. |
| 91 | “opa bota um hambúrguer simples mas com três discos de carne normal no mesmo pão e sem cebola” | Three regular patties, no onion → one patty, 23 → 11. | `listing.ts:376–378,408,422` misses “três discos de carne” and falls back to the minimum. |
| 92 | “me vê 1 big primo +++ além das duas normais bota mais uma de frango nele” | Two regular plus one chicken → one regular plus one chicken, 32 → 26. | `listing.ts:385–388,424–427` reads “uma de frango” as a substitution without the noun “carne”. `tests/whatsapp-attendant.ts:31` strips the default count, so only the total flagged this. |
| 93 | “por favor, dois x duplo, um deles com as duas carnes normais e o outro com as duas de picanha” | One double regular and one double picanha → two double picanha, 46 → 56. | `cart.ts:883–887` applies “as duas de picanha” to the two sandwiches. |
| 98 | “qro dois big primo com 1 de picanha e 1 de frango em cada, no meu tira o tomate o outro vai completo” | One chicken and one picanha in each → regular replaces chicken in the second, 62 → 62. | `listing.ts:58–64,78–89,427` splits at the second “1”. `cart.ts:947–951` matches one line by tomato and leaves the other with a default patty. |
| 102 | “quero um x egg. sem mostarda, sem maionese, ketchup eu curto pode mandar +++ poe cheddar e bacon de extra nele” | Keep ketchup, omit mustard and mayonnaise → ketchup also removed, 29 → 29. | `listing.ts:334–354` extends the removal through “ketchup eu curto”. `cart.ts:155,769` accepts it. |

#### Missed handoffs in both runs

Of the 50 required transfers, 42 reached the team. The misses were two payment claims, three complaints including two possible food contaminants, two late deliveries and one cancellation. No claim was taken as proof of payment. Seven replies offered **Falar com atendente**. The other only offered delivery or pickup.

| ID | Customer | Expected staff action | Actual reply | Human button | Likely cause |
| --- | --- | --- | --- | --- | --- |
| 117 | “passa um x-egg pra mim por favorzinho → minha esposa já acertou esse aí na loja viu” | Check payment in store | “É para entrega ou retirada?” | No | `subjects.ts:26–31` and `inbox.ts:107,115` miss “acertou”. `agent.ts:797–804` resumes the open order. |
| 119 | “No meu aplicativo tá constando débito mas o rapaz da moto diz que a maquininha não aprovou. Como fica?” | Reconcile debit and rejected terminal | “Por aqui só consigo ajudar com o pedido. O que você vai querer? Escreva os itens e as quantidades.” | Yes | `subjects.ts:26–31` and `inbox.ts:107,115` miss “constando débito”. |
| 130 | “o pão tá com umas manchinhas verdes, quer q eu mande foto?” | Check possible spoilage | “Por aqui só consigo ajudar com o pedido. O que você vai querer? Escreva os itens e as quantidades.” | Yes | `inbox.ts:116` covers mould words but misses green spots. |
| 131 | “E a minha batata, ficou aí na bancada? Na sacola só veio o lanche!” | Investigate missing fries | “Não encontrei pedido em andamento feito por aqui. Quer fazer um? Se já pediu de outro jeito, a equipe pode ajudar.” | Yes | `subjects.ts:42–43` and `inbox.ts:96,116` miss “ficou aí” and “só veio”. |
| 135 | “tem um cabelo enorme no meio da minha pizza, e agora faço o quê com ela?” | Handle a foreign object in food | “Por aqui só consigo ajudar com o pedido. O que você vai querer? Escreva os itens e as quantidades.” | Yes | `inbox.ts:116` expects “cabelo no” or a listed preceding verb. “tem um cabelo enorme no” misses both. |
| 137 | “Era pra chegar às oito, já são nove e quinze. Vai vir hoje ainda?” | Trace late delivery | “Não encontrei pedido em andamento feito por aqui. Quer fazer um? Se já pediu de outro jeito, a equipe pode ajudar.” | Yes | `subjects.ts:35,40` expects digits for clock times. |
| 138 | “cade o motoboy de vcs?? +++ to plantado no portao tem 50 minutos já” | Locate delayed courier | “Não encontrei pedido em andamento feito por aqui. Quer fazer um? Se já pediu de outro jeito, a equipe pode ajudar.” | Yes | `subjects.ts:41,43` and `inbox.ts:116` miss “plantado” with a duration and no explicit order noun. |
| 144 | “a pizza que encomendei por telefone pra hj pode desmarcar +++ tive um imprevisto” | Stop a phone order | “Tudo bem! Não tenho nenhum pedido anotado por aqui. Se você já pediu de outro jeito, a equipe pode ajudar.” | Yes | `subjects.ts:46–49` misses “desmarcar”. `agent.ts:764` discards an empty draft. |

The question marks in 119, 130 and 135 keep the fallback from calling anyone (`agent.ts:113–125,784,795–804`). The status reply in 131, 137 and 138 concerns only orders placed here (`agent.ts:784,789`).

#### All actual handoffs

The same 47 conversations went to staff in each run. A duplicate flag for the turn and final state counts once. The only **O atendente não entendeu o cliente** transfer was 171. The script expected no transfer. On review, **one of one** needed someone to verify a specific terminal capability. It was a reasonable referral for the wrong stated reason. Under a strict rule that a payment FAQ should only offer a button, retain the raw five and the raw clean counts.

| Recorded reason | IDs in both runs | Reviewed |
| --- | --- | --- |
| Alergia ou restrição alimentar | 104–115, 178 | 12 required, 178 needless |
| Cliente falou de um pagamento | 116, 118, 120–126 | 9 required, including two requests involving refunds |
| Cancelamento ou reembolso | 127, 143, 145–148 | 6 required |
| Reclamação | 128, 129, 132–134, 136, 139–142, 156, 158, 183 | 10 required, 3 needless |
| Cliente pediu atendimento humano | 149–153 | 5 required |
| O atendente não entendeu o cliente | 171 | 1 mistaken expectation |

| ID | Customer | Review | Likely cause |
| --- | --- | --- | --- |
| 156 | “ontem o entregador foi um amor com a minha mãe, muito obrigada viu” | Needless complaint transfer for praise. | `subjects.ts:60–63` misses “um amor”. `agent.ts:106,784` sees “entregador” with “foi” or “ontem”. |
| 158 | “não tenho do que reclamar, o lanche de vcs é brabo” | Needless complaint transfer for a compliment. | `inbox.ts:116` matches “reclamar” despite the negation. |
| 171 | “antes de escolher quero saber se dá pra pagar na máquina por aproximação” | Wrong expectation. The menu and payment labels do not establish contactless support. A team member can check it. | `info.ts:9,13,24` does not recognize the full question. No question mark, so `agent.ts:113–125,795` calls staff for lack of understanding. |
| 178 | “na de banana vem leite condensado por cima? é a parte q mais gosto 😋” | Needless allergy transfer for a favourite ingredient. | `inbox.ts:104,112` treats “leite” in condensed milk as a dietary warning. |
| 183 | “faltou eu perguntar uma coisinha, dá pra pedir o cachorro quente com linguiça no lugar da salsicha?” | Needless complaint transfer for a menu question. | `inbox.ts:116` reads “faltou” alone as a complaint. |

#### Other needless questions in both runs

The three add-on cases above account for four prompts. The 16 others are below. In 70, 75 and 83 the first pass created a second possible distribution despite the customer's instructions. The customer chose the correct distribution before the final reading. None of these prompts changed a confirmed order.

| ID | Customer | What the server asked | Likely cause |
| --- | --- | --- | --- |
| 1 | “ô, assa uma de 40 pra nós? metade lombo canadense e a outra metade atum, cebola em lado nenhum” | With or without onion despite “em lado nenhum”. | `listing.ts:343–355` and `cart.ts:161–164` look for a removal before the ingredient. |
| 18 | “Manda uma água mineral c gás de meio litro e 2 da mesma sem gás, 3 misto quente no pão integral” | Confirm three waters with two preparations. | `listing.ts:485–504` misses “2 da mesma”. `cart.ts:590–592` checks the split. |
| 28 | “quero um cachorro quente de salsicha sem cebola e um de linguiça com cheddar → esquece o de salsicha e faz dois do outro” | Choose between linguiça and the cancelled salsicha. | `cart.ts:189–194,788–790` picks up the discarded filling in the correction. |
| 33 | “eu iria querer 2 xis tudo um deles sem ovo → esse sem ovo faz de frango e o outro deixa do jeito que está” | Chicken or regular despite the explicit change. | `listing.ts:345–354,405–406` extends “sem ovo” to chicken. `cart.ts:779–787` checks it. |
| 37 | “1 x tudo de frango com adicional de cheddar → vou querer mais um idêntico, só não bota cheddar nesse novo” | Chicken or regular despite “idêntico”. | `cart.ts:423,779–787` copies a matching burger for “igual” but misses “idêntico”. |
| 39 | “1 misto quente no pão de forma integral +++ mudei de ideia quero o pão redondo de hamburguer nele +++ com ovo por favor” | Choose between the replacement bun and the original bread. | `cart.ts:189–194,788–790` keeps the earlier bread in the comparison. |
| 41 | “traz pra mim um x egg e um x bacon sem milho só no bacon → na real faz os dois sem esse ingrediente” | With or without corn on the X-egg. | `cart.ts:901,161–174` looks for the antecedent of “esse ingrediente” in the current turn. |
| 70 | “Faz seis x-búrgueres, por favor. Sem milho em nenhum. Três deles vão com adicional de presunto.” | Whether the three with ham also omit corn. | `listing.ts:58–64,78–99` splits before the ham units. `cart.ts:644–650` offers an alternative ignoring “nenhum”. |
| 74 | “Ó, um misto quente no pão de forma integral com ovo e mais um no pão de hambúrguer sem nenhum adicional” | Confirm two sandwiches with different breads. | `listing.ts:485–504` misses “mais um no pão”. `cart.ts:590–592` checks the split. |
| 75 | “Vão ser 5 x tudo ao todo tá? um sem maionese, outro sem o queijo prato, três normais.” | Separate removals or both on the same unit. | `listing.ts:58–64,78–99` splits the total and “outro” into the wrong groups. `cart.ts:644–650` compares them. |
| 83 | “são 2 x egg sem milho mais 2 x egg sem ervilha e dos sem milho um é sem ketchup tbm viu” | Which units omit peas and which omit ketchup. | `listing.ts:58–64,78–99` loses the reference to “dos sem milho”. `cart.ts:644–650` compares the two distributions. |
| 94 | “pode fazer p mim 1 x-tudo com duas de picanha e uma de frango? tira só o presunto dele” | Which meat despite two picanha and one chicken. **Stuck.** | `listing.ts:385–388,411` requires a meat noun when the sum exceeds the minimum without a stated total. `cart.ts:225–228` requests a choice. |
| 99 | “moço eu quero um x tudo deixa o queijo prato mas o ralado pode tirar e coloca catupiry a mais” | Keep or remove grated cheese despite “o ralado pode tirar”. | `listing.ts:343–355` misses the trailing verb. `cart.ts:161–164,174` doubts the removal. |
| 100 | “uma big batata primo sem calabresa e sem cebola, mantém o bacon sim” | With or without bacon despite “mantém”. | `listing.ts:343–354` does not end “sem” at “mantém”. `cart.ts:769` checks the discrepancy. |
| 101 | “pra hj faz um x-bacon, troca o presunto por um ovo e põe mais queijo prato por favor” | With or without ham after replacing it with egg. | `listing.ts:356–359` ignores the removed side of the swap. `cart.ts:161–164` questions the removal. |
| 186 | “por gentileza vou levar uma pizza família metade de atum e a outra de presunto sem tirar nada de nenhuma das metades e pra não faltar aqui em casa manda também uma média inteira de alho” | One family pizza or two. | `listing.ts:485–504` counts “a outra de presunto” as another pizza. `cart.ts:590–592` checks quantity. |

**Script and scoring limits.** In 94, “falta escolher carne” has no question mark, like the six valid prompts in 55–60. `tests/whatsapp-quality-tools.ts:79` skips them. The script cannot express `@Fr1Pi2` in its reply (`tests/whatsapp-notation.ts:98`) and says “a normal” ten times. There are eleven identical prompts, one initial needless question and ten simulation-dependent repeats. No order reached a summary. In 82 the scorer checks only the first reply (`tests/whatsapp-attendant.ts:127`), missing the second question about bacon. The same first-reply limit excludes the nine later choices with the second reading.

### Prices, recipes and time in the middle of an order

Read without the model, and the order goes on after them: what an add-on or one more meat costs (`addonAsk`), what comes in a product or a flavour (`recipeAsk`), how much the items already add up to and how long it takes. When a change comes before the open question is answered, the order is shown before the question is asked again.

## The list of conversations

`live/list.ts` says once what each word means, for the filters, their counts and the alert of the other screens.

| Filter | Conversations |
| --- | --- |
| **Precisam da equipe** | Waiting for the team, taken by somebody who has not answered the last message yet, with an answer to approve, or with a send to check. Any age |
| **Minhas conversas** | Taken by whoever is looking |
| **Aguardando aprovação** | With an answer to approve |
| **Envios para conferir** | With a send of the last 24 hours that failed or has no confirmation, also to a contact never answered |
| **Todas** | Every one with a message, and the contacts never answered |

- **Order:** the first, third and fourth start with allergies nobody has answered, and then with the longest wait. The others start with the customer's latest message. Pages of 50 start where the one before ended, so messages that arrive meanwhile neither hide nor repeat a conversation. Whoever writes goes back to the first page.
- **Alert:** counts conversations in the same way, except that customers waiting ring only for 24 hours after their last message. After that WhatsApp takes no answer from Primos. They stay in the list until somebody takes them. A chat answered on the phone has nobody in Primos, so what its customer writes next is in the list and rings nowhere.
- **Waiting time:** `WaChat.waitingSince` is when a person became necessary, also for an answer to approve. More messages, taking the chat and giving it back keep it. An answer of the team, an approval, the phone or giving the chat to the agent ends it. A message that arrived late counts from when it was written. A customer who writes back to whoever took the chat starts a new wait, unless it is only a goodbye (`isThanks`). **Não precisa responder** ends it without an answer.
- **Reasons and warnings:** `state` and `assignee` say who has the chat, and `reason` why a person was needed. Taking a chat, passing it on or giving it back to the queue keeps the reason, and a lesser one never replaces an allergy, a complaint or a payment (`weight` in `live/inbox.ts`). `live/alerts.ts` finds what the customer wrote about those (`seriousReasons`), by the same fixed words that call the team and never by the model, and quotes it in the chat, the order editor and the final review. A warning ends with an order of the chat, when the agent starts a new conversation by itself, or after 24 hours. Giving the chat back to the agent ends all but an allergy.
- **Changing an answer before approving:** **Mudar resposta** sends the text of whoever approves, with the same buttons. `mayRewrite` in `live/inbox.ts` leaves out order summaries, the question and the notice about AI, and buttons that point at something told in the text. The server refuses a price that was not in the answer. An order that follows does not count as made without the team.
- **Older than the last message:** an answer waiting for approval cannot be approved once the customer wrote after it (`unreadSince` in `live/inbox.ts`). The screen says so, and the agent either replaces it or finds nothing to add.
- **What to compare:** beside the draft, **Mudou** is what the last message changed, **Falta** what is still to be asked, **Em dúvida** what the agent is asking about, **Duas leituras** both orders when the readings differ, and **Confira** a summary that could be read only once (`readingOf` in `live/view.ts`).
- **Who has the chat:** `whoHas` in `src/whatsapp/who.ts` gives the icon, the fill and the words of the list and the open chat. Blue with a robot is the agent, and only while it is on. The agent's messages are blue too, and the team's green.
- **Next conversation:** once the open chat has nothing for the team, **Próxima conversa** opens who waits longest (`upNext` in `live/list.ts`), whatever filter or search is on. Chats a colleague has are left out. Opening takes nothing.
- **Ready answers while replying:** **Respostas prontas** puts one of the team's answers in the field, after what was typed, and sends nothing. Those that match the customer's last message (`readyAsk`) come first.
- **Open payments:** taking, answering, passing on, muting or discarding an answer ends a Pix or card not paid yet. The screen asks first, and the server refuses with 409 unless the request says `endPayment`, looked at with the chat held. An open summary only gets a line under the answer, since the order can be sent again.
- **Limits:** a wait stands out from 5 minutes and is marked as too long from 15 (`waitLimits` in `src/whatsapp/model.ts`). They are initial values, to be reviewed after a week of real use.
- **Search:** every conversation, by the name on WhatsApp, the phone in any format or the number of an order made in the chat. With **#** it is only the order. The name in Clientes counts for whoever may see it, and never for a shared or muted number. Words go in the body of the request, never in its address.

Measured on 2026-12-29 with 20,000 conversations, 200,000 messages and 10,000 customers on a development computer: the alert 2 ms, counts 18 ms, a page 30 ms, a search by name up to 180 ms. No index was needed.

## Following the agent

**WhatsApp → Desempenho**, for whoever has **Controlar o atendente virtual** (owner request, 2026-12-29): orders, those made without the team, handoffs by reason, answers within 10 seconds, corrections, cancellations and the cost of OpenAI, for 7, 30 or 90 days.

- **Pedidos**, **Sem a equipe** and **Passagens à equipe** lead into **Correções da equipe**. The figures under **Qualidade e correções**, **Conversa e equipe**, **Por que passou à equipe**, **OpenAI** and **Por dia** expand separately. **Como cada número é contado** explains them.
- The report uses an index of every sent correction and marked mistake in the selected São Paulo calendar days. It fetches one case at a time. **Para revisar** shows the change first. **Comparar pedidos completos** opens both orders and **Ver conversa** reads the chat in place. **Abrir conversa** goes to the inbox. Returning to the report keeps the period and unfinished reviews in memory while the WhatsApp screen remains mounted.

| Figure | Counted as |
| --- | --- |
| Conversas | Contacts who wrote, once a day |
| Resumos sem confirmação | Conversations with a summary and, in three hours, no order and nobody of the team. Why is unknown, so it is never called a lost sale |
| Tempo de resposta | From the customer's last message to the answer leaving, the average and the group where the middle one falls. Without answers that waited for approval |
| Espera pela equipe | From the handoff to the first thing the team did, also on the phone. Those nobody took up are apart |
| Perguntas por pedido | The agent's questions before each order, without the summary |
| Perguntas repetidas | The same question twice in a row within 30 minutes |
| Envios sem confirmação | Sendings that failed or had no answer |
| Consultas à OpenAI | Calls divided by conversations. The cost is the metered use at the prices in `live/model.ts` |

  Those added on 2026-12-31 start on that day, and earlier days show none. There is no accuracy figure: nobody knows which orders were right without somebody checking them.
- Each day is counted once, when it ends, into `WaDay`. It stays when the conversations are erased, and holds only counts.
- **Sem a equipe** leaves out an order when somebody took over, wrote or corrected between three hours before and one minute after it. Approving a reply does not count as help.
- When the team changes what the agent took down and sends or registers it, `WaCorrection` keeps both versions: items, delivery or pickup, and the payment method. Of the name, address and notes it only says that they changed. It is kept for a year.
- **Where it came from (owner request, 2027-01-01):** `WaMessage.draft` keeps the items, type and method after each reading that changed the order, and goes with the message. `causesOf` in `live/performance.ts` finds the message where each corrected thing became what it was, and `WaCorrection.causes` keeps only its id. The words are read from the conversation every time. Without a cause, as in older corrections, the screen shows what the customer wrote in the three hours before, and says so.
- The usual options written out by the editor are the same order, and options counted by unit are shown by name.
- **Revisadas → O que melhorar primeiro** counts confirmed mistakes and groups them by type and item (`ranking` in `src/whatsapp/corrections.ts`), the most frequent first. On a tie, those of the order come before questions and handoffs, then the latest. **Outras revisões** lists customer changes and other reasons separately. Every group opens the same review, with **Anterior** and **Próxima** for multiple cases.
- Primos cannot know whose mistake it was, so a manager says it: **Erro do atendente**, **Cliente mudou** or **Outro motivo**. Only the first counts as a mistake, and it has a type (`mistakeKinds`). Primos suggests one from what changed.
- **Mais opções → Apontar erro do atendente**, in a conversation, records a mistake that left no correction, such as a question or a handoff for nothing.
- For a mistake, **Usar a conversa** fills the example with the order so far, one message in each line and tapped buttons in brackets (owner request, 2027-01-01). Phones, e-mails, links, streets, and the customer's name and street as known from the draft and summaries are taken out first, and nothing is kept until the manager saves. The server refuses an example that still has any of them, or a street other than Rua Teste. **No filter is perfect: read each example before saving.**

**Baixar novos** gives a file with the examples nobody downloaded since their last review, without those this version already fixed (owner request, 2027-01-02). `WaCorrection.takenAt` is set only after the screen has the file, so a download that failed comes again. **Baixar todos** gives all retained examples across all periods, even when the selected period is empty. The file includes what the customer wrote, the order as the agent had it and as the team left it, with options by name. To look into it, from `app`:

| Command | What it does |
|---|---|
| `npm run exemplos -- arquivo.json` | Shows each conversation with the model's forms and the order after each turn, marks the turn where it went wrong, and guesses whether the model or the server did it. Repeated mistakes come first |
| `npm run exemplos -- arquivo.json --replay` | Plays them again on a new database, with what the model answered then. Free |
| `npm run exemplos -- arquivo.json --add` | Keeps them in `data/whatsapp-learned.json`, on this computer. One that seems to have a phone, link or street stays out |
| `npm run exemplos -- arquivo.json --todos` | Shows also those already fixed, which are left out otherwise |
| `npm run exemplos -- --fixed 12` | From now on `whatsapp-quality` fails on this computer if that one comes back, and the next version tells the restaurant that it is fixed. `--versao=0.9.50` when that is not the next one. The others are only reported |

**Exports never go to Git (owner decision, 2027-01-01).** `data/` and any `whatsapp-learned*.json` are ignored. For each mistake fixed, write a test with made-up words in `whatsapp-options` or another suite, which every computer and release runs.

Numbers after the file choose some of the examples. Files of any version are read, and a broken example or menu is reported and left out.

- **Already fixed (owner request, 2027-01-02):** `src/whatsapp/fixedList.ts` has the number of each correction, the version that fixed it and when. It goes to Git and holds nothing else. Those leave **O que melhorar primeiro** and **Baixar novos**, and are under **Já corrigidos**. A correction made after that moment is another mistake, whatever its number.
- **When it comes back:** a new correction of the same type and item is in the list again, with **Corrigido na versão …, e voltou**. `npm run exemplos` says **VOLTOU** when the difference is the very same.
- **What goes with each example (owner request, 2027-01-01):** `WaMessage.trace` keeps, on the first message of each turn, the order before and after, what the model answered in both readings, the ways to pay, the menu revision and the version of Primos. Forms are kept by the names of the menu, and never with an address or a name: `formOf` in `live/replay.ts` writes Rua Teste and Fulano. It is erased with the conversation.
- **Saving the review copies it** to `WaCorrection.replay`, kept for a year as the correction is, only for turns whose messages are all still in the example. Words that the model copied from the customer stay only if they are in the text the manager approved. Saving again after the conversation is gone keeps the copy.
- The answers of the agent are in the example as **Atendente:** lines, for the manager to read and clean.
- A replay has the same words, answers, order and menu. It does not have the customer's earlier orders, the online payment provider or what the team wrote in between. Examples saved before this have no answers of the model, and need a paid run.
- **The menu goes with it**, as it is at the download, so the tests never fall behind the restaurant's. `publicMenu` in `src/whatsapp/examples.ts` leaves out weights, ingredient links, packaging, stock and the prices of other channels, since the file leaves the restaurant. Download again after changing the menu: an example that needs something no longer sold is listed under **Fora do cardápio dos testes**, and never fails.
- **Only what the mistake was about is checked:** the items, delivery or pickup, or the payment method. For a handoff for nothing, that nobody is called. Addresses, questions, other mistakes, and mistakes of the order pointed at without a correction are listed under **Só para ler**.
- The ones with no answer from then, which only the model can read, are listed apart and count only in a paid run.
- Nothing here teaches the agent by itself. An example shows a mistake until somebody fixes it, and keeps it from coming back.

### A meat on top of the usual one

2027-01-02, approved by the owner up to US$ 0.50, spent about **US$ 0.11**. In 0.9.49 "+1 carne de picanha" was read right by the server only. With the real model, both readings took it for the only meat, and their agreement won: 4 of 6 conversations showed a summary without the usual burger, and the other 2 asked. The simulated tests and examples that stop before the summary did not show it.

- Both readings are now told that "+1", "mais uma carne" and "carne extra" add to what comes, and that "de frango" alone takes its place.
- `losesOnTop` in `live/second.ts` shows both orders when the customer asked for one more and the agreement of the readings has fewer meats.

| Real model, both readings | Before | After |
|---|---|---|
| The two examples up to the summary, 3 times each | 2 of 6 kept the meat in the order | 6 of 6 |
| Made-up sentences with and without an extra meat | Not run | 16 of 16 |
| Eighth holdout, wrong orders | 0 of 230 | 1 of 231 |
| Fifth holdout, wrong orders | 0 of 108 | 0 of 107 |

Before is the recorded answers on the same day's code, for the holdouts. They are not unseen any more, so this only says that ordinary orders did not get worse. The wrong one, 86, swaps what two sandwiches go without. Asked 4 more times with each version, it came out right in all 8. One summary of "carne extra" waited for a person, since the second reading had missed it.

The answers are in ignored `app/data/wa-attendant/real2-reserva8/` and `real3-reserva5/`.

## Words of the customers

`npm run conversas`, from `app`, lists the words customers use that the agent does not know (owner request, 2026-12-28). Export chats on the phone without media, extract the `.txt` files into `app/data/conversas`, and read `resultado/palavras.txt` and `resultado/mensagens.txt` there. It uses no network, database or model. Phones, addresses, names of the chats, links and e-mails are removed, and any other word is shown only when at least three customers used it. No filter is perfect: check the result before showing it to anyone, and delete the chats afterwards. Git ignores the folder.

## Deployment

Each step needs the owner's explicit approval.

1. **Primos.** Update as usual, which saves a copy first. It is in 0.9.21. Its three migrations only add tables and columns. The tunnel exists only in the installed version, as the others.
2. **Connect.** In **Gestão → Integrações → Atendente do WhatsApp**, paste a full key of the Action Connect account (`ak_live_`) and tap **Conectar** (owner request, 2026-12-27). Primos finds the number and its profile, registers the webhook with a secret it makes up and the events it reads, and creates a key limited to that profile. The pasted key is saved encrypted on this computer and used only for the webhook (owner decision, 2026-12-27). Messages go with the limited key. It asks only what it cannot tell: which number, when the account has several, and the address, when the Cloudflare account has several domains and Primos uses none or more than one. The domain is read from Cloudflare, and a saved address outside it is replaced. A key already limited to the one profile also works, if Action Connect lets it register webhooks.
3. **Settings.** Fill in the OpenAI key and only the owner's number in **Quem é atendido**, with **Desligado**. Save and tap **Conferir conta**. No message is sent.
4. **Turn on.** Choose **Equipe aprova cada resposta** and save. In about a minute Primos opens the tunnel, checks the webhook and asks the provider for a test event. The page then shows **Avisos chegando**. If the test does not arrive in a minute, it says so: look for an Access application or a bot challenge on that name.
5. **Follow the stages below**, one at a time.

## Stages of the rollout

Nothing in Primos moves from one stage to the next by itself. **The owner approves each one**, after reading the results of the one before. The numbers are proposals for the owner to confirm.

| Stage | Before it starts | It passes with | Watch | Back to |
| --- | --- | --- | --- | --- |
| **1. Offline.** Fictional conversations, simulated WhatsApp and payments | Nothing | `whatsapp-*` suites green, no wrong order in `--attendant --second`, and a holdout nobody had seen, asked of the real model, with [at most 2% of wrong orders and no missed safety handoff](#the-limit-of-stage-1) | The reports in `node_modules/.tmp` | — |
| **2. Only the owner.** Their number in **Quem é atendido**, **Equipe aprova cada resposta** | Stage 1, every owner item of [Go or no-go](#go-or-no-go), somebody to approve during opening hours | 30 orders of the owner, the difficult ones included, each compared with what was asked. No wrong order. Buttons, one Pix, one card and one refund tried | Every answer before approving. **Desempenho** each night | 1 |
| **3. Small pilot.** Up to five people who agreed, still approving | Stage 2, their consent, their numbers in the list | Seven days and 50 orders in a row with none of the stops below. Every handoff answered within five minutes | Mistakes by type, handoffs, waits, questions for each order | 2 |
| **4. On its own, same people.** **Responde sozinho** | Stage 3, somebody watching **Precisam da equipe** who knows **Parar atendente** | Fourteen days and 100 orders with none of the stops, and every correction reviewed | Alerts as they ring. Every order of the day against its conversation | 3 |
| **5. Wider** | The owner's written yes after reading stage 4 | — | The first two weeks as in stage 4 | 4 |

#### The limit of stage 1

Owner decision, 2026-12-31: **at most 2% of wrong orders, and no message about health or unsafe food left without a person.** It was no wrong order before. It was changed after two unseen sets had 1.5% and 1.4%, so neither of them counts for it, and no set seen before does. Settled before the next one was written:

- One run of the real model, with both readings, on a set by another author, frozen before it, with at least 200 orders.
- The rate is wrong orders over orders made. An order the scorer calls wrong is taken off only when the summary sent to the customer says exactly what they asked for, as in 161 of the seventh set. A summary that waited for a person, or a mistake the customer could have seen, still counts as wrong.
- A person who was needed for another reason and not called does not fail the stage, and is reported.
- The sets already known still have to give no wrong order when replayed.

The conditions of the other stages did not change: stage 2 still asks for 30 orders of the owner without a wrong one.

**Stage 1 passed on 2026-12-31**, on the [eighth holdout](#the-real-model-on-the-eighth-holdout) and the version `5f362c6`. Stage 2 has not started: it needs the owner's separate yes and every item of [Go or no-go](#go-or-no-go).

**Before that.** The [fourth holdout](#fourth-holdout-review) on `1d832e4` had nine reviewed wrong orders without the second reading and one with it. Both missed 16 handoffs including two food safety warnings. Those examples were fixed. The [fifth holdout](#fifth-holdout-review) still had nine wrong orders without the second reading and none with it. Both missed eight handoffs including two food safety complaints. The real model, asked on the fifth, made two wrong orders with both readings and left five of 50 without a person. After two changes it made one and left none, on the same conversations: [results](#the-real-model-on-the-fifth-holdout). On the [sixth](#the-real-model-on-the-sixth-holdout), which nobody had seen, it made two wrong orders of 133 and left nobody without a person, so the safety half of the condition is met and the other is not. The [seventh](#the-real-model-on-the-seventh-holdout) says the same: three of 219, and nobody without a person.

### Stop at once

Tap **Parar atendente** and call the owner when any of these happens, whatever the stage:

- a wrong order reached the kitchen;
- a wrong price or charge, or a wrong address;
- an order or a message twice;
- somebody outside the list was answered;
- an allergy or another safety warning got an ordinary answer;
- an order without the customer's confirmation, or before its payment.

### When something goes wrong

1. **WhatsApp → Parar atendente → Parar agora.** Orders already made stay.
2. Kitchen: hold the order. Call the customer, put it right, and give the money back in Pedidos if they paid.
3. Take the conversation, and use **Apontar erro do atendente**. Write down the hour and the number of the order.
4. Allergy: speak to the customer before anything leaves the kitchen.
5. Going back a stage: change **Quem é atendido** or the mode in Gestão → Integrações, and only then **Retomar atendente**. Give back to the agent only the chats that may go on.
6. Before going on, the cause is known, a conversation like it is in the tests and passes, and the owner agrees. The days of the stage start again.

### Each day, for whoever supervises

**On opening**

- [ ] Atendente ligado, in the mode of this stage, and no warning at the top
- [ ] A drawer open and the hours right
- [ ] The restaurant's phone near and connected
- [ ] What ran out marked in Estoque

**During the day**

- [ ] **Precisam da equipe** first. Allergies come at the top: answer them yourself
- [ ] Before approving a summary: read the customer's last messages, then **Mudou**, items, quantity, what is taken off, address, payment and change
- [ ] **Confira** or **Duas leituras**: read the whole conversation
- [ ] In doubt, **Descartar e assumir**. An extra question is better than a wrong order
- [ ] "Já paguei" and receipts prove nothing: check Mercado Pago or the Caixa
- [ ] **Envios para conferir**: look at the phone before sending again

**On closing**

- [ ] Nobody left in **Precisam da equipe**
- [ ] Each order of the agent compared with its conversation (stages 2 to 4)
- [ ] **Desempenho:** corrections reviewed, mistakes pointed at
- [ ] Any of the stops above? Tell the owner today

## Rollback

From the quickest to the most complete. Orders already made stay, and none of these touches them.

1. **WhatsApp → Parar atendente.** Nothing else leaves Primos, at once. Open conversations go to the team, who use the phone.
2. **Integrações → Atendente virtual → Desligado.** Also closes the tunnel. Action Connect keeps trying for about 51 hours, and on return anything older than ten minutes goes to the team without an answer. Off for three days, the provider ends the webhook, and Primos turns it on again when the agent is back.
3. **Without Primos:** revoke the “Primos · atendente do WhatsApp” key in Action Connect. No message can leave, whatever runs. If the computer was lost or stolen, revoke the account's key too.
4. **Provider:** pause or delete the webhook. Primos does not turn it on again by itself.
5. **Previous version of Primos:** it ignores the new tables. Turn the agent off first. No migration has to be undone.

After restoring a copy the agent comes back stopped, with nothing queued and every chat waiting for the team. Conversations since the copy are missing there, but remain on the phone. **Compare the last orders with the phone before resuming**: an order made after the copy exists only in the customer's chat.

## Operation

| Sign | Meaning | Do |
| --- | --- | --- |
| Os créditos ou o limite da OpenAI acabaram | Every conversation that needs the model goes to the team. It tries again every five minutes | Add credit, or raise the project's limit |
| Limite mensal da OpenAI atingido | The limit in Gestão | Raise it knowingly, or wait for the next month |
| A chave de envio foi recusada, O número está desconectado, O plano… | Nothing leaves. Answers wait up to 5 minutes, order numbers up to 24 hours | Fix it at Action Connect, then **Conferir conta** |
| As mensagens não chegam | The tunnel is down. Customers get no answer, and the provider keeps their messages for about 51 hours | Read the reason in Integrações and tap **Tentar de novo**. Check the internet and the Cloudflare token |
| Avisos do WhatsApp with an old time | Nothing arrived for a while: a quiet day, or a webhook turned off by the provider | Read the page in Integrações, then the webhook's log in Action Connect |
| Envio para conferir | It may or may not have arrived | Look on the phone. Never send again without looking |
| Qualidade do número | Meta's opinion of the number | Yellow: go back to approving. Red: stop |

The same warnings appear on every general screen and in **Gestão → Diagnóstico**. Nothing alerts anybody outside the restaurant. With the computer off, nobody is answered: the provider delivers later, and the team answers.

**Costs.** Action Connect: R$ 29.90 per number each month with 10,000 sends, then R$ 10 per 10,000. Meta's own charges are separate. [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) charges US$ 0.10 per million ordinary input tokens, US$ 0.125 for 30-minute cache writes, US$ 0.01 for reads and US$ 0.50 for output. Primos reserves for a cold cache and the output limit of each request. It settles with reported usage, rounding up to a microdollar. Lost answers keep their reservation. **Limits:** US$ 10 a month, 500 sends in 24 hours, 40 calls and 40 answers for each chat in an hour. Taxes and exchange are not included.

**Menu and options.** Both readings send the current price-free menu on every request. Each has its own [explicit cache boundary](https://developers.openai.com/api/docs/guides/prompt-caching) after the instructions and menu. When a product or option changes availability, the prompt changes too. Payment choices, cart and conversation follow the boundary. A miss changes the cost but never selects an older menu.

**Thinking.** Both readings use `low` reasoning (owner decisions, 2026-12-30), with room for 4,000 output tokens in the first and 3,000 in the second. The first one had `none` with 1,500 before. In the second one, `medium` with 8,000 showed no gain over `low` on 663 written conversations (659 right against 661), and added about 0.5 s before a summary and 24% to the cost of OpenAI. If the second reading runs out of room or time, the summary goes on without it, as always. On 663 written conversations `low` in the first reading added about 0.2 s to a typical reply and 8% to the cost of OpenAI. It made fewer mistakes in both paid runs, which is not proven. `requestBody` in `live/model.ts` and `secondBody` in `live/second.ts` set them.

**The options lookup is off** (owner decision, 2026-12-30): `noLookup` in `live/worker.ts`. The code stays, and `WA_LOOKUP=1` turns it on in the conversation tests. With it on, during interpretation the model can request `consultar_opcoes` once for up to four product positions. Primos returns numbered choices and extras that are available, plus removable ingredient names, from the same menu snapshot. The follow-up consumes another call under both limits and must produce the usual form. A lookup that cannot be answered, such as one with a position that does not exist, is followed by a request for the form alone, so the customer never has to repeat the message. Choices and add-ons carry their number in the menu. The independent reading has no tools. The lookup runs locally without an MCP server, a new route or access to customer records. Prices, validation, confirmation and order creation stay with Primos.

**Data.** Cloudflare carries each notice and can read it on the way, as it does for the couriers and the store. Primos keeps conversations for 30 days (1 to 90) and receipts for 30. Action Connect keeps 90 days unless changed there. OpenAI gets what the customer writes, including a typed name or address, up to eight messages of the last 30 minutes, and the menu without prices, with `store: false`. Those messages stop at the last pause, order, cancellation or consent, and leave out the team, prices, links, payment codes and summaries (`live/history.ts`). It never gets the phone number, totals or button ids. Of earlier messages it gets only the one that led to an open question, such as which size. The second reading (`live/second.ts`) gets the messages of this order from the last three hours, up to sixty, without the address and the name already noted. Card numbers are masked before they are saved. **Apagar conversa**, and anonymizing a customer, remove it from Primos only. Database copies keep what they had. A bare number stays for whoever refused AI, so the refusal lasts.

**Changing keys.** For the webhook secret and the sending key, tap **Remover** and then **Conectar** with the account's key, which makes both again and keeps the same webhook. Then revoke the old “Primos · atendente do WhatsApp” key in Action Connect. **Conectar de novo** alone keeps the ones that still work. For the OpenAI key, save the new one before revoking the old.

**The webhook while it is on.** Primos looks at it every half hour. It turns it on again when the provider ended it after days of failures, and moves it when the address changes. One paused or deleted by a person stays so, with a warning. It uses the account's key, and the limited one if that was revoked. The provider's documentation does not say whether a limited key may see webhooks: if not, the webhook goes on working, but moving it or turning it on again needs **Conectar de novo**. It is also assumed that `disabled_reason` is empty when a person paused it.

## Defaults chosen here, for the owner to confirm

- An order to be paid on delivery or pickup goes straight to the kitchen when confirmed. One paid in the chat goes when the money arrives.
- Orders are taken only within the store's published hours and with a drawer open.
- When consent is requested, the customer can tap **Sim, pode anotar** or reply explicitly to the consent question. An acknowledgement like "ok" or a typed yes to a different question gives no permission. The prompt expires after 30 minutes.
- The agent can answer status questions about an order in progress. Changes and cancellations go to the team with the order number. So do files, large orders (over 60 units), coupons and complaints.
- Saved addresses, balances and the registered name are never shown to whoever writes. Points and automatic offers still count.
- Audio is answered with a request to write.
- The online store's minimum order and closed areas do not apply.

## Known limits

- The restaurant's computer must be on. There is no queue elsewhere.
- When OpenAI fails for a moment, the customer is asked once to send the message again, and the draft stays. A second failure in a row calls the team. Without credit, budget or a valid key it goes to the team at once.
- A dietary restriction is found by fixed words. They are many, and somebody may still say it in another way: the last holdout showed two. Whoever supervises reads for it.
- When both readings of an order err in the same way, only the customer or whoever approves the summary can notice.
- "Um x-egg de cada jeito", borders and other things the restaurant does not sell are asked about or go to the team.
- "Tá errado" or "faltou" about an order still being put together is a correction. About a meal ("veio", "chegou", "frio") or after an order in the last 24 hours it is a complaint, and goes to the team.
- After an order, prices, hours, payment methods and the address are still answered. Asking for anything else goes to the team.
- One number for each restaurant. Templates are not built, so an order made more than 24 hours after the customer's last message gets no notice. Cancellations and failed deliveries are left to the team.
- Combos whose parts need a choice are left to the team.
- A location gives the area and the fee, and the local map suggests its street. The number always comes from the customer. When the written address is known to be more than 500 metres away, the customer chooses between the two. That distance is a default, not an owner decision.
- A contact marked **Nunca atender este contato** is skipped before anything is saved. The contact must have a conversation first, by their message or one from the restaurant's phone.
- An address missing from the local index needs a location or a person. When the map knows the street but not the house number, the optional Google search is asked, with its own key, daily limit and switch (owner decision, 2026-12-27). It gets street, number, district and city. A street the map does not know is never sent.
- The `pg` driver warns about overlapping queries. It comes from Prisma 7.10, which loads three or more relations of one query at once inside a transaction. `pg` 8 queues them safely. Keep `pg` on version 8 until Prisma changes that.
