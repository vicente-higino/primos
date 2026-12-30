# Customers

How to use **Clientes**. Balances and rewards are in [loyalty.md](loyalty.md), offers in [promotions.md](promotions.md), and how it is built in [crm-architecture.md](crm-architecture.md). Nothing here sends messages or leaves the restaurant.

After the update only **Gerente** sees Clientes and Promoções. Give other roles access in **Gestão → Funções**, under Clientes e promoções. Existing profiles keep everything they had. Their registration date shows as unknown, because it was never recorded.

## Registering

Name and phone are enough, in Novo pedido or in **Clientes → Cadastro**. The rest can wait. Orders without a customer work as before.

- **One number, several people.** Primos warns that the number is registered. Mark **É outra pessoa neste número** for someone else in the household. Next time, the delivery form asks who is ordering.
- **Birthday** needs only day and month. **CPF or CNPJ** is optional. Only the check digits are verified, not the registration.
- **Restrito** shows a warning when selling. It never blocks an order.
- **Preferências** appear as suggestions. Nobody's order changes by itself. For **Alergia informada**, confirm with the customer and tell the kitchen: Primos cannot guarantee that a dish is free of an ingredient.
- **Observações** are for service. Restricted ones need **Ver observações restritas**. None is printed.

## Addresses

The first address is the preferred one. Archive an old one instead of deleting it. Orders keep the address they were delivered to. Area, fee and coverage are checked again on each new order.

## Joining repeated profiles

**Clientes → Cadastro → Repetidos** lists profiles with the same phone, e-mail, document or full name. A shared number alone does not mean the same person.

1. Open the pair and choose which profile stays.
2. Choose each field. Numbers and addresses you do not choose are kept in the list.
3. Check the totals: orders, points, cashback, Fiado and permissions.
4. Confirm. Past orders keep the profile they were made with, and appear together.

If one side refused a kind of contact, the refusal stays. Fiado limits are not added. **Desfazer união** returns to each what was theirs. It stops working once the joined balance is spent, the joined debt is paid or an old order of the joined profile changes.

## Segments and tags

A **segmento automático** is a rule, read again each time. A **lista fixa** has only who you put in. Check the count before saving. Tags can be applied to a whole segment at once.

## Online store accounts

A customer's store account is linked to a profile only with a code generated in **Permissões → Conta na loja online**. Joining profiles keeps the link. Anonymizing erases the account and takes name, phone and address out of the online orders. The customer's copy includes them. [More](online-ordering.md#accounts-and-loyalty).

## Contact permissions

Without a record, the answer is no. An order, a phone number, an import or joining the loyalty program never counts as permission.

1. Write the text customers are told in **Clientes → Contato**. A yes cannot be recorded without it.
2. Record what each customer said, and how, in the profile.
3. Record a refusal the same way. It holds after imports, joins and restored copies.

**Baixar dados** gives everything kept about one person. **Anonimizar** removes name, contacts and addresses from the profile and past orders, and keeps items, amounts and dates. Points and cashback end, and kitchen notes are erased. It is refused with an open order, Fiado balance or unpaid bill. It cannot be undone, and older copies still hold the data.

The rules follow articles 8, 16 and 18 of the [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm): consent that can be proven and withdrawn, records that may have to be kept, and the person's rights. This is not legal advice, and Primos sets no retention period. Ask a lawyer what applies to the restaurant.

## Spreadsheets

**Clientes → Cadastro → Planilhas** reads CSV and XLSX up to 5 MB. Check the columns and the preview first. New numbers become profiles. For registered ones, only empty fields are filled, and only if you ask. Refused rows can be downloaded with the reason. Balances, Fiado and permissions are never read from a file. For points from an old paper or system, use **Ajustar → Saldo inicial** in the profile.

## What the figures mean

A **purchase** is an order finished, not canceled, and paid or given away. Joined profiles count as one. Orders without a customer are shown apart.

| Figure | Formula |
| --- | --- |
| Gasto líquido | Received minus refunds |
| Gasto bruto | The same orders before discounts and refunds |
| Ticket médio | Gasto líquido ÷ purchases |
| Intervalo médio | Average gap between days with purchases. Needs three days |
| Intervalo mais comum | Median of the same gaps, so one long absence hardly moves it. Needs five gaps |
| Gasto por cliente em 30 dias | Gasto líquido ÷ buyers ÷ days × 30, for periods from 28 days |
| Novos que já voltaram | New customers of the period with another purchase until today |
| Contribuição | Received minus ingredients, payment fees and courier pay. Orders without cost are counted beside it |
| Novos clientes | First purchase in the period |
| Recorrentes | Bought in the period and also before it |
| Ativos, inativos | Bought or not in the last 30 days, set in Limites |
| Recuperados | Came back after 60 days or more |
| Taxa de recompra | Customers with two or more purchases in the period ÷ customers in it |
| Retenção | Of those who bought in the previous period of the same length, how many bought in this one |
| Coorte | Of those whose first purchase was in a month, how many bought in each later month. The current month is never shown as final |
| Valor no primeiro ano | Average received in the first year, for customers from at least a year ago. History, not a forecast |

**Período** compares with the days just before. A figure with a list behind it opens it. Archived and anonymized customers count in past sales and never appear in lists.

## Usual interval of each customer

Everyone is compared with their own habit, over days with purchases, so several orders in one day are one. It needs **four days with purchases**. The usual interval is the median of the latest 12 gaps.

| Status | Rule |
| --- | --- |
| Muito além da frequência habitual | Days without buying above 3 × the interval, the interval + 14 days, and 1.5 × the customer's own long gap |
| Demorando para voltar | Above 1.5 × the interval, the interval + 3 days, and the customer's own long gap |
| Frequência em queda | Still on time, but the last 90 days had at most 60% of the purchase days of the 90 before, at least 3 fewer, from 5 or more |
| Dentro da frequência habitual | None of the above |
| Histórico insuficiente | Fewer than four days with purchases |

The long gap is the 90th percentile of the same 12, so an irregular customer waits longer. A weekly customer is late from day 11 and far from day 22; someone who comes every 45 days is not late in day 24. These are signs, not a prediction that someone left.

**Passou a gastar menos**: still buying, and spent up to 60% of the 90 days before, which had 5 purchases or more.

**Momentos** lists the groups, each with its rule: first purchase, waiting for the second, becoming regular, frequent, high spending, loyal, late, far, buying less, spending less, back after a long time, inactive, with unused or expiring benefits, and birthdays. They use the limits of **Promoções → Limites**, and one customer may be in several. Nothing is saved on the customer. **Criar segmento** keeps one as an ordinary automatic segment.

## Second purchase

Customers whose first purchase on record is in the period. Coming back means buying **on another day**. Each deadline of 7, 14, 30 and 60 days counts only customers for whom it is over; the rest are in **Prazo ainda correndo**. A share needs 10 customers. **Novos que já voltaram** also counts a second order on the same day, so the two may differ.

A product or channel is marked **Voltam mais que os outros** only when the difference is beyond chance (95%). It goes with coming back; it does not prove why. Customers without a registration date, with an opening balance, or whose first order is in the first 60 days of records may have bought before Primos.

## Customer value

**Valor** groups customers by purchases and spending of the period, by the RFM limits. The contribution takes ingredients, packaging, payment fees and courier pay. An order with a missing cost or fee is left out and counted, never taken as free. This is history, not a forecast.

## Opportunities

**Indicadores → Oportunidades** reads the paid orders of the last 180 days, identified or not. Cancellations, whole refunds, items given for free and the parts of a combo do not count.

- **Frequência**: of the orders with A, how many have B. **Mais que o normal**: that share ÷ the share of B in all orders.
- A pair needs 30 orders with A, 10 with both, a frequency of 10%, 1.2 times the normal and 99% confidence. Products of one category are never paired. In **Vender junto**, B costs at most twice A.
- The simulation takes only orders without anything of B's category. The total counts each order once. It uses today's normal prices and costs, and packaging for the share that leaves the restaurant.
- **Combos** need 15 orders together. Whoever already buys everything would pay less, so past orders count as a loss and only new ones as a gain. Nothing is created.
- **Adicionais** needs 30 items, 10 with the add-on and 5%. Required choices do not count.
- **Dias da semana**: below 80% of the average open day, with four open days.

Costs need **Ver custos e CMV**. Results are kept for an hour.

## Suggestions in Novo pedido

Off. Whoever has **Passar dos limites de desconto** turns them on in Oportunidades. Up to three products, each of another category, appear under the items. A tap adds one like the menu does, with its choices open. Products out of stock, without packaging for the order or of a category already there are left out. The screen gets only which products go together: no figures, costs or names. A linked customer with **Alergia informada** gets no suggestion, and **Sempre sem** leaves out products with that ingredient. What the customer bought before is not used.

With fewer than five customers a rate is left out. RFM needs 20 customers and says why each one is in its group. It never changes a price or refuses anyone.

## Limits

- Delivery distance is not shown: Primos does not store the restaurant's position.
- Messages, campaigns by WhatsApp, SMS and e-mail are not connected. Templates are drafts.
- Acquisition cost is never estimated.
- One customer who orders the same thing every week weighs as many orders in Oportunidades.
- A combo on the menu is recognized by its products, not by a promotion that works like one.
