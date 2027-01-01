# Stage 2, step by step

For the owner. Stage 2 is the attendant answering **only your number**, with a person approving every answer. These are the owner's items of [Go or no-go](whatsapp-production.md#go-or-no-go), in the order that saves the most time. Buttons and screens of Primos are in **bold**, as they appear. Screens of Meta, OpenAI, Action Connect and Cloudflare change, so for those look for the meaning and not the exact words.

| Part | When | What can go wrong |
| --- | --- | --- |
| [A. At your desk](#a-at-your-desk) | Any day, now | Nothing: the attendant is off |
| [B. Connect, still off](#b-connect-still-off) | After the update | Nothing is sent |
| [C. First evening](#c-first-evening-only-your-number) | After your yes | Only your number is answered, each answer approved |
| [D. Thirty orders](#d-thirty-orders) | The following days | The same |

**Before B, the computer of the restaurant needs a new version.** The attendant that passed stage 1 is newer than 0.9.41, the last one published. Publishing needs the owner's request and a full run of the tests.

## A. At your desk

### 1. The WhatsApp account is yours

- [ ] In Meta Business, the portfolio with the WhatsApp account of the restaurant is under your name, with you as administrator with full control.
- [ ] A second person you trust is an administrator too, so that losing your access does not lose the number.
- [ ] Under partners or connected apps, you find Action Connect and the option to remove it. Do not remove it. Just see that you can.
- [ ] The restaurant's phone has the WhatsApp Business app with this number. It must be opened there at least every 14 days.

**Stop if** the account belongs to somebody else, such as an agency. Ask for it to be transferred first.

### 2. Privacy

Nothing here says that Primos complies with the LGPD. Show this table to whoever advises you, and write down what was decided.

| Who | Gets | Keeps |
| --- | --- | --- |
| Meta | The whole conversation, as today | By Meta's rules |
| Action Connect | The messages and the phone number | 90 days, unless you change it there |
| Cloudflare | Carries each notice, and can read it on the way | Not checked |
| OpenAI | What the customer writes, including a name or address typed in it, and the menu without prices. Never the phone number as a field, totals or card numbers | Sent with storage off. Check OpenAI's own terms |
| Primos | The conversations, on your computer and in its copies | 30 days. You choose from 1 to 90 |

- [ ] The legal basis is decided, and your privacy notice names these companies.
- [ ] **Antes de usar a OpenAI**: I suggest **Pedir autorização**. The customer then reads "Oi! Aqui é o atendente virtual do restaurante. Posso anotar o seu pedido por aqui?" and has to say yes.
- [ ] The days to keep conversations are decided.
- [ ] You know how to answer a customer who asks to be forgotten: **Apagar conversa**, which does not reach Action Connect, OpenAI or older copies.

### 3. Close the old test

- [ ] In Action Connect, the webhook of the pilot is paused or deleted. It is the one with a temporary Cloudflare address.
- [ ] The pilot's keys are revoked, in Action Connect and OpenAI.
- [ ] Its Docker containers are stopped or removed. If you do not remember them, ask me to look.

### 4. Keys and spending limits

- [ ] **OpenAI:** a new project only for this, with a monthly limit that blocks and does not only warn. If your account only warns, use prepaid credit with automatic recharge off. US$ 10 is the limit that Primos suggests.
- [ ] A new key of that project. Not the one of the tests.
- [ ] **Action Connect:** the plan is active, with a card. It was R$ 29,90 a month for each number when this was written, with Meta's charges apart.
- [ ] A new account key, under API keys. It starts with `ak_live_`.

Never paste a key in a chat, an e-mail or a file. They go only into **Gestão → Integrações**, on the computer of the restaurant.

### 5. The restaurant in Primos

- [ ] **Gestão → Loja online → Horários:** the days and hours are right, and published in **Situação**. The attendant takes orders only within them and with a drawer open.
- [ ] **Entregas → Áreas:** the delivery areas are published, with the right fees. Try ten addresses of real streets in **Novo pedido**, and write down any the map does not find.
- [ ] **Gestão → Loja online → Pix agora** and **Cartão agora:** on, if you want payment in the chat.
- [ ] **Gestão → Funções:** look at who has these three. They now act on real customers:

| Permission | Lets them |
| --- | --- |
| **Responder conversas** | Answer, take a conversation and stop the attendant |
| **Controlar o atendente virtual** | Give conversations back to it and turn it on again after a stop |
| **Resolver envios sem confirmação** | Say whether a message arrived, or send it again |

- [ ] Somebody is chosen to answer **Precisam da equipe** during opening hours, and knows **Parar atendente → Parar agora**.

## B. Connect, still off

On the computer of the restaurant, with the new version. Leave **Atendente virtual** in **Desligado** until the end.

1. **Gestão → Dados → Procurar atualizações**, and then **Instalar agora**, with no order or charge in progress.
2. **Gestão → Integrações → Cloudflare:** the token is saved and the page shows nothing missing for WhatsApp.
3. In Cloudflare, for the name of the notices, which Primos suggests as `whatsapp.` and your domain:
   - no Access application covers it, not even one for every name of the domain;
   - no rule or bot protection shows a challenge there. The one who calls is a computer and cannot answer it.
4. **Gestão → Integrações → Atendente do WhatsApp:** paste the **Chave da Action Connect** and tap **Conectar**. It should say "Conta conectada. Nada foi enviado." and show the restaurant's number.
5. Paste the **Chave da OpenAI**.
6. **Quem é atendido:** only your own number, as `+5511900000000`. **Never write `todos`.** Who is not in the list is not answered, and their messages are not saved.
7. **Antes de usar a OpenAI** and **Guardar conversas por (dias)**, as decided in step 2 of part A.
8. **Limite da OpenAI por mês (US$)** and **Limite de envios em 24 horas.** For one person, 10 and 500 are more than enough.
9. Tap **Salvar**, and then **Conferir conta**.

- [ ] All nine are done, and **Atendente virtual** still says **Desligado**.

**Stop here.** Turning it on is the start of stage 2, and needs your separate yes.

## C. First evening, only your number

Choose a quiet hour, with a drawer open and somebody in the kitchen who knows that these orders are tests. Have at hand your own phone, the restaurant's phone and the computer. Turn on **Equipe aprova cada resposta** and **Salvar**.

Each answer waits in **WhatsApp → Aguardando aprovação**. Read it, compare it with what you wrote, and tap **Enviar resposta**. It expires in 15 minutes.

| | Do | It is right when |
| --- | --- | --- |
| 1 | Write "oi" from your phone | The screen of Integrações says **Avisos chegando**, and the answer waits for approval. This also proves that Cloudflare lets the provider in |
| 2 | Ask somebody outside the list to write "oi" | Nothing appears in Primos and nobody answers them. If somebody is answered, stop |
| 3 | Order an x-tudo for pickup, paying there, and tap **Confirmar pedido** | One order, one slip in the kitchen, and the number in the chat |
| 4 | Order again. When the summary comes, write a change, and then tap the **Confirmar pedido** of the old summary | The old button makes no order |
| 5 | Repeat 3 from an Android, an iPhone and WhatsApp Web. Borrow one and add its number to the list for that evening | The buttons appear and work in the three |
| 6 | Ask for your ten best sellers, a half-and-half pizza and a combo | Names and prices are those of the menu. A combo with a choice goes to the team |
| 7 | Order for delivery by writing the address | The street, the area and the fee are right |
| 8 | Order for delivery by sending your location, once before the address and once after | It asks for the house number, and does not change what was right |
| 9 | In the middle of a conversation, answer from the restaurant's phone. Do it again from a linked phone and from WhatsApp Web | Each time the attendant stops in that conversation |
| 10 | Write "tenho alergia a leite" in the middle of an order | The conversation goes to the top of **Precisam da equipe** |
| 11 | Pay a small order with **Pix agora**, and another with **Cartão agora** | The order appears by itself, already paid |
| 12 | Ask for a Pix and give up before paying. Do the same with the card | No order is made, and the code no longer works |
| 13 | Refund the two paid orders, in **Pedidos** | The money comes back. A card may take days on the statement |
| 14 | Take one pickup until ready, and one delivery until it leaves | One notice of each, and only one |
| 15 | Tap **Parar atendente → Parar agora**, and write from your phone | Nothing is sent. **Retomar atendente** brings it back |

Cancel the orders that were only tests, so that they stay out of the day's sales and give the stock back.

- [ ] The fifteen are right. Anything that is not: write down the hour and the number of the order, and tell me before going on.

## D. Thirty orders

Order as you would on any day, never copying the examples word for word. Write before each one what you want to receive, and compare it with the order that the kitchen got.

About half should be difficult:

- two or three of the same sandwich, each in its own way;
- two meats in each of two sandwiches;
- "igual ao primeiro, mas sem...";
- a pizza of two flavours, with something taken off only one pizza;
- an extra for only one of them;
- a change of mind after the summary;
- a question in the middle, such as the price of a drink;
- everything in one long message, as if dictated, and the same in five short ones;
- mistakes of spelling and slang of the people you serve;
- delivery with change for a note, and a payment changed at the end.

| Date | Order | What I asked for | Came right? | Needless questions | Notes |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

**It counts as wrong** when the kitchen got something you did not ask for, even if the summary showed it and you did not notice. If whoever approves catches it before you receive it, write it down too: that is the protection working, and still a mistake of the attendant.

**Stage 2 passes** with thirty orders, none of them wrong, the fifteen of part C right, and none of the [stops](whatsapp-production.md#stop-at-once).

In the unseen conversations of stage 1, about one order in sixty came out wrong, before the last correction and with nobody checking. So thirty without a mistake is likely but not certain, and one wrong order is a reason to look and not a disaster.

Each night, look at **WhatsApp → Desempenho** and tell me anything strange. When the thirty are done, bring me the table. Going to stage 3 needs another yes.

## If something goes wrong

**WhatsApp → Parar atendente → Parar agora.** Nothing else leaves Primos. Then follow [When something goes wrong](whatsapp-production.md#when-something-goes-wrong).
