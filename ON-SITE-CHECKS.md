# On-site checks

Owner checks that software tests cannot cover. Use fictional orders, or cancel test orders afterwards. Tick an item here and in its milestone in [PROGRESS.md](PROGRESS.md) once done, and note anything that looked wrong.

## By equipment

One table for each kind of equipment, for the checks that the [reliability audit](docs/reliability-audit.md) could only simulate. None has been done yet. Write **Pass** or **Fail** and the date in Result, and anything odd in Notes. Use fictional orders and cancel them afterwards. Do what says **test PC** on a computer without the restaurant's data. After a failure, stop that group, keep the time and a photo, and look at **Gestão → Diagnóstico**.

### Server computer

| # | Check | Preparation | Steps | Expected | If it fails | Result | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | Normal start | Restaurant closed | Open Primos from its shortcut and sign in | Pedidos opens. Diagnóstico shows Servidor and Banco de dados as Disponível | Wait 5 minutes and open it again. Keep `primos.log` | | |
| S2 | Starts after a restart | Restaurant closed, screens on | Restart Windows from its menu and time it | Every screen says **Servidor conectado** by itself within a few minutes | In Windows Services, Primos must be automatic | | |
| S3 | Starts before anyone signs in to Windows | As S2 | Restart and leave Windows at its sign-in screen. Open a kitchen tablet | The tablet works | The computer may be set to sleep: turn that off | | |
| S4 | Interruption | **Test PC**, one order in the kitchen and one slip printing | Pull its power. Turn it on after a minute | It starts by itself, the order is there, the slip asks **Confira se saiu no papel**, and Diagnóstico says that Primos came back after an interruption | Do not use this version in the restaurant. Keep the PC as it is | | |
| S5 | Copy | Any time | **Gestão → Dados → Salvar e testar cópia** | **Concluído com sucesso**. Note the seconds shown | Follow the text in Proteção dos dados | | |
| S6 | Copy outside | The real drive or folder and its password | Choose the folder and password. Then **Testar cópia externa**, typing the password from paper | Sent, then opened and equal | Follow the text. Windows' account `NT SERVICE\Primos` needs write access | | |
| S7 | Drive away | S6 done | Unplug the drive, **Salvar cópia agora**, plug it back, **Enviar agora** | A failure that asks to connect the drive, then it is gone. No new folder appears on another disk | Turn the outside copy off and choose the folder again | | |
| S8 | Automatic copies | S6 done, free space for 24 extra files on both disks | In Dados, choose the shift in **Cópias a cada hora**. Check again after closing | The hourly files and the closing copy are on both disks. Test the last one with **Testar cópia externa** | Check Proteção dos dados, the schedule and the server clock | | |

### Second computer

Keep it off the restaurant's network and the internet from beginning to end.

| # | Check | Preparation | Steps | Expected | If it fails | Result | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C1 | Clean installation | Windows without Node.js or PostgreSQL, the setup file on a USB drive | Run the setup, open Primos, create a provisional manager | The first screen opens without internet | Note the message. Restart and try once more | | |
| C2 | Restore | C1, the newest `.primos` file and the password on paper | Steps 3 to 6 of [the recovery](docs/recuperacao.md#recuperação-em-outro-computador), timing them | The data is replaced and Primos asks to sign in | Try the file before it, and note both names | | |
| C3 | Sign-in | C2 | Enter with the restaurant's manager | It enters. The provisional account does not | Another manager of the copy. Without any, the copy cannot be used: fix that now | | |
| C4 | What came back | C3, and the server beside it | Compare the last order, open drawer, one price, one customer, one balance and the last closed month | All equal up to the time of the copy | Do not trust the copies until it is explained | | |
| C5 | Time | C1 to C4 | Add up the times | Write it here and on the emergency sheet | | | |

### Cashier

| # | Check | Preparation | Steps | Expected | If it fails | Result | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| K1 | Order without internet | The router's internet cable out, Wi-Fi on, local DNS entry added | Reload the screen, enter an order, see it in the kitchen, finish it | Everything works | The name was not found: check the entry in the router. Meanwhile use the server PC | | |
| K2 | Payments by hand | K1 | Receive one in cash and one in Pix or card | The change and the expected cash are right | Note both amounts | | |
| K3 | Server restart | An order half typed | Restart Windows on the server, wait, finish the order | The screen says **Servidor indisponível**, comes back by itself and the order goes once | Look in Pedidos before sending again | | |
| K4 | Touch and keyboard | The real screen, both orientations | Enter an order, search a customer, receive | The on-screen keyboard never covers the field or the main button | Photo of the screen | | |

### Kitchen tablets

| # | Check | Preparation | Steps | Expected | If it fails | Result | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T1 | Synchronization | Two tablets | Send an order to both stations, mark one ready | Both change within about 2 seconds | Check the Wi-Fi where the tablet stands | | |
| T2 | Sound | Kitchen running | Tap the sound button, send an order. Reload and repeat | Heard from where the cook stands | Volume, then one tap on the sound button | | |
| T3 | Sleep and wake | T1 | Let the tablet sleep 10 minutes, send an order, wake it | It shows the new order within a few seconds. It never shows old tickets as current | Tap **Tentar novamente** and note the model and browser | | |
| T4 | Wi-Fi out | T1 | Turn its Wi-Fi off for a minute and on | **Fila pausada** with the time, no button works, then it comes back | Reload the page | | |
| T5 | Orientation | T1 | Use it upright and lying | Number, items and buttons readable and reachable | Photo | | |

### Printers

Repeat for each printer model.

| # | Check | Preparation | Steps | Expected | If it fails | Result | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P1 | USB | Printer on the server, installed Primos | **Gestão → Impressoras → Testar** | The slip comes out | Test page from Windows. The driver first, then Primos | | |
| P2 | Network | Its IP reserved in the router | As P1 | The slip comes out | Print its self-test and compare the IP | | |
| P3 | Cut and width | P1 or P2, 58 or 80 mm | Print a test and a real order with a half-and-half pizza and "pão à parte" | Cut after the last line, nothing lost at the sides, ½ and accents readable | Change width, or the cut in the driver | | |
| P4 | Out of paper | P3 | Take the paper out, send an order, put it back | USB should show **Não imprimiu** or print on retry. Network with **Sem consulta** may show **Enviado** without paper. Record the result and check P9 | Always check the paper before repeating a slip | | |
| P5 | Off and on | P3 | Turn it off, send an order, turn it on within 10 seconds, then after a minute | First: it prints by itself. Second: Pedidos or Impressoras asks, and nothing prints twice | Note how many came out | | |
| P6 | Backup | Two paper printers | Choose one as **Impressora reserva**, turn the first off, send an order | It comes out on the other, once | Check that the backup is on and not paused | | |
| P7 | Printer on another PC | Update server first. Look for **Agente desatualizado** and use **Reinstalar** with **Ao ligar o PC** as administrator | Print, restart just the printer PC and print before signing in. Stop its spooler for two minutes, then restart it | Two slips, v2 or later, one warning that clears after recovery | Check Local Service access to the queue. For per-user queues repeat with **Ao entrar no Windows** after sign-in | | |
| P8 | Doubt | A long slip | Turn the printer off in the middle | **Confira se saiu no papel**, and no second slip by itself | Report it: a slip that repeats by itself is a serious defect | | |
| P9 | Network roll sensor | Model supports DLE EOT 4 | Choose **Consultar ESC/POS**. Use **Testar conexão** with a full, nearly empty and missing roll. Save only if accurate. Send a test with no paper, replace roll and inspect the queue | No paper printed by the query. **Pouco papel** where supported. **Sem papel** blocks the slip at this printer. Reading clears within a minute. At most one slip including any backup | Switch to **Sem consulta** for an incompatible model and check every slip | | |

### Couriers

An Android phone and an iPhone, on the couriers' address.

| # | Check | Preparation | Steps | Expected | If it fails | Result | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | Mobile data | Wi-Fi off, one delivery on the road | Open the screen, record it | **Confirmado** | Check the address in Diagnóstico | | |
| E2 | Weak signal | A garage or lift | Record one there | **Aguardando envio**, then **Confirmado**, once | Do not record it again | | |
| E3 | Airplane mode | Two deliveries | Turn it on, record both, wait 5 minutes, turn it off | Both **Confirmado**, with the time at the door in Entregas | Note the times shown | | |
| E4 | Browser closed | Airplane mode on, one recorded | Close the browser, open it still in airplane mode, then turn that off | The record is still there and is confirmed. No customer data shows without signal | Record it by hand in Entregas and report it | | |

## Installation and recovery (Milestones 14, 30, 54, 55)

What remains after the software review of 2026-12-22 ([results](PROGRESS.md#production-readiness)). Everything here needs an administrator, an owner's credential or real equipment. Do the first group on a test PC or as `PrimosTeste`, never on the restaurant's data.

**Administrator, no restaurant data**

- [x] Passed on the development PC on 2026-12-31, both results. Repeat it before a release that changes the installer or the updates. Rehearse on the development PC: `npm run package`, then `node tests/updates-prepare.ts` in `app`, and run the two commands it prints in an administrator window. Both results must end in `PASS`. This is the only check of real services, permissions, the firewall rule, an interrupted update with the real helper and, since 2026-12-30, the restart rule for a service that fails to start (`sc.exe failureflag`). Since 2026-12-31 it also covers turning that rule off while a version is tried, writing the whole drive through before the change, and two installs at once.
- [ ] Cancel the setup in the middle of an update. The installed version must answer again by itself.
- [ ] On a test PC with fictional data, pull the power during **Atualizar** four times: at **Baixando**, at **Preparando os arquivos**, right after the screens lose the connection, and when the tray icon turns red again. After each one turn it on and wait. One version answers with the test data within a few minutes, nothing prints twice, and Dados says what happened.
- [ ] On that PC, unplug the network for a minute at **Baixando** and plug it back. The download goes on. Unplugged for five minutes, Dados asks to check the internet, and a new try does not start from zero.
- [ ] On that PC, update with an order in the kitchen. Primos waits at **Instalar agora** and stays open until it is tapped.
- [ ] Update an installed copy from Gestão → Dados. It has not yet succeeded on the owner's PC.

**Owner's credentials**

- [x] The owner confirmed HTTPS and the installed version are in use. The offline test with physical screens remains below.
- [ ] Couriers: enter the second name. On mobile data the courier screen opens, and any other account is refused.
- [ ] Managers' address: with a real Cloudflare Access application, open it on a phone on mobile data. An e-mail outside the list gets no code, a phone not approved does not enter, and after the session ends **Tentar novamente** asks for a new code.
- [ ] Keep `release-key.pem` and the copy password outside the PC, and confirm both can be read.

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

## Order entry

On the cashier screen at a quiet hour, with orders canceled afterwards, then ask the team after a busy night.

- [ ] Add three cans of different flavours from **Mais pedidos** and from **Bebidas**, with a finger. No neighbour is hit by mistake.
- [ ] Time a cashier on orders 5, 6 and 8 of [docs/order-entry.md](docs/order-entry.md) in this version and the one before it. The counts there are of taps, not of time.
- [ ] Take three burgers apart with **Separar 1**, change one, and check the kitchen ticket.
- [ ] Tap products twice quickly on a phone. The new item stays as it was.
- [ ] Call from a phone registered to two people: **Quem está pedindo?** comes before any order.
- [ ] Watch whether anyone looks for **Meio a meio** where it used to be. It is still inside the pizza too.

## Devices and network (Milestones 12, 21, 23, 38 and the pre-rollout check)

- [ ] Without KDS: on **Gestão → Estações**, choose **Só comandas** and see no printer warning. Send a table, a pickup and a delivery, and check every kitchen and packing slip on paper. Switch a printer off, send an order, and print the lost slip again from Pedidos.
- [ ] On each physical screen: buttons are comfortable to tap, the on-screen keyboard doesn't hide the field or the main button, and portrait and landscape both work.
- [ ] Phone sizes on live data: Entregas, Estoque, Gestão, delivery address with the map, the customer book and order corrections (M38).
- [ ] Kitchen tablets: create or rename a station in Gestão → Estações and check the screens and menu follow.
- [ ] Leave a Caixa screen in use for a long shift, and let a tablet sleep and wake. The staff session and live updates should continue.

## Kitchen queue and warnings

- [ ] On the real kitchen tablet, from where the cook stands: read the number, the minutes late, **Última estação** and the red strip, also in the kitchen's light.
- [ ] With wet or greasy hands during a busy hour, tap **Iniciar preparo** and **Marcar como pronto** while orders arrive. No tap may reach another ticket, and a tap that was ignored should not annoy.
- [ ] Finish two of three stations of one order. The third shows **Última estação**, and Embalagem moves the order to the front with its sound.
- [ ] Unplug the network cable of a kitchen tablet for a minute. It pauses, says the time of its data and comes back by itself.
- [ ] After a busy night, ask whether **Precisa de ajuda** pointed at the right station, and whether 5 and 10 minutes are right for ready orders.

## HTTPS and couriers (Milestones 14, 55)

- [ ] On the router, reserve the PC's address and add the local DNS entry.
- [ ] Sign in on a phone and a kitchen screen at the HTTPS address, check they reconnect, and place an order with the internet unplugged.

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
