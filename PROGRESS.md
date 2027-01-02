# Prototype progress

Current state and open work. Finished milestones, verification notes and the full history are in [PROGRESS-archive.md](PROGRESS-archive.md). Physical checks are in [ON-SITE-CHECKS.md](ON-SITE-CHECKS.md).

## Release 0.9.51

Prepared on 2027-01-02 (owner request) with the change below. No migration and no new setting. The full set was skipped (owner decision). The 41 suites that the change could affect had passed.

Next: update the restaurant's computer, and export the next corrections.

## WhatsApp · a meat on top of the usual one

2027-01-02, owner request. The fix of 0.9.49 for "+1 carne de picanha" did not hold with the real model: both readings dropped the usual burger and won over the server. Both are now told what it means, and when they still drop it the customer is asked. Checked with the real model up to the summary, 22 of 22, and on 534 ordinary conversations without getting worse, for about US$ 0.11. See [docs/whatsapp-production.md](docs/whatsapp-production.md#a-meat-on-top-of-the-usual-one). Corrections 1 and 2 are now marked as fixed in 0.9.51. No migration.

0.9.49 and 0.9.50 have the mistake, and 0.9.50 says that it is fixed.

## Release 0.9.50

Prepared on 2027-01-02 (owner request) with the two changes below. One migration, `202701020010_whatsapp_example_taken`, which only adds a column. No new setting. The full set was stopped and skipped (owner decision). The suites that the changes could affect had passed.

Next: update the restaurant's computer and review corrections on its own screens. The first two real examples still need the paid run.

## WhatsApp · only new mistakes

2027-01-02, owner request. **Baixar novos** brings only the examples not downloaded since their last review, and **Baixar todos** the rest. Corrections fixed by a version leave **O que melhorar primeiro** and new downloads, and stay under **Já corrigidos**. The same mistake in a later conversation is counted again and says which version had fixed it. `npm run exemplos` leaves out what is fixed and points at what came back. Migration `202701020010_whatsapp_example_taken` only adds a column.

Corrections 1 and 2 are marked as fixed in 0.9.49. They passed with a simulated model only, and still need the paid run.

Known limit: what the restaurant sees as fixed follows the version installed there.

## WhatsApp · Desempenho and correction reviews

2027-01-02, owner request. The report counts every sent correction and marked mistake for the 7, 30 or 90 selected restaurant days, including cases beyond the former 200 limit. The initial report carries a short index. Opening a case fetches its evidence separately. A failed change of period offers a retry and hides the figures of the previous period.

Three figures lead to **Para revisar**. **Ver conversa** and **Comparar pedidos completos** expand in place. **Revisadas** groups confirmed mistakes under **O que melhorar primeiro** and keeps the other verdicts apart. The daily table, reasons, costs and definitions expand below. **Baixar exemplos** still covers all periods. No migration or new setting.

Review drafts survive visits to the inbox in memory only. Leaving WhatsApp or reloading the page clears unsaved edits.

The 42 affected suites passed after retries, including the report across São Paulo midnight and more than 200 cases. The Windows backup permission check needed a run outside the sandbox. The PostgreSQL day-boundary check passed too. Browser checks used fictional data, desktop mouse and emulated touch.

Next step is an on-site check of the review flow on the restaurant's own screens.

## Release 0.9.49

Prepared on 2027-01-02 (owner request) with the two changes below. One migration, `202701010030_whatsapp_replay`, which only adds columns. No new setting. The full set was not asked for (owner decision), but a change of the ignored files made `changed` pick every suite, and they passed. Two store parts failed first while the computer was overloaded and passed alone.

Next: update the restaurant's computer, since only conversations after it have the model's answers. What 0.9.46 left open still applies.

## WhatsApp · examples that can be replayed

2027-01-01, owner request. **Usar a conversa** brings the answers of the agent too, and the exported example has each turn: what the model answered, the order after it, what was there before, the ways to pay and the versions. The free test plays the same mistake again without the model. `npm run exemplos` reads an export, shows the turn where the order went wrong and who probably did it, replays it and keeps it on this computer, in the ignored `app/data/whatsapp-learned.json`. Exports never go to Git (owner decision, 2027-01-01): each mistake becomes a test with made-up words. See [docs/whatsapp-production.md](docs/whatsapp-production.md). Migration `202701010030_whatsapp_replay` only adds two columns.

My defaults, not the owner's: the model's answers are erased with the conversation and the copy in an example after a year, as its correction; an example has up to 6000 letters; only examples marked as fixed can fail the tests.

Known limits: a replay lacks the customer's earlier orders, the online payment provider and what the team wrote in between. The cause is a guess. Checked with fictional conversations only.

Next: update the restaurant's computer, since only conversations after it have the model's answers.

## WhatsApp · first mistakes learned

2027-01-01, owner request, from the first two real examples. No migration and no new setting.

- "+1 carne de picanha" adds a meat. The plus was lost, so it took the place of the one that comes.
- "Tira carne de picanha" takes off the one on top, also when the model's form changes nothing. The other meats stay.
- "Crédito na entrega" is settled by the words while the online card is on. The form's Débito was believed before.
- "Msg endereco" and "ultimo enderco" mean the address of the last order.

The examples themselves stay out of Git (owner decision, 2027-01-01). `whatsapp-options`, `whatsapp-pay` and `whatsapp-repeat` have made-up messages with the same mistakes and a simulated form.

Next: a paid run on the real ones, with the owner's approval.

## Release 0.9.48

Prepared on 2027-01-01 (owner request) with the change below. No migration and no new setting. The full set was skipped (owner decision). The suites that the change could affect had passed.

Next: update the restaurant's computer and export the first real examples. What 0.9.46 left open still applies.

## WhatsApp · examples for the tests

2027-01-01, owner request. **Usar a conversa** fills an example with the whole order so far, already without most personal data, for the manager to check. **Baixar exemplos** now has every kind of mistake, the payment method, options by name and the menu of that moment, so the tests replay it on the restaurant's own menu and do not fall behind when it changes. No migration.

My defaults, not the owner's: only what the mistake was about is checked, the conversation goes back to the previous order or 12 hours, and an example has up to 1500 letters.

Checked with fictional data. No real example was exported yet, and the free run only proves orders the server reads without the model.

Next: export the first real examples, read them and run `npm run eval:quality`.

## Release 0.9.47

Prepared on 2027-01-01 (owner request) with the fix below. No migration and no new setting. The full set was skipped (owner decision).

Next: what 0.9.46 left open still applies.

## WhatsApp · options in the open chat

2027-01-01, owner request. The order under an open conversation, and the items that come back from the store, name the options counted by unit, such as the meats of a burger. They were left out before.

The suites of `npm test -- changed` passed, with fictional data.

## Release 0.9.46

Prepared on 2027-01-01 (owner request) with the change below: the message behind each WhatsApp correction and the ranked mistakes. One migration, which only adds columns.

The full set was skipped (owner decision). The suites that the change could affect had passed.

Next: update the restaurant's computer and review a few real corrections. What 0.9.45 left open still applies.

## WhatsApp · where each mistake came from

2027-01-01, owner request. **Desempenho → Correções da equipe** shows the customer's message behind each correction, the agent's answer and only what changed. **O que melhorar primeiro** ranks the confirmed mistakes by type and item, in place of **Erros por tipo**. One migration, which only adds columns.

Also fixed: options counted by unit, such as the meats of a burger, were missing from both sides, so two different orders looked equal. Sending an order as it was could count as a correction, because the editor writes the usual options out.

My defaults, not the owner's: the order is by how often, never by a weight. Corrections made before this update only show what the customer wrote in the three hours before.

The suites of `npm test -- changed` passed, except one live test on desktop and phone whose fixture had the old format. It passed after being updated. Checked with fictional data, by desktop mouse and emulated phone touch. Not tried on real conversations.

Next: after the update, review a few real corrections and check that the message shown is the right one.

## Release 0.9.45

Prepared on 2027-01-01 (owner request) with everything below down to Release 0.9.44: the printers of Caixa, Entrega and Cozinha. One migration, which only adds columns. Existing printers keep their rules until someone changes them.

The speed test of Novo pedido now runs by itself at the end of a run, like the other tests that read the clock.

The full set was skipped (owner decision). It was stopped on `8b4b3de` with 20 of 168 parts done, all passed. Before that, the 147 of 215 suites that the printers could affect had passed.

Next: update the restaurant's computer, then set up the three printers and try one order of each type on paper. What 0.9.44 left open still applies.

## Impressoras · caixa, entrega e cozinha

2027-01-01, owner request. A printer can take only some order types (**Tipos de pedido**), print the whole order when the kitchen receives it (**Pedido**) and put all its stations in one kitchen slip (**Comandas da cozinha → Uma por pedido**). **Configuração pronta** sets the rules of the three printers at once. One migration, which only adds columns: existing printers keep what they print.

My defaults, not the owner's: the counter prints **Pedido** for every Agora and Levar order, paid or not; every edit prints a new one; order types never limit receipts, refunds, departures or closings; the arrangement leaves out Conferência and Saída para entrega, since **Pedido** has the items and the address.

Also fixed: when two printers serve the same station, a correction that failed on one was dropped instead of tried again, because the copy on the other looked newer.

The 147 suites of `npm test -- changed` passed after retries. `data` needed the new columns in its simulated old copy. `script:ingredients`, a store part and a live part failed once on the busy PC and passed alone. The print and order-correction suites ran again on the final code. Checked the setup by desktop mouse and emulated phone touch.

Next: try the three printers on paper in the restaurant, above all the length of **Pedido** on a 58 mm roll. No physical printer was tested.

## Release 0.9.44

Prepared on 2027-01-01 (owner request) with everything below down to Release 0.9.43: the staff navigation and its counts, and the fixes of Caixa, Entregas, Pedidos and Cozinha. No migration and no new setting.

The full set passed on `7311a36` (165 parts, 36 minutes). The speed test of Novo pedido ran out of time on desktop and phone and passed alone, near the figures in [order entry](docs/order-entry.md): the PC had 1 GB free and the run was at low priority. Only this note changed since. That test still needs to run apart from the others, or it will fail again on a busy PC.

Next: update the restaurant's computer, then check the bar, **Finalizar pedido** and the kitchen buttons on its own screens. What 0.9.43 left open still applies.

## Staff navigation

2027-01-01, owner request. **Pedidos online** counts orders waiting for a response. With live WhatsApp enabled, **WhatsApp** counts each conversation in **Precisam da equipe** once. **Mais** shows the total for channels inside it. The existing queue refresh supplies the counts without changing sounds or permissions. Zero and offline counts stay hidden. Screen readers get the full numbers even above **99+**.

All 68 suites selected by `npm test -- changed` passed after rerunning `fixtures`. The WhatsApp browser fixture now uses the same time as its fictional chats so a slow run cannot add a minute to a wait. Checked overlapping reasons, reconnects, large counts and stable tap targets with fictional data, desktop mouse and emulated touch from 320 to 1366 px. Hardware checks remain open.

2027-01-01, owner request. The bar keeps **Pedidos**, **Cozinha**, **Entregas** and **Caixa** together. Up to four allowed screens all stay visible. From 992 CSS pixels at the default font size, **Pedidos online** and **WhatsApp** also appear when available. **Mais** groups the remaining screens by subject. It names the current screen for assistive technology and returns focus after selection or Escape. Access, dedicated terminals and order handling keep their existing rules.

Checked the manager bar from 320 to 1280 px with fictional data, desktop mouse, keyboard and emulated touch. At 1024 px the twelve-screen example now uses 65 px of height, down from 167 px. All 41 suites of `npm test -- changed` passed, plus `script:ingredients` separately. The retries used an exact match for **Promoções** and the local map bundle missing from the worktree. The skipped street test passed separately with that bundle. On Windows the sandbox left idle Playwright servers running after the tests, so they were stopped by hand. Next, check reach and legibility on the restaurant’s actual phones, tablets and cashier screens.

## Cozinha · ticket actions

2027-01-01, owner request. Each kitchen ticket ends just below its own actions, even beside a long ticket. **Iniciar preparo** and **Marcar como pronto** repeat the order number and, where stations share a screen, the station. The grid still reads by deadline across each row.

Checked the staff board and station display with fictional orders. At 1024 × 768 the neighboring one-line ticket’s action moved from 792 to 547 px down the screen beside the same nine-line ticket. Also checked mouse and emulated touch, including portrait and landscape phones. Next, check the buttons at the actual workstations.

All 85 suites selected by `npm test -- changed` for Cozinha and Pedidos passed after two retries. The unit tests needed a placeholder database URL for imports in the isolated checkout. The browser test now distinguishes the handoff confirmation from the message for an empty queue. The three keyboard-only cases skipped on phones passed on desktop. After joining the navigation counts, the unit, browser and nine affected live and WhatsApp suites passed again at the first try.

## Pedidos · handoff

2027-01-01, owner request. When an update moves an order under a finger, the affected rows ignore pointer taps for the same 400 ms as kitchen tickets. A successful **Finalizar pedido** briefly shows the order number without moving the queue. A refusal leaves the order available.

Checked with fictional orders by mouse and emulated phone and tablet touch. Two taps about 180 ms apart completed one order and a later tap completed the next. Next, check the timing on the restaurant’s touchscreens.

The **Pronto** count, waiting time and priority now follow food still in the restaurant. Trips in progress and settlements remain in **Todos** after kitchen work. Failed attempts keep their own warning. A returned order or an undone departure counts again from the recorded preparation time. Checked counts, order and settlement access on desktop and emulated phone, plus the order queue and kitchen flow unit tests.

## Entregas · selected orders

2027-01-01. Switching tabs clears the batch and courier. Searching or filtering keeps the selection and shows each order number with a removal button. Dispatchers must show or remove every hidden order before assigning the batch. A changed delivery loses its selection.

Desktop and emulated phone checks cover switching tabs, searching by number, filtering by courier, showing all, removing one order and sending only the remaining order.

Verification for both changes passed with `npm test -- changed` (52 suites), including the 24-order shift. Two unit files initially lacked `DATABASE_URL` at import in the fresh worktree. All 415 unit tests passed on retry with a local placeholder for imports. Tests that use PostgreSQL ran on isolated databases. Cash with change still takes three taps.

## Caixa and Entregas · payment checks

2027-01-01. Changing a split or going back to the full amount clears the cashier's confirmation. The checkbox names the amount being verified. Cash received and change stay beside the checkout action, including on the delivery terminal. The four standard methods fit on one row at cashier width.

Browser checks cover a change from half to full, typing another amount and keeping the cash figures visible on short screens. Physical screens and keyboards still need an on-site check.

## Release 0.9.43

Prepared on 2027-01-01 (owner request) with everything below down to Release 0.9.41. Three migrations, which only add columns and one table. The WhatsApp attendant, **Montar pedido** and **Consultar ESC/POS** stay off. Hourly copies are on from the start.

The full set passed on `0076597` (165 parts, 34 minutes). `update-recovery` failed once and passed alone: one test gave a new version 12 s to start, where the installer gives 5 minutes, most likely too little on a busy PC. It now gives 30 s, and the suite passed again.

0.9.42 was tagged and never published: the signing step loaded the database, which the build server does not have. The signature now has its own file (`server/releaseFile.ts`), and a unit test signs without a database. Affected suites ran again for 0.9.43.

Next: publish the tag, update the restaurant's computer, reinstall each print agent, then part A of [stage 2](docs/whatsapp-stage-2.md). Turning the attendant on needs the owner's separate yes.

## Montar pedido pelo WhatsApp

2026-12-31, owner request. In 0.9.43, off. A customer leaves a WhatsApp chat for the online store, choose there, and finish in either place.

- **Step 1, sessions:** migration `202612310020_whatsapp_store_session` only adds `WaStoreSession` and `OnlineOrder.startedInWhatsApp`. One open invitation in each chat, owned by the first browser that claims it, for two hours at most. A new one ends the one before. Items that come back or an order that is sent end it once, and repeats are recognized. Secrets are kept only as hashes. Restoring a copy or erasing a conversation leaves none that works, and orders stay.
- **Step 2, acceptance:** **Gestão → Loja online → Venda** has a second choice, for orders started in WhatsApp and finished in the store, off by default. It follows the order's own mark at submission, after an advance payment and after a restart. **Aceitar à mão por 1 hora** suspends both.

- **Step 3, private link:** **Montar pedido** answers with a link for one browser (`server/store/whatsapp.ts`, `store/linked.ts`). The page claims it by POST, so previews use nothing up. The outbox keeps the secret encrypted (migration `202612310030_whatsapp_sealed_link`, one column), and no screen, copy or log shows it. A forwarded link opened first by somebody else is theirs: accepted by the owner. Scanners that run the page's script would also use it up.

- **Steps 4 to 6, cart and both endings:** the linked store keeps its own cart, asks nothing of a signed-in account and never sees the phone or the notes of the chat. **Continuar no WhatsApp** gives the items back and the agent asks the next question, or shows the summary, without a message of the customer and without any model (`returnItems`, `goOn`). Items changed on both sides are shown for the customer to choose. **Finalizar aqui** is an ordinary order of the store with the chat's phone (`submitInvite`). Whichever ending comes first is the only one. Owner decisions of 2026-12-31: buttons after a return do not wait for the question about AI, only **Finalizar aqui** while the chat is closed, and neither ending overrides a person who has the chat.

- **Step 7, notices:** the chat tells that the order arrived, was accepted, refused or expired, and is ready or on its way. Each once, checked again when it leaves, and also while a person has the chat. No refunds.
- **Step 8, entry points:** **Permitir montar pedido na loja online**, off. Turned on, **Montar pedido** appears with the menu, when an order was not understood and after **Mudar pedido**. [How it works and its limits](docs/whatsapp-production.md#putting-an-order-together-in-the-store).

**Not checked:** a real phone changing between the browser and WhatsApp, the real provider and real payments. **Next, with the owner's yes:** a test with the owner's own number before any customer.

## History of online payments

2026-12-31, owner request. In 0.9.43, no migration, no change in how payments work. **Gestão → Pagamentos online** shows every Pix and card charged through Mercado Pago by the store, the Totem and WhatsApp, earlier ones included. [How it counts](docs/payments.md#history-of-online-payments).

- Period, situation, origin, method and search by order, customer or Mercado Pago number, with received, returned and net.
- Each payment has its numbers to copy, refunds and who approved them, other attempts, the history and the order.
- **Conferir no Mercado Pago** compares one payment and writes nothing. Refunds made on Mercado Pago's own site appear only there.
- **Pagamentos para devolver** also appears here, for whoever may refund.

Defaults of mine: seven days at first, who may open it, and leaving out card machines. Checked with fictional data and a stand-in of Mercado Pago, with mouse and emulated touch. **Not checked:** the button against the real Mercado Pago.

Possible next: Mercado Pago's real fees and deposits, and the card machines in the same list.

## WhatsApp: attendant accuracy, supervision and stages of the rollout

2026-12-31, owner request. In 0.9.43. Migration `202612310010_whatsapp_correction_kind` only adds a column. WhatsApp stays off, and nothing was sent, paid or connected.

- **Orders:** the server no longer drops a removal written after "retirada, pix", an add-on in a word it does not know, or what is asked of "os dois" and "os lanches". When the form and the words share removals out in another way, the customer says which is right.
- **Safety:** many more ways of telling what somebody cannot eat, that they paid or that the order is late call the team.
- **Questions:** prices, recipes, the total so far and the time are answered in the middle of an order, without the model. A change shows the order before the same question comes again.
- **Second reading:** tried once more when it fails, and whoever approves is told when it failed twice.
- **Approving:** an answer older than the customer's last message is refused. Beside the draft: what changed, what is missing, what is in doubt. Allergies come first in the queue.
- **Desempenho:** waits, questions, repeated questions, unconfirmed summaries, mistakes by type, and how each figure is counted. **Apontar erro do atendente** in a conversation.
- **Tests:** 407 new conversations on the restaurant's menu, two sets frozen before they were run. [Results and limits](docs/whatsapp-production.md#the-attendants-conversations-on-the-restaurants-menu).

**Third holdout, same day:** 169 conversations frozen before they were run, two of them repeated from the first set. No missed handoff in 31. Of 131 orders, 5 wrong without the second reading and none with it, plus one counted for an answer of the script. The 13 conversations with something wrong were fixed afterwards, with 26 variations of them added to the development set. The recorded real answers gave the same results as before.

**Fourth holdout, same day.** Independent measurement of `1d832e4`. Froze 164 new conversations in `8348266` after checking notation and duplicates. [Customer messages, outcomes and likely causes](docs/whatsapp-production.md#fourth-holdout-review). Both runs made 110 orders.

| Reading | Clean / wrong orders / missed handoffs, raw | Reviewed | Needless handoffs | Needless questions, raw → reviewed | Questions per order, raw → reviewed |
| --- | --- | --- | ---: | ---: | ---: |
| First only | 118 / 10 / 17 | 125 / 9 / 16 | 5 | 7 → 9 | 2.19 → 2.16 |
| With second | 125 / 1 / 17 | 131 / 1 / 16 | 5 | 7 → 10 | 2.29 → 2.25 |

**Fixed the same day** with general rules: subjects that call the team in `live/subjects.ts`, sentences nobody understood go to the team, one rule for the meats of each sandwich in both readings. The fourth holdout now has no wrong order and no missed handoff. The independent fifth sample below tests how far those fixes extend.

**Stage 1 failed both ways** when measured. Both missed the sesame reaction and sodium restriction and made two single-patty X-tudos in place of doubles. Model and second reading simulated. No fixes or external calls. The three selected suites passed, including 407 unit tests, with known failures listed in the integration test. Raw JSON stays under ignored `app/data/wa-attendant/`.

Defaults of mine: the words that call the team, allergies first, the types of mistake, the figures and every number of the [stages](docs/whatsapp-production.md#stages-of-the-rollout).

**Fifth holdout, 2026-12-31. Stage 1 failed both ways.** On `75d97ca`, froze and measured [187 fictional conversations](app/tests/whatsapp-attendant-holdout-5.ts) in `c90473b` before inspecting the implementation. Validated orders and incomplete forms, with no matching conversations or individual messages in development or the earlier reserves. [Every failure, transfer reason and comparison with the fourth set](docs/whatsapp-production.md#fifth-holdout-review). Both runs made 108 orders and missed the same 8 of 50 required transfers including possible contamination of bread and pizza. Seven offered a human button.

| Reading | Clean / wrong orders / missed handoffs, raw | Reviewed | Needless handoffs, raw → reviewed | Needless questions, raw → reviewed | Questions per order, raw → reviewed |
| --- | --- | --- | --- | --- | --- |
| First only | 149 / 9 / 8 | 150 / 9 / 8 | 5 → 4 | 18 → 20 | 2.30 → 2.31 |
| With second | 155 / 0 / 8 | 156 / 0 / 8 | 5 → 4 | 18 → 20 | 2.39 → 2.40 |

The simulated model understands the intended order. With a perfect second reading, customers chose the right alternative nine times. Three errors involved an ambiguous extra and a scripted reply. One contactless question warranted a person. Raw files stay in ignored `app/data/wa-attendant/reserva5-c90473b{,-second}.json`. The three selected suites passed with known faults recorded, including 409 unit tests. No agent changes, provider calls or release. Next, address food safety transfers, the other misses and order errors before another independent sample.

**The real model on the fifth holdout**, approved up to US$ 0.20 and spent US$ 0.0332: 2 wrong orders of 105 with both readings, 19 of 106 without the second, 45 of 50 handoffs made. The model read 84 of 94 first messages right, and the server's own reading spoiled or questioned 20 of those. When both readings of the model agree they were right in 820 of 823 orders of four samples. [Details](docs/whatsapp-production.md#the-real-model-on-the-fifth-holdout). **Built the same day** (owner request): two readings that agree decide the order, and a summary nobody could read twice waits for a person in any mode. On the recorded answers, 1 wrong order of 105 instead of 2 and 15 needless questions instead of 27. Not measured on new conversations. **The model also says why a person is needed** (owner request, same day): health, food, delivery, payment, cancel or person, after the fixed words. **Asked of the real model on the fifth set again**, approved up to US$ 0.10 and spent US$ 0.0372: 1 wrong order of 107, all 50 who needed a person reached one (45 before), 5 called for nothing (7), 11 needless questions (27). The set is not unseen any more. **The real model on the sixth set**, by another author and never seen, approved up to US$ 0.10 and spent US$ 0.0366: 2 wrong orders of 133, all 56 who needed a person reached one, the 18 about health or unsafe food included, 5 called for nothing, 8 needless questions. **Stage 1 did not pass.** In both wrong orders the first reading was right. No agent changes. [Details](docs/whatsapp-production.md#the-real-model-on-the-sixth-holdout). **Changed the same day** (owner request): when the server and the second reading agree and the first does not, both orders are shown, and so are two readings that differ where the server has a doubt. Corrected "igual, mas sem esse extra", "retirar no balcão", a question that did not say which sandwich, and praise taken for a complaint. On the recorded answers: 0 wrong orders in the fifth and sixth sets (1 and 2 before), none called for nothing in the sixth (5), no order changed in 2,295 older conversations, and 13 more comparisons in 1,795 of them. **The real model on the seventh set**, by another author and never seen, approved up to US$ 0.10 and spent US$ 0.0591: 3 wrong orders of 219, all 71 who needed a person reached one, 28 of them about health or unsafe food, 3 called for nothing, 26 needless questions. **Stage 1 did not pass**, and the rate is that of the sixth set. No agent changes. [Details](docs/whatsapp-production.md#the-real-model-on-the-seventh-holdout). **Corrected the same day** (owner request): two readings that agree settle more of the server's own doubts, an item named in the message is never swapped, and the other causes. On the recorded answers: 0 wrong of 219, 12 needless questions instead of 26, nobody called for nothing, and nothing changed in 2,295 older conversations. Not measured on new ones. **Stage 1 now allows up to 2% of wrong orders** (owner decision, same day), with no missed message about health or unsafe food, [judged on a set not yet written](docs/whatsapp-production.md#the-limit-of-stage-1). **The real model on the eighth set**, by another author and never seen, approved up to US$ 0.10 and spent US$ 0.0632: 4 wrong orders of 229 (1.7%), all 72 who needed a person reached one, the 30 about health or unsafe food included, 7 called for nothing, 19 needless questions. **Stage 1 passed.** The model had the four right and the server spoiled them, three times in `another` of `second.ts`. No agent changes. [Details](docs/whatsapp-production.md#the-real-model-on-the-eighth-holdout). **Corrected the same day** (owner request): what both readings wrote is never changed in silence, no option is shown empty, and "no lugar da outra" is no address. On the recorded answers: 0 wrong of 230, and nothing changed in 2,295 older conversations. Not measured on new ones. Next: the owner's items of the go or no-go list, [written as steps](docs/whatsapp-stage-2.md), a release, since 0.9.41 is older than this attendant, and the owner's yes for stage 2.

Any paid run or pilot still needs the owner's approval.

## Faster order entry

2026-12-31, owner request. In 0.9.43, no migration, no change in prices, payments or stock. Novo pedido, corrections and WhatsApp orders share it. What each order costs before and after is in [docs/order-entry.md](docs/order-entry.md).

- A product with one choice left shows its options beside it, so a can goes in with its flavour in one tap. Pizzas show **Meio a meio**. Pizza add-ons and the removals inside combos are open.
- **Separar 1** takes one unit out of several. **Voltar ao padrão** clears an item and keeps its flavour. **Desfazer** undoes both a removal and that.
- The search accepts plurals, misspelt words and "2x coca". A new delivery starts with the cursor in **Telefone** on a computer.
- **Repetir** shows each order's changes, what is out and new prices, and adds the order made most often. A phone shared by several people used to offer the first one's orders. Now nothing is offered until somebody is chosen.
- With a large menu and a long order, a letter or a tap answers in about half the time. A second tap in the same place within 0.3 s no longer changes the new item on a phone.
- Suggested combinations leave out what the menu already adds in one tap.

The complex orders of the ten asked for cost 11 to 22% fewer taps, and 0.3 s, twelve options and two latest orders plus the usual one are defaults of mine. Six of the ten had no tap to spare. The 103 suites selected by `npm test -- changed` passed, two after a correction: the test of suggested combinations expected a can with its flavour, and a unit test needs `DATABASE_URL`, which a worktree does not have. One desktop group retried because port 30313 was busy. Checked with fictional data, a mouse, a keyboard and emulated touch, not on the restaurant's screens. Next: [the checks on site](ON-SITE-CHECKS.md#order-entry).

## Update reliability and automatic return

2026-12-31, owner request. In 0.9.43, no migration. **Gestão → Dados** shows the version in use, each stage with its share, and after a failure why, whether orders and payments are safe and what to do. The result survives restarts, and Diagnóstico repeats it. The [audit](docs/reliability-audit.md#updates-reviewed-again-on-2026-12-31) lists what was found.

- A new version proves itself before it takes orders, prints or sends. Going back repeats and loses nothing.
- Orders recorded after an update are kept, in place when the previous version can read them, otherwise in a database put aside.
- Slow starts are waited for, one failed start is tried again, and tidying up never undoes an update.
- Downloads go on from where they stopped. With orders or charges in progress the installation waits for **Instalar agora**.

The waits, the number of tries, what counts as in progress and the texts are defaults of mine. The protections of the installer and the new version work from the first update to this version. Those of the download and the screens work from the one after it.

All 42 suites selected by `npm test -- changed` passed. One desktop group retried because port 30313 was busy. Checked with fictional data, the packaged programs and a stand-in for Windows Services. The PrimosTeste setups compile. On 2026-12-31 `installer.ps1` and `updates.ps1` passed on real Windows services of the development PC, with `PrimosTeste`. The first try of the second one found that another update could start while the last download was being removed, which is fixed. The interruption there ends every program at once. A real power cut was not tried. Next: [the power, network and order checks on a test PC](ON-SITE-CHECKS.md#installation-and-recovery-milestones-14-30-54-55).

## Printer reliability and monitoring

2026-12-31, owner request. In 0.9.43, no migration. **Gestão → Impressoras** now offers **Consultar ESC/POS** for network printers with DLE EOT 4. It defaults off. Primos checks enabled sensors about every 30 seconds and before sending each slip. Low paper warns. No paper or no valid answer stops that attempt before any ticket bytes leave, allowing the existing retries and backup. A lost connection after sending starts still requires paper inspection.

**Conectar computador** offers **Ao ligar o PC** for a machine-wide queue, with an administrator installing a Local Service startup task, or **Ao entrar no Windows** for a user queue. New computers default to boot and reinstalls retain the reported mode. Connected older agents prompt **Reinstalar**. Agent v2 reports startup mode and whether Windows listed the queues. **Diagnóstico** groups equipment and slip problems in one warning that opens **Impressoras**. See [printer setup](docs/using-primos.md).

All 38 suites selected by `npm test -- changed` passed with fictional data, including `print-safety`, Windows PowerShell in temporary folders, a simulated TCP printer, desktop mouse and emulated phone touch. The browser fixtures passed after updating the grouped warning expectations. One desktop group retried on another port after 30313 was busy. Windows accepted the task definition in memory. No task was registered and no restaurant settings changed.

Next on site, update the server first and reinstall each agent. [Check the actual printers](ON-SITE-CHECKS.md#by-equipment), especially P4, P7 and P9. Test printing before sign-in after reboot and the paper sensor on each model. A status reading never proves that a slip came out.

## Hourly backups and recovery on another computer

2026-12-31, owner request. In 0.9.43, no migration. **Gestão → Dados → Cópias a cada hora** offers all day, one daily window including overnight shifts, or daily only. Defaults chosen here are all day on non-demo installations, a check every minute, an extra copy at closing and 24 hourly copies kept separately from the existing history. The daily copy and weekly rehearsal continue. A damaged schedule raises a warning and keeps daily backups.

Hourly copies use the configured encrypted destination and read-back check. The path stays on the server and must be re-entered when editing. A full restore from an imported file requires the operator to confirm a single server. Primos cannot detect a second PC coming online. The first backup after replacement protects the recovered database before sending anything else.

Checked with fictional data. The 28 suites selected by `npm test -- changed` passed, including retries after updating the help expectations, copying the local map bundle into the worktree and a collision on test port 30313. After the additional protection against sending pre-restore data and a layout adjustment, `data`, `recovery`, `crash`, `health`, `live:data` and `live:health` passed. The phone health test needed another port on retry. The replacement was a second server process and database. Chromium used a mouse and emulated touch.

Next on site: verify the external folder and free space, run through closing, then [recover on an isolated second PC](docs/recuperacao.md#recuperação-em-outro-computador). No restaurant data or settings changed.

## Release 0.9.41

Prepared on 2026-12-30 (owner request) with the drawings of combos below. No migration, and nothing turns itself on.

The full test set was stopped before it ended and skipped (owner decision). The suites the change affects passed before it was merged.

Next: publish the tag, then update the restaurant's computer and look at its own combos in the store.

**Full test set** (owner request, `--low`, 2026-12-30, 68 min): it began on dee6fc0 (0.9.40 and a change of tests), and 0.9.41 was merged into the same folder 20 minutes later, so its last parts ran on that. 158 of 161 parts passed the first time.

- `whatsapp-answers` still expected the first question of before 0.9.40. Only the test was wrong. Corrected, and it passed.
- `shift` found port 30318 taken by a server left from another test run that was stopped. It passed alone.
- `package` ran nothing, since the version changed after the package was built. Built again and run for 0.9.41: all 9 checks passed.

## Online store: drawings of combos

Fixed on 2026-12-30 (owner request), in 0.9.41, no migration. Also on the Totem, which shows the same menu.

- A combo is one picture, with its items close together at a size that can be seen, on a wide card where **+** no longer covers the last one. Before, each item had an equal narrow column.
- Two of a product are drawn twice, and a third product or more no longer disappears.
- A combo whose name has a word such as "batata" or "lata" is drawn with everything it takes, not only as that. Gestão calls this **Itens do combo**. A drawing chosen by a manager still wins.

The arrangement, sizes and limits (four of each, six in all) are defaults of mine. Checked in Chromium with a mouse and emulated touch, not on a physical phone.

## Release 0.9.40

Prepared on 2026-12-30 (owner request) with everything below down to 0.9.39: the WhatsApp conversation that fits the screen, replies nobody missed, warnings kept, payments that ask before ending, answers changed before approving, ready answers, who has each chat and the next one, what the agent says when something ran out, and a first question that only says "atendente virtual", without OpenAI or artificial intelligence (owner decision). One migration, `202612300030_whatsapp_answers`, which only adds a table. Nothing turns itself on.

The full test set was skipped (owner decision). The suites each change affects passed before it was merged, and those that check the shorter first question passed after publishing. Only their expected sentences had to change.

Next: publish the tag, then update the restaurant's computer. Try WhatsApp first with only the owner's number and the team approving each answer.

## WhatsApp: next conversation

Done on 2026-12-30 (owner request), in 0.9.40, no migration. **Próxima conversa** shows the name and wait of whoever waits longest, once the open chat has nothing waiting for the team, and opens it without taking it. It leaves out the chats a colleague has. When it shows and what it leaves out are defaults of mine. Checked in Chrome with a mouse and emulated touch. Not tried with real customers.

## WhatsApp: ready answers while replying, and who has the chat

Done on 2026-12-30 (owner request), in 0.9.40, no migration.

- **Respostas prontas** beside the reply puts one of the team's answers in the field, to read and change before sending. One that matches the customer's last message comes first. The button only shows while some answer is on.
- A chat the agent has is blue with a robot, in the list, over the conversation and in its messages. Yours is green, one nobody took is yellow, and a colleague's is grey with their name. With the agent stopped or off, no chat shows as attended by it.

The colours and the order are defaults of mine. Checked in Chrome with a mouse and emulated touch. Not tried with real customers.

## WhatsApp: changing an answer before approving it

Done on 2026-12-30 (owner request), in 0.9.40, no migration.

- With **A equipe aprova cada resposta**, **Mudar resposta** opens the agent's text below the conversation. It goes out with the same buttons, and the agent stays in the chat.
- Order summaries, the question and the notice about AI, and questions about a place or a reading of the order have no such button. A new or changed price is refused.
- If the customer writes meanwhile and the answer is replaced, what was written stays and may be used as the team's own answer.

Which answers are fixed and the 1,000 characters are defaults of mine. Checked in Chrome with a mouse and emulated touch. Not tried with real customers.

## WhatsApp: replies, warnings, payments and the size of the conversation

Done on 2026-12-30 (owner request, joining a review by Codex and one by Claude), in 0.9.40, no migration.

- **Replies:** a customer who writes back after the team answered waits again, in **Precisam da equipe** and in the alert of the other screens. Only a goodbye does not. **Mais opções → Não precisa responder** ends the wait. Before, nobody was told.
- **Warnings:** taking a chat no longer erases why the team was called. Allergies, complaints, cancellations and payments stay at the top in the customer's own words, also while the order is corrected and in its review, until the order is made.
- **Payments:** taking, answering, passing on, muting or discarding asks first while the customer pays, and the server refuses whoever was not told.
- **Screen:** the conversation ends with the screen, with the field to answer always in view, and only the messages scroll. Transfer, mute and history are in **Mais opções**. The day and the author are said once.

Defaults of mine: which reasons are warnings and when they end, chats answered on the phone ring nowhere, and a taken chat rings until answered.

Checked in Chrome with a mouse and emulated touch from 320 to 1366 px. Not tried on a physical phone, with the keyboard of an iPhone or with real customers.

## WhatsApp: what ran out

Fixed on 2026-12-30 (owner request), in 0.9.40, no migration.

- **Add-ons:** asking for one that ran out used to leave the burger out too, and a "não" then started the order again. Now the item stays without it, and the customer hears which one ran out and what else there is, also when the model leaves it out by itself. One already in the order that runs out is taken off and told, with a new summary to confirm. Before, asking to take it off repeated the same question.
- **Flavours:** the customer hears which one ran out and which there are, also of a half. One that ran out is no longer offered in the question about two flavours.
- **Ingredients:** the summary says "Hoje sem …, em falta" once, and not beside "Sem …".
- `whatsapp-stock` covers these, a product that ran out, and an ingredient or add-on that runs out between the summary and the confirmation.

The model was not asked: its answers in the tests are written by hand, including the ones where it forgets or mistakes the item.

Checked with every suite of `npm test -- changed`. Not tried with real customers.

## WhatsApp: ready answers for common questions

Done on 2026-12-30 (owner request), in 0.9.40. Migration `202612300030_whatsapp_answers` only adds a table.

- **WhatsApp → Mensagens → Respostas prontas:** the team writes a subject, the words customers use and the answer, and can turn each one off. **Testar pergunta** says what a customer would get.
- Found without the model and without its cost, also before the question about AI. Every word has to be known, or the message is read as before. Beside an order, only the question is taken out.
- Allergies and complaints go to the team first. A phrase of the menu, one the agent already answers or one of another answer is refused.

Defaults of mine: 30 answers on, 12 phrases each, 500 characters, no prices, and no question at the end. The words around a question are a fixed list in `src/whatsapp/answers.ts`. Checked with every suite of `npm test -- changed`, with a mouse and emulated touch. Not tried with real customers.

## Release 0.9.39

Prepared on 2026-12-30 (owner request) with the messages of the WhatsApp agent that the team can read and change. One migration, which only adds a table. Until somebody changes a text, the agent writes as before.

Published on 2026-12-30. The full set passed (22 min); restoring a copy on the emulated phone ran out of its 20 s once, with the computer busy, and passed alone. It now has 60 s.

Next: update the restaurant's computer. What 0.9.38 left to do there still stands.

## WhatsApp messages the team can change

Done on 2026-12-30 (owner request), in 0.9.39. Migration `202612300020_whatsapp_texts` only adds a table.

- **WhatsApp → Mensagens** lists every message of the agent by moment, with fictional data, for whoever may control the agent.
- 21 texts can be changed, with a preview, the history and a way back to the original. The agent and the restaurant can have a name in the introduction.
- Prices, payments, refunds, allergies, the question about AI and the buttons stay fixed.
- The agent recognises the question about AI and its greeting by their key, so a change in the middle of a conversation loses nothing.

Defaults of mine: which texts can be changed, 300 characters, 40 for names, no prices in them, and 10 changes shown. The real provider was not contacted.

Checked with every suite of `npm test -- changed`, with a mouse and emulated touch, not on a physical phone. `data` failed first because its list of tables for an older copy lacked the new one, and passed once corrected.

## Release 0.9.38

Prepared on 2026-12-30 (owner request) with the reliability audit, customer retention and suggestions, and the WhatsApp fixes made after 0.9.37. No migration. Suggestions in Novo pedido stay off until a manager turns them on.

The full set ran on the commit that raised the version (24 min). Two parts failed once and passed alone. Both causes were in the tests, which were corrected and ran again:

- `option-prices` opened an order before the new prices had reached the screen. Primos asked to update the order, as it should.
- `package-recovery` killed the database's children first, so it was starting others as it died, and one stayed frozen, holding its files. Now only the database's main program is killed.

Known limit: a child frozen like that would keep the restaurant's database closed until the computer restarts. It needs the database to be killed just as it opens a connection, and did not happen in 25 tries.

Next: update the restaurant's computer, run the installer again on each computer with the print agent, and do the [physical checks by equipment](ON-SITE-CHECKS.md#by-equipment).

## Reliability audit and recovery

Done on 2026-12-30 (owner request). In 0.9.38. No migration. Findings, measurements and what is still open: [docs/reliability-audit.md](docs/reliability-audit.md).

- **Start:** Primos notices when its database ends and opens again, survives a damaged `config.json`, and takes another port when its own is lost meanwhile. The package tests no longer share ports with each other or with the installed Primos.
- **Updates:** one starts only with room to return to the previous version, and a failed start of the service is tried again by Windows.
- **Other screens:** a damaged key or a busy port no longer closes their address.
- **Money and orders:** two partial refunds of an online payment are both sent, a rush no longer refuses orders, an online request saved just before a crash is accepted, and a form repeated after a lost answer counts once also after a reload.
- **Slips:** on paper, a paused printer keeps them and Pedidos warns; a correction replaces one in doubt; a virtual printer is no backup for paper; and a crash no longer holds a printer for two minutes. Computers with the print agent need its installer run again.
- **Screens:** they reconnect when a tablet wakes, one that cannot open leaves the others working, and a lost answer in the kitchen no longer invites a second tap.
- **Copies:** **Proteção dos dados** and Diagnóstico say what failed and what to do, also after a restart. The rehearsal compares every row, **Testar cópia externa** opens the file with its password, and a restore cut in the middle is undone.
- **Tests:** `crash`, `recovery`, `endurance`, `print-safety` and `script:outage`. A shift of 1,000 orders with three crashes ends with exact totals.
- **Guides:** [what to do when something stops](docs/recuperacao.md) and [an emergency sheet](docs/emergencia.md) to print, both in Portuguese.

Defaults of mine: 8 seconds in line and 16 connections, 500 MB kept free before a copy, 3 minutes for repeating a form, a warning after 10 days without a rehearsal, and 1 to 3 GB of room for an update.

Next: the [physical checks by equipment](ON-SITE-CHECKS.md#by-equipment), starting with the printer and the restore on a second computer.

**Lost slips with kitchen screens** (owner decision, same day): Pedidos and Entregas show **Não imprimiu** and **Confira se saiu no papel** to whoever follows orders, not only when the kitchen is on paper.

## Release 0.9.37

Prepared on 2026-12-30 (owner request) with everything below down to 0.9.36: printing, the iFood commission, profitability, the kitchen's warnings and the WhatsApp changes. Two migrations, `202612290020_whatsapp_waiting_since` and `202612300010_channel_fee`, which only add. Nothing turns itself on.

The full set ran on the commit that raised the version (24 min). What failed was corrected, and only the suites that failed or that the corrections could affect ran again. All passed.

- **Fixed in Primos:** after several failed tries, a tunnel that had just been set up could show **Sem conexão com a Cloudflare** for some seconds although it was connecting.
- **Fixed in the tests:** `paper-kitchen` expected the couriers as buttons, but earlier tests in the same group had left more than six, which are a list. `package` had 180 seconds, too few on a busy computer.
- `package-recovery` failed now and then beside `package`. Fixed on 2026-12-30, below.

Next: update the restaurant's computer, run the installer again on each computer with the print agent, and do the first real print with [ON-SITE-CHECKS.md](ON-SITE-CHECKS.md).

## Printing: five fixes before the first real printer

Fixed on 2026-12-30 (owner request, after a review). In 0.9.37. No migration.

- **USB on the server:** Windows blocks scripts by default, so on another PC no slip would print. The server now allows its own script.
- **Failures before printing** (blocked script, stopped print service) are confirmed failures, with retries and the backup printer. They used to ask to check the paper. The script now says when it starts printing.
- **Paused, out of paper, open or in error** in Windows is a failure instead of **Enviado**.
- **Network printers** print "½" as "1/2", and dashes and quotes, instead of "?".
- **Old slips:** after 30 minutes in the queue a slip becomes a failure to decide on. Slips held by a paused printer show as a problem. The 30 minutes are mine.

Computers with the print agent need their installer downloaded and run again. No physical printer was used.

**Table on the packing slip** (owner request, same day): for orders eaten in and pickups, the packing slip shows the table or name typed in the order. With **Só comandas**, changing it prints a new packing slip. Showing it only to whoever packs is mine.

**Larger order number** (owner request, same day): on every slip the number has its own line, twice the size of normal letters, or half as large again with **Grande**. A computer with an older print agent prints that line in the usual size until its installer is run again.

**Layout of every slip** (owner request, same day), in `app/server/printing/layout.ts`: sections with lines between them, short times without seconds, values at the right edge, and long lines that continue under their own text. Items, notes, the deadline and totals are bold; the number, the table and CANCELADO use the largest letters. Station slips no longer say PRIMOS. A computer with an older print agent prints the same lines without bold or large letters. The choices are mine.

Next: the first real printer, with the checks in ON-SITE-CHECKS.md.

## Customer retention, opportunities and suggestions

Done on 2026-12-30 (owner request). In 0.9.38. No migration. Rules in [docs/crm.md](docs/crm.md#usual-interval-of-each-customer).

- **Clientes → Indicadores:** 30 days by default, **Precisam de atenção hoje**, **Segunda compra**, **Momentos** and **Valor**. Figures open their customers, and the list shows how often each one buys.
- **Oportunidades:** products bought together, orders without a common side, combos, add-ons and weak weekdays, with simulations.
- **Novo pedido:** up to three suggestions, **off** until a manager turns them on.
- **Profile:** a purchase summary. **Fidelidade → Resultados**, **Públicos sugeridos** in Campanhas, and what customers did after each offer.
- **Gestão → Hoje:** customers and opportunities, for whoever sees customer figures.
- Without permission to open customers, the preview of a segment no longer shows sample names.

Nothing is sent, published, priced or given by itself. Defaults of mine: every threshold in the docs, the 180 days, the price limit of twice the first product, and who may turn suggestions on.

Known limits: associations, not causes; the store keeps its simpler suggestions; whether customers accept what the cashier offers is not measured; suggestions do not use what a customer bought before.

Next worth doing, not started: use the same rules in the store, and count how often a suggestion is accepted.

Verified on 2026-12-30 with fictional data: the 98 suites `npm test -- changed` picked, and the financial, flavour, packaging and channel price suites. The new screens at 1366, 1024, 390 and 844 px, with mouse, keyboard and emulated touch (`script:crm-intelligence`). Not tried on physical devices or with the restaurant's data.

## WhatsApp agent: comparing models

Paid run on 2026-12-30, approved by the owner up to US$ 2; US$ 1.14 counted, part of it set aside for calls that were cut off. `app/scripts/whatsapp-compare.mjs` asked the same 663 written conversations of three setups on the same server code: sample 17 whole, and the 63 of samples 14 to 16 that went wrong then. The agent was not changed and still uses Luna.

| Setup | Right | Wrong orders | Questions | Fixed / broke | By chance | US$ for the 663 |
| --- | --- | --- | --- | --- | --- | --- |
| Luna, as today | 658 | 1 | 1356 | | | 0.094 |
| Luna, thinking a little (`low`) | 662 | 0 | 1351 | 4 / 0 | 13% | 0.101 |
| GPT-6.1 Terra | 661 | 0 | 1346 | 5 / 2 | 45% | 0.812 |

- No difference is proven: too few mistakes are left. Terra costs about nine times as much and shows no gain over Luna thinking a little.
- Luna's five: `14:nov-204` (added a Família to the Gigante instead of changing it, shown in the summary), `15:sem-22` (a complaint not handed over), `17:nov-261` and `17:nov-438` ("pra beber ou acompanhar" with one named item), `17:nov-370` ("outro x-duplo"). Luna thinking a little missed only `17:nov-438`. Terra called the team when asked for the restaurant's address (`14:sem-30`, `17:nov-59`).
- Limits: the server's rules were written after Luna's mistakes on these same samples, which favours Luna. The conversations are written, not real customers'. The options lookup is off, as in the real agent.
- **The response times of this run are not valid.** Eight conversations ran at once, and the calls waited for each other. Two calls of Terra passed the 20 s limit, but neither caused its mistakes.

**Found, and fixed below:** simultaneous model calls waited for each other.

### Luna and Luna thinking a little, measured again

Second paid run on 2026-12-30, approved by the owner up to US$ 1; US$ 0.20 spent. The same 663 conversations, eight at once, with the calls side by side and the two setups taking turns. The agent was not changed.

| Setup | Right | Wrong orders | First reading, median / 95% | Customer waits, median / 95% | US$ |
| --- | --- | --- | --- | --- | --- |
| Luna, as today | 658 | 1 | 1.3 / 2.1 s | 1.5 / 3.0 s | 0.094 |
| Luna, thinking a little | 661 | 1 | 1.4 / 3.1 s | 1.7 / 3.5 s | 0.102 |

- The wait counts only messages that needed the model, with WhatsApp simulated. No call failed or passed 10 s.
- Both runs together: Luna went wrong 10 times in 1326, thinking a little 3. Not proven: 9 fixed and 2 broke happens by chance 7% of the time, the conversations are the same in both runs, and the 63 of samples 14 to 16 were chosen because Luna had gone wrong. On sample 17 alone it is 5 and 2, or 45%.
- Luna's mistakes were mostly different ones in each run, so they come and go with the same words.
- Mistakes the server let through, for either setup: "pizza família de atum sem cebola e uma coca lata" became only the Coca, without a question (`17:nov-396`, thinking a little; fixed, below); "aumenta pra três" repeated the same summary (`17:nov-523`, Luna; fixed, below); "não mandaram o guaraná" was taken for a product that is not on the menu, instead of a complaint (`15:sem-9`, Luna; fixed, below).
- Recordings: this run is in `app/data/wa-compare-second`, the first in `app/data/wa-compare-first`.

### Turned on in the agent

The agent's first reading now thinks a little (owner decision, 2026-12-30). In 0.9.38. No migration. A test checks that the comparison tool and the agent send the same requests. The second reading went from `low` to `medium` the same day (owner request), was measured without gain, below, and went back to `low` with room for 3,000 tokens (owner decision). In the comparison tool, `luna` is the agent without thinking in the first reading, `luna-low` the agent of today and `luna-medium` the second reading at `medium`. Not tried with real customers. The three mistakes the server let through, above, are fixed.

### The second reading at `medium`

Third paid run on 2026-12-30, approved by the owner up to US$ 1; US$ 0.23 spent. The same 663 conversations, the first reading at `low` in both, taking turns.

| Second reading | Right | Wrong orders | Questions | The reading, median / 95% | Wait for a summary, median / 95% | US$ |
| --- | --- | --- | --- | --- | --- | --- |
| `low` | 661 | 0 | 1354 | 1.0 / 1.6 s | 1.1 / 2.7 s | 0.103 |
| `medium` | 659 | 0 | 1372 | 1.5 / 3.1 s | 1.6 / 3.3 s | 0.127 |

- No gain was seen: `medium` fixed 2 conversations and broke 4, which happens by chance 69% of the time. It costs 24% more and adds about half a second before a summary. A small gain could still be hidden, with so few mistakes left.
- At `low` it thought in 3% of the calls, at `medium` in all of them, 571 tokens at most. Every call was answered, none above 6 s and none out of room.
- With the first reading at `low`, the three runs got 662, 661 and 661 right with the second one at `low`.
- Recordings in `app/data/wa-compare`.

### A doubt is no longer dropped

Fixed on 2026-12-30 (owner request), in 0.9.38, no migration. The form had only a doubt about the pizza, and the second reading named it without its flavour. `another` answered the same for "the same order" and "cannot be used", so the doubt went away. Now they are apart: a reading that cannot be used settles nothing, a forgotten flavour comes from the customer's own words when there is only one pizza, and a product of the menu that both readings left out is still asked. It enters only with the customer's yes. Of something not on the menu, the doubt still goes away when both readings agree, as before.

- Replay of four recordings, 2652 conversations, no model asked: 2 changed, both from wrong to right (`17:nov-396` and `17:nov-93`), 2 more questions in all.

### Corrections after a summary

Fixed on 2026-12-30 (owner request), in 0.9.38, no migration. `change.ts` already read "aumenta pra três" without the model, but not right after a price, since "mais um" may then be of what was asked about. The prices of the summary counted as that, so such corrections went to the model, which once put the three in the meats. Only what comes before the summary counts now (`beforeSummary`). When the message does reach the model, such as "aumenta o x-tudo pra três", and its form leaves the item as it was, the customer is asked how many they want in all.

- Replay of the same 2652 conversations, no model asked: `17:nov-523` went from wrong to right and none got worse. 35 fewer questions, since "não precisa mais do ovo" after a summary is no longer asked again, and 1352 calls of the model instead of 1504.

### What never came goes to the team

Fixed on 2026-12-30 (owner request), in 0.9.38, no migration. "Não mandaram", "não veio", "não trouxeram" and the like now go to the team before the model is asked (`neverCame` in `inbox.ts`), except about what the agent sends itself, such as the menu or a code. Before, a form that read an item in it would have made an order. When the form takes a whole complaint for a product nobody sells, and nothing is in the draft, it goes to the team too. With a draft open, "não mandaram" is still read by the model, and "faltou a guaravita" is still one more item.

- Replay of the same 2652 conversations, no model asked: only `15:sem-9` changed, from wrong to right. With the three fixes, Luna without thinking goes from 658 to 660 right of 663, and each of the two recordings of the agent's present settings that had 661 goes to 662; the third stays at 662. These rules were written from mistakes in these samples, so this is no measure of new conversations.

## WhatsApp: model calls side by side

Fixed on 2026-12-30 (owner request). In 0.9.38. No migration.

- With Node 26.4.0, simultaneous `fetch` POSTs on an open HTTP/2 connection go one after another. The agent answers up to four chats at once, so a customer could wait for the answers of the others, and a call could pass the 20 s limit.
- Calls to the model now go through `callApart` (`live/apart.ts`): one HTTP/1.1 connection each, closed after the answer. A connection kept open could be closed by the other side just as a call goes out, and that call may be charged without an answer. The price is one new connection for each call.
- Messages to customers were not affected: they already go out one at a time. The comparison tool uses the same calls as the agent.

Verified with a local HTTP/2 server that answers in 1 s, on open connections: four calls took 1, 2, 3 and 4 s before, and all about 1 s now. With OpenAI, eight conversations at once, Luna's first reading went from 8.6 s to 1.3 s (median, the two paid runs of the comparison). Not tried with real customers. The 35 suites `npm test -- changed` picked passed; `live:settings` first failed because the worktree had no map files, and passed with them.

## iFood commission

Done on 2026-12-30 (owner request), in 0.9.37. Migration `202612300010_channel_fee` adds one empty table. Rules in [docs/financial-architecture.md](docs/financial-architecture.md#product-profitability).

- **Financeiro → Configurações → Comissão do iFood**: percentage, the day it starts, and whether the delivery fee counts. Older sales keep the rate of their time.
- It comes off iFood sales in **Canais e pedidos**, in each product and in the files, after the gross contribution. The price-below-cost alert and **Simular preço** use it too, there only for whoever sees results.
- It never enters the DRE. The real iFood bill goes in Contas, category Comissão de aplicativos.

Until the owner registers the percentage, the screens say that it is missing. Not covered: the fee iFood charges for payments in its app, which can be the fee of a payment method, its monthly fee, and orders paid online, which are outside revenue. What iFood charges the commission on was not confirmed in public sources, so the manager chooses it.

Verified on 2026-12-30 with fictional data: the suites `npm test -- changed` picked, with emulated touch and mouse. `live desktop 1` failed once under load, in `promotions`, and passed when run again; the cause was not found. Other groups failed to start once, because the server timed out or the port was taken, and then passed. Not tried on physical devices or with the restaurant's data.

## WhatsApp: one sandwich's removals on another

Fixed on 2026-12-30 (owner report, order #1129 of 2026-12-29). In 0.9.37. No migration.

- "Sem milho, ervilha e cebola" of the second hot dog also went on the first, and the summary showed it. When the model put it on both, the server noticed only if the words could be split by item. Without quantities, with "um… o outro…" after other items, or when one more was asked for later, it passed.
- `eachItsOwn` (`live/cart.ts`) now gives each unit only what its own words take off, and leaves the one already in the order alone. It does nothing when the customer speaks of all of them ("os dois", "também", "igual").
- What is said of two of the same sandwich stays on both (`ofThePair`): "dois cachorros sem milho, um sem ervilha" lost the milho of the second, and "2 cachorros e 2 cocas, os dois sem milho" that of the first.

The customer's original messages were not seen, so the exact wording is inferred from the summary and the owner's correction. The real model was not called.

Known limits: the second reading may still offer an option with a repeated item, which the customer refuses.

## Product profitability, purchase prices and the price simulator

Done on 2026-12-29 (owner request). No migration. In 0.9.37. How it is calculated: [docs/financial-architecture.md](docs/financial-architecture.md#product-profitability).

- **Rentabilidade** now has **Precisam de atenção**, **Produtos**, **Cardápio** and **Canais e pedidos**. A product opens with the ingredients behind its cost, each channel, and apart from them today's recipe.
- **Simular preço** there and in **Estoque → Custos**. Nothing is saved.
- **Custos e CMV** has **Preços de compra**, instead of **Aumentos**, and **Perdas**.
- **Gestão → Hoje** and the Resumo show 30 days of profitability, for whoever sees costs and results.
- Six more files in **Relatórios**.
- **Fixed:** an ingredient with a cost of zero, or a product without a recipe, counted as free and showed a margin too high. A purchase delivered in two trips compared its price with itself. One product without a cost hid the margin of all of them.

Defaults of mine: 30-day window, 5 points for a falling margin, 10 units, 60% of the category's average, 10% for packaging, 90 days for an old cost, and the rules of the menu groups. The 30% limit and the limit for increases are the ones that existed.

Known limits: choices inside a combo are judged only by choosing them in Personalização; a loss cannot be tied to a product; and what a purchase price does is an estimate from recent sales.

Verified on 2026-12-29 with fictional data: every suite `npm test -- changed` picked, on its own server and database, with emulated touch and mouse. Over a year of 36,000 orders a compared month takes 0.4 s, the alerts 0.5 s and the whole year 2.1 s (`profitability-performance`). `live desktop 1` failed once under load, in `option-prices`, and passed alone. Not tried on physical devices or with the restaurant's data.

Next worth doing, not started: let the owner set a target margin per category.

## Kitchen: what holds orders, warnings and ready orders

Done on 2026-12-29 (owner request), in 0.9.37. No migration, no new request to the server. Rules and limits in [docs/kitchen-flow.md](docs/kitchen-flow.md).

- **One calculation** (`kitchenFlow.ts`) for Cozinha, KDS, Pedidos, Entregas and Gestão. Before, each counted in its own way: "na fila" on a KDS included started and blocked tickets, and an order late at three stations counted three times.
- **Levels:** 5 minutes, the minute itself, late, and critical from 10 minutes, the same on every screen. "Prazo agora" used to last an instant, and one second late already said "1 min de atraso". **Tempos** follows the same limits, so the share after the deadline drops slightly.
- **Embalagem:** what can be packed comes first, also on a screen of its own. Blocked tickets lose the late colours and count apart.
- **Tickets:** **Última estação · Libera o pedido**, and how long finished food has waited. Tickets keep their places while the list is touched, and ignore taps for a moment after moving.
- **Entregas and Pedidos:** how long a packed order has waited, and Pedidos warns before the deadline.
- **Operação agora:** stations, **Precisa de ajuda**, **Precisam de atenção** and ready orders waiting. Rows open the order or the station.
- **On paper:** only the orders, never the stations.

The preparation trial is untouched: both buttons, when editing locks and **Cozinha cheia no prazo** stay as they were.

Defaults of mine: 5 minutes without a courier, a delivery flagged from its trip plus 5 minutes, the order of the reasons for **Precisa de ajuda**, and the 2.5 and 0.4 seconds of the queue.

Known limits: **Há N min** on a ticket still counts from the order's creation, also for one that was scheduled. On paper an unpaid table shows as late after it was served. The seconds of the queue were chosen without a cook trying them. [Checks in the restaurant](ON-SITE-CHECKS.md#kitchen-queue-and-warnings).

Verified on 2026-12-29 with fictional data: unit tests and all 106 suites `npm test -- changed` picked, with emulated touch and mouse. With 100 open orders, 180 tickets on one screen, new data was drawn in 23 ms on this computer and in about 290 ms with its processor slowed six times. No physical tablet was used.

## WhatsApp: the list of conversations

Done on 2026-12-29 (owner request). In 0.9.37. Migration `202612290020_whatsapp_waiting_since` adds one column.

- **Fixed:** the screen read only the latest 150 conversations, so an older one could ring in the alert and be nowhere. The review of corrections could not open one either. Any conversation now opens by its id, and an erased one says so.
- **Waiting time:** **Aguardando há 3 min**, the longest first, marked from 5 and 15 minutes. More messages never start it again.
- **Filters:** **Precisam da equipe**, **Minhas conversas**, **Aguardando aprovação**, **Envios para conferir** and **Todas**, with the count of all conversations and pages of 50.
- **Search:** name, phone or order number, in every conversation.
- **While it refreshes:** the open conversation, what was typed and the place in the messages stay. A typed answer also waits while another conversation is opened, until the page is reloaded.

Defaults of mine: 5 and 15 minutes, 50 for each page, and customers silent for more than 24 hours stay in the list without ringing. See [the runbook](docs/whatsapp-production.md#the-list-of-conversations).

Verified on 2026-12-29: the 87 suites `npm test -- changed` picked, including the WhatsApp ones and the new `whatsapp-inbox`, with emulated touch and mouse from 320 to 1366 px. Not tried with a real conversation or on a physical device.

Next: review the two limits after a week of real use, and decide whether waits of days should leave the list by themselves.

## WhatsApp: the open question after a discount answer

Done on 2026-12-29 (owner request), after a review of the two changes below that found no wrong order.

- An answer about discounts or promotions in the middle of an order ends with what was being asked, or with the summary and its buttons.
- A number alone waits 1.2 seconds instead of 3.5 when it can answer the open question.

## WhatsApp greetings, discount questions and separate pizzas

“Tem alguém?” now gets the greeting and a button for staff. General discount questions use public WhatsApp offers. Asking for a special price still goes to staff. “Pode me mandar” works before a quantity, and both model readings distinguish separate whole pizzas from two halves without changing the cached prefix.

The [paired rerun](docs/whatsapp-production.md#rerun-after-the-three-missed-conversations) passed 1,000/1,000, up from 997. All 919 earlier orders were unchanged and the missing pizza order was confirmed. The 24 targeted challenges went from 13 to 24 passes with no incorrect orders. With WhatsApp simulated, 38 paid requests across the evaluations cost an estimated US$0.003604. The rest reused matching inputs. The next check still needs fresh conversations with realistic typing gaps and less uniform addresses.

All 63 suites selected by `npm test -- changed` passed, including the ten WhatsApp suites and the public promotion visibility check.

## WhatsApp grouping and local reading

The last incoming message now sets the wait. A button is eligible on the next poll and an unfinished phrase gets up to 3.5 seconds. The agent checks again under the chat lock. The local reader handles more common orders, quantity corrections, pizza size and flavour changes, reversals of a single customization and simple addresses with a district on the local map. The independent reading before a summary stays on.

In the [paired benchmark](docs/whatsapp-production.md#paired-check-of-grouping-and-local-interpretation) both versions passed 997 of 1,000 fictional conversations with 919 identical orders and no incorrect orders. Total model requests fell from 1,948 to 1,695. Simple addresses accounted for 186 of the 253 saved. The mean grouping delay fell from 2.50 to 1.11 seconds on the scripted turns. WhatsApp was simulated. The next check needs realistic typing gaps and a wider range of addresses. Two unnecessary handoffs and one unfinished two-pizza order remain in both runs.

The 53 suites selected by `npm test -- changed` passed, including the ten WhatsApp suites. The evaluation reused model answers and made 65 paid requests for the comparison. No real WhatsApp messages were sent.

## Release 0.9.36

Prepared on 2026-12-29 (owner request) with the two WhatsApp changes below. No migration.

The full set was stopped before it finished, at the owner's request. Only the suites `npm test -- changed` picked ran, on each change before its merge. One desktop part of the live tests failed once and passed alone; its cause was not found. Run the full set for the next release.

## WhatsApp: the customer, the profile column and the messages beside the order

Done on 2026-12-29 (owner request). In 0.9.36.

- **Customer:** the name at the top of a conversation opens the form of Clientes, to see, register or edit. **Usar no rascunho** and **Repetir** there go to the draft of that conversation. A saved name now replaces the WhatsApp one in the list and the heading.
- **Profile column:** **Ocultar perfil** hides it on wide screens, and each screen remembers it.
- **Messages:** a column beside the order on screens from 1180 px, and **Conversa** on the others, with the number of new messages.
- **Fixed:** a message arriving while staff put an order together made saving fail. The order is still refused when the draft itself changed or somebody else took the conversation.

Verified on 2026-12-29: unit tests and every suite `npm test -- changed` picked, with emulated touch and mouse. Not tried with a real conversation.

## WhatsApp: earlier addresses and repeating in the draft

Done on 2026-12-29 (owner request). In 0.9.36.

- **Endereços anteriores** in the draft of a conversation: the latest deliveries first, then the addresses saved in Clientes, one tap each. A shared number only offers those of this chat.
- **Repetir no rascunho** brings back the address and entrega ou retirada with the items. What the conversation already has is kept, and the screen says so.
- An order opened from a conversation has **Repetir no rascunho** too, and goes to that draft instead of a separate order. Without permission to change the chat, it stays **Repetir pedido**.

Defaults of mine: the payment is never repeated, three addresses show before **Mais**, and the conversation's address wins over the repeated one.

Verified on 2026-12-29: unit tests and every suite `npm test -- changed` picked, with emulated touch and mouse. Not tried with a real conversation.

## Release 0.9.35

Prepared on 2026-12-29 (owner request) with everything merged since 0.9.34: prices by channel for options and add-ons, shown in the list and set for several products, up to twelve options as buttons, the WhatsApp agent's second reading, cached menu and **Desempenho**, the mode of Point machines in the Caixa, and the restaurant's menu as the seed. Migration `202612290010_whatsapp_performance` only adds two tables.

The full set passed (20 min), with two parts that failed under load and passed alone: `package` reached its 180-second limit, and `live desktop 1` opened Novo pedido before the combinations had loaded. They are read only before it opens, so products never move under a finger, and opening it again shows them. This is older than 0.9.35 and left as it is.

Next, once the restaurant's computer has it: publish the printed prices that waited for prices by channel (below).

## Prices by channel in sight, and set for several products

Done on 2026-12-29 (owner request).

- **Cardápio → Produtos** says under each name what it costs in every channel that charges something else, also while choosing products. Pizzas show the cheapest one there. A difference only in an option or add-on is said too. **Grupos** names the channels.
- **Selecionar → Alterar** has **Preço em**: a channel, then percentage, amount, fixed price or **Usar o normal**. A product or option without a price there starts from the normal one, and free options stay free.
- **Novo pedido:** the options of an item are buttons up to twelve, so Lata's eight flavours are no longer a list.

Defaults of mine: in one channel a percentage reaches the product, its options and add-ons, and an amount only the product. **Aplicar em** changes that.

## The seed and the tests use the restaurant's menu

Done on 2026-12-29 (owner request). `src/catalog.ts` and the four demo orders now follow version 139 of the restaurant's own menu, read once from its database: 33 products, meats counted by unit in the burgers, up to three Guaraná on a pizza, linked lists with shared option ids, pizza boxes, removable flavour ingredients and iFood's own prices.

- **Prices:** pizzas, Água mineral, the Guaraná of a pizza and "Com cheddar e Catupiry" have the printed prices, with today's as their iFood price. That is how the live menu should be after the next release. Everything else is as it is live.
- **Left out:** the archived product "test" and X-tudo's 60 minutes of Preparo, which looks like a trial.
- **Tests:** a burger now needs its meat, so suites take `plain` and `filled` from `tests/operations.ts`. `unlinked` there is the same menu before lists were joined, for the tests that join them.
- **WhatsApp:** its suites keep the menu their conversations were recorded with, in `tests/whatsapp-menu.ts`. Moving them means rewriting the expected items and totals of the baseline, the challenges and the samples.
- **Existing databases** are not touched. Only a new one starts with this menu.

Verified on 2026-12-29: 300 unit tests, every suite `npm test -- changed` picked, and the ones it left out except `package`, `update-recovery`, `script:maps` and `script:area-points`. Parts that failed were fixed in the tests and passed when run again.

What the real menu showed, still open: an iFood burger without its meat waits for staff although the meat has a default.

## WhatsApp agent: 600 with the real agent as it is now

Paid run on 2026-12-30, with the lookup off as in the real agent, on 60 new sentence patterns (`tests/whatsapp-holdout-cases-17.ts`), US$ 0.096 of the US$ 0.20 approved.

- **593 of 600 as expected (98.8%). 99% needed 594.** 1 wrong order in 557.
- **One cause for four of the seven:** "duas pizzas, uma de presunto e outra de portuguesa" came back as two pizzas with half of each. One became a wrong order, and three customers got stuck between two wrong options.
- 2 complaints did not reach the team ("o pix caiu duas vezes", "esse lanche tá com cheiro estranho"). "Oi, tem alguém?" went to the team, which was left so.
- **Fixed, not measured with the real model:** `oneOfEach` in `cart.ts`, the same in `second.ts`, the count in `countMismatches`, and both complaints. Replayed from the saved answers, 599 of 600 end well, which proves only the fixes.

## WhatsApp agent: 600 without the options lookup

Paid run on 2026-12-30 without `consultar_opcoes`, on 60 new sentence patterns (`tests/whatsapp-holdout-cases-16.ts`), US$ 0.101 of the US$ 0.20 proposed. **The owner then had it switched off in the real agent too** (`noLookup` in `live/worker.ts`). Its code and tests stay, and `WA_LOOKUP=1` brings it back in the conversation tests.

| 600 conversations each | As expected | Second tries | Slowest twentieth of the readings |
|---|---|---|---|
| Sample 14, with it, before its bug was fixed | 94.7% | 56 of 325 | 24.1 s |
| Sample 15, with it | 96.1% | 108 of 518 | 23.5 s |
| **Sample 16, without it** | **98.7%** | **0 of 489** | **17.7 s** |

The sentences and the code differ between the runs, so not all of the difference is the lookup. Eight at a time, the times are longer than one customer would see.

- **592 of 600 (98.7%). The target of 99% is missed by two conversations.** 3 complaints did not reach the team, 1 question about discounts went there on purpose, and 4 orders failed.
- **Wrong orders, 3 of 559:** "dá pra pôr ovo?" was dropped without a word, "desce um x-bacon" was taken for a delivery, and a needless question about cheddar on the other burger got the wrong answer from the simulated customer.
- **Fixed, not measured with the real model:** those, and the three complaints. "Traz" and "desce" no longer choose the delivery by themselves.

## WhatsApp agent: 600 more, with the lookup fixed

Paid run on 2026-12-30 on the code of 0f338f3, 60 new sentence patterns (`tests/whatsapp-holdout-cases-15.ts`), US$ 0.117 of the US$ 0.20 approved. The answers that were not one plain form are kept in `data/wa-holdout-15/raw.jsonl`.

- **572 of the 595 that finished (96.1%). The target of 99% is not met.** Five more never finished, and at least two of the 23 failed, in one short stall of this computer's test database.
- **Of the 23:** 7 complaints in new words, 5 unusable answers, 4 of them refusals of OpenAI ("Request blocked") to harmless orders, 4 that are the test's own fault ("traz um x-bacon" is a delivery), 2 or 3 of the stall, and the others real.
- **2 real wrong orders in about 550:** "um x-burguer, digo, três" made four, and a pizza lost every ingredient when the form listed the whole recipe to take off.
- **Fixed:** those two, "só dois", "não gosto de maionese, me vê um x-bacon sem" (which took the bacon off where it is removable), an item given up in the same breath, and complaints: when the model finds no order, words such as "péssimo", "não mandaram" or "já confirmei" go to the team.
- **The lookup** was asked for in 78 readings. In 32 the model wrote two messages, often the lookup's arguments beside a good form, and both were thrown away. The one good form is used now.
- The simulated customer now sends a message again when asked to.

None of this has met the real model. Of 25 complaints and requests for the team, 5 and then 7 were missed on first sight, so new ones will be.

## WhatsApp agent: 600 conversations, numbered choices and the lookup that gave up

Paid run on 2026-12-30 with the cached menu and numbered choices, on the restaurant's menu: 600 conversations nobody had seen (`tests/whatsapp-holdout-cases-14.ts`, 54 sentence patterns filled at random, and 40 messages written one by one), US$ 0.095 of the US$ 0.30 approved.

- **568 of 600 (94.7%) as expected, and 1 wrong order in 535. The target of 99% is not met by this run.**
- **22 failed for one bug:** the model asked for `consultar_opcoes` in about one reading in six. When the request came twice, beside text or with a position that does not exist, the agent gave up with "tive um problema para ler". Now one call is answered however it comes, and otherwise the form is asked for without the lookup. Two more were answers cut short, now asked for once again. The shapes were reproduced with a stand-in; the raw answers of the run were not kept, so which came is inferred.
- **5 were complaints** said in new ways. Besides more words, a message about food, an order or the courier in the past, in which the model finds no order, now goes to the team.
- **1 wrong order** lost "uma pepsi lata" in both readings. A can is told from a bottle now.
- 2 went to the team for lack of an answer in the test's settings, such as the address.
- **Numbered choices:** in the menu of the first reading each choice and add-on has its number beside it, so the model no longer counts. The customer was asked to choose between two readings, or to confirm one, in 2 of 600 conversations, against 38 of 671 in samples 10 to 13. The caching came in at the same time and the sentences are simpler, so not all of it is the numbers.

## WhatsApp menu caching and options lookup

Both readings use explicit 30-minute caching through the current menu. The cart and conversation follow the cache boundary. Interpretation can ask once for the numbered choices, available extras and removable ingredients of up to four products. The server meters each request, rechecks the chat before continuing and rejects tool arguments sent as ordinary text. After malformed text it retries for a form only. Prices, order creation and customer confirmation remain local. See [the evaluation command and limits](docs/whatsapp-production.md#measuring-the-conversations).

Compared with c8a0f96 using the same 200 fictional scripts, demonstration menu, GPT-6 Luna and simulated WhatsApp. Both readings were enabled. The first implementation matched 194 scripts. After correcting the retry and clarifying the instructions, 198 matched versus 197 before. The final run created 142 orders with no order mismatches and handed off 27 chats. Scripts 37 and 52 stopped at questions about removals. The final model requested four lookups. In a separate four-message check, requiring the lookup corrected one extra that the model misidentified without it. The sample is too small to attribute an accuracy gain to the tool.

OpenAI reported 96.2% cached input versus 26.7%. Estimated cost from reported usage fell from US$ 0.07855 to US$ 0.01866. One independent check lost its response, so the final run resumed after script 82. Keeping its full US$ 0.002993 reservation still gives about 72% savings. The menu still travels on every request. The 95th percentile across 717 turns was 5.29 seconds versus 5.26. Stable menus during consecutive runs favor cache reuse. All runs and probes together reserved or settled US$ 0.124266 against the approved US$ 0.50. No real WhatsApp message or payment. Local evidence in the ignored app/data/wa-cache-01a2c2b2 folder.

## WhatsApp stress test with menu revision 108

On 2026-12-29 the owner requested 500 new fictional Brazilian Portuguese conversations with the real model. Tested c6e55bc in a disposable database with a menu-only snapshot, simulated WhatsApp, stocked items and a fixed R$ 5 delivery fee. The 20 groups each have 25 scripted variations. No full script repeats the previous 339. The agent called gpt-6-luna in 480 conversations, with 944 successful calls, no provider errors and an estimated US$ 0.392297 spent. The other 20 used local rules.

- Of 435 intended purchases, 337 matched, 38 produced a different order and 60 ended without an order. The simulated customer taps the latest confirmation when offered even if the summary is wrong. The scripts allow up to two extra meat or soda replies. An unfinished script can reflect a reasonable question. This is a stress sample, not a live completion rate.
- Of the 38 different orders, 13 had a higher total, 8 a lower total and 17 the right total but different items or preparation. No unintended order was created in the 65 scripts that expected none. All 25 multi-item quote checks missed the combined price. One of the 25 expected handoffs, br-339 about a Pix, got a staff button but no automatic handoff.
- The raw checker passed 361. In 15 unconfirmed drafts it counted the implicit patties as a difference. Accepting only the exact default and count for those drafts gives 376 of 500. The original records remain unchanged.

The original 339-case offline suite passed. After the channel pricing update at 167e403 the full offline replay matched the recorded orders, drafts, chat states and issues in all 500 cases, with all model forms available. Strict type checking and lint for the stress test passed. The local report was checked with Playwright at 390 and 1180 pixels wide.

Next, keep the team reviewing summaries. Bind the meat question to the line and keep patty counts per unit (br-101, br-224). Preserve exclusions when someone replies “hambúrguer normal” (br-003), distinguish “esqueci, inclui” from removing an item (br-140) and compare named drinks with the selected flavour (br-150). Check the price and the ingredients before showing confirmation. Review `app/data/wa-stress-500/relatorio.html` on the evaluation computer. See `docs/whatsapp-production.md` for offline replay. No customer messages or payments.

## Option prices by sales channel

A pizza flavour, a size, a topping or an add-on can cost something else in one channel, as products already could. An option without a channel price keeps charging its normal price, and menus published before this read the same.

- **Orders.** `inChannel` in `src/channelPrices.ts` is now the only place that picks a price: Novo pedido, corrections, repeats, combinations, WhatsApp, offers, the contribution report, the online store and the Totem use it, combo items included. Changing the channel in Novo pedido reprices the options already chosen. The store and the Totem receive only their own price.
- **Cardápio.** **Preços por canal**, in Grupos and in the product, shows and edits one channel at a time, in every size of a shared list. **Selecionar** adjusts several options in that channel or gives them the normal price again.
- **Spreadsheet.** One column for each channel, such as **Preço da opção iFood**. Empty changes nothing and `remover` erases.

Defaults of mine, not the owner's: a bulk change by percentage in Produtos reaches these prices only with **Preços por canal** and **Opções** or **Adicionais** both chosen; a percentage in a channel without its own price starts from the normal one; the fee per extra unit stays the same in every channel.

`npm test -- changed` passed in all but the three Windows package suites, which could not find the new file because the package copies only files Git knows. Staged, they passed: `package` first hit its 180-second limit beside the other two and then passed alone. The flow in Grupos and Novo pedido was tried with a mouse and with emulated touch, not on a physical device. The restaurant's own menu was not touched.

Next, after a release reaches the restaurant's computer: publish the printed prices of the three pizza sizes, Água mineral and the "Com cheddar e Catupiry" topping of Batata grande, keeping today's values as their iFood prices.

## WhatsApp agent: the conversation is read twice

Done on 2026-12-30, with eleven more paid samples of sentences nobody had seen (US$ 0.95 of the US$ 1.00 the owner approved in two parts). Each was measured once with the code as it was, and only then read.

| Sample | Unseen conversations | As expected | Wrong orders |
|---|---|---|---|
| 1 | 145 | 120 | 10 |
| 2 | 128 | 106 | 9 |
| 3 | 118 | 107 | 8 |
| 4 | 114 | 105 | 5 |
| 5 | 114 | 102 | 7 |
| 6, read twice | 106 | 96 | 2 |
| 7 | 106 | 105 | 0 |
| 8 | 136 | 133 | 0 |
| 9 | 40 | 38 | 1 |
| 10 | 145 | 143 | 0 |
| 11 | 141 | 139 | 0 |
| 12 | 183 | 179 | 1 |
| **13** | 202 | **201** | **0** |

Flags of the scorer that were its own mistakes are corrected here. Fixing sentence by sentence stopped helping at about nine in ten. What changed it was the second reading.

- **`live/second.ts`** reads the whole conversation before each new summary, with the names of the menu instead of positions. The same order goes on. A different one is shown as Opção 1 and Opção 2. About one conversation in ten is asked. If the model fails or the month is over, the order goes on as before.
- **"Entendi assim: … Está certo?"** takes the place of "não entendi" when the conversation as a whole tells.
- **The form and the words are compared line by line**, and units, unfinished items and repeated ones are kept.
- **Cost:** about US$ 0.0004 more for each order.

**Limits.** Sample 13, the largest and on the version of its day, ended as expected in 201 of 202 conversations (99.5%), so the owner's first target of 99% is met there. With that size the true rate may still be as low as 97%. Samples 10 to 13 together: 662 of 671 (98.7%), and 1 wrong order in 626. **The later target of 99.9% is not shown**, and would take about 3,000 orders without a mistake. Some side questions, such as "dá pra parcelar?", go to the team on purpose and count as not expected. The customers are simulated, type everything and always answer the question right. Nothing has met a real customer or the real provider.

Next: a pilot with the owner's number in **Equipe aprova cada resposta**, when the owner decides.

## WhatsApp agent: asks instead of dropping

Done on 2026-12-29, after the second sample. The two paid samples replay offline at 145 of 145 and 127 of 128, and the last one (nov-60) is a wrong expectation. The samples after these are above.

- **The words are the reference.** What the customer named has to be in the line or it is asked about: a removal or a meat only the form had, an add-on it left out or got wrong, and what no item took.
- **Words go to their item by name**, not only by place: "um dos lanches sem maionese", "no x-bacon não vai tomate", "os dois sem cebola".
- **"Um del valle" and "uma água com gás"** come in when the form left them out. "Isso", to the one thing offered, keeps the rest.
- **Illness, and glass or plastic in the food**, go to the team at once.
- **Practice without a model:** `WA_HOLDOUT_SET=treino` makes the form from the order in `tests/whatsapp-practice-cases.ts`, right or damaged, so any mistake is the server's. On first sight, the rounds after the first ended well in 95 of 100, 55 of 60, 56 of 60 and 63 of 64. Now all 397 do; of 448 damaged forms, 10 still end in a wrong order, mostly "sem salada" with one of the three missing.

## WhatsApp agent: second sample, 128 unseen conversations

Paid run on 2026-12-29 (US$ 0.055), with the code of 5792c09 and menu 139. The sentences are in `tests/whatsapp-holdout-cases-2.ts`, written before the model saw them; the recorded answers stay out of Git in `data/wa-holdout-2`. Replay with `WA_HOLDOUT_SET=2`.

- Of 119 purchases, 98 ended as expected. The scorer flags 11 orders and 9 are really wrong. nov-60 is right (that flavour has no corn), and in nov-108 the simulated customer accepted "Manter 5" when a person would not.
- **No better than the first sample** (10 of 135) on sentences the fixes had not seen. Fixing sentence by sentence does not generalise.
- **The server drops what the form had right**, without asking, in nov-9, 20, 29, 42, 85 and 118: "sem a parte do bacon", "adicionando ovo", "pode ser de carne mesmo", "mais um igual a esse". In nov-17 the local reader loses "e outro de carne normal".
- **"É X que você quer?" loses the other item** (nov-64, 66). That question is new in 5792c09. It also stops nov-30 and 102.
- **Food safety:** "comi o lanche de vocês e fiquei com dor de barriga" did not go to the team (sem-5).
- Ten more purchases did not finish, such as "quanto ficou?" and "a média" at the summary.
- The simulated customer now answers the agent's questions. That showed one more wrong order in the first sample: nov-21 ignores "bacon" given as the answer.

Next: when the form and the check of the customer's words disagree, ask instead of dropping either. Then a third sample. No pilot before that.

## WhatsApp agent: causes of the wrong orders in the sample

Fixed on 2026-12-29 and replayed offline with the recorded forms: none of the 145 is a wrong order now, and 141 end as expected. Of the other four, two have no recorded answer for an address reached only now, one asks a fair question about "big prime", and "bastante bacon, pode cobrar a mais" still gets the list of add-ons.

- **Food safety.** Raw, burnt, spoiled or mouldy food, and hair or insects in it, go to the team at once.
- **What the server spoiled.** "Não gosto de", "odeio" and "s cebola" take off. Two preparations are two lines, and "o x-egg com cheddar" is the one already said. "A carne normal" and "tira o refri" undo the earlier choice, also for a drink without a "Sem refrigerante".
- **What the model got wrong.** A product nobody spoke of gives way to the one the words name, or is asked about. A correction in the same message is applied.
- **Read without the model.** "Dois x-tudo, um sem cebola", "duas pizzas, uma de calabresa e outra de mussarela" and "quanto tá o x-tudo? quero um". A price includes the usual meat, or the one asked about.

Other words were tried after that, and three more silent mistakes in the new code were found and fixed. **These are the sentences the fixes were written for, so 145 proves little.** Next: a paid sample with sentences written anew, about US$ 0.06, when the owner approves it. No pilot before that.

## WhatsApp agent: 145 new conversations with the real model

Approved by the owner and run once on 2026-12-29 at 4d67df3, on a copy of menu revision 139, for US$ 0.057. The sentences and the expected orders were written before the model saw any. The simulated customer answers questions and confirms every summary, so a mistake shows even where a person would have noticed it.

Of 135 purchases, 111 matched, **10 became a different order** and 14 stopped at a question. Of 10 messages that are no purchase, 9 were handled. "O lanche de ontem veio cru" was not handed to the team.

In 7 of the 10 the form was right and the server spoiled it:

- nov-29, nov-111: "não gosto de cebola" and "s cebola" lose the removal, since the words are not among those that take something off.
- nov-46, nov-47: two preparations are joined in one, and then both units get the removal.
- nov-12, nov-67: "carne normal" and "tirar o refri" are undone by what was there before. The drink of a pizza has no "Sem refrigerante" any more.
- nov-28: "o x-egg com cheddar", of an X-egg already said, is read as one more. The model is not asked.

In the other three the model was wrong and no check caught it: fries in the place of a guaraná (nov-56), cheddar in both burgers (nov-113) and a drink corrected in the same message (nov-125).

The recording is in the ignored `app/data/wa-holdout-139`. Copy its two files to `data/wa-holdout` and run `tests/whatsapp-holdout.ts` without a key to replay it. Next: fix these causes, replay for free, and measure again with sentences written anew. **No pilot before that.**

## WhatsApp agent: repairs after the stress test

Started by Codex and finished by Claude Code on 2026-12-29. The 500 recorded conversations, replayed offline on menu revision 108 with the forms the model gave then: 38 wrong orders before and none now, 60 purchases without an order before and none now. The other 347 fictional conversations still pass.

- **By Codex:** the usual meat no longer has to be chosen, and a reply such as "hambúrguer normal" keeps the exclusions. "Dois x-tudo, um normal e outro sem cebola" are two lines. "Esqueci, inclui" adds. Several items are quoted with their subtotal, and a drink follows its written flavour.
- **After it:** the replay reaches the same 500 conversations the fixes were written against, so the restaurant's menu was probed again with other words. Six orders came out wrong in silence: "de picanha" made with the usual meat, "carne extra" left out, and "tira o refri" ignored on a pizza. Options counted by unit are now read from the customer's words, for any option of the menu, and asked about when two do not fit.

No paid call was made. **These fixes have not met the real model with sentences it has not seen**, so the share of wrong orders is not known yet. Next: a new paid sample on the current menu, when the owner approves it, before the pilot.

## WhatsApp agent: performance and what the team corrects

**WhatsApp → Desempenho** shows orders, those made without the team, handoffs by reason, answers within 10 seconds, corrections, cancellations and the OpenAI cost, for 7, 30 or 90 days. Each day is saved when it ends, as counts only, and stays after the conversations are erased.

When the team changes an order the agent took down, both versions are kept without the customer's name, phone, address or notes. A manager says whether it was the agent's mistake, and can write a fictional example, which downloads as a test file. The migration only adds two tables.

Mine, not the owner's: three hours for "without the team", 10 seconds, a year for the corrections, and **Controlar o atendente virtual** as the permission. Limits: a conversation of two days counts in both, and mistakes nobody corrects do not appear. Next: the pilot with the owner's number, reviewing its corrections here.

## WhatsApp agent: memory, corrections, fewer calls and an evaluation without cost

Reviewed on 2026-12-29 against 334 fictional conversations: the 200 of the paid evaluation, replayed with the answers the model gave then, and 134 new ones with a stand-in for the model. Five more were added after the paid run below. Nothing real was contacted or turned on.

- **Memory.** The address comes back after changing to pickup and then to delivery again. Payment or pickup told during a clarification is kept. "O segundo" picks the second button shown, and "mais um desse" and "o outro" the right item. After a price or another side question, the open question comes back. "Não quero mais nada" ends the choosing instead of discarding the draft.
- **Corrections.** `change.ts` reads them without the model when every word is understood, and asks which item when several fit. When the model describes a line again, what it forgot stays.
- **Portuguese and menu.** Common misspellings, "à parte" as a note for the kitchen, near names or the same category when something does not exist or ran out, and several questions in one answer.
- **Handoffs.** A passing failure of OpenAI asks for the message again before calling the team. "Tá errado" about a draft, a sticker, "deixa pra lá" with nothing noted, and prices or hours after an order need nobody. Allergies, complaints, payments, requests for a person and changes to an order still go at once. The team sees in the history what was still open.
- **Cost.** Plain orders and prices are read in `read.ts`. The menu is read once for each answer, and rules about empty fields are not sent.

| | Before | Now |
| --- | --- | --- |
| 200 of the baseline: right | 200 | 200 |
| Model calls there | 225 | 97 |
| Estimated cost there | US$ 0.088 | US$ 0.036 |
| New conversations: right | 98 of 134 | 134 of 134 |
| Wrong orders there | 16 | 0 |
| Needless handoffs there | 10 | 0 |
| Model calls there | 239 | 69 |
| Database queries for each answer | 66 to 70 | 55 to 57 |

Limits: the new conversations and the code have the same author, and their model answers are guesses, about 25 of them wrong on purpose, so they measure the server.

**With the real model,** one run approved by the owner on 2026-12-29, US$ 0.057: 200 of the 200, 130 of the 134, no wrong order and no needless handoff. Of the four, one was a strict expectation, one was the model's wrong flavour caught by the server's question, and two got stuck. Those two are fixed and replayed with the answers it gave: "só com queijo", where the model also took off an ingredient the burger does not have, and "pode ser lata", which it still called a doubt. The same review found that "retirada", said while the agent asked which pizza, let the pizza drop out of the order. The question is now asked again. The fixes have not been run with the real model.

Next: the pilot with the owner's number alone, the team approving each reply, on the restaurant's own menu.

## WhatsApp clarification before handoff

The agent keeps the draft and asks in Brazilian Portuguese about one discrepancy at a time. Customers can choose a quantity, include or skip a missing item, correct a pizza flavour, confirm an extra or settle an ingredient request. A fixed ingredient requires agreement to keep it or help from staff. Switching flavours rechecks requested removals against the new recipe.

Each question has its own buttons and a way to call staff. A payment reply, a bare yes or an old button cannot settle a discrepancy. Three unsuccessful replies, a changed menu or a correction that needs staff lead to handoff. Allergy reports, complaints, payment issues and explicit requests for staff still go directly to the team. The updated summary needs its own confirmation.

All 32 parts of `npm test -- changed` passed locally. No provider calls. The checks cover explicit requests the server can associate with an item. Next, verify the wording in the approved pilot before wider use.

## WhatsApp order verification

Before offering a summary, compare clear item counts, ingredient removals, extras and pizza flavours against the assembled draft. A detected mismatch blocks the summary until resolved. The check uses the current menu and customer text locally. It cannot resolve every ambiguous request or assign words to a line when the items cannot be separated.

All 32 parts of `npm test -- changed` passed across the run and the unit retry, including the six WhatsApp suites. The initial unit failures exposed topping names shared with flavours and ingredient tests where the simulated form always said one. After correcting both, 278 unit tests passed. No provider calls. Next, verify with the approved pilot before wider use.

## WhatsApp conversation review in Brazilian Portuguese

The agent now distinguishes questions from approval, honours polite stop requests, flags dietary restrictions and complaints locally, and keeps draft items through pre-consent questions. Price, timing and status questions use the restaurant's own data. Corrections, item-specific omissions, extras, pizza sizes and flavours are checked against what the customer wrote and the available choices. A request to remove a fixed ingredient goes to the team.

All 32 parts selected by `npm test -- changed` passed across the initial run and the targeted `whatsapp-live` retry. A product in a mixed order was mistaken for an ingredient to remove. The fix scopes the check to the item. Regression checks include the provider's different structured answers to the same text. The final targeted run passed 28 tests. The authorized gpt-6-luna evaluation used the original 200 fictional scripts from 55c1f5e, isolated PostgreSQL databases, simulated WhatsApp and no charges to customers. In the final run, 169 scenarios kept their expected outcome and 30 issues cleared. The remaining pizza request needed a staff check because the recipe did not support removing onion. Of 120 scripted purchases, 119 matched and one stopped for that review. No unexpected orders or missed opt-outs were observed. Across the baseline, five intermediate runs and one final run the estimated model spend was US$0.617435. The intermediate runs exposed variability in option numbers and missing edits. The selected examples cannot predict live accuracy. Next, check the handoff and the confirmation flow on an approved pilot phone before widening use.

## WhatsApp confirmations, handoff and concurrent conversations

A change or cancellation of a confirmed order goes to the team with its number. An edit, an unclear correction or a voice message ends the old summary, including a tap received with audio. A typed yes needs the current confirmation question as the latest reply. After a side question the customer sees the full summary again. When AI permission is requested, a tap or a direct, explicit reply is required within 30 minutes. The worker answers up to four different chats at once, with the existing lease and version check for each one.

All 32 parts selected by `npm test -- changed` passed across the run and the targeted retry, including all six WhatsApp suites and desktop and emulated phone checks. The reliability fixture now ages both sides of the conversation after advancing the clock. A retry stalled when the reset omitted closing previous orders. With that step restored all 26 reliability tests passed on the fresh retry. The new tests cover the five reports and a second customer answered during a held model call. Next, verify with the owner's approved phone trial before wider use. No real providers or customers were contacted.

## Point machine selection and mode detection

In Gestão, the model and serial now have separate lines and the buttons wrap to fit the dialog. In Caixa, selecting a linked machine checks its mode with Mercado Pago every five seconds. Manual or unknown mode pauses new automatic charges. Returning to PDV keeps the link and restores charging. A receipt being entered by hand stays manual. The server requires a recent PDV reading for a new charge and continues following previous charges independently. Dedicated Cashier and Delivery screens now admit the documented cashier routes with their existing staff and order checks.

The simulated Point tests cover changes on the machine, lost connectivity, a pending approval, manual receipts and five long serials on desktop and emulated phone. All 68 parts of `npm test -- changed` passed after linking the ignored map bundle for the desktop settings retry. The skipped map unit check passed separately. Next, verify the mode change and restart on a physical terminal before rollout. No live payments tested.

## WhatsApp customer and draft tools, 0.9.34

The staff conversation now shows a customer profile and paged order history. Shared numbers stay scoped to the conversation. Repeat uses the existing menu, current prices and order editor. Operators can save, discard and undo a draft without sending a message. A registered order still opens in Pedidos. Undo lasts only in this open chat, until its version changes.

Checked with `npm test -- changed` on isolated PostgreSQL and Playwright desktop and emulated phone, including all six WhatsApp suites. All 83 parts passed. The guide length, access test session after restore and browser fixtures were corrected during the run. The editing script timed out once and passed alone. Next, run the full release checks. Physical devices and live messages remain untested.

## Charging on Mercado Pago machines, in 0.9.24

Built 2026-12-27 (owner request), off for every machine. A manager connects each one in **Gestão → Pagamentos → Maquininhas → Cobrança automática**. The Caixa then sends the amount and records the payment once Mercado Pago confirms it. Migration `202612270030_machine_charges` only adds a table and a column. See [payments](docs/payments.md#charging-on-the-machine).

- Mine, not the owner's: 10 minutes to pay, a lookup about every 2 seconds, 45 seconds without an answer before someone is asked to look at the machine, and refunds still made on the machine.
- Checked with `machine-charges` and `live:machine-charges` against a stand-in written from the public documentation, with mouse and emulated touch.
- The full set was not run for 0.9.24 (owner decision, 2026-12-27). Before merging the address fix, the 32 affected parts passed with this work included. GitHub runs only the Windows package test.
- **Not checked:** a real machine. Mercado Pago's MCP cannot list machines, so the owner's models are still unknown. Before use, with a small real charge: whether this application's token lists the machines and changes their mode, each kind of card, Pix on a Smart, a refusal, a cancellation from the Caixa, whether an amount can still be typed in integrated mode, and the code of a busy machine's refusal.
- Next: install the version, open the list to see the machines, connect one at the counter and make a charge of R$ 1,00.

## WhatsApp ordering for real customers, in 0.9.21 and off

Built 2026-12-27 (owner request, [prompt](docs/whatsapp-production-prompt.md)). A release candidate apart from the simulation and the personal pilot: signed webhook through a Cloudflare tunnel of its own, durable inbox and outbox, a model that only fills a checked form, orders saved in the same transaction as their message, a screen for the team and an emergency stop. **No real customer or provider has been contacted.** The real model read 14 fictional messages. See [the runbook and checklist](docs/whatsapp-production.md).

- **Gestão → Integrações → Atendente do WhatsApp** starts **Desligado** and cannot be turned on while incomplete or on a demonstration. The **WhatsApp** screen appears only once it is on or has conversations.
- Customers confirm with a button instead of typing a code, and tap delivery, payment, consent and other fixed choices (owner decision, 2026-12-27). A second migration, `202612270010_whatsapp_buttons`. No real button was sent yet.
- Customers can pay by Pix or card in the chat, through Mercado Pago, before the order exists (owner request, 2026-12-27). It shares the rules, refunds and settings of the online store and the Totem. A third migration, `202612270020_whatsapp_payments`. An independent review found seven defects, all fixed with tests. Mine: no switch of its own, the store's times to pay, and ending the code when a person takes over.
- Customers are told once when a pickup is ready and when a delivery leaves (owner request, 2026-12-27). It depends on the team's taps. Mine: 20 seconds to undo a tap, nothing after 15 minutes, and no approval needed.
- Asking for the menu sends the link of the online store, and asking about up to six products gives their prices (owner requests, 2026-12-27), in 0.9.22. An add-on the recipe or the flavour already has is never charged unless more of it was asked for. The real model told price questions from orders in 8 of 8 fictional messages. What it showed was fixed the same day: the delivery fee is told without the model, and a flavour or add-on counts in the price. Without a published store on the internet, the menu goes as text as before.
- A location may come first (owner request, 2026-12-27), in 0.9.23. The agent suggests the nearest street from the local map, keeps the location with the address typed afterwards, tells the fee from it, and asks which one is right when they are far apart. It also survives the question about AI. Locations never leave this computer. Mine: 500 metres and the words. Checked with `npm test -- changed --low`: all passed except `entregas`, whose test failed after `courier-offline` left a courier busy, and passed in the same grouping once the test was corrected. No real location was sent yet.
- Setting it up needs only the key of the Action Connect account (owner request, 2026-12-27), in 0.9.23. **Conectar** finds the number, registers the webhook and makes a key limited to that number's profile. The account's key is saved encrypted and used only for the webhook (owner decision, 2026-12-27). The page says when notices really arrive. Mine: the name `whatsapp.` in the domain already used, and leaving alone a webhook somebody paused. Checked against a stand-in written from the provider's OpenAPI file, never the real account. All 39 parts of `npm test -- changed` passed the first time, with desktop mouse and emulated phone touch. The full set of 0.9.23 passed on 2026-12-27, all 139 parts. `package`, `live desktop 1` and `live desktop 3` failed first with little memory free and passed alone: the package took 129 of its 180 seconds to start, a copy took over 5 seconds, and a payment arrived during the count in `payment-taps`.
- Fixed in 0.9.24: the suggested address could end in a domain that is not the owner's, such as whatsapp.com.br, when the screens use the bare domain. It now comes from the domains of the Cloudflare account, and **Conectar de novo** replaces a wrong one.
- The screens say why the agent answers that the restaurant is closed (owner request, 2026-12-27), in 0.9.25: no open drawer or outside the published hours. During those hours a missing drawer is told on every general screen, also at the moment the restaurant opens. The Caixa says it before opening and closing a drawer.
- The model reads the recent conversation (owner request, 2026-12-27), in 0.9.25, so "me vê dois" after a price works. It only explains the new message: closing words need no model, and an item heard again without a quantity or its name is dropped. Mine: eight messages, 30 minutes. The real model passed all 13 fictional cases that need the conversation, 8 of 8 prices and 13 of 14 orders. The one left, Pix without saying when, is now always asked by the server, as are a flavour with a longer namesake and a pizza without a size.
- Closed, the agent still answers about the menu, prices, the delivery fee, hours and an order in progress, and refuses only new orders (owner request, 2026-12-27), in 0.9.25. It does not ask about AI while closed: until the customer has agreed, only what needs no model is answered.
- "Onde vocês ficam?" and "aceitam cartão?" are answered without the model (owner request, 2026-12-27), open or closed and beside an order, from the address published in the online store and the methods of Pagamentos (`live/info.ts`). Without a published address it says nothing of it.
- The agent serves a customer again 2 hours after the last thing the team did in the chat (owner decision, 2026-12-27), in 0.9.26. Before, answering on the phone silenced it there for good, and later messages were not even in the queue. It starts a new conversation. Mine: an unanswered allergy, complaint, payment or cancellation goes to the queue instead, and whoever refused AI never comes back.
- Checked for 0.9.25: the full set (137 parts), the performance suites, the installer build and its 10 package checks. None of the new answers was tried in a real chat.
- A contact can be marked **Nunca atender este contato** (owner decision, 2026-12-27), in 0.9.26, for suppliers and family. Nothing they write is answered or kept, and it survives erased and expired conversations and a restored copy. Undone with **Voltar a atender**. Migration `202612270040_whatsapp_muted`. An order already made still gets its notices.
- The full set was not run for 0.9.26 (owner decision, 2026-12-27). Its two changes passed their affected suites (32 and 64 parts) before merging, and GitHub runs the Windows package test.
- Only what the customer asked for goes in an order (owner report and decision, 2026-12-27), in 0.9.27, for every product (`live/listing.ts`). In a real message the model added three paid add-ons nobody wrote: now one goes in only when the customer spoke of it, and a removal only when something was to be left out. "Com milho, maionese e batata" takes off the rest of what comes free, and says so. Mine: one ingredient alone is asked, and what is also sold as an add-on (bacon, egg, cheese) stays in the sandwich.
- Enter sends the answer of the team and Shift+Enter starts a line (owner request, 2026-12-27), in 0.9.27.
- Only the affected suites ran for 0.9.26 to 0.9.33 before publishing. The full set is scheduled for 0.9.34.
- Whoever answers can correct what the agent took down, or put an order together, in the chat (owner request, 2026-12-27), in 0.9.28. It goes back to the customer to confirm, with the agent asking what is missing, or is registered at once (`live/correct.ts`). The address uses the search, map and areas of Entregas (owner request, 2026-12-27), in 0.9.29. Pix or card now still needs the customer. Mine: a corrected order needs no approval, and sending it back needs **Controlar o atendente virtual**.
- The agent asks Google for a house number the local map lacks on a street it knows (owner decision, 2026-12-27), in 0.9.29, with the key, limit and switch of the staff search. Anything else still asks for the location. Not checked with the real Google.
- "Repetir último pedido" and "a mesma coisa de sempre" bring back the last order of that number at today's prices (owner request, 2026-12-27), in 0.9.30 (`live/repeat.ts`), also with a change: "mas sem cebola". No model is needed for the first part. Address and payment come back only from an order made in the same chat.
- A payment written plainly, such as "dinheiro troco 100", is read by the server when the model misses it, and methods made for the provider's page, such as "Pix Online", are no longer offered at the door (owner reports, 2026-12-27), in 0.9.30.
- With online payments on, the way to pay is asked in two steps (owner decision, 2026-12-27), in 0.9.30: Pix now, card now or on delivery, and only then dinheiro, Pix or card. Without them it is one question, as before.
- "Tira o refri" takes off a choice of the product, such as the drink of a pizza, and whoever takes something off is never offered things to add (owner report, 2026-12-27), in 0.9.31.
- On burgers and hot dogs "molho" is the tomato, onion and pepper (owner, 2026-12-28), in 0.9.32 (`relishOf` in `live/listing.ts`). Where an ingredient is called molho, as on pizzas, it is that one. "Pagar aí" goes straight to how.
- Fixed on the way: "molho" was taken for a misspelt "milho", so "com molho e batata" kept the corn. In 0.9.33.
- `npm run conversas` lists the words of exported chats that the agent does not know, on this computer only (owner request, 2026-12-28). It was tried only with made-up chats.
- "Mesmo endereço" and "último endereço" bring back the address of the last delivery of the same chat (owner report, 2026-12-28), in 0.9.33. One saved elsewhere is never used, and it says when it has none.
- The agent reads what customers really write, from 26 exported chats the owner checked (2026-12-28), in 0.9.33: catchup, parmesão, molho cru, "somente carne e queijo", lists without "com", and "capricha na cebola". "Me avisa quando sair", "tá funcionando?" and thanks no longer call the team or the model. Nothing of the chats is in the project.
- The real model read 28 of 36 messages shaped like theirs (2026-12-28, US$ 0.016). The server now catches what it got wrong, whatever it answers: an item doubled, a portion of fries for the straw potato, "um sem X e o outro sem Y", and doubts the words already settle. Also fixed: "troco" no longer cancels what was left out. Run again with the new instruction, it read 29 of 36, with other mistakes: it is not consistent, so each kind found is now caught by the server too. Not run a third time.
- Owner decisions, 2026-12-28: "pizza pequena" is the smallest size, and the agent says so; there are no promotions, unless one runs in Promoções; and "hambúrguer com queijo" is the X-burguer, found by comparing whole recipes (bread, meat and amounts too), never by name. "Molhos" in the plural is not only the bottled ones: the agent asks which.
- No Docker and no relay (owner decision, 2026-12-27). While the computer is off, Action Connect keeps the messages and tries for about 51 hours.
- One migration, `202612260030_whatsapp_live`, which only adds tables.
- Fixed on the way: the pilot's relay answered 400 to `account.connected` and `account.disconnected`, so a disconnection never arrived and the provider would have ended the webhook. The PostgreSQL warning of the pilot comes from Prisma and is harmless with `pg` 8.
- The permissions **Responder conversas**, **Controlar o atendente virtual** and **Resolver envios sem confirmação** were only for the simulation. Review who has them before turning it on.
- Mine, not the owner's: every sentence, asking before using AI, 15 minutes for a summary, 30 days of conversations, US$ 10 a month, 500 sends a day, orders paid at the door straight to the kitchen, and handing over any message about an order in progress.

**Checked** (fictional data and stand-ins for Action Connect, OpenAI and Cloudflare, 2026-12-27): `npm test -- changed --low`, which picked nearly every suite. 117 parts passed. `data` failed because its old copy kept the new tables, and passed after the test was corrected. An independent review found ten defects, all fixed, eight with tests. The team's screen was used with desktop mouse, keyboard and emulated phone touch. **Not checked:** whole conversations with the real model, the real provider and tunnel, the restaurant's own menu and addresses, physical phones, and a printed slip. The buttons were checked the same day the same way: all 61 parts of `npm test -- changed --low` passed the first time. The notices and the payments were checked the same way on the same day, and passed the first time; one payment test with a race of its own was corrected and repeated four times. With the owner's approval, the real model read 14 fictional messages once and got all 14 right, for US$ 0.0051. The full set passed on 68d3653 for 0.9.21: 135 parts with `--low` and the speed suites without it. The installer was built from the same commit and passed the package test; `installer.ps1` and `updates.ps1`, which need an administrator, were not run. The same set passed on 9b08eda for 0.9.22, with its installer.

Next, the owner's decisions in the [checklist](docs/whatsapp-production.md#go-or-no-go), starting with a trial on the owner's own phone.

## Kitchen without screens, in 0.9.21

Built 2026-12-26 (owner request): the first trial has no KDS and works from printed slips. **Gestão → Estações → Só comandas** replaces the taps of each station with one **Pronto** per order, and finishing an order or sending the courier works without it. Off by default. One column (`202612260020_paper_kitchen`).

- Mine, not the owner's: a table's row offers **Receber e finalizar** and other rows **Receber** until the order is ready. The packing slip prints with the kitchen slips and again after an edit. Whoever takes orders can print a lost slip again.
- Until **Pronto**, a pickup or iFood customer is not told that the order is ready. Finishing directly tells iFood at that moment.
- Tempos counts only orders somebody marked ready by hand. The setting covers the whole kitchen, not one station.
- Checked with fictional data, desktop mouse and emulated phone touch: 112 of the 113 parts of `npm test -- changed` passed. `data` failed because its old copy kept the new column, and passed after the test was corrected. No physical printer was used.

Next, before the trial: assign a real printer to every station, switch to **Só comandas** and follow the list in ON-SITE-CHECKS.md.

## Orders opened from Pedidos online, in 0.9.21

Built 2026-12-26 (owner request). **Abrir pedido** opens the order over Pedidos online instead of only switching to Pedidos. **Aceitos** keeps only orders in progress, and refused requests leave after the service day. **Histórico** shows the last 30 days, with every detail behind a tap. No migration.

## Shared pizza flavours, in 0.9.16

Built 2026-12-26 (owner request). A linked **Sabores** group now shares names, ingredients and stations between pizza sizes, and each size keeps its prices and quantities. No migration, and nothing changes in a menu until someone joins the lists.

- **Cardápio → Grupos → Unir sabores** joins separate lists in one revision. Missing flavours and different recipes are decided one by one, and a price a size never had must be typed. The same flavour under two names is not recognized: rename one first.
- **Editar grupo** shows every size side by side. New ingredients are suggested in the proportion the menu already has between the sizes, never from fixed numbers. A new flavour is refused without every size's price.
- A new size made with **Duplicar produto** or **Vincular** asks how much to multiply the quantities by.
- **Selecionar** in any list of options or add-ons changes price, station and ingredients of several at once, or deletes them. It edits the open form, so nothing is published before **Publicar alterações**.
- Other linked groups still share their quantities.

Next, the owner joins the three lists in the restaurant's own menu, which was not available to compare here.

## Archived products, in 0.9.15

Built 2026-12-26 (owner request). Cardápio → Produtos hides archived products. **No cardápio** and **Arquivados** appear once one is archived, with counts that follow the search. New products from a spreadsheet still arrive archived, so they are under **Arquivados**. **Selecionar → Alterar** still cannot archive.

All 40 selected suites passed with fictional data, with desktop mouse and emulated phone touch. One phone group hit an occupied port and passed on retry.

## Packaging, in 0.9.15

Built 2026-12-26 (owner request). Pizza boxes and other packaging have their own list on each product, **Embalagem para levar e entrega** in Cardápio. No migration.

- Owner decisions: only pickups and deliveries take it, running out stops those sales while eating in goes on, and only packaging of a product is tracked. Bags and napkins per order are left out.
- It is reserved with the order, leaves the stock when the order is ready, and counts in Comprar em breve, Custos and the results. The kitchen never sees it.
- **Embalar sobras** on a table's order takes a box at once. There is no undo: correct it in Estoque with **Movimentar**.
- Mine, not the owner's: a box cannot be in the recipe and the packaging of one product, and the cost in Custos includes the packaging.
- Orders accepted before the packaging was published take none.

## Entregas → Rota sugerida, in 0.9.15

The restaurant's position is saved once in **Gestão → Integrações → Entregas → Localização do restaurante**, by tapping the local map or pasting coordinates (owner request, 2026-12-25). Every courier's route starts there and can include the return, or be recalculated from the road. Without a saved point, couriers mark it with the phone GPS as before, and that point lasts only while the screen stays open. No migration. The local planner puts overdue deliveries first and minimizes straight-line distance within that constraint for up to ten stops, then uses insertion for larger runs. It has no road or traffic data. Until GPS is available the list follows deadlines. A missing pin leaves navigation on the individual tickets. Each Google Maps link carries at most four destinations, coordinates only. No provider, database or delivery status changes.

All 40 selected suites passed with fictional data, including desktop mouse and emulated phone touch. The guide label was fixed and three phone groups passed on retry (reload, port collision and teardown timeout). Tests inspected the links without contacting Google.

Next on site, check GPS accuracy at the door and motorcycle navigation with several stops on the couriers’ phones. Some Maps clients may omit intermediate stops.

## Gestão → Diagnóstico, in 0.9.15

Replaces Saúde do sistema. Warnings come first, with the time of the reading and a shortcut to investigate each one. Closed general browsers are grouped separately from dedicated terminals. The same roles keep access. Within that group, store.publish adds local store and tunnel status, and settings.manage adds Mercado Pago configuration. No provider probe, public reachability test or migration. The next milestone is the on-site recovery check below.

Checked with fictional data. All 43 suites selected by `npm test -- changed` passed after fixing a test that matched a hidden browser too. Playwright covered desktop mouse and emulated phone touch, including store and payment shortcuts. Physical devices and external connections remain unchecked.

## Backup verification and recovery, in 0.9.15

Primos reads every new and imported archive in full before saving it. **Gestão → Dados → Salvar e testar cópia** makes a fresh copy and restores it in a disposable local PostgreSQL cluster without running the app there. It compares order and customer counts and checks for one service state. Daily copies do this automatically on the first run and then weekly, trying again the next day after failure. Dados and Diagnóstico show the result and last success. A rehearsal needs twice the database size plus 5 GiB free. Imported files are never executed by the rehearsal. Fixed imports that could display the upload time instead of the archive time. No migration.

Checked with fictional data. All 26 selected suites passed across the changed run and targeted retries. Fixed the archive date and help checks, rebuilt the package with the new module and retried two occupied browser ports. Tested desktop mouse, emulated phone touch, the bundled PostgreSQL tools and interrupted updates. A damaged dump with a readable preview failed the full read. The packaged run preceded the final switch to asynchronous removal of temporary files, exercised on the desktop retry.

Next, use the [recovery checklist](docs/recuperacao.md) to verify a real encrypted copy and its password on a second offline computer. The local rehearsal does not prove external storage, application sign-in or recovery on replacement hardware.

## Now

LAN testing can opt into HTTP with `API_ALLOW_HTTP=1` on one private interface. See [development setup](docs/development.md#shared-http-phone-testing-without-certificates-windows). Use fictional data only. Physical LAN testing remains open.

The core system is built and checked in software: orders, kitchen stations, cashier, deliveries, menu, stock, reports, printing, backups, the Windows installer and signed updates. [0.8.0](https://github.com/vicente-higino/primos/releases/tag/v0.8.0) added order recovery, payment retries, offline courier steps, bulk menu edits, stock forecasts and financial reports. 0.9.0 adds configurable payments, Financeiro, Clientes and Promoções, and the online store, which stays off until the owner turns it on. 0.9.1 makes later updates download only what changed. 0.9.2 starts a stopped Primos from its shortcut and finishes the Portuguese messages. 0.9.3 adds loading screens and sign-in codes by e-mail for the online store, hidden until the owner sets them up. 0.9.4 opens Gestão on a home page. 0.9.5 adds production batches, several stations on one kitchen screen, the couriers' route button and Google's map for the online store, off until the owner saves a key. 0.9.6 keeps that map working behind Cloudflare's Rocket Loader and fills the address from a tap on the map. 0.9.7 adds a search that opens any screen, full stock counts, a shopping list by supplier, kitchen losses and optional expiry dates, a QR code of the store on slips, scheduled publication, promotions on the Totem, batches on the kitchen screen and help by WhatsApp. Verify the signed download after publication. An earlier release, [0.7.6](https://github.com/vicente-higino/primos/releases/tag/v0.7.6), was published on 2026-12-22, and its download passed both signature checks. The owner's first update of an installed copy, from 0.5.0 to 0.7.0, failed and went back to 0.5.0: PostgreSQL could not start for about a minute.

A taken database port is the likely cause, not yet confirmed in that PC's database log. Port 55440 is in the range Windows lends to any program. 0.7.1 has the fix: the launcher starts PostgreSQL on another free port for that run, and new installs choose one from 15440. Checked with the built package, a taken port, and 0.5.0 before and after it on the same data. Not checked: the real installer, service and updater (`tests/updates.ps1` needs an administrator). The service crash at 19:06 on 2026-12-21 is unexplained.

Up to 0.7.1, **Procurar atualizações** disappears once a version is found, so a newer one is offered only after the service restarts. A failed update also stays on screen after a newer version is installed by hand. 0.7.2 fixes both. The owner's PC went from 0.5.0 to 0.7.1 with the setup file on 2026-12-21. The first update from inside Primos to succeed there was 0.7.6 to 0.8.0, on 2026-12-22.

The owner confirmed the restaurant uses the installed version and HTTPS.

**Checked for 0.9.19** (fictional data, 2026-12-26): the full set, `npm test`, on the released commit, on the owner's PC with Windows, in 17 minutes. 131 of 132 parts passed the first time. `package` reached its 180-second limit while the PC was busy and passed alone in 156 seconds, so that limit is too tight. [The release](https://github.com/vicente-higino/primos/releases/tag/v0.9.19) was published the same day, and its signature, checksums and every packed file were checked after downloading. It has no migration. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change. **Not checked:** updating the restaurant's PC, following an order from a real phone, and physical devices.

**Checked for 0.9.18** (fictional data, 2026-12-26): the full set, `npm test`, on the released commit, on the owner's PC with Windows. All 132 parts passed the first time in 14 minutes. [The release](https://github.com/vicente-higino/primos/releases/tag/v0.9.18) was published the same day, and its signature, checksums and every packed file were checked after downloading. It adds one column (`202612260010_totem_payment`), false for every request saved before. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change. **Not checked:** updating the restaurant's PC, a real Pix or card on the Totem, and physical devices.

**Checked for 0.9.17** (fictional data, 2026-12-26): the full set, `npm test -- --low`, on the released commit, on the owner's PC with Windows. All 131 parts passed the first time in 50 minutes. [The release](https://github.com/vicente-higino/primos/releases/tag/v0.9.17) was published the same day, and its signature, checksums and every packed file were checked after downloading. It has no migration. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change. **Not checked:** updating the restaurant's PC, the new drawings with its own menu, and physical devices.

**Checked for 0.9.16** (fictional data, 2026-12-26): the full set, `npm test`, on the released commit, on the owner's PC with Windows. All 132 parts passed the first time in 14 minutes. [The release](https://github.com/vicente-higino/primos/releases/tag/v0.9.16) was published the same day, and its signature, checksums and every packed file were checked after downloading. It has no migration. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change. **Not checked:** updating the restaurant's PC, joining the flavours of its own menu, and physical devices.

**Checked for 0.9.15** (fictional data, 2026-12-26): the full set, `npm test`, on the released commit, on the owner's PC with Windows. It passed in 17 minutes. `print-agent` failed once and passed alone: Windows still held the temporary folder the test deletes at its end. [The release](https://github.com/vicente-higino/primos/releases/tag/v0.9.15) was published the same day, and its signature, checksums and every packed file were checked after downloading. It has no migration. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change. **Not checked:** updating the restaurant's PC, a rehearsal of its own backup, courier routes on real phones, and physical devices.

**Checked for 0.9.14** (fictional data, 2026-12-25): the full set, `npm test -- --low`, on the released commit, on the owner's PC with Windows. All passed the first time in 48 minutes. [The release](https://github.com/vicente-higino/primos/releases/tag/v0.9.14) was published the same day, and its signature, checksums and every packed file were checked after downloading. It adds one empty column (`202612250030_store_today`). `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change. **Not checked:** updating the restaurant's PC, its own menu in the new store look, and physical devices.

**Checked for 0.9.13** (fictional data, 2026-12-25): the full set, `npm test`, on the released commit, on the owner's PC with Windows. All passed in 18 minutes. [The release](https://github.com/vicente-higino/primos/releases/tag/v0.9.13) was published the same day, and its signature, checksums and file list were checked after downloading. It has no migration. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change. **Not checked:** updating the restaurant's PC, a real Cloudflare account and physical devices.

**Checked for 0.9.12** (fictional data, 2026-12-25): the full set, `npm test -- --low`, on the released commit, on the owner's PC with Windows. All passed the first time in 46 minutes. [The release](https://github.com/vicente-higino/primos/releases/tag/v0.9.12) was published the same day, and its signature and file list were checked after downloading. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change. **Not checked:** updating the restaurant's PC, its two migrations on real data, and physical devices.

## Finding the order number after the Totem, in 0.9.19

Built 2026-12-26 (owner request: a customer who closed the last screen lost the number). The owner also confirmed that payments on the Totem work.

- **Como podemos te chamar?** before paying, with **Pular**. The name goes on the order, so staff can call it. The letters are on the screen, without accents, for a Totem without a keyboard.
- **Últimos pedidos** on the first screen: number, first name, items and time of the last 15 minutes.
- A QR code on the last screen opens the order's page of the online store, with progress and notices. Only while the store is on the internet. Canceling stays with the Caixa.
- The last screen stays 45 seconds instead of 20, and its button is **Já anotei o número**.
- Mine, not the owner's: the times, and showing the first name in public. No migration.

Checked with fictional data, with mouse and emulated touch. **Not checked:** the page opened from a real phone through the store's address, a printed ticket (no printer at the Totem yet), and the real Totem screen.

## Hot dog from the side in the store's drawings, in 0.9.19

Built 2026-12-26 (owner decision, between proposals by Claude and Codex: Codex's side view with a loose pile of straw potatoes). The ten usual toppings no longer hide each other. Each has its own place, and leaving one out moves nothing else. The two sausages, the long linguiça and half and half are easy to tell apart. No migration.

Checked with fictional data, with mouse and emulated touch. **Not checked:** the restaurant's own menu and real phones or tablets.

## The online store's look and QR payment on the Totem, in 0.9.18

Built 2026-12-26 (owner request). The Totem shows the store's pages, with the same photos, drawings, colour and product screens, and takes Pix and cards by a QR code on the screen. **Pagar no caixa** stays.

- Paid by QR code, the order goes to the kitchen already paid and stays out of the drawer. What cannot be made is refunded by itself.
- It needs Mercado Pago in **Integrações** and **Pix agora** or **Cartão agora** in the published store. **Gestão → Pagamentos** has the **Totem** mark of each method, on by default, so both appear by themselves after the update where the store already takes them.
- It works with the store closed, and sells what the store hides. When a price changes during an order, the Totem asks to confirm it instead of starting over.
- One new column (`202612260010_totem_payment`), false for every request saved before.
- Mine, not the owner's: 5 minutes for a Pix and 10 for a card, products out of stock shown instead of hidden, and no switch of its own.

Checked with fictional data and a stand-in of Mercado Pago, with mouse and emulated touch. **Not checked:** a real Pix or card, reading the codes with real phones, a real Totem screen and its on-screen keyboard, and photos on it.

## Ingredients left out of a pizza leave its drawing, in 0.9.18

Fixed 2026-12-26 (reported by the owner on 0.9.17). In the online store, **Vem com** on a pizza changed the order but not the drawing. The same held for ingredients of a choice or an add-on in other products. Without its cheese a pizza shows the sauce. The order, price, slips and stock were already right.

Checked with fictional data, with mouse and emulated touch. **Not checked:** the restaurant's own menu and real phones.

## Style "Forno" for the store's drawings, in 0.9.17

Built 2026-12-26 (owner decision: direction A of the proposal by Codex, over the drawings that already worked). Every drawing has volume and baked colours, with shades worked out in `app/src/store/art.tsx` from each ingredient's own colour. The patterns, half and half, add-ons, sizes and the choices in **Desenhos** are the same. New figure: **Bolo**. No migration.

- Changed from the proposal: toppings are never cut at the middle, halves have a line between them, the hot dog is longer, and bottles carry a mark of no brand.
- **Na pizza**: **Espiral** is now **Raios** and **Zigue-zague** is **Ondas**.

Checked with fictional data, with mouse and emulated touch. **Not checked:** the restaurant's own menu and real phones or tablets.

## More detail in the store's drawings, in 0.9.17

Built 2026-12-26 (owner request, the rest of a list of ideas). No migration.

- Sandwich layers have textures, sauces run between them, and there are four kinds of bread.
- What the customer chooses, such as the patties, can be moved with the other layers in **Produtos**.
- Bottles, cans, cups and portions follow the size in their name. New figures: **Nuggets**, **Anéis de cebola**, **Suco**, **Café** and **Tigela**. What goes over a portion is drawn on it.
- On a product's page, what is added drops into place, unless the device asks for less motion.
- Mine, not the owner's: every shape, the suggestions by name and how much sizes differ. An ingredient already edited keeps its look, such as **Fatia** for cheese, until changed in **Desenhos**. No stuffed crust: nobody said it is sold.

Checked with fictional data, with mouse and emulated touch. **Not checked:** the restaurant's own menu and real phones or tablets.

## Detailed pizzas in the online store, in 0.9.17

Built 2026-12-26 (owner request, chosen from samples). Pizzas have a baked crust, sauce, melted cheese, slice lines and a shape for each topping. Add-ons appear on the half or the whole they were asked for. The smallest pictures leave out the finest details.

- **Loja online → Desenhos** chooses each ingredient's shape in **Na pizza**, and shows a pizza among the examples. No migration: looks saved before get a suggested shape.
- Mine, not the owner's: the suggested shapes, and new starting colours for olives and for ingredients that were grey, such as tuna, banana and cinnamon.

Checked with fictional data, with mouse and emulated touch. **Not checked:** the restaurant's own flavours and real phones or tablets.

## Chosen patties in the sandwich's pattern, in 0.9.17

Built 2026-12-26 (owner request). Patties chosen in a group were drawn together at the bottom. Now each goes under its own repeat of the recipe: patty, cheese, ham, bacon, then again. With nothing repeated in the recipe they stay together at the bottom.

Checked with fictional data. **Not checked:** the restaurant's own menu and real phones or tablets.

## Tap buttons instead of typing, in 0.9.15

Built 2026-12-25 (owner request). Common answers are buttons, and typing another stays possible. No migration.

- Reasons for editing, cancelling and refunding an order, correcting or reversing a payment, staff discounts, courtesies and print jobs, all through `ReasonField`.
- **Valor exato** and notes for **Troco para**, cash already received on a delivery order and **Dinheiro recebido** in Entregas and on the courier's screen, shared with the Caixa through `CashNotes`.
- 5, 10, 15 and 20 for a staff discount, in % or R$. **Tudo** and **Metade** for a courtesy.
- Mine, not the owner's: the reasons' words and the discount values.

Checked with fictional data: the suites `changed` picks, with mouse and emulated touch. **Not checked:** real phones or tablets.

A second group, built the same day (owner request), with `QuickFill.tsx` and `phrases.ts`:

- Phrases for the kitchen by station, and for the whole order. A tap adds one to the note, another takes it out. The Totem has none.
- **Mesa** 1 to 12 for **Agora** orders. Choosing another **Tipo** clears a table's name.
- Quantities in **Perdas**, ½ to 3 batches, 3, 5, 7 or 30 days for an expiry date, **Tudo** and **Metade** for a Fiado payment, **Casa** and **Trabalho** for an address.
- **Chegou tudo**, **Não chegou** and **Recusar tudo** per item of a purchase in Financeiro, with common reasons to refuse.
- Mine, not the owner's: the phrases, twelve tables, the quantities and the days.

A third group, built 2026-12-26 (owner request), for the office:

- Common reasons in every remaining correction, cancellation and adjustment of Financeiro, Estoque, Fiado, Repasses and Clientes. `ReasonForm` now asks for its list.
- **Hoje**, **Ontem** and **Anteontem** for when money moved, and **Hoje**, 7, 15 or 30 days for a due date. Installments, supplier terms, delivery time, Fiado limit and term, and the days a machine takes to pay are buttons too.
- The menu's own categories when editing one product or several, and the unit of a new ingredient.
- Mine, not the owner's: the reasons, days and amounts. The type of a financial account keeps its list: it has eight options and rarely changes.

**Quem aprova** shows who can approve a cancellation, refund, courtesy or discount as buttons (owner decision, 2026-12-26), from `/api/approvers`: only logins of people with a PIN and the permission. The PIN is still typed. Fixed kitchen screens, where nobody is signed in, still ask for the login.

## Kitchen losses on the KDS and expiry dates in Hoje, in 0.9.15

Built 2026-12-25 (owner request). No migration.

- A dedicated KDS has **Perdas** beside **Produção**. Each loss needs the user and PIN of someone with **Registrar perdas**, and is recorded in their name. That permission now also allows setting a PIN.
- **Gestão → Hoje** shows **Validade** when something with a date expires within three days or already did. **Ver validades** opens Estoque with **Vencendo** on. Without dates there is no line.

Checked with fictional data: the suites `changed` picks, with mouse and emulated touch. **Not checked:** a physical kitchen tablet.

## Couriers with one tap and the time at the door, in 0.9.15

Built 2026-12-25 (owner request). No migration.

- In **Entregas**, one tap on a courier assigns the order, and **Desfazer** beside the message takes it back. **Mais → Tirar entregador** leaves an order without a courier before it goes out. An order that had come back shows **Retornou** again.
- A step a courier recorded without signal counts from when they confirmed it, in the history, in Tempos and for the day of their pay. The phone sends how long the step waited, so a wrong clock changes nothing. Steps already recorded keep their times.
- Mine, not the owner's: with more than six couriers the list keeps **Atribuir**, several selected orders still need it too, taps within 0.6 s of a choice, or of its answer, are ignored, and a late step in a closed month counts from when it arrived.

Checked with fictional data: the suites `changed` picks, with mouse and emulated touch. **Not checked:** a real phone without signal.

## Receber fiado with Fiado off, in 0.9.15

The Caixa showed **Receber fiado** even with Fiado off. It now shows only while Fiado is on, someone still owes, or the debts could not be checked. The notice in **Fiado** says the same.

## Order of the drawing's layers in the online store, in 0.9.15

Built 2026-12-25 (owner request). **Loja online → Produtos → Editar** lists the layers of a sandwich or hot dog, with ↑ and ↓ beside the drawing, and **Usar a ordem automática** to undo. No migration: the order is in the product's published configuration, as ingredient ids that customers never receive. What the customer chooses in a group stays at the bottom. Pizzas have no order.

Add-ons in a sandwich follow its pattern (owner request): one more patty and one more cheese make patty, cheese, patty, cheese, and so for any layer. Mine, not the owner's: an ingredient the sandwich did not have goes over each repeated layer, or on top when nothing repeats.

Hot dogs are longer and follow the restaurant's (owner request): two short sausages end to end, one long linguiça, or half of each. The new look **Salsicha** is the start for that name. A salsicha someone already edited keeps **Carne**, a long one, until changed in **Desenhos**.

Checked with fictional data: the suites `changed` picks, with mouse and emulated touch. **Not checked:** the restaurant's own menu and real phones or tablets.

## Payment choice and empty pages in the online store, in 0.9.15

Built 2026-12-25 (owner request). The ways to pay are tap buttons side by side, under **Pagar agora** and **Pagar na entrega** or **na retirada** when both exist. The change for cash uses the same buttons. An empty cart, no orders and a product no longer sold show a centred message with **Ver o cardápio**. On wide screens the title and the bottom bar line up with the page. The store's icons are the favicon of primoslanches.com (owner request, 2026-12-25), with square versions for phones, and its P is the notice badge.

## Store status and today's hours in Pedidos online, in 0.9.14

Built 2026-12-25 (owner request). The top of the screen said the store was taking orders even outside its hours. It now tells what customers see: open, closing, closed, paused, full, switched off or not published, until when and when it opens again. Entrega and Retirada appear apart when they differ.

- **Fechar mais cedo hoje**, **Fechar mais tarde hoje**, **Abrir agora** and **Voltar ao horário normal** change only today's hours, for whoever has `online.pause`. **Pausar** can last until the next opening. **Ligar loja** is there for `store.publish`.
- Migration `202612250030_store_today` adds the empty column `StoreState.today`.
- Mine, not the owner's: the permission, times up to 18 hours ahead, and accepted or scheduled orders staying after an earlier closing.

Checked with fictional data: the suites `changed` picks, with mouse and emulated touch. **Not checked:** the restaurant's own database and a real phone or tablet.

## New look of the online store, in 0.9.14

Built 2026-12-25 (owner request, from prototypes: Vitrine's layout with Montagem's drawings). No migration.

- Photos lead. A product without one is drawn from its recipe, and the drawing follows what the customer leaves out, adds or chooses. See [Drawings](docs/storefront-branding.md#drawings). The sausages of a hot dog stick out of both ends of the bread (owner request, 2026-12-29, unreleased).
- **+** puts a product in the cart as it comes, with **Desfazer**. One that needs a choice opens.
- **Loja online → Desenhos** edits how each ingredient looks. Drinks, portions and sweets are chosen in **Produtos**.
- Mine, not the owner's: drawings start on, the suggested looks, and the opening product (the first **Destaque**, or the most ordered).
- An installed store changes look when it updates, without publishing.
- With the computer off, the message follows the published hours: a fault with the phone and WhatsApp while the restaurant should be open, **Fechado** and the next opening outside them (owner request).

Checked with fictional data, with mouse and emulated touch from 320 px up. **Not checked:** the restaurant's real menu, real phones and real photos.

## Install banner in the online store, in 0.9.14

Built 2026-12-25 (owner request). The store's home page invites to install the app: a button where the browser offers it, the steps on iPhone and iPad, where only the installed app receives notices. Closing it is remembered on that device. It does not appear at a table, without connection or inside the app. Checked in an emulated Android, iPhone and desktop. **Not checked:** real phones.

## Cloudflare page in Integrações, in 0.9.13

Built 2026-12-25 (owner request). The token moved from **Telas na rede (HTTPS)** to **Integrações → Cloudflare**, since the screens, couriers, managers and store all use it. A token already saved stays, and no migration is needed.

- The page lists the permissions by feature and marks the ones in use, from what is saved in Primos. It does not ask Cloudflare which permissions the token really has; a missing one still appears as an error on the feature that needs it.
- The pages that use the token lead there while it is missing.

Checked with fictional data: the suites `changed` picks, with mouse and emulated touch. **Not checked:** the installed version with a real token.

## Store menu while the computer is off, in 0.9.13

Built 2026-12-25 (owner request). Two parts, no migration.

- **Fixed:** a returning customer saw Cloudflare's error page instead of the menu kept in the browser, because the service worker took any answer as the restaurant's.
- **New, off by default:** **Endereço da loja online → Com este computador desligado → Mostrar o cardápio**. A Worker in the owner's Cloudflare account shows a copy of the page, menu and photos to everyone. Customers can fill the cart; orders need the computer on. See [how it works](docs/storefront-architecture.md#the-menu-while-the-computer-is-off).
- Mine, not the owner's: the 10 seconds of waiting, changes sent every five minutes, and never queueing orders.

Checked with fictional data: the suites `changed` picks, with the real Worker file running in Node against a stand-in for Cloudflare, and in a browser with mouse and emulated touch. **Not checked:** a real Cloudflare account, the token's new permissions, the free plan's limits in use, and a real phone. Nothing was installed or published. **Next:** the owner adds the permissions to the token after updating to 0.9.13 and tests with the service stopped.

## Entregador instead of motoboy, in 0.9.12

Built 2026-12-25 (owner request). Screens, messages, guides, exports and printed slips say **entregador**. Searching "motoboy" still finds the same places.

- Migration `202612250020_entregador` renames one expense category, only while it has its original name.
- Not changed: roles the restaurant named "Motoboy", past entries and audit events, and the internal IDs `motoboys` and `motoboys-entrega`.

Checked with fictional data: the affected suites (`npm test -- changed --low`) and the browser screens at desktop and phone sizes. **Not checked:** the migration on the restaurant's own database.

## Undo a departure, in 0.9.12

Built 2026-12-25 (owner request). **Desfazer** beside the message after **Registrar saída** or **Registrar saída de todos**, and **Mais → Desfazer saída** while an order is on the road, put it back in **Prontos para sair** with the same courier. No migration.

- For who can dispatch, never from the courier's own screen. There is no time limit and no question before it (mine, not the owner's).
- Both steps stay in the history, as "Saída desfeita". A group goes back whole or not at all.
- A step the courier recorded for that departure becomes **Conflito** on the phone. The restaurant must then ask what happened.
- What already went out is not called back: a message to the customer, the dispatch told to iFood, a printed slip.

Checked with fictional data: the affected suites (`npm test -- changed --low`, on top of the Caixa rework), with undoing one departure and a group from both buttons with a mouse and emulated touch. **Not checked:** a real phone, or a courier's phone without signal at the moment of the undo.

## Caixa rework, in 0.9.12

Built 2026-12-25 (owner request, from an approved prototype).

- The result of each operation and its print button show at the top. **Fechar caixa** is in the header, **Sangria ou suprimento** starts the summary (in the header on phones), and refunds have their own button.
- A courier's deliveries show once, under **Acertos pendentes**. Their window lists them all, and each opens alone.
- A payment recorded elsewhere during the count keeps the typed amount and asks for another check.
- Amounts accept `1.234,50`. Common reasons for sangria and suprimento are buttons. Differences read **Falta** or **Sobra**.
- After closing, the Caixa asks for the reason of a difference and the cash that stays. The next opening shows it beside the count. Migration `202612250010_shift_follow_up`.
- **Histórico de turnos** filters by who opened, days and **Com diferença**, also in Gestão.
- The owner left out counting by notes. Mine, not the owner's: both answers are optional and written once, the opening is never filled in, and the suggested reasons.

Checked 2026-12-25 with the suites `changed` picks for it (102 of 167), run with `--low`, with mouse and emulated touch. **Not checked:** the full set, physical devices, and the migration on the restaurant's data.

## Compact Entregas list, in 0.9.12

Built 2026-12-25 (owner request, from an approved mockup). **Entregas** shows the open deliveries in groups by what comes next, from **Sem entregador** to **Para acerto**, with the minutes left first. No server change.

- One order takes about a third of the height it did on a computer. **Mais** has the phone, **Editar pedido**, **Imprimir entrega**, **Reatribuir**, the history and **Cancelar pedido**.
- **fora do prazo** at the top lists only the late orders. Orders turn amber from 5 minutes.
- **Troco levado** is typed once, on the order, and **Registrar saída de todos** uses it. That button covers only the orders the search and filters show.
- Each courier's button shows what they already have, such as "1 em rota".

Checked with fictional data: the affected suites (`npm test -- changed --low`), and the list with a mouse and emulated touch at desktop and phone sizes. `changed` now also picks `script:editing`, which edits a delivery. `live desktop 3` failed once because port 5313 was still taken, and passed alone. **Not checked:** a real phone, tablet or cashier screen.

## Caixa list and orders without a name, in 0.9.12

Built 2026-12-25 (owner request). Long lists in the Caixa scroll instead of squeezing their rows over each other. Orders without a name, deliveries included, are saved with none and show only their number. The old texts "Mesa sem identificação" and "Cliente" stay in saved orders but are no longer shown, printed or exported. Checked with `npm test -- changed`, with mouse and emulated touch. Not checked: physical devices and paper.

## Online store as an app, with notices, in 0.9.11

Built 2026-12-24 (owner request). Customers can install the store, open its menu without signal after one visit, and turn on Web Push notices of their own order. [Guide](docs/online-ordering.md#app-and-notices).

- No account, key or setting: messages go straight to the browser's push service, encrypted. Migration `202612250001_store_push`.
- Mine, not the owner's: which changes are told, no switch in Gestão, one hour until a notice expires, four tries, five browsers for each order.
- Only order notices. Offers by push would need their own consent and a decision of the owner.

Checked with `store-push` and `store:push`, with mouse and emulated touch, and by hand from the demo store: a real notice arrived in Chrome through Google and in Edge through Microsoft. **Not checked:** Android, iPhone and iPad devices, Firefox and Safari, and the store's real address, which it needs.

## Integrações by purpose, in 0.9.11

Built 2026-12-24 (owner request). **Gestão → Integrações** was one long page with every service. It is now a short list grouped by purpose (Acesso às telas, Loja online, Entregas and, on demo databases, Testes), with the state of each service. Each one opens on its own page, and the manager search finds the five that every installation has.

- On the installed version, opening the page waited each time for Windows to list this computer's addresses: 1.7 to 2.8 seconds on the owner's PC. The settings now come at once, and only **Telas na rede (HTTPS)** asks for the addresses, without holding the page.
- **Loja online** inside Integrações is now called **Endereço da loja online**. No setting, permission or saved value changed.

Checked with `npm test -- changed`, with mouse and emulated touch. Not checked: physical devices, and the time to open on the installed version.

## Help for the staff, in 0.9.9

Built 2026-12-24 (owner request). A **?** beside each screen's title opens short guides for that screen, and **Ajuda** in the account menu lists and searches all of them. Six dialogs where a mistake is costly have their own **?**. [Guide](docs/using-primos.md#help-inside-the-app).

- 102 guides in Portuguese: the daily ones in `app/src/help/guides.ts`, those of the office in `office.ts`. Each is one task in 3 to 6 steps, shown only to whoever can open the screen and do it. No server, database or internet.
- `tests/help.test.ts` fails when a guide names a button that no screen has, or a place that does not exist.
- Every section has at least one, and `tests/help.test.ts` fails when a new section has none. The simulated iFood and WhatsApp have none.

Checked with `live:help` and `live:screen-stations`, with mouse and emulated touch. Not checked: physical devices, and the wording with the staff who will read it.

## Search, descriptions and select-all in the role editor, in 0.9.8

Built 2026-12-24 (owner request). **Gestão → Funções → Editar** has **Buscar permissão**, which matches names, descriptions and groups without accents. Each group and each permission shows a short description, and each group has **Marcar tudo** and **Desmarcar tudo**. During a search those buttons change only the permissions found. Sensitive permissions still need the confirmation before saving.

## Pedidos and customer history on dedicated screens, in 0.9.8

Fixed 2026-12-24 (owner report). On a dedicated Caixa or Delivery screen, **Buscar cliente** showed "Esta tela ou função não permite esta operação." and never loaded **Pedidos anteriores**, and the shortcuts to repeat an order never appeared. The list of routes for dedicated screens was missing this one. A phone order repeated on the Caixa now becomes a counter order, the only kind that screen takes. Both screens also have **Pedidos** (owner request), with the queue, **Histórico** and the search; the Delivery screen sees only delivery orders, and the Totem none. The Caixa completes ready counter orders from there with **Receber e finalizar** and **Finalizar pedido** (owner decision, 2026-12-24); the Delivery screen does not. Staff screens and slips now call the order types **Agora** and **Levar** (owner request). The online store, messages to customers and Financeiro account names keep **Retirada** and **Consumo no local**.

## Online Pix and cards through Mercado Pago, in 0.9.8

Built 2026-12-24 (owner request). Off by default, set up in **Gestão → Integrações → Mercado Pago**, **Loja online → Pix agora** and **Cartão agora**. [Guide](docs/online-ordering.md#pix-confirmed-by-mercado-pago).

- Owner decisions: the customer pays while ordering, staff receive the order already paid, and one that is not accepted is refunded by itself. After acceptance, a refund needs someone with **Registrar reembolsos**. Online payments stay out of the drawer, so `Payment.shiftId` can be empty.
- Cards are typed only on Mercado Pago's own page. A refused one can be tried again. If two pages end up paid, one counts and the other waits for a person.
- Every charge and refund is a row (`PixCharge`, `PixRefund`) written before Mercado Pago is contacted. Migrations `202612240040_online_pix`, `202612240041_online_cards` and `202612240042_card_first`.
- A Pix whose code cannot be made in about a minute goes on as before: the restaurant accepts, the customer pays to its own key and the Caixa confirms.
- Mine, not the owner's: 20 seconds between lookups (60 with notices), a single card payment unless changed, 30 minutes to pay by card, an hour more while Mercado Pago examines it, the restaurant's e-mail as the payer, and the same automatic refund when nobody answers in time or the customer gives up before the answer.

Checked with `store-charges`, `store-cards`, `store:charges` and `store:cards` against a stand-in written from the public documentation, with mouse and emulated touch. **Not checked:** the real Mercado Pago. Before use: a charge, a payment, a notice and a refund of each kind with the owner's account, whether the payer's e-mail is accepted, the smallest term for a code, and whether the card page offers only cards, returns to the order and accepts another card after a refusal. The cancel address and the signature's text come from related pages, since the page for online orders could not be read.

First contact with the real service, 2026-12-24, with charges of R$ 1,00 (owner's account): the card page was refused because `wallet` is not a type that can be blocked, although their guide names it. Fixed in 0.9.10: the list is now `ticket`, `atm`, `bank_transfer`, `account_money` and `digital_currency`, and the stand-in now refuses any other type too. The Pix is made and fails at once (402, `processing_error`), cause unknown; a Pix key registered in the account is the first thing to check. Until it works, a Pix goes to the restaurant's own key. Mercado Pago's reason for a refusal is now written in the server's log.

The owner reported on 2026-12-25 that Pix and card payments work with the real Mercado Pago, and so do refunds, both made by hand and automatic. The Pix refusal above ended with the real account and a Pix key registered in it.

Charging on the Point machines from the Caixa was built on 2026-12-27; see [its section](#charging-on-mercado-pago-machines-in-0924).

## Estoque improvements, in 0.9.7

Built 2026-12-24 (owner request).

- **Forms no longer lock when an order arrives.** Every order that reserved a controlled ingredient moved the version of the whole stock, and any open form could not be saved. Each action now checks only what it depends on: the counted balance, the cost shown, the recipe, or the version of that purchase or supplier. A count whose balance moved asks to be checked and keeps what was typed. A form sent twice is recorded once.
- **Movimentar** has buttons for the usual reasons of a loss, and a count no longer needs a reason. Forms take kg and L besides g and ml. **Saldos** starts with what is low and says how long each ingredient lasts. **Custos** lists every product, lowest margin first.
- **Contagem** counts the whole stock on one or more phones, saved line by line. It hides the expected balance until **Conferir diferenças**, and nothing moves before **Aplicar contagem**. Each line keeps the balance of its moment, so orders finished meanwhile are not taken for losses. Ingredients nobody counted stay as they are. Migration `202612240030_stock_counts` only adds tables.
- **Comprar em breve → Por fornecedor** is a shopping list in the supplier's packs, such as "2 caixas de 24", with the last day to order. Pack sizes and delivery days come from the supplier in Financeiro, and the suggestion now covers the delivery days too. The supplier is the last one bought from. **Montar compra** fills the purchase; nothing is ordered before **Confirmar pedido**.
- **One place to buy.** Whoever has **Gerenciar compras** always creates purchases in Financeiro → Compras, also from Estoque, and with **Gerenciar fornecedores** edits suppliers there. Receiving stays in both. Roles with only **Gerenciar o estoque** keep the short forms in Estoque and gain no access to money.
- **Cozinha → Perdas** records what burned, fell or spoiled, with quantities and no costs, through the new permission **Registrar perdas**. Migration `202612240031_kitchen_losses` gives it to the roles that already record batches or manage the stock.
- **Validade** is optional (owner decision) when registering an ingredient, receiving goods or recording a batch. With a date, Saldos warns three days before and has a **Vencendo** filter. Primos takes the oldest goods as used first, so the quantity is an estimate. Without dates nothing changes on screen. Migration `202612240032_expiry` adds one empty column.

Checked in emulated phone and desktop browsers with fictional data. Not checked: physical phones, and a count with several people at once.

## Production on the kitchen screen, in 0.9.7

Built 2026-12-24 (owner request). A dedicated KDS has **Produção**. Nobody is signed in there, so each batch asks for the cook's user and PIN and is recorded in their name. The user stays filled in for the next batch, the PIN never. Cooks need to set a PIN once, on a general screen. No migration. Checked with `screen-production` and `live:screen-production`, with mouse and emulated touch. Not tried on a physical tablet.

## Scheduled publication of the store, in 0.9.7

Built 2026-12-24 (owner request). **Loja online → Situação → Publicar** can publish at a set time. Only one publication waits at a time, and publishing anything else cancels it. Migration `202612240021_store_due` only adds columns. Checked with `store-schedule` and `store:staff`, with mouse and emulated touch.

## Promotions on the Totem, in 0.9.7

Built 2026-12-24 (owner request). The Totem shows and applies automatic promotions, and refuses to charge a total it did not show. An active promotion without a channel condition now reaches it too. No migration, and nothing changes while every promotion is off. Checked with `crm-totem` and `live:totem`, with mouse and emulated touch.

## QR code of the store on slips, in 0.9.7

Built 2026-12-24 (owner request). **Loja online → Links e QR** can end payment receipts, packing slips or both with a QR code of the store, opening the home page or a named link that counts visits. Off by default, and never on iFood orders. Migration `202612240020_slip_qr` adds one empty column. The images for network and Windows printers were read back by a decoder, and `store-slips` covers when a slip gets one. Not checked: any physical printer. Computers with the print agent need its installer run again to print the code.

## Steady controls and fresh editors, in 0.9.7

Built 2026-12-24 (owner request). Three known issues are fixed. In Novo pedido, the first or last choice no longer makes the end of the list jump, and on phones − and + stay in place when a quantity falls below its minimum. In Cardápio, a product, group or add-ons opened just after publishing follow the new menu instead of asking to be reopened, until something is changed. Checked with the `ingredients`, `quantities`, `group-board` and `editing` scripts, with mouse and emulated touch.

## Help by WhatsApp in the online store, in 0.9.7

Built 2026-12-24 (owner request). The order page has **Falar no WhatsApp** with buttons for the usual problems at each point of the order. Each opens WhatsApp with the problem and the order already written, and the customer sends it. The topics and texts are in `app/store/whatsapp.ts`. Checked at emulated phone and desktop sizes. Not checked: a real phone with WhatsApp.

## Search that opens any screen, in 0.9.7

Built 2026-12-24 (owner request). **Buscar** in the top bar, or Ctrl+K, opens any screen or section by name: every part of Gestão, Loja online, Financeiro, Clientes and Promoções, and the tabs of Estoque, Cardápio and Entregas. It ignores accents and knows other names, such as "backup" for **Dados** and "salário" for **Pessoal**. It shows to whoever can open Gestão, and lists only what their role opens. Back returns to the screen before. On phones, those people see only the dot of **Conectado**; connection problems are still written out.

The list is in `app/src/features.ts`, which reads the sections from the lists the screens use. It finds screens, not orders, customers or products. Tabs inside a section, such as **Maquininhas**, are found by name but open the section at its first tab. Checked in a browser at emulated desktop, tablet and phone sizes, not on a physical device.

## Managers away from the restaurant, in 0.9.11

Built 2026-12-25 (owner request and decision to allow everything). A third internet address opens the whole staff app, with its own tunnel, behind a Cloudflare Access e-mail code, a phone approved for one login and the new permission **Usar o Primos fora do restaurante**, which only Gerente has at first. Through it a manager may also do what the restaurant network may not: edit the menu, integrations, copies, updates and new printer destinations. The restaurant network keeps its limits. No migration. [Steps](docs/windows.md#managers-away-from-the-restaurant).

Not checked: a real Cloudflare Access application, tunnel or phone. The tests use local stand-ins.

## Google's map behind Rocket Loader, in 0.9.6

Found 2026-12-24 on the owner's store. With Cloudflare's Rocket Loader on, the script of Google's map never started in 0.9.5, and customers got the local map after about ten seconds. The script now comes from a file with the mark Cloudflare documents for leaving it alone. With the rewrite undone in a test browser, Google's map opened at the store's real address with the owner's key. Not checked: the fixed version behind Cloudflare.

A tap on either map now also fills street, district and city, and the number when the local map has a house there (owner request, 2026-12-24). A street and number the customer typed stay, and only the pin moves. Typing the number after marking the place no longer erases the mark.

## Route button for couriers, in 0.9.5

Built 2026-12-24 (owner request). Each delivery in **Minhas entregas** has **Abrir rota no mapa**, a link to Google Maps with the way to the marked point, or to the address when there is none. It needs no key. Checked at emulated phone and desktop sizes. Not checked: a courier's own phone.

## Map of the online store, in 0.9.5

Built 2026-12-23 (owner request). The address map opened on Jardim Primavera, in Duque de Caxias, the middle of the local map, instead of the restaurant's neighbourhood. It also stayed there when a street was chosen while it was open. It now opens on Jardim América and follows the chosen street, and its zoom buttons are 48 px.

Customers can also see Google's map (owner decision, 2026-12-23). It is off until a key of its own is saved in **Integrações → Mapa da loja (Google)**. The local map takes over without a key, past 300 maps a day, or when Google fails. Google's script runs in a frame, apart from the checkout. See [setup](docs/storefront-deployment.md#googles-map). Checked with a fake Google in the tests, and once with Google's real script on fictional data: its map draws, a tap marks the place and an invalid key brings the local map back. Not checked: a valid key limited to the store's address.

## Ingredients made in the restaurant, in 0.9.5

Built 2026-12-23 (owner request). **Estoque → Produção** holds recipes for what the kitchen makes ahead, such as pizza dough, and records each batch: flour and the rest leave the stock, and the dough enters it with their cost. Owner decision: ingredients leave when a batch is made, not when a pizza sells. Orders, reservations and Cardápio are unchanged, since pizzas already use a disc per size. Forecast and CMV follow. Migration `202612240010_house_recipes` only adds tables and empty columns. No recipe is created for the restaurant.

Cooks record batches in **Cozinha → Produção** with the new permission **Registrar produção**, without seeing costs (owner decision). Migration `202612240011_cooks_produce` gives it to kitchen-only roles and to those that manage the stock.

Open: a batch cannot be recorded above the registered balance. Shelf life of dough is not tracked.

## Gestão home page, in 0.9.4

Built 2026-12-23, and merged after the owner approved the screens. The owner found too many buttons in Gestão and chose a home page among three options. Gestão now opens on the day's numbers and six subjects (Relatórios, Loja online, Pagamentos, Equipe e acesso, Cozinha e impressão, Sistema) instead of 15 buttons, and a section shows only itself with a way back. Loja online has the same kind of first page instead of 12 more buttons. The rows of the subjects are in `app/src/management.ts`. A role with one section goes straight to it. Moving between two sections now takes going back first. On phones, a main menu of more than eight views folds to one row, and the last button opens the others. Tests open screens and sections with `openView` and `openSection` from `app/tests/management.ts`.

Checked on Linux with Node 22 and PostgreSQL 16: the changed live, store and fixture tests at desktop and phone sizes, the other live tests (with `ifood`, `menu-sheet` and `messaging`) at phone size only, and the `dialogs`, `group-board`, `quantities` and `inventory` scripts. Three live tests fail there, with and without this change: the Windows printer list, the outside copy, whose form accepts only a Windows path, and the one-row menu at 740 px in `interface.spec.ts`, where the installed Inter font is wider. The rest of that last test passed without that step. All three passed on the owner's Windows PC on 2026-12-23, at desktop and phone sizes, with a simulated printer list. Physical phones were not tried.

## Loading states, in 0.9.3

Built 2026-12-23 (owner request). Every screen, panel and dialog that waits for data now shows a turning wheel, centred, over a short line that says what is loading, instead of plain text at the left. Staff screens use `Loading` in `app/src/ui.tsx` and the online store `Loading` in `app/store/parts.tsx`, which also shows while the store's page itself downloads. It appears after 0.15 seconds, so quick answers do not flash. Without a connection, screens say **Aguarde a conexão** with no wheel. **Mesas** and the photo picker of **Loja online** used to look empty while loading. `loading.spec.ts` in the live and store suites holds the answers and checks the wheel at desktop and phone sizes. A step taken in the first moment after the app opened, such as an address typed with another view, could be missed: `navigation.ts` now listens before the screen is painted.

## Portuguese everywhere, in 0.9.2

Built 2026-12-23 (owner request). A passkey refused by the browser showed its English message in the online store. Browser and library messages are now replaced in **Minha conta**, in every staff screen when the connection is lost, and on both maps. The remaining English answers of the API and the two demo customer names were translated. Text drawn by the browser or Windows itself (the passkey window, required-field balloons, file and date pickers) follows the language of the device.

## Open a stopped Primos from its shortcut, in 0.9.2

Built 2026-12-23 (owner request). The shortcuts opened only the web address, so with the service stopped the browser showed an error. They now open `Primos.exe`, which starts the service first. See [Windows package](docs/windows.md). Checked with fictional folders and a fake server: not installed, start refused, update in progress and opening once Primos answers. The package and interrupted-update tests pass. The owner ran `tests/installer.ps1` and `tests/updates.ps1` as administrator on 2026-12-23, and both passed on the `PrimosTeste` copy: the shortcut started a real stopped service, an update of only the changed files worked and changed older shortcuts, and broken, tampered and interrupted updates went back. Not checked: answering the Windows administrator prompt from the shortcut, since the test already runs as administrator, and an update of the owner's own copy. All suites except the paid `whatsapp-eval` passed before the release. One phone test of a lost answer (`drafts.spec.ts`) failed once on an aborted page reload with six runs at a time, and passed three times when repeated. The owner's service was found stopped on 2026-12-23 with no crash recorded by Windows; its own log needs an administrator to read.

## Faster tests

Built 2026-12-23 (owner request). `npm test` runs every suite, `npm test -- changed` only what the changes since `master` need, and names choose suites. See [Tests](docs/development.md#tests). No test was removed. The full set took 15 min 25 s for 0.9.3, after about a minute of building and before repeating three failed parts by hand. On the same PC it now takes 11 min 43 s with the build and one automatic repeat of about two minutes, and 12 min 16 s in an earlier run with no failure. Memory is the limit there, not the processor: 2 to 4 GB of 16 are free.

`--low` (owner request, 2026-12-24) runs one part at a time below normal priority, so the PC stays usable. In a sample of unit, `live:roles` and `payments`, the processor peaked at 56% instead of 97% and the least free memory was 1.3 GB instead of 0.6 GB, in about twice the time. The full set was not timed with it.

Fixed causes of tests that failed now and then: a reload during the step back that closes **Novo pedido** (`combinations`), leftovers of that failure (`drafts`, `order-entry`), requests still open when a test ended, both sizes of the store sharing a photo, limits too short for a busy computer (`network`, `tunnel`, `store-tunnel`), PowerShell 7's module path (`print-agent`), and `couriers`, which needs a database for each scenario. One was a small defect in the server: a new try of an update could start just before the last one's folder was removed, and lose its download. `update-recovery` leaves out the 19,000 map files and closes each imitation PC when its test ends.

Since 2026-12-23 the full set runs only once per release or when the owner asks (owner request); see `AGENTS.md`. Of the 131 commits since 2026-12-21 that changed more than documents or unit tests, `changed` would pick everything for 114, mostly because of `App.tsx`, `api.ts`, `schema.prisma`, `http/app.ts` and `package.json`. The owner then chose to narrow it: each shared file now has its own list plus a short check of orders, payments and login. On the same 131 commits it picks everything for one, whose two files no longer exist, and for half of the 114 it takes about a third of the suite time or less. The lists come from what imports each file and from the names of the suites, not from measured coverage, so an unexpected defect elsewhere may show up only in the full set of a release.

Open: the memory of each browser part (about 1 GB) and `update-recovery` (358 s beside the others, 131 s alone) decide how much faster it can get.

## Production readiness

Software review of 2026-12-22, released in 0.9.0. Nothing was installed, published or changed in the running `Primos` service, DNS or the network.

| Area | Automated, passed | Simulated only | Still on site |
| --- | --- | --- | --- |
| Install without tools | Package runs with only Windows on PATH | — | Real setup on a clean PC |
| PostgreSQL and ports | Taken database and web ports, slow repair, missing folder, crash | Power cuts, by ending the processes | Real power cut |
| Updates | Signature, tampered and broken downloads, failed version returns | Interruption at each step, with a stand-in for Windows Services. `updates.ps1` passed as administrator on 2026-12-23 | A real update of only the changed files |
| HTTPS | Certificate, renewal, outage, address change | Cloudflare and Let's Encrypt | Domain, token, router DNS |
| Courier tunnel | Every other API route refused, roles, revocation, throttling | Cloudflare's tunnel | Phone on mobile data |
| Outside copy | Missing folder, stuck old file, damaged settings, wrong password | Folder on the same disk | USB, network and synced folders |
| Restore | Fictional data, other key, older and refused copies, cut short | Second computer, by a new key | Another PC |
| Printing | Server restart, agent killed with a slip, no repeats | Paper, by replacing the last step | Every real printer |
| No internet | Start, sale, kitchen, payment, slip, copy, restart | Blocked inside the server's programs | Cable unplugged, with screens |

Fixed: a power cut during a migration blocked every later start; a power cut during an update had no way back, and one while returning opened an empty restaurant; a taken web port stopped Primos; a version that never started pushed out 30 older copies; a PostgreSQL still repairing its files counted as failed; the files of an open database could be copied before an update; cancelling the setup left Primos stopped; an old outside copy held open marked a delivered one as failed; damaged outside settings broke Dados; an interrupted restore could keep the copy's HTTPS address and token; and unfinished copies with customer data were never removed.

The setup's cancel fix was found by reading and is only compiled, never exercised: it needs an administrator. `installer.ps1` and `updates.ps1` were not run either, for the same reason.

Checked on this branch: 132 unit and 126 fixture browser tests; every integration suite except the paid `whatsapp-eval`; the new `package-recovery` (6) and `update-recovery` (10). The live suite passed 146 of 148, with 4 skipped. Its two failures came from scenarios sharing one database, not from the product, and pass after correcting the two tests.

Known limits: the version installed now has none of this, so the first update to it has the old protection. An installed copy from before cannot settle an update that was cut off before the new version was registered; it just keeps running, and the next update cleans up. If the cut falls between a migration's commit and Prisma's note of it, the start fails with the data intact, and an update returns to the previous version.

## Configurable payments, released in 0.9.0

Built 2026-12-22 (owner request). [Guide, rules and limits](docs/payments.md). Two migrations run on the next update. Crédito and Débito replace Cartão at checkout (owner decision, 2026-12-22); Cartão stays off for old receipts and deliveries already agreed. Fiado and Cortesia are off, and no fee is set.

| Taps from the Caixa's list | Before | After |
| --- | --- | --- |
| Exact cash, cash with change, Pix, card | 3 | 3 |
| Crédito, Débito | 3, as Cartão | 3 |
| Split in two methods | Not possible | 7 |
| Courier settlement | 2 | 2 |
| Correct a method | 4 | 4 |
| Close the shift | 3 | 3 |

Counted by `payment-taps.spec.ts` on 0.8.0 and on this version, with mouse and emulated touch. The last tap of closing was read from the screen, not performed. A machine choice adds one tap only when several machines differ in fee or account.

Owner decisions waiting: the real fees, machines and accounts; whether to use Fiado (limits, days, who manages it) and Cortesia (who approves). Provider connections stay deferred.

## Financial management, released in 0.9.0

Built 2026-12-22 (owner request). [Guide](docs/financial-management.md), [architecture](docs/financial-architecture.md), [on-site checks](ON-SITE-CHECKS.md#financeiro). One migration runs on the next update. Only Gerente gets the 19 new permissions. The former Gestão → Financeiro is now Gestão → Vendas.

- [x] 1–3 Audit, accounts and transfers, categories and cost centers
- [x] 4–6 Expenses, payables, recurrence and installments
- [x] 7–8 Suppliers, purchasing and stock
- [x] 9–10 Receivables and reconciliation
- [x] 11–14 Cash flow, DRE, CMV, profitability
- [x] 15–17 Break-even, goals, projections
- [x] 18–19 Personnel, couriers, loans, owners
- [x] 20–25 Overview, reports, closing, documents, permissions, navigation
- [x] 26–27 Tests, 96-day simulation and performance
- [x] 28 Guide and handoff

**Checked** (fictional data, 2026-12-22): 152 unit tests; every integration suite except the paid `whatsapp-eval`; 128 fixture browser tests; all live specs with desktop mouse and emulated phone touch, those first failing rerun after their fixes; the simulated shift; the 13 browser scripts; and the Windows package and recovery suites. An independent review found 13 problems, all fixed, most with tests. `installer.ps1` and `updates.ps1` need an administrator and were not run. Nothing was checked on physical devices, printers, real bank files or restaurant data.

| Simulation, 1 Dec 2027 to 5 Mar 2028 | |
| --- | --- |
| Volume | 96 days, 391 orders, 3 closed months, year end and 29 February |
| Agreed to the centavo | Drawer every day, accounts, revenue, refunds, fees, couriers, expenses, payables, receivables, Fiado, loans, cash flow |
| Agreed within R$ 0,05 | CMV and stock value, whose average cost has six places |

Main reports over 36,000 orders took 0.03 to 1.3 s on this PC (`financial-performance`).

**Owner decisions waiting:** opening balances and dates; which account each payment method uses; who besides Gerente gets access; the 300 MB limit for documents, which makes each of the 30 backups larger; and whether to have an accountant look at the categories.

**Known limits:** iFood orders paid online are outside revenue. History before the opening date is not rebuilt. OFX is read by a small reader written here, tested with fictional files only. Personal CPF and CNPJ checks cover digits, not registration. Marketplace commission is always zero until iFood is connected. Marketplace, tax, bank and fiscal connections stay out.

## Customers, loyalty and promotions, released in 0.9.0

Built 2026-12-22 (owner request). Guides: [customers](docs/crm.md), [loyalty](docs/loyalty.md), [promotions](docs/promotions.md), [campaigns](docs/campaigns.md). [Architecture](docs/crm-architecture.md), [on-site checks](ON-SITE-CHECKS.md#clientes-e-promoções). One migration runs on the next update. Only Gerente gets the 22 new permissions. Every program and promotion starts off, and until one is published nothing changes in Novo pedido.

- [x] 1–6 Audit, profiles, identity and joining, addresses, timeline, customer figures
- [x] 7–8 Segments, tags, preferences, notes
- [x] 9–14 Points, ledger, tiers, cashback, rewards, stamp cards
- [x] 15–19 Engine, promotion types, conditions, combination, coupons
- [x] 20–25 Referrals, birthdays, campaigns, calendar, contact permissions, message drafts
- [x] 26–30 Indicators, RFM, results, margin protection, simulator
- [x] 31–37 Order entry, Caixa, corrections, printing, permissions, spreadsheets, navigation
- [x] 38–41 Performance, tests, simulation, guides

| Taps in Novo pedido | No program | Loyalty on | Offers on |
| --- | --- | --- | --- |
| Simple order without a customer | 3 | 3 | 3 |

Counted by `benefits.spec.ts`, with mouse and emulated touch.

**Checked** (fictional data, 2026-12-22): 162 unit tests; 75 integration suites, all but the paid `whatsapp-eval`; 128 fixture browser tests; every live spec with desktop mouse and emulated phone touch; the simulated shift; the 13 browser scripts; and the Windows package and recovery suites (25). `installer.ps1` and `updates.ps1` need an administrator and were not run. Nothing was checked on physical devices, printers or restaurant data. An independent review reproduced 14 defects, among them a way around the staff discount limit and points kept by a dropped offer. All are fixed, each with a test in `crm-review`.

| Simulation, `crm-simulation` | |
| --- | --- |
| Volume | 184 days, 457 orders, 23 refunds, 18 cancellations, 2 joins, 6 closed months |
| Agreed exactly with a separate model | Points, cashback, stamps, tiers, coupon and campaign limits, stock, drawer, DRE and reports |

| 10,000 customers, 100,000 orders, 100 promotions | Best time |
| --- | --- |
| Customer by phone | 15 ms |
| Price with offers, ordinary customer; one with 3,000 orders | 35 ms; 82 ms |
| Coupon check, points redemption | 32 ms, 66 ms |
| Ten checkouts at once | 408 ms |
| Profile, timeline with 3,000 orders | 49 ms, 122 ms |
| Results over a year | 0.6 s |
| Indicators over a year, compared; all 18 suggested segments | 2.4 s; 2.4 s |

Measured on this PC by `crm-performance`, with a 136 MB heap. The first tier review that moves 10,000 customers takes 27 s, once.

**Owner decisions waiting:** which program to start with and its numbers; whether the accountant agrees with how cashback enters the reports; the permission text, ideally read by a lawyer; the staff discount limit, now 10%; and who besides Gerente gets access.

**Known limits:** guided WhatsApp orders apply no offers. Delivery distance is not shown, because the restaurant's position is not stored. No message is ever sent. The official text of the LGPD could not be opened from here, only search extracts of it, and nothing claims compliance.

## Online store, released in 0.9.0

Built 2026-12-23 (owner request). Guides: [use](docs/online-ordering.md), [branding](docs/storefront-branding.md), [deployment](docs/storefront-deployment.md), [security](docs/storefront-security.md), [architecture](docs/storefront-architecture.md), [on-site checks](ON-SITE-CHECKS.md#loja-online). Two migrations run on the next update. Only Gerente gets the 16 new permissions. The store is off: no listener opens, no address is published and no order enters until the owner turns it on. Pedidos online appears after the first publication.

- [x] 1–6, 8–11 Architecture, store screens, branding, public menu, search, products, pizzas, combos, cart
- [x] 7 Photos, cropped in the manager's browser and checked on the server
- [x] 12 Suggestions, and how much is missing for free delivery (owner request, 2026-12-23), worked out by the promotion engine
- [x] 13, 14, 16–20, 22–26 Checkout, accounts, fees, hours, scheduling, capacity, payment choice, loyalty, coupons, submission, inbox, operations
- [x] 27–33 Tracking, notices on the page, history, favorites, QR codes, tables, feedback
- [x] 37–49 Financeiro, connectivity, installable page, search engines, privacy, security, permissions, package, copies, tests, simulation, guides
- [ ] 15 Addresses, areas and map work. CEP finds no street: the local data has none
- [ ] 19 Limits and extra minutes work. Capacity per station waits for reliable preparation times
- [ ] 21 **Pix agora** (owner request, 2026-12-23): Pix to the restaurant's key, confirmed by the Caixa, and the kitchen waits for it. Off until a key is published. One more migration. No provider, so nothing is confirmed automatically
- [x] 31 QR codes on thermal receipts (2026-12-24, 0.9.7)
- [x] 34 Notices and banners have dates, and a publication can be scheduled (2026-12-24, 0.9.7)
- [ ] 35, 36 Preparation time stays in Tempos, and links show sales and discounts but not contribution

**Checked** (fictional data, 2026-12-23): 162 unit tests; every integration suite except the paid `whatsapp-eval`; 128 fixture browser tests; every live spec with desktop mouse and emulated touch; the store's own browser tests at seven sizes, by keyboard, offline and on a slow connection; the simulated shift; the 13 browser scripts; and the Windows package and recovery suites. An independent review reported 15 defects by reading the code, among them one visitor able to use up everyone's limit, slips for past bookings after a restore, and an order sent with a total not seen. All are fixed; most have a test. `installer.ps1` and `updates.ps1` need an administrator and were not run. Nothing was checked on physical phones, printers, a real domain or restaurant data.

**Checked for Pix agora** (fictional data, 2026-12-23): its own suite, the integration suites, the 500-order simulation, the store's browser tests at two sizes and the existing Caixa, Pedidos and Entregas flows. A review by reading found eight defects, among them another button that could send an unpaid order to the kitchen; all are fixed. No real Pix was made: [try one](ON-SITE-CHECKS.md#loja-online) before offering it.

| Simulation, `store-simulation` | |
| --- | --- |
| Volume | 502 requests, 457 accepted, 53 sent again after a lost answer, 2 listener restarts, a price change and shortages |
| Agreed exactly with a separate model | Prices, fees, coupons, places in windows, reserved stock, payments, refunds, points, drawer, Resultados and Rentabilidade by channel |

| Measured on this PC | Median | 95% |
| --- | --- | --- |
| Cart check, twelve customers at once | 52 ms | 96 ms |
| Order sent; accepted | 115 ms; 55 ms | 172 ms; 95 ms |
| Tracking page | 14 ms | 25 ms |
| 100 menus of 600 products at once | 649 ms | 661 ms |

Menu visible in 1.4 s on an emulated slow phone and connection, with 101 kB. A menu of 600 products travels as 74 kB.

The simulation also found that many simultaneous carts could block the database for seconds, because measuring the kitchen's load asked for a second connection. The load is now read before, and few public requests use the database at once.

**Internet address** (owner request, 2026-12-23): the installed Primos creates the store's own Cloudflare tunnel when an address is saved, as for couriers. Tested against a local stand-in only: no real account, domain or tunnel program was used.

**Codes by e-mail** (owner decision, 2026-12-23): customers can create an account or sign in with a six-digit code, beside passkeys and without a password. It gives a way in on any device and after a lost phone. One migration, `202612230010_store_email`. Hidden until the owner [sets up Resend](docs/storefront-deployment.md#codes-by-e-mail) in Integrações. Sessions now last 60 days from the last visit. Mine, not the owner's: 10 minutes, five tries, [the limits](docs/storefront-security.md#codes-by-e-mail) and 90 codes a day. `npm run demo:store` opens a fictional store to try it, with the codes shown in the terminal. In 0.9.3.

**Checked for codes by e-mail** (fictional data and a local stand-in for Resend, 2026-12-23): the new `store-email` suite; 167 unit tests; every integration suite except `whatsapp-eval`, `package`, `package-recovery` and the part of `update-recovery` that needs a built package; 128 fixture browser tests; the store's browser tests and the live specs, with desktop mouse and emulated phone touch. Under parallel load `tunnel`, `network`, one store test and four live tests failed; alone, all pass except the desktop run of `combinations.spec.ts`, whose page reload is often aborted, on master too. A review by reading found three defects, among them a way to start the limits of someone's address over; all are fixed, each with a test. Not checked: a real message, Resend's own answers, spam folders, and physical phones.

**Checked for 0.9.3** (fictional data, 2026-12-23): every suite except the paid `whatsapp-eval`, on the release version. With several suites at once, four tests failed and passed when repeated alone. `combinations.spec.ts` had an aborted page reload and left its combinations behind for one test of `drafts` and one of `order-entry`. One check of `update-recovery` looked for the download folder just before it was removed. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change since 0.9.2.

**Checked for 0.9.4** (fictional data, 2026-12-23): every suite except the paid `whatsapp-eval`, on the release version. In the full run the Windows package could not be built, because the download of the tunnel program from GitHub timed out, so `package`, `package-recovery` and `update-recovery` ran afterwards by themselves and passed. Every other part passed the first time. `installer.ps1` and `updates.ps1` were not repeated: the installer did not change since 0.9.2, and the updater only has the fix described in [Faster tests](#faster-tests).

**Checked for 0.9.5** (fictional data, 2026-12-24): every suite except the paid `whatsapp-eval`, on the release version. Two parts failed in the full run, both from the tests. `crm-people` joins two profiles in both directions at once and expected the first to win; with the second winning, forced on purpose, it failed the same way, and it now holds for either. In `live:data`, reading a copy took more than 15 seconds on the busy PC, which also left a raised price for `handoff.spec.ts`; the wait is now 45 seconds. Those suites then passed. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change since 0.9.4.

**Checked for 0.9.6** (fictional data, 2026-12-24): every suite except the paid `whatsapp-eval`, on the release version. All passed the first time. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change since 0.9.4.

**Checked for 0.9.7** (fictional data, 2026-12-24): every suite except the paid `whatsapp-eval`, on the release version. All passed. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change since 0.9.4.

**Checked for 0.9.8** (fictional data, 2026-12-24): every suite except the paid `whatsapp-eval`, on the release version, with `--low` and the three `-performance` suites apart. All passed the first time. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change since 0.9.4.

**Checked for 0.9.9** (fictional data, 2026-12-24): not the full set, by owner request. Before the version was raised, the 134 suites the staff help affects passed with `--low`. The release workflow runs only `package`.

**Checked for 0.9.10** (fictional data, 2026-12-24): every suite except the paid `whatsapp-eval`, on the release version, with `--low` and the four speed suites apart. All passed the first time. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change since 0.9.4. With the real Mercado Pago, a card page was made and canceled; nothing was paid or refunded there yet.

**Checked for 0.9.11** (fictional data, 2026-12-25): every suite except the paid `whatsapp-eval`, on the release version, on the owner's PC with Windows. All passed the first time, including the managers' address, network, tunnels, printing, copies and package suites. `installer.ps1` and `updates.ps1` were not repeated: the installer and updater did not change since 0.9.4. The managers' address was tried only with stand-ins for Cloudflare, and the store's app and notices not on a physical phone.

**Owner decisions waiting:** whether to open a Resend account for the codes; the internet address and its cost; whether to accept automatically; who besides Gerente gets access; limits and minimums; how long to keep personal data in finished requests, now 90 days; the legal texts, with a professional; real photos; and whether to have online payment and with which provider.

**Known limits:** the page does not open while the restaurant is without internet. Tracking opens only on the device that ordered, or with its address. The only message that leaves Primos is the sign-in code, once set up. See [all limits](docs/online-ordering.md#limits).

## Next: verify disaster recovery on a second PC

1. [x] HTTPS is in use (owner confirmation). [Steps](docs/windows.md#other-screens-over-https).
2. [ ] Set up the couriers' internet address with the same domain and test a phone on mobile data (Milestone 55). [Steps](docs/windows.md#couriers-on-mobile-data).
3. [ ] Install on a Windows PC without development tools (Milestone 54).
4. [ ] Choose the folder for copies outside the PC. Give the service's Windows account write access and check it on a synced and a network folder.
5. [ ] Rehearse a restore with a copy of the restaurant data on another PC (Milestone 30).
6. [ ] Do the [on-site checks](ON-SITE-CHECKS.md), including the printer and the internet unplugged.
7. [x] The restaurant uses the installed version (owner confirmation). [Steps](docs/windows.md#moving-the-current-restaurant-data).
8. [ ] Decide on code signing. Unsigned, Windows may warn about an unknown publisher.

## Decisions in force

- **Installed version and HTTPS.** The owner confirmed both are in use. Keep `npm run phone:http` for fictional test data only.
- **Preparation taps: one-week trial first (2026-12-22).** Chapa and Pizza keep both buttons, and cooks tap **Iniciar preparo** when the food goes on. No app change. The week starts when the owner tells the cooks; the start date is not set yet. [How to judge it](ON-SITE-CHECKS.md#after-a-week-of-real-service-milestone-46). If taps still come together, the next proposals are a single tap at quick stations (needs a rule for when cashier editing locks) and starting several tickets at once. Neither is approved.
- **One cash drawer (2026-12-21).** The owner declined several open drawers for now. Staff with `cash.operate` can receive deliveries on the Delivery screen, whoever opened the drawer.
- **Staff stay signed in after closing the tab (2026-12-21).** On a shared screen the last employee stays signed in until **Sair** or 12 hours without use.
- **Embalagem only gathers orders from two or more stations (2026-12-21)**, plus items routed only there.
- **Live WhatsApp, OpenAI and iFood connections are deferred.** WhatsApp has an isolated test receiver and optional one-time acknowledgment.

## Known issues

- Every station's median work time was 0 min on the restaurant database (2026-12-19), because staff tap **Iniciar preparo** and **Pronto** together. Load-aware deadlines stay off until that changes. Checked again on 2026-12-22 (read only, 28 days): 2 of 119 finished tickets can be measured, and the load is off at every station. The owner chose a one-week trial first (see Decisions in force).
- Pizza's short drink line ("Com …") needs a pizza with a Sabores (halves) group and exactly one whole-unit item at the other station. Two different drinks, or a pizza inside a combo, keep the full ticket. Moving the drink products to a new station does not move the drink options inside pizzas; those are edited in the pizza.
- Menu spreadsheets do not carry recipes, group names or the fee per extra unit. New products arrive archived with a one-item recipe.
- A courier's step sent late keeps the time at the door, except in a month already closed in Financeiro. The completion of a prepaid order still has the time it reached the server.
- A courier page reloaded without signal shows order numbers and amounts, but no name, phone or address. Reloading without signal needs HTTPS; over plain HTTP the page must stay open, though recorded steps are kept either way.

## Open work by area

### Interface checks

- [ ] Verify each migrated area at phone, tablet and cashier sizes in both orientations, with the on-screen keyboard and keyboard-only navigation. Done so far: fixture renders of Pedidos, Cozinha, KDS, order entry, Caixa, Cardápio and the Totem at desktop and phone sizes; Entregas, Estoque, Gestão, delivery address and map entry, customer book and corrections with live API data at five sizes, with a keyboard-only pass and reduced height (2026-12-22). Keyboard-only passes of Caixa, Cardápio, Cozinha and the Totem are done too (2026-12-22, `tests/live/keyboard.spec.ts`). Still open: physical devices with a real on-screen keyboard.
- [x] Browser: create Caixa noturno without `cash.correct`, assign it, confirm hidden actions and refused API calls on another device, change it live, then archive it (2026-12-22, `tests/live/roles.spec.ts`). Emulated phone, tablet and cashier sizes in both orientations.
- [ ] On-site review of PIN setup and approval on the restaurant's phone, tablet and cashier screens, with a real on-screen keyboard. The browser part is done (2026-12-22, `tests/live/roles.spec.ts`).
- [x] Keyboard-only navigation and reduced height in delivery customer lookup (Milestone 41), emulated on 2026-12-22. A real on-screen keyboard is still an on-site check.
- [ ] Returning stock to the old per-size row when cancelling an order placed before the ingredient merge (Milestone 42).

### iFood (Milestone 31)

Simulation finished. Orders go out with the restaurant's own couriers. Research is in [RESTAURANT_SYSTEM_PLAN.md](RESTAURANT_SYSTEM_PLAN.md).

- [ ] 31.3 Real adapter against iFood's test store. Blocked until the owner registers on the developer portal. Confirm the order payload, event codes, POST or PUT, and whether couriers must validate a delivery code.
- [ ] 31.5 iFood sales and fees in Financeiro (online payments do not appear there yet), store pause, and price and availability sync.

### WhatsApp (Milestones 32 and 33)

The [simulation](docs/whatsapp-demo.md) is finished through 32.8a and 33.8. Repeat the [fictional evaluation](docs/whatsapp-demo.md#evaluating-fictional-conversations) after changes. Action Connect was verified for the separate demonstration. OpenAI requires a key for the optional one-order pilot.

- [x] **Personal phone safeguards.** [Test procedure](app/server/messaging/README.md#optional-one-reply-check-from-a-personal-phone). The dedicated demo can send one fixed acknowledgment to the allowlisted phone on a fresh code, only with a separate restricted key and explicit launch flag. The temporary relay received a personal message and delivered a one-time acknowledgment.
- [x] **Personal WhatsApp order pilot.** [Setup and limits](app/server/messaging/README.md#one-autonomous-order-on-the-personal-phone). The supervised test succeeded. The autonomous demo uses one locally pinned phone, a fresh activation phrase, one coded confirmation, a 15-minute limit, five OpenAI calls and six WhatsApp replies. Simple text orders only. The live model produced the expected Pix summary. Standalone acknowledgments such as “Ok” now repeat the pending code locally. Only the coded confirmation records the order. The launcher now checks the test conversation before issuing a phrase. After staff release it, explicitly resume the handoff for a new session. The [personal pilot](docs/whatsapp-pilot.md) confirmed one unpaid demo order #1057 for R$46.00. Next, verify temporary webhook shutdown and follow the [production handoff](docs/whatsapp-production-prompt.md). No staff rollout or production orders.
- [x] **Release candidate for real customers.** Built and tested with stand-ins on 2026-12-27, off by default ([runbook](docs/whatsapp-production.md)). It covers the software of 32.4b, 32.5c, 32.7b, 32.8b and 33.9. What those items ask of real accounts, phones and people is still open.
- [ ] **32.4b External verification and deployment (deferred by owner).** Verify Action Connect's claimed Meta Tech Provider authorization in Meta's own signup and confirm the restaurant owns its WhatsApp assets. Prefer a separate business number. Using the restaurant's number requires approval and a review of customer data reaching the provider. Use Embedded Signup in coexistence mode, a restricted server-only key and verified account/profile IDs. Keep the provider behind an adapter. Evaluate incremental retrieval completeness before relying on polling. Default to an isolated public HTTPS relay, signed raw-body HMAC verification, bounded payloads, encrypted short-lived queue, authenticated outbound retrieval and deletion after local commit. Never expose the restaurant API. Acknowledge durable webhook writes within five seconds. Deduplicate IDs, monitor retries, dead letters, disconnected accounts, quality and token expiry. Review retention, access, billing and opt-outs before rollout.
- [ ] **32.5c Live Coexistence and recovery (deferred).** Back up chats, relink supported companion phones and switch Windows desktop to WhatsApp Web. Test primary, secondary and Web echoes, attachments, location, history, missed events, reconnect and disconnection without losing phone access. Normalize message.received and message.echo. Echo or staff takeover pauses bot replies and cancels unsent conversational work until explicit resume. Reconcile before sending after outages. Add assignment, takeover audit and replay controls with dedicated permissions.
- [ ] **32.6b Live transactional notifications (deferred).** Queue confirmations, pickup ready and actual courier departure in the order/dispatch transaction. Send only after commit. Keep preparation/completion optional and cancellations staff-confirmed. Use durable send keys and provider Idempotency-Key, reconcile uncertain outcomes before the 24-hour dedup window expires, distinguish queued, held, sent, delivered, read and failed. Suppress obsolete messages, respect consent, approved templates outside the service window, Retry-After and stop on opt-out. Add management switches, costs, health and failure recovery. Messaging outages must never block restaurant operations.
- [ ] **32.7b Live guided ordering (deferred).** Map provider interactions to validated customer choices, authenticate the customer before exposing saved addresses or order history, verify delivery of the quoted summary and confirmation, and keep staff acceptance separate. The current simulator plays both roles locally.
- [ ] **32.8b Live assistance (deferred).** Review permission and withdrawal, access, retention, media deletion and any transcription or language provider before handling real messages. Verify recognition on representative Portuguese orders, clarify ambiguity and preserve human handoff, local pricing and explicit acceptance.
- [ ] **33.9 Controlled pilot, deferred.** Obtain owner approval, review data handling, consent, withdrawal and deletion, verify Action Connect media access and phone echoes on each supported device. Recheck [Responses](https://developers.openai.com/api/docs/models/gpt-6-luna), [transcription](https://developers.openai.com/api/docs/models/gpt-transcribe), pricing and retention. Add server-only secrets, short-lived validated media, strict structured output, store=false, preflight spend reservations and actual usage reconciliation. Start in shadow mode on a test number, then staff-approved replies within WhatsApp rules. Verify rollback to manual operation before expanding.

Provider references include the [API guide](https://actionconnect.com.br/guia), [terms](https://actionconnect.com.br/termos), [Meta Coexistence rules](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users) and [pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing). Recheck before connecting. The quoted platform fee is R$ 29,90 per number per month with 10,000 sends per organization, then R$ 10 per additional 10,000. Meta charges and hosting are separate. Trial starts on first connection.

### On hold until the owner is satisfied with the core

- [ ] AI telephone ordering
- [ ] Integrated payments and fiscal issuance

## Recent changes

- 2026-12-23 — A dedicated KDS can show several stations (owner request). **Configurar tela dedicada** asks for **Cozinha (KDS)** and then the stations, as buttons, and **Gestão → Dispositivos → Alterar estações** changes them later without registering the screen again. Each station keeps its own ticket, with its name. The server limits the screen to its stations for the queue, steps and summary picks, audits changes and keeps a station in use by any screen from being archived. Migration `202612240001_screen_stations` only adds `Device.otherStations`; the queue still sends `station`, so a KDS opened before the update keeps working until it reloads. A restore keeps the stations the copy has. Checked with `screen-stations` (server) and `live:screen-stations` (mouse and emulated touch); not tried on a physical tablet.
- 2026-12-22 — In Novo pedido and the other order editors, opening or closing an item no longer moves the controls sideways when the scrollbar appears (owner request). Each scrolling pane reserves its space. Checked with `tests/browser/picker-scrollbar.spec.ts` at desktop size with a visible scrollbar and at emulated phone size.
- 2026-12-22 — Repaired the 11 standalone browser scripts that failed since the interface moved to buttons, dialogs and new markup. No app code changed. All 13 scripts pass on fresh `verify_*` databases in installed Chrome with emulated touch; none was a duplicate, so none was removed. The changed expectations follow decided behaviour: Embalagem only for two stations, a name to save the customer, S/N turned off by its button, and earlier orders answering an address first. They found three small app problems, listed in Known issues and not fixed. [How to run them](docs/development.md#browser-scripts).
- 2026-12-22 — A discarded unfinished order no longer comes back or stays listed. An autosave could reach the server after the discard and store the order again, and so could a save sent as the tab was hidden. Discards now take their turn among the saves in `app/src/useDrafts.ts`, and the notice disappears without waiting for the list. Checked with delayed requests in `tests/live/drafts.spec.ts` (desktop mouse and emulated phone touch) and `tests/drafts.integration.ts`. A save the browser gave up on after 10 s could still arrive late.
- 2026-12-22 — Roles, permissions and the approval PIN verified across devices, with fixes. Attempts sent at the same moment used to pass the limits (15 of 16 PINs, and every password, were checked): PIN approval, PIN setup and sign-in now count each attempt before checking it, so the limits are really 5, 10 and 5. Gestão leaves a section as soon as the permission for it is removed. Equipe shows a new, locked or cleared PIN at once. **Sangria ou suprimento** and **Estornar** no longer appear on another operator's drawer, where the server already refused them. After a wrong password or PIN, typing goes back to the field. The role editor shows more permissions on short screens. No migration. Unreleased. Checked with `tests/access.integration.ts` and `tests/live/roles.spec.ts` (desktop mouse and emulated touch, eight sizes, keyboard alone). Not checked on physical devices.
- 2026-12-22 — Payments are recorded once, even after double taps, lost answers or a refresh (owner request). Every Caixa action and order correction carries its own id, stored in the same transaction (`CashRequest`). An unconfirmed payment stays on screen with **Verificar agora**, and warns not to charge again. The payment form shows the balance, amount received and **Troco** or **Falta** in large figures, asks before change of R$ 200 or more, and stops when another screen already received the order. **Corrigir forma de pagamento** swaps the method of a receipt in one step, with the same `cash.correct` permission, reason and history. Resending an order after a lost answer also compares its payment and its linked message. Limits: the notice belongs to the browser tab and is lost when it closes; the courier's phone has no check for unusually large change, and Recebimento on a new delivery only warns.

- 2026-12-22 — **Estoque → Comprar em breve** (owner request): available stock after reservations, daily use, how long it lasts, when it may run out and a suggested purchase for a coverage of 3, 7, 14 or 30 days, general or per ingredient. Gestão → Hoje warns about ingredients that may run out during the next service. Estimates come from the existing ledger, with separate states for insufficient and unreliable data and the figures behind each one. Nothing is bought or moved; the minimum-stock alert is unchanged. Migration `202612220020_stock_forecast` adds the coverage settings and an index. [Rules](docs/using-primos.md#shortage-forecast). Known limits: supplier lead times, holidays, recent recipe changes and days already out of stock are not considered, and an average day does not separate weekdays from weekends. Covered by `forecast` unit, integration and live tests with desktop mouse and emulated phone touch. Not compared with real restaurant counts yet. Unreleased.

- 2026-12-22 — Financeiro has **Produtos** and **Horários** (owner request). Produtos shows quantity, gross sales, discounts, refunds, ingredient cost, gross contribution and margin per product, with best sellers, highest contribution, low margin or loss, and costs to check. Horários shows orders by weekday and hour of creation, sales by hour of payment and average ticket, by channel and order type, against another period. No migration: order lines have no saved price, so it comes from the menu revision of the order and is checked against its total. Ingredient cost is the one saved at packing; today's price only fills gaps and is marked as an estimate. Known limits: refunds are shared by value because they name no item, discounts exist only on iFood orders, orders paid online at iFood stay out of sales, and older orders without product IDs that hold different products cannot be split. The owner confirmed the 30% low-margin limit (2026-12-22). [How it is calculated](docs/using-primos.md#financial-reports). Checked with the `profit`, `manager` (São Paulo day boundary), `hono`, `inventory`, `corrections` and `couriers` integration tests, the simulated shift, and live browser tests with desktop mouse and emulated phone touch. A year of 36,000 fictional orders took 6.5 s. Not checked on physical devices or with restaurant data. Unreleased.

- 2026-12-22 — Unfinished orders in Novo pedido survive a refresh, a closed browser or a restart, with **Continuar pedido** and **Descartar**. Drafts live in PostgreSQL (`OrderDraft`), scoped to employee and device, for 12 hours; the browser stores nothing about the order. The draft id is the order id, so repeating an unanswered submission returns the saved order instead of a second one. Restoring flags unavailable products, changed options, prices and fees. Also fixed: a half-and-half pizza with one flavour chosen reopened as Inteira. Known limits: changes made while the server is unreachable are only in that tab until it reconnects, and a restored backup brings no drafts back. Covered by `drafts` unit, integration and live tests with desktop mouse and emulated phone touch. Unreleased.

- 2026-12-22 — Couriers record deliveries, failed attempts and returns without signal in Minhas entregas (owner request). Steps are kept on the phone per account and registration, sent when the signal returns, and shown as **Aguardando envio**, **Enviando…**, **Confirmado** or **Conflito**, with **Tentar enviar agora**. The server applies each step once and answers a repeat with the first result (migration `202612220001_courier_actions`). Reassigned, canceled or changed deliveries become conflicts the courier dismisses after telling the restaurant. The page itself opens without signal over HTTPS. No new route on the couriers' internet door. Checked with emulated airplane mode, lost answers, reloads, browser restarts, ended sessions and two tabs, on a desktop and a phone size. Not checked on a physical phone. Unreleased.

- 2026-12-22 — Cozinha and station screens count at-risk tickets and show an amber countdown in the five minutes before the deadline, using the same threshold as Gestão → Hoje. Overdue tickets keep their delay in red. No workflow or timing measurement changes. All 100 Playwright browser fixtures passed with desktop mouse and emulated phone touch, plus five kitchen unit tests, client TypeScript and targeted lint. Physical kitchen tablet check pending. See [follow-up](docs/claude-followup.md). Unreleased.

- 2026-12-22 — Gestão → Hoje now opens with Operação agora. Counts kitchen orders once, flags deadlines within five minutes, expands overdue tasks by station and shows ready deliveries without a courier, low stock, print issues (10 s) and the latest local copy (60 s), subject to permissions. Existing server data only. Browser fixtures passed on desktop and emulated touch (14 shell checks, then both dashboard cases after spacing and station detail changes), client TypeScript passed. Next check on physical screens with the restaurant printer and backup folder. Unreleased.

Newest first. Move older entries to the archive.

- 2026-12-23 — Updates from Gestão download only the files that changed, and Primos stays open until the new version is ready (owner request). Between the installed 0.7.6 and 0.8.0, 1,741 of 34,836 files changed: about 6 MB instead of the 180 MB setup. In the owner's update to 0.8.0, copying files took about 70 of some 95 seconds with Primos closed; now only the database copy and the start need it closed. A file that does not match, or a failed piece, falls back to the whole setup. The setup file also copies before it stops Primos. No migration. Released in 0.9.1. The update that first brings this still downloads the whole setup, but already closes Primos for less time. Not checked: the real services, setup and uninstall (`installer.ps1` and `updates.ps1` need an administrator).

- 2026-12-22 — The update itself turns on Crédito and Débito and turns off Cartão. The **Separar agora** button is gone (owner request).
- 2026-12-22 — Payment methods, machines, accounts, fees, split payments, deposit checking, Fiado and Cortesia, all edited in **Gestão → Pagamentos** (owner request). The three fixed methods became rows with the same IDs. Fixed on the way: the expected cash of an open shift was only hidden on screen and still reached staff who count blind.
- 2026-12-22 — Novo pedido has **Combinações** above Mais pedidos: one tap adds several existing products or combos with their choices and notes (owner request). Owner decisions: pins plus automatic suggestions, one or more items each, no starter pins, and whoever edits the menu manages them. Up to 6 cards; suggestions need 5 exact orders in 30 days and take at most 3 of the free places. Prices are never stored, and what is out is named on the card and in the order. Migration `202612220030_menu_shortcuts`. Also fixed: Cashier and Delivery terminals were refused the Mais pedidos list. Taps from opening to **Adicionar à fila**, by hand → with a card, with every product already on the first page: burger with two changes, fries and a can 8 → 3 (phone 10 → 3); combo without onion 6 → 3; whole pizza 4 → 3. Typing the burger's note is not counted. Limits: a new pin reaches other screens after they close Novo pedido or reload, corrections and Pedido guiado do not offer cards, and six long cards push Mais pedidos down on a phone. The restaurant database had 52 valid orders on 2026-12-22, so suggestions should start empty. Checked with desktop mouse, emulated touch and simulated print jobs, not on physical devices or a printer. Not released.
- 2026-12-22 — A pizza's drink shows as "1× Guaraná · Com Pizza …" at any station, on kitchen screens and on paper (owner request). Before, only the original Pizza and Bebidas stations did. `pizzaSide` in `app/src/kitchen.ts` reads the accepted order line, so renamed, created, multiple and archived stations work and earlier orders keep their routing; no migration. Instructions such as "Sem gelo" stay on the short line, and removing an ingredient from an option now tells the station that makes it instead of the product's main one. Novo pedido no longer looks for a group named Refrigerante. Checked with `tests/pizza-drinks.integration.ts`, the neighbouring order and print suites, all browser fixtures and the live order, packing and station flows, with desktop mouse and emulated touch. No physical printer or kitchen tablet. Not released.
- 2026-12-22 — Cardápio changes many products at once and imports and exports spreadsheets (owner request). **Selecionar** sets category, station, availability or prices. **Planilha** exports the menu or a template and imports CSV or XLSX. Owner decisions: one table for both formats, review and then publish as one version instead of a stored draft, missing rows and empty cells change nothing, and new products arrive archived with a one-item recipe. Any problem blocks the whole file. No migration. New libraries: `read-excel-file`, `write-excel-file` and `fflate`. Checked with fictional data on isolated databases and in Chromium with mouse and emulated touch. Not opened in desktop Excel or tried on physical devices.
- 2026-12-22 — **Gestão → Saúde do sistema** (owner request): server and database, screens, printers and print computers, failed and uncertain slips, daily and outside copies, version and disk space, by permission, with a button from each warning to its section. Operação agora shows the warning count and reads everything in one request every 15 seconds, instead of printers every 10 and copies every 60. Screens now confirm the live stream's heartbeat, so a sleeping or unplugged tablet stops counting as active. Migration `202612220001_last_seen` adds a nullable last-seen time to screens and print computers, written in batches every ten minutes. Limits: network and server printers are not probed between slips; couriers' phones outside have no confirmation, so their open stream decides; screens show no time until they connect once after the update. Physical tablets, printers and power loss are not checked. Unreleased.
- 2026-12-22 — Kitchen times are measured more carefully (owner request). Gestão → Tempos shows **Fila**, **Preparo** and **Total** per station, next to the equally long period before, and a difference only when both periods can be trusted. Fila and Preparo use only tickets whose two taps were at least 15 s apart; before, tickets tapped together counted their whole time as waiting. Embalagem's queue starts when the other stations are ready. Each station shows how many tickets were usable and why the rest were not, and the share finished in the last five minutes, the same limit as the amber warning. Pedidos adds the time from creation to handover. **Cozinha cheia no prazo** lists whether each station's open work is added to new deadlines and why not. That estimate is now stricter: besides 20 measured tickets, under 30 % of the station's tickets may be unusable. Product **Usar N min** suggestions stop under the same rule. No migration, no change to buttons, kitchen steps or saved deadlines. The 15 s, 30 % and 20-ticket limits are choices, in `src/times.ts`. Not released. Checked with unit, integration, browser and live tests, desktop mouse and emulated touch, not on physical devices.
- 2026-12-22 — Novo pedido: pizza flavours are always tap buttons, and the green **Pagar** (before, **Salvar e receber**) is the main button where the order can be paid at once. **Adicionar à fila** stays beside it, marked **Falta pagar** (owner request). Ctrl+Enter follows the main button. A half-and-half pizza takes 7 taps with its size in Mais pedidos, otherwise 8. Payment rules unchanged, no server change. Not released. Checked with desktop mouse and emulated touch.
- 2026-12-22 — Faster order entry in Novo pedido (owner request). **Repetir** appears as soon as a known phone is typed or a customer is chosen, on each order in Clientes, and in Histórico for linked customers too. It brings the order back at today's prices without a dialog, names unavailable products and choices that changed, and uses that order's address. Only an unfinished order about to be replaced still asks first. **Duplicar** copies one unit with its choices and note. Retirar and Adicionais open unfolded except for pizza add-ons. The menu opens on **Mais pedidos**, up to 8 products in most orders of the last 30 days (at least 3 needed), followed by all others; search and categories stay on screen. Search accepts partial words, initials ("xd") and flavours ("coca" adds a Lata with Coca chosen). On computers, `/` goes to the search, Enter adds the first result and Ctrl+Enter presses the main button. Pedidos shows **Continuar pedido** while an order is unfinished. One new read-only route, `GET /api/menu/frequent`; no migration and no price, payment or stock change. Not released.
  Taps before → after, counted by the live tests: simple burger 3 → 3, burger with one removal and two extras 8 → 6, two similar burgers 13 (phone 14) → 7, half-and-half pizza 10 → 9 once its size is in Mais pedidos, known delivery customer repeating an order 9 → 5. A flavour list still counts as two taps because long lists stay native selects. Limits: an unfinished order is lost if the page reloads or the session ends. Checked with desktop mouse, keyboard and emulated touch, not on physical devices.
- 2026-12-22 — Eight improvements across Caixa, Entregas, Cozinha and Pedidos (owner request). **Registrar saída de todos** records the change each cash order takes, which it used to lose. **Fechar caixa** lists what stays unpaid, and shows the expected cash and the difference only after the count is confirmed; employees without `cash.allShifts` do not see the expected cash during the shift. Closed shifts print the closing summary and older receipts. Failed deliveries and returns offer common reasons as buttons. Station screens play a sound for new tickets (on by default there, off in Cozinha). **Histórico → Todos os dias** searches closed orders of every day. Financeiro shows pay per courier for the period. **Iniciar preparo** keeps the keyboard's place. No migration. Not released. Checked with the integration, unit, browser and live suites, and the simulated shift. The package, installer, update and Windows print-agent tests were not run. Not checked: how loud the sound is on a kitchen tablet, or printing on paper.
- 2026-12-22 — Agent instructions: test by risk, and build small, clear improvements on open requests (owner decisions). The post-edit check now also covers files changed through shell commands, which it used to miss. No app change.
- 2026-12-22 — `settings.spec.ts` "removes only the review" no longer fails after `messaging.spec.ts`. It mistook a longer message with the same words for its own; removing a review always worked. Test change only.
- 2026-12-22 — Interface checks of Entregas, Estoque, Gestão, addresses and map, Clientes and corrections with live data. Fixed: Estoque dialogs cut off **Salvar** and **Voltar** on short screens; address results opened out of sight behind the action bar; the correction dialogs' buttons scrolled out of reach; choosing a customer or an address, or reviewing a correction, lost the keyboard position; "Fechar" broke mid-word beside long customer names; Gestão's section buttons pushed the content off the first phone screen; "Gestão" wrapped alone to a second menu row on tablets. The stock movement type is now tap buttons, unit costs always show cents, and a correction says "Prazo mantido" when the shown time does not change. No server change. Released in 0.7.6. `packing.spec.ts` now also passes after the tests that publish a menu. Checked with `tests/live/interface.spec.ts`, the live and browser suites, with desktop mouse, keyboard and emulated touch, not on physical devices.
- 2026-12-22 — Every signed-in employee can change their own password with **Senha** in the account menu, after typing the current one (owner request). The screen in use stays signed in and the account's other screens are signed out. Five wrong attempts per account block it for 10 minutes, and **Registro** records the change without the password. It also works on the Caixa and Delivery terminals and on couriers' phones, so `POST /api/password` joined the internet door's short route list. The account panel no longer runs off the left edge on phones when a long login wraps the bar. No migration. Released in 0.7.6. Checked with `tests/password.integration.ts`, the tunnel, approval, setup, access, role and HTTP suites, and browser flows with desktop mouse and emulated phone touch. Not checked on a physical phone.
- 2026-12-22 — Caixa and Entregas have print buttons (owner request). Caixa prints the receipt while receiving, right after a payment and from the shift's receipts. Entregas prints a courier slip with customer, phone, address, deadline, courier and amount to collect. Both use the browser print dialog, like Pedidos, not the printer queue. Older shifts in Histórico de turnos have no print button. Released in 0.7.6. Checked with `tests/browser/thermal.spec.ts` with mouse and emulated touch, not on a physical printer.
- 2026-12-21 — Automatically printed station slips list each combo item with its own changes indented below it, and a change shared by two items, such as "Sem maionese", now prints under both (owner request). Slips and screens share `itemBlocks` in `app/src/kitchen.ts`. Network printers print × as x instead of ?. Slips already queued keep their old text. Released in 0.7.5. Checked with the print, packing, correction and iFood integration tests, unit tests and the browser suite, not on a physical printer.
- 2026-12-21 — Tickets show each combo item in its own block with only its own changes highlighted, and the combo's own options in a last block (owner request). Applies to kitchen screens, order details and the paper opened from **Imprimir comanda**. No server change. Released in 0.7.5. Checked with the browser suite at desktop and emulated phone sizes, not on a physical tablet or printer.
- 2026-12-21 — **Entregas** on general screens has **Nova entrega** for roles that can register orders (owner request). It opens on Dados as Telefone and Entrega, returns to Entregas after saving with a confirmation, and leaves the Pedidos channel and type as they were. The dedicated Delivery screen now shows the same confirmation. No server change. Released in 0.7.5. Checked with `tests/live/entregas.spec.ts` and the browser suite, with desktop mouse and emulated phone touch. Not checked on a physical phone.
- 2026-12-21 — A motoboy who uses the phone screen is set up once (owner request). In Gestão → Equipe, adding an account or changing its role to a courier role also registers the motoboy or links one already on the roster, in the same transaction. Accounts show their motoboy, or **Sem motoboy ligado**. In Entregas → Motoboys, **Login no celular** offers the free courier accounts as buttons instead of a text box. No migration. Released in 0.7.5. Checked with `tests/couriers.integration.ts` (one database per scenario), the role, access, approval and tunnel suites, and browser flows with desktop mouse and emulated phone touch. Not checked on a physical phone.
- 2026-12-21 — **Abrir Primos** in the clock icon and the desktop and Start menu shortcuts open the HTTPS address saved in Gestão, or the local one when none is set or its name does not lead to this computer, as in an internet outage (owner request). Released in 0.7.4. Checked with `tests/network.integration.ts`, the courier tunnel suite and the built package. Not checked with a real domain or an installed copy.
- 2026-12-21 — Icon beside the Windows clock that shows whether Primos is running and opens, restarts, stops or starts it, and an app icon made from the restaurant's logo for setup, shortcuts, browser tabs and phone home screens (owner request). Below 48 px the icon is only the logo's red P. Released in 0.7.3. Checked: package suite, setup compile, menu and icon states against a fake server, one icon per user. Not checked, because they need an administrator: `tests/installer.ps1`, which now also covers the service commands, the move to a new version and removal, and the Windows prompt itself.
- 2026-12-21 — 0.7.0: import only chosen parts of a copy, keep this computer's connection settings when restoring, and the page footer at the bottom.
- 2026-12-21 — The page footer stays at the bottom of the screen on short views and follows the content on long ones (owner request). It now also shows on Cardápio. Checked on all nine manager views at desktop and emulated phone sizes, not on physical devices. Released in 0.7.0.
- 2026-12-21 — **Restaurar → Escolher partes** in Gestão → Dados imports only the menu, customers or delivery areas from a copy (owner request). Orders, stock balances, staff, screens, printers and keys stay. No migration. Released in 0.7.0. Checked with `tests/partial.integration.ts` under a database role without superuser rights, and in the live browser flow with desktop mouse and emulated phone touch. Not tried yet in the installed package or with a copy of the restaurant's own data.
- 2026-12-21 — A restore keeps this computer's HTTPS address, network card, courier address and Cloudflare token, and never takes them from the copy, so a rehearsal on another PC cannot move the live domain (owner request). Other integration keys saved here win too; the copy fills in missing ones. The review lists what stays. No migration. Released in 0.7.0. `tests/data.integration.ts` failed on master since 0.5.0 because its "older copy" did not undo the newest migration; repaired.
- 2026-12-21 — README split into a short entry page and guides in `docs/`. History moved from this file to the archive.
- 2026-12-21 — 0.6.0: payments on the Delivery screen, and staff stay signed in after closing the tab.
- 2026-12-21 — 0.5.0: couriers on mobile data, and a choice of network card for the HTTPS address.
- 2026-12-21 — 0.4.0: HTTPS for other screens, and editable stations.
- 2026-12-21 — 0.3.0: first published release, with signed updates from Gestão.

The sixth WhatsApp attendant set (reserva6) is frozen with 220 fictional conversations. It was measured once, on the same day ([results](docs/whatsapp-production.md#the-real-model-on-the-sixth-holdout)), and is excluded from the default runs.

The seventh independent WhatsApp set (reserva7) is frozen with 330 fictional conversations. It was measured once, on the same day ([results](docs/whatsapp-production.md#the-real-model-on-the-seventh-holdout)), and runs only when explicitly selected.

The eighth WhatsApp attendant holdout (`reserva8`) is frozen with 347 fictional conversations. It was measured once, on the same day ([results](docs/whatsapp-production.md#the-real-model-on-the-eighth-holdout)), and requires explicit selection.
