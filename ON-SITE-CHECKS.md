# On-site checks

Owner checks that software tests cannot cover. Use fictional orders, or cancel test orders afterwards. Tick an item here and in its milestone in [PROGRESS.md](PROGRESS.md) once done, and note anything that looked wrong.

## Installation and recovery (Milestones 14, 30, 54, 55)

What remains after the software review of 2026-12-22 ([results](PROGRESS.md#production-readiness)). Everything here needs an administrator, an owner's credential or real equipment. Do the first group on a test PC or as `PrimosTeste`, never on the restaurant's data.

**Administrator, no restaurant data**

- [ ] Rehearse on the development PC: `npm run package`, then `node tests/updates-prepare.ts` in `app`, and run the two commands it prints in an administrator window. Both results must end in `PASS`. This is the only check of real services, permissions, the firewall rule and an interrupted update with the real helper.
- [ ] Install the setup file on a clean Windows PC without Node.js or PostgreSQL. Restart it and check that Primos answers before anyone signs in.
- [ ] Cancel the setup in the middle of an update. The installed version must answer again by itself.
- [ ] On a test PC, pull the power during **Atualizar**, then turn it on. Within a few minutes one version answers with the test data, and Dados says what happened.
- [ ] Update an installed copy from Gestão → Dados. It has not yet succeeded on the owner's PC.

**Owner's credentials**

- [x] The owner confirmed HTTPS and the installed version are in use. The offline test with physical screens remains below.
- [ ] Couriers: enter the second name. On mobile data the courier screen opens, and any other account is refused.
- [ ] Managers' address: with a real Cloudflare Access application, open it on a phone on mobile data. An e-mail outside the list gets no code, a phone not approved does not enter, and after the session ends **Tentar novamente** asks for a new code.
- [ ] Copy outside the PC: choose the real folder and password. The Windows account `NT SERVICE\Primos` needs write access, and a network share must accept the PC's account. Check once on a USB drive and once on a synced or network folder, then unplug it and see the failure in Dados.
- [ ] On the installed version with this feature, run **Gestão → Dados → Salvar e testar cópia** and check the result in Diagnóstico.
- [ ] Follow the [recovery checklist](docs/recuperacao.md) on another, disconnected PC. Check the newest external file and password, sign in, compare orders and customers and record the time needed. Keep the test PC offline.
- [ ] Keep `release-key.pem` and the copy password outside the PC, and confirm both can be read.

**Equipment**

- [ ] Unplug the internet for a whole order, as described under Devices and network, after adding the router's local DNS entry. Without it, screens cannot find the HTTPS name.
- [ ] Pull the server PC's power during service with test orders. It starts by itself, orders are there, and slips that were being printed ask for a check instead of printing twice.

## Before the first service

- [ ] Restart the API and refresh every screen so menu revision 80 and today's changes load.
- [x] LAN serving over HTTPS confirmed by the owner.
- [ ] Gestão → Dispositivos: revoke screens you don't recognize.

## Menu (Milestones 48–52), on the cashier screen and one phone

- [ ] Order a single burger and a double. Each preselects regular beef with the right included amount; picanha adds its price and each extra patty adds R$ 6,00.
- [ ] Cardápio → Grupos: Carne shows the singles and doubles in separate rows. Edit the group once and check that every burger changed.
- [ ] Copy a group from one product to another and publish (M48).
- [ ] Half-and-half pizza with two flavours from the single Sabores group; the ticket shows both halves (M50).
- [ ] Remove an ingredient from an option and from an add-on; the kitchen ticket shows "sem …" (M51).
- [ ] Recipes: confirm portion weights, in-store prices, repeated add-ons and the station each product goes to (M13).

## Devices and network (Milestones 12, 21, 23, 38 and the pre-rollout check)

- [ ] Without KDS: on **Gestão → Estações**, choose **Só comandas** and see no printer warning. Send a table, a pickup and a delivery, and check every kitchen and packing slip on paper. Switch a printer off, send an order, and print the lost slip again from Pedidos.
- [ ] With the internet unplugged and restaurant Wi-Fi only: take an order on the cashier screen, see it on each KDS, mark it ready, and hand it off.
- [ ] On each physical screen: buttons are comfortable to tap, the on-screen keyboard doesn't hide the field or the main button, and portrait and landscape both work.
- [ ] Phone sizes on live data: Entregas, Estoque, Gestão, delivery address with the map, the customer book and order corrections (M38).
- [ ] Kitchen tablets: create or rename a station in Gestão → Estações and check the screens and menu follow.
- [ ] Leave a Caixa screen in use for a long shift, and let a tablet sleep and wake. The staff session and live updates should continue.

- [ ] On each kitchen tablet, tap the sound button, send a test order from the cashier and check that the sound is loud enough during service. Reload the page and check that one tap brings the sound back.

## Kitchen queue and warnings

- [ ] On the real kitchen tablet, from where the cook stands: read the number, the minutes late, **Última estação** and the red strip, also in the kitchen's light.
- [ ] With wet or greasy hands during a busy hour, tap **Iniciar preparo** and **Marcar como pronto** while orders arrive. No tap may reach another ticket, and a tap that was ignored should not annoy.
- [ ] Finish two of three stations of one order. The third shows **Última estação**, and Embalagem moves the order to the front with its sound.
- [ ] Unplug the network cable of a kitchen tablet for a minute. It pauses, says the time of its data and comes back by itself.
- [ ] After a busy night, ask whether **Precisa de ajuda** pointed at the right station, and whether 5 and 10 minutes are right for ready orders.

## HTTPS and couriers (Milestones 14, 55)

- [ ] On the router, reserve the PC's address and add the local DNS entry.
- [ ] Sign in on a phone and a kitchen screen at the HTTPS address, check they reconnect, and place an order with the internet unplugged.
- [ ] Record a delivery on the street over mobile data, with weak signal and a reconnect.
- [ ] On an Android phone and an iPhone at the couriers' address: turn on airplane mode, record a delivery, close the browser, open it again and turn airplane mode off. The record must go from **Aguardando envio** to **Confirmado**, once.

## Printing (Milestones 29, 54)

- [ ] On the real printer: roll width, paper feed, cut, and recovery after it was offline or out of paper.
- [ ] Print from the installed Windows service.
- [ ] Pause the printer in Windows, then open it or take out its paper, and see whether Primos shows a failure. Some drivers do not tell Windows.
- [ ] Print on a USB printer connected to another PC, then restart that PC and check the agent starts at sign-in.

## Staff and approvals (Milestones 39, 40)

- [ ] Gestão → Funções: create a role such as "Caixa noturno" without corrections, assign it, sign in on another screen and check the action is hidden and refused, then archive the role.
- [ ] Set a manager PIN, then approve a cancellation at the counter from a Caixa account.

## Payments

- [ ] After updating, take one real payment in each of Dinheiro, Pix, Crédito and Débito before changing any setting.
- [ ] Tell the team that Crédito and Débito replace Cartão. Check the buttons on the cashier screen, a phone and a Delivery screen.
- [ ] Register each real machine and account, and copy the fees from the contract. Compare one day's **Repasses** with the provider's statement.
- [ ] Split a real bill between cash and a card, and check the closing count.
- [ ] Print a receipt with a machine name, a Fiado payment and the closing slip on the real printer.
- [ ] Before using Fiado or Cortesia, decide limits, days to pay and who can approve, and give those permissions in Funções.

## Financeiro

- [ ] Enter the real opening balance of each account and compare with the bank the next day.
- [ ] Take the closing cash to the Cofre with **Transferir** for three days. **Dinheiro do caixa sem destino** should stay empty.
- [ ] Import one real CSV or OFX from each bank and confirm that dates, signs and amounts are right before saving.
- [ ] Receive one real purchase and compare the stock, average cost and bill with the invoice.
- [ ] Record an expense and attach a photo from a phone, with the on-screen keyboard open.
- [ ] Print a report and save one as PDF.
- [ ] With an employee without **Ver despesas com pessoal**, confirm that no salary shows.
- [ ] Compare the first closed month with the accountant's or the owner's own figures.

## Clientes e promoções

Do these after the owner chooses the first program. Start with one, not all.

- [ ] Before turning anything on, key in five ordinary orders and confirm nothing changed.
- [ ] Turn on one promotion with a small budget. Compare the total on screen, on the slip and in the Caixa.
- [ ] Use a coupon from two screens at the same moment.
- [ ] Pay a Pix-only price, and check that another method is refused.
- [ ] Refund one order with points and look at the customer's balance.
- [ ] Deliver an order with free delivery and compare what the courier collects.
- [ ] Read the names and discounts on the 58 and 80 mm slips.
- [ ] Find a customer by phone during busy service, with the on-screen keyboard open.
- [ ] Type a birthday, a consent and a note on a phone.
- [ ] Close the drawer and compare Financeiro with the discounts of the day.
- [ ] Have a lawyer read the permission text before recording the first yes.

## Loja online

With fictional orders, before any internet address.

- [ ] Hear the sound of a new request at the counter, from another screen, with the kitchen running.
- [ ] Accept one, refuse one and let one expire. Read what the customer's page says each time.
- [ ] Compare the slip, the ticket and the courier's screen with what the customer sent.
- [ ] Restart the computer with a request waiting and one booked.
- [ ] With a small real Pix to the restaurant's own key: copy the code on a phone, scan the QR code from another, check the account, name and amount, and see whether the bank shows the order code.
- [ ] Pause delivery for 15 minutes and watch it come back.
- [ ] Print a table's QR code, open the table and order from two phones.
- [ ] Restore a copy on another computer and see the store closed.
- [ ] With the address saved, turn on **QR code nas vias impressas**, print a test on every printer model and read the code with two phones. On computers with the print agent, install it again first.

After the owner approves an address:

- [ ] iPhone and a cheap Android on mobile data: menu, map, checkout, keyboard, tracking with the screen locked and back.
- [ ] Create an account with a passkey on both, and link it at the counter.
- [ ] With codes by e-mail set up, on both: ask for a code, read it in the mail app, return to the store and confirm. Try Gmail and Outlook or Hotmail addresses, and look in the spam folder.
- [ ] Sign in with that e-mail on a second device, and see the same account.
- [ ] Add the store to the home screen on both.
- [ ] Cut the restaurant's internet during an order.
- [ ] From outside, confirm that the staff app's addresses do not open.

## Delivery (Milestones 41, 47)

- [ ] Delivery order for a returning customer: the phone lookup finds them, the saved address and pin are reused, and a new customer is saved.
- [ ] Google lookup: review its monthly cost and the LGPD notice before live use, or switch it off in Entregas → Áreas.

## After a week of real service (Milestone 46)

- [ ] Preparation trial: ask the cooks at Chapa and Pizza to tap **Iniciar preparo** when the food goes on and **Marcar como pronto** when it is done. Start date: ____
- [ ] Seven days later, Gestão → Tempos, 7 dias. It worked if both stations show **Medição confiável**: at least 20 measured tickets, under 30 % unusable and under 30 % marked ready in bursts. **Cozinha cheia no prazo** looks at 28 days, so older tickets can keep it off for longer.
- [ ] Gestão → Tempos, 7 days. If "iniciados e prontos juntos" is high, staff are tapping Iniciar preparo and Pronto together, so either change the habit or ask for a different KDS flow. **Cozinha cheia no prazo** on the same page says why each station's load is off.
- [ ] Check that the measured times look right before using any **Usar N min** suggestion in Cardápio or Áreas.
