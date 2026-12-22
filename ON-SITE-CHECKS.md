# On-site checks

Owner checks that software tests cannot cover. Use fictional orders, or cancel test orders afterwards. Tick an item here and in its milestone in [PROGRESS.md](PROGRESS.md) once done, and note anything that looked wrong.

## Before the first service

- [ ] Restart the API and refresh every screen so menu revision 80 and today's changes load.
- [x] LAN serving: plain HTTP for now (owner decision 2026-12-20). HTTPS comes with Milestone 14. Keep the Wi-Fi password private and guests off that network.
- [ ] Gestão → Dispositivos: revoke screens you don't recognize.

## Menu (Milestones 48–52), on the cashier screen and one phone

- [ ] Order a single burger and a double. Each preselects regular beef with the right included amount; picanha adds its price and each extra patty adds R$ 6,00.
- [ ] Cardápio → Grupos: Carne shows the singles and doubles in separate rows. Edit the group once and check that every burger changed.
- [ ] Copy a group from one product to another and publish (M48).
- [ ] Half-and-half pizza with two flavours from the single Sabores group; the ticket shows both halves (M50).
- [ ] Remove an ingredient from an option and from an add-on; the kitchen ticket shows "sem …" (M51).
- [ ] Recipes: confirm portion weights, in-store prices, repeated add-ons and the station each product goes to (M13).

## Devices and network (Milestones 12, 21, 23, 38 and the pre-rollout check)

- [ ] With the internet unplugged and restaurant Wi-Fi only: take an order on the cashier screen, see it on each KDS, mark it ready, and hand it off.
- [ ] On each physical screen: buttons are comfortable to tap, the on-screen keyboard doesn't hide the field or the main button, and portrait and landscape both work.
- [ ] Phone sizes on live data: Entregas, Estoque, Gestão, delivery address with the map, the customer book and order corrections (M38).
- [ ] Kitchen tablets: create or rename a station in Gestão → Estações and check the screens and menu follow.
- [ ] Leave a Caixa screen in use for a long shift, and let a tablet sleep and wake. The staff session and live updates should continue.

- [ ] On each kitchen tablet, tap the sound button, send a test order from the cashier and check that the sound is loud enough during service. Reload the page and check that one tap brings the sound back.

## HTTPS and couriers (Milestones 14, 55)

- [ ] On the router, reserve the PC's address and add the local DNS entry.
- [ ] Sign in on a phone and a kitchen screen at the HTTPS address, check they reconnect, and place an order with the internet unplugged.
- [ ] Record a delivery on the street over mobile data, with weak signal and a reconnect.
- [ ] On an Android phone and an iPhone at the couriers' address: turn on airplane mode, record a delivery, close the browser, open it again and turn airplane mode off. The record must go from **Aguardando envio** to **Confirmado**, once.

## Printing (Milestones 29, 54)

- [ ] On the real printer: roll width, paper feed, cut, and recovery after it was offline or out of paper.
- [ ] Print from the installed Windows service.
- [ ] Print on a USB printer connected to another PC, then restart that PC and check the agent starts at sign-in.

## Staff and approvals (Milestones 39, 40)

- [ ] Gestão → Funções: create a role such as "Caixa noturno" without corrections, assign it, sign in on another screen and check the action is hidden and refused, then archive the role.
- [ ] Set a manager PIN, then approve a cancellation at the counter from a Caixa account.

## Delivery (Milestones 41, 47)

- [ ] Delivery order for a returning customer: the phone lookup finds them, the saved address and pin are reused, and a new customer is saved.
- [ ] Google lookup: review its monthly cost and the LGPD notice before live use, or switch it off in Entregas → Áreas.

## After a week of real service (Milestone 46)

- [ ] Preparation trial: ask the cooks at Chapa and Pizza to tap **Iniciar preparo** when the food goes on and **Marcar como pronto** when it is done. Start date: ____
- [ ] Seven days later, Gestão → Tempos, 7 dias. It worked if both stations show **Medição confiável**: at least 20 measured tickets, under 30 % unusable and under 30 % marked ready in bursts. **Cozinha cheia no prazo** looks at 28 days, so older tickets can keep it off for longer.
- [ ] Gestão → Tempos, 7 days. If "iniciados e prontos juntos" is high, staff are tapping Iniciar preparo and Pronto together, so either change the habit or ask for a different KDS flow. **Cozinha cheia no prazo** on the same page says why each station's load is off.
- [ ] Check that the measured times look right before using any **Usar N min** suggestion in Cardápio or Áreas.
