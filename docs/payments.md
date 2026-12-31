# Payments

How to set up payment methods, machines, fees, Fiado and Cortesia, and how the money is counted. Staff check the money outside Primos and record it, except on [connected card machines](#charging-on-the-machine). The other connection to a provider, also used by the Totem and the WhatsApp agent, is the online store's optional [Pix](online-ordering.md#pix-confirmed-by-mercado-pago) and [card](online-ordering.md#cartão-agora) through Mercado Pago, both off by default.

## After updating

Dinheiro and Pix keep working as before. **Crédito** and **Débito** take the place of Cartão on every screen. Fiado and Cortesias are off, and no fee is set. Earlier receipts keep their method. Cartão receipts are never guessed to be credit or debit, and their fees stay unknown.

Deliveries already agreed in Cartão can still be settled in it. An order not paid yet that expected Cartão asks for another method. To go back, activate Cartão in **Gestão → Pagamentos**.

## Payment methods

**Gestão → Pagamentos → Formas de pagamento** needs **Gerenciar formas de pagamento**.

- **Register one**: **Nova forma**, then name, category and where it is accepted. It starts off. Tap **Ativar** when the team can use it. Open screens show it at once.
- **Order**: the arrows set the order at checkout. With more than six methods, the first five show directly and the rest open under **Mais formas**. **Prévia** shows the buttons for a channel and kind of order.
- **Turn one off**: **Desativar**. It leaves every checkout and stays readable in receipts and reports. An open order that expected it asks for another method. Nothing is swapped automatically. A delivery already out may still be settled in it, since that money was collected.
- **Archive**: under **Mais ações**. Archived methods can be restored. Nothing is deleted.
- **Duplicar** copies category, machines, account and fees into a new method that is off.
- **Exigir confirmação** adds a checkbox stating the money was checked. **Funções** limits who can record it.

A method accepts an order when both the channel and the kind of order are marked. WhatsApp and iFood follow the kind of order alone. The category cannot change once the method has receipts. Dinheiro and Fiado each have one fixed method, and one method must stay active.

## Machines and accounts

**Maquininhas** and **Contas** say where money came in and where it goes. The accounts are the same ones as in Financeiro, which adds opening balances and statements ([guide](financial-management.md)). Mark the methods each machine accepts. A machine's account replaces the method's account.

With one compatible machine, checkout uses it without asking. With several, checkout asks when the choice changes the fee or the account, or when the method requires it. Otherwise the choice is optional.

## Charging on the machine

Off for every machine until a manager connects it (owner request, 2026-12-27). It works with Mercado Pago's Point Smart 1, Smart 2, Pro 2 and Pro 3, and uses the access token saved in **Integrações → Mercado Pago**. The machine must already be in that account, with a store and a register of its own.

1. In **Gestão → Pagamentos → Maquininhas**, register the machine and the methods it accepts.
2. Tap **Cobrança automática**. Primos lists the machines in the account. Pick one by the serial number on its label and confirm.
3. Turn the machine off and on. This puts it in Mercado Pago's integrated mode. Until **Desligar cobrança automática**, use it only for amounts sent by the Caixa, so leave a courier's machine out.

In the Caixa, choosing a method of that machine shows **Cobrar em** and its name. The amount appears on the machine, and the receipt is recorded in the shift once Mercado Pago confirms it. Credit, debit and meal vouchers ask only for that kind of card. Pix asks for a QR code, which only the Smart models show. Installments are chosen on the machine.

- While a charge is open, its order cannot be paid another way, changed or canceled, and the shift cannot close.
- **Cancelar cobrança** ends it only when Mercado Pago agrees. Pro models and older software may need the cancellation on the machine itself.
- Without a certain answer, the Caixa asks someone to look at the machine and say whether it was approved. That answer is audited.
- Money that arrives after a charge was ended, or that cannot be recorded, shows at the top of the Caixa until someone settles it.
- While a linked machine is selected, the Caixa checks its mode with Mercado Pago every five seconds. **Modo manual** means enter the amount on the terminal. **Modo não confirmado** means check the terminal and wait for another reading. Neither mode allows automatic charging. Switching back to **Modo PDV** restores the charge button without reconnecting in Gestão.
- For a payment already approved on the terminal, choose **Já cobrei: só registrar**. This stays a manual receipt even if the terminal returns to PDV. Check any pending charge before taking money again.
- Refunds and reversals are still made on the machine or in Mercado Pago, then recorded here.

## Fees

**Taxas** on each method also needs **Ver taxas de pagamento**. Enter the percentage, the fixed amount, the days until the deposit and whether they are business days. The form shows the result for a R$ 100,00 sale.

- A machine's own fee replaces the method's fee completely. **Voltar à taxa da forma de pagamento** ends it.
- A fee starts today or later. A future one can be cancelled until it starts.
- The percentage is rounded to the nearest centavo, half up. The fixed amount is added after, and the total never exceeds the payment. Each part of a split payment has its own fee.
- Business days skip weekends, national bank holidays, Carnival and Corpus Christi. Local holidays are not known.
- Payments keep the fee they were made with. No fee set means unknown, not zero, and such payments are not expected in Repasses.
- On a refund, the percentage part comes back only if **Operadora devolve a taxa** was marked. The fixed part never does.

Fees are the restaurant's cost. They are never added to customer prices.

## Split payments

In **Receber**, tap **Dividir pagamento**, enter this part or use **Metade** or **Um terço**, choose the method and register. Each part is saved at once, so a refresh or power cut loses nothing. The order stays unpaid until the parts reach the total. Reverse or correct one part from the shift's receipts, as usual. Card charges already made on a machine must be cancelled on the machine.

When a courier collected in another way than agreed, use **Recebeu de outra forma** in the settlement. The delivery keeps both the agreed method and what was received.

## Repasses: checking deposits

**Gestão → Pagamentos → Repasses** needs **Conciliar recebimentos**. It lists what providers should deposit: **Atrasados**, **Hoje** and **Próximos**, by account, machine, method and date.

1. Mark the payments in one deposit. They must share an account.
2. Tap **Confirmar repasse** and enter what arrived and when. A difference needs an explanation.
3. Later corrections go in **Recebidos**: **Registrar ajuste** for more or less money, or **Desfazer conciliação** to return the payments to the list.

A refund after the deposit shows as a difference until the provider's discount is recorded as an adjustment. A reconciled payment cannot be reversed until its reconciliation is undone.

## Fiado

Off until a manager activates the **Fiado** method. It needs a registered customer with an account.

- **Gestão → Pagamentos → Fiado**, or **Clientes → Fiado**: open an account, set the limit and days to pay, block it, adjust the debt with a reason, and print the statement. Needs **Gerenciar fiado**. Reading needs **Ver contas de fiado**.
- **Sell**: choose **Fiado** in the Caixa. The screen shows the debt and available limit. The server checks the limit again, also for two orders at once. Nobody can exceed it at the counter.
- **Receive**: **Caixa → Receber fiado**, all or part, in any active method.
- Money pays the oldest purchase first. There is no interest, penalty or message to the customer.
- Refunding or cancelling a purchase lowers the debt. If it was already paid, the customer has credit. To return that credit as cash, record a **Sangria** and an adjustment that increases the debt.

## Cortesia

Off until activated under **Formas de pagamento → Cortesia**. In the Caixa, open the order and tap **Cortesia**, set the amount and give a reason. It needs **Autorizar cortesias**, or the login and PIN of someone who has it. The kitchen and stock work as usual. **Desfazer cortesia** works until handoff.

A delivery that pays at the door can only be given away whole. For a part, change its payment to **No caixa** first.

## Reading the reports

| Figure | Meaning |
| --- | --- |
| Receita líquida | Orders paid in the period minus refunds, Fiado purchases included |
| Recebido dos clientes | The same without Fiado purchases, plus old Fiado debts paid |
| Resultado parcial | Net revenue minus stock and couriers, as before. Fees are not in it |
| Resultado parcial após taxas | The line above minus provider fees |
| Repasses recebidos | Deposits confirmed in the period. Never added to revenue |
| Cortesias | Given away. Never revenue |

**Recebimentos por** splits sales by method, category, machine, account or channel. **Dinheiro esperado** counts only physical cash: opening float, cash sales and cash Fiado payments, minus cash refunds, plus and minus drawer movements.

A closed shift keeps its own totals and method names, so later changes do not alter a reprint.

After closing, the Caixa asks why the count differed and how much stays in the drawer. Both are optional and recorded once. The next opening shows the amount left beside the count, without filling it in. It moves no money: Financeiro still compares the opening with the last count, and the cash taken out appears there as **Dinheiro do caixa sem destino**.

Staff without **Operar todos os caixas** never receive the expected cash or cash total of the open shift. Until they close their own shift, Vendas do dia, Financeiro and the sales spreadsheets for its days are also refused to them. They can still see each receipt they handled.

## Online store

**Gestão → Loja online → Venda** chooses which active methods customers may plan for the door or the counter. Fiado is never offered, and Cortesia is not a method. The choice is a plan: money is recorded only in the Caixa or the courier's settlement. Cards are never typed in the store, only on Mercado Pago's page, and a customer's word or screenshot never marks an order as paid.

**Pix agora** shows a code made on this computer for the restaurant's own key, with the order's code as its identifier. The kitchen waits until the Caixa finds the money in the bank and records it, by the same screen and checks as any payment. The delivery goes out as paid beforehand, so the courier charges nothing. See [Pix agora](online-ordering.md#pix-agora).

With Mercado Pago switched on, the customer pays while ordering and accepting the order records the payment. That payment has no shift and no operator: it is in the sales, method, fee and Repasses reports, never in a drawer or a shift statement. In reports by shift it is **Pago pela internet, sem turno**. To keep its fee and account apart from the Pix at the counter, create a method such as "Pix online" with its own fee and account, and choose it in **Pix agora → Registrar no Caixa como**.

### History of online payments

**Gestão → Pagamentos online** lists every Pix and card charged through Mercado Pago by the store, the Totem and WhatsApp, paid or not. It opens with **Gerenciar formas de pagamento** or the permission for Repasses. Charges on card machines are not there.

- The day is when it was paid or, while unpaid, when the charge was made, in São Paulo time. The totals follow the period, search, origin and method, not the situation chosen. **Devolvido** is what went back of the payments shown, whenever it went back.
- A payment shows its Mercado Pago numbers, refunds with who approved them, other attempts and the history of the request. The fee is the one registered in Primos, not what Mercado Pago charged.
- **Conferir no Mercado Pago** asks for the situation now and shows what differs, such as a refund made on their own site. It changes nothing in Primos and sends no money.
- **Pagamentos para devolver** is the same list as in Pedidos online, for whoever has **Registrar reembolsos**.

## Discounts and cashback

Promotions, rewards and cashback lower the order's total before payment. They are never a payment method, so they reach neither the drawer nor a provider, and card fees are charged on what is really paid. An order that comes to zero still needs a receipt of R$ 0,00. A price for one method is refused in another. See [promotions](promotions.md).

## For developers

- `PaymentMethod` replaced the `Method` and `Collection` enums in migration `202612220040_payment_methods`, and `202612220041_split_cards` turns on Crédito and Débito in place of Cartão unless a manager already chose. The IDs `cash`, `pix` and `card` did not change, so orders, drafts and older copies stay valid. Restoring an older copy runs the migration. Partial imports never bring payment settings, debts or accounts.
- `app/src/payments.ts` holds categories, availability, fee and calendar rules for both sides. `app/server/payments/record.ts` is the only place that creates or reverses payments. It checks the settings in force under a lock and copies them into the payment.
- `PaymentFee` and `CreditEntry` are append-only. Receivables are derived from payments. A unique index stops a payment being reconciled twice.
- `app/server/payments/machines.ts` follows the charges on card machines and `point.ts` is their adapter. Each `MachineCharge` is written before the provider hears of it, its id is the idempotency key, and `payOrder` in `cash.ts` records it. Partial unique indexes allow one open charge for each order and machine, and `refuseWhileCharging` guards every other change of the order.
- `app/server/payments/provider.ts` defines the boundary for a Pix, terminal, TEF or voucher provider: charge, find by key, cancel, refund, signed notice and deposits. `mercadoPago.ts` implements it for the Pix and cards of the online store; `server/store/charges.ts` uses it and is the only caller there. The in-memory simulator is for tests.

## Limits

- Only the online store's payments and connected Mercado Pago machines are confirmed automatically. Other machines and the restaurant's own Pix are recorded by hand. Settling with a courier never charges a machine.
- Online debit and credit are recorded with the one method chosen in **Cartão agora**, so its fee is an estimate when Mercado Pago charges them differently or by installments. No fiscal documents.
- One cash drawer, in reais.
- Local holidays are not in the business-day calendar.
- Fees and settlements were tested with fictional rates only.
