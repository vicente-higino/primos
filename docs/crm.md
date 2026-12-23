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
| Dias entre pedidos | Average gap between days with purchases. Needs three days |
| Contribuição | Received minus ingredients, payment fees and courier pay. Orders without cost are counted beside it |
| Novos clientes | First purchase in the period |
| Recorrentes | Bought in the period and also before it |
| Ativos, inativos | Bought or not in the last 30 days, set in Limites |
| Recuperados | Came back after 60 days or more |
| Taxa de recompra | Customers with two or more purchases in the period ÷ customers in it |
| Primeira para segunda | Of those whose first purchase was in the period, how many already made another |
| Retenção | Of those who bought in the previous period of the same length, how many bought in this one |
| Coorte | Of those whose first purchase was in a month, how many bought in each later month. The current month is never shown as final |
| Valor no primeiro ano | Average received in the first year, for customers from at least a year ago. History, not a forecast |

With fewer than five customers a rate is left out. RFM needs 20 customers and says why each one is in its group. It never changes a price or refuses anyone.

## Limits

- Delivery distance is not shown: Primos does not store the restaurant's position.
- Messages, campaigns by WhatsApp, SMS and e-mail are not connected. Templates are drafts.
- Acquisition cost is never estimated.
