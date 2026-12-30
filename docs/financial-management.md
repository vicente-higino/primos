# Financial management

How to use **Financeiro**. It is for running the restaurant, not for certified accounting, payroll, taxes or invoices. It never moves real money: you pay at the bank and record it here. For how the figures are built, see [the architecture](financial-architecture.md).

After the update only **Gerente** sees Financeiro. Give other roles access in **Gestão → Funções**, under Financeiro. The old **Gestão → Financeiro** is now **Gestão → Vendas**, with the same reports.

| Area | Holds |
| --- | --- |
| Resumo | What needs attention, money, this month |
| A pagar | Bills and expenses, recurring bills, staff, loans and owners |
| A receber | Other income, provider deposits, Fiado |
| Dinheiro | Accounts, movements, cash flow, reconciliation |
| Compras | Orders and suppliers |
| Resultados | DRE, CMV, profitability, break-even, goals, projections, sales |
| Fechamento | Monthly closing, reports, history, settings |

## Start

1. **Dinheiro → Contas financeiras.** Open each account, tap **Informar saldo inicial** and type its balance at the start of a day. Movements count from that day. Without it, the account has no balance and stays out of the total.
2. Create a **Cofre** if the day's cash goes to a safe.
3. In **Gestão → Pagamentos**, choose the account of each payment method. Receipts without an account enter no balance, and Contas financeiras says how many there are.
4. **A pagar → Recorrentes.** Register rent, energy, internet and salaries.
5. In **Estoque**, check balances and costs. The CMV depends on them.

## The drawer

**Caixa físico** follows the shifts, so nobody types its balance. Cash sales, sangrias, suprimentos and the closing count move it.

- **Pay a bill from the drawer**: choose Caixa físico. With a shift open, Primos records the sangria too, once.
- **A sangria already made** appears in **Dinheiro do caixa sem destino**. Say whether it was an expense, went to another account or to the owners.
- **Cash taken after closing**: use **Transferir** from Caixa físico to Cofre before the next shift opens. Otherwise the next opening shows a difference to explain.

## Expenses and bills

**Nova despesa** asks for a description, amount, category, and whether it was paid.

- **Já paguei** records the expense and the payment together.
- **Pagar depois** takes a due date, or several monthly installments. The first ones take the leftover centavos.
- **Repete** creates a recurring bill.
- **Mais detalhes** holds supplier, invoice, competence, cost center, notes, and splitting among categories.

If the same supplier, invoice or amount was recorded within a week, Primos warns. You can record it anyway.

Open a bill to pay all or part of it, add a discount, interest or fine, change the due date, attach a document, or correct it. **Marcar como agendado** is a reminder that the bank already has the order. It is not a payment.

To pay several at once, mark them in the list.

### Recurring bills

Primos writes the coming occurrences, about a year ahead. Day 31 becomes the last day of shorter months. For a bill that varies, mark **Valor estimado** and use **Informar valor da fatura** when it arrives.

Changing a recurrence rebuilds only future bills nobody touched. Paid, changed or cancelled ones stay.

## Purchases and suppliers

1. **Compras → Nova compra.** Without a supplier it is a shopping list. **Incluir ingredientes que podem faltar** brings the stock forecast.
2. Enter quantity, unit and how many stock units each holds. Two boxes of 24 add 48 cans.
3. **Confirmar pedido.** Freight and discounts are shared by price, so the stock carries the real cost.
4. **Receber mercadoria.** Enter what arrived and what was refused. This updates the stock and creates the bill with the supplier's terms.

A partial delivery creates a bill for its part. If you already recorded the invoice as an expense, choose **Já registrada** to link it, so it is not counted twice. Receiving in Estoque does the same.

**Devolver ao fornecedor** lowers the stock and leaves a credit, which can pay a later bill of that supplier.

Purchases made directly in Estoque, without an order, wait at the top of Compras for a bill or for **Não gera conta**.

## Receiving

Customer payments stay in the Caixa. Card deposits are confirmed in **Repasses**, and debts are received in **Caixa → Receber fiado**. Neither counts as another sale. Use **A receber → Nova receita** for income outside the Caixa, such as rent of a space.

## Reconciliation

1. **Dinheiro → Conciliação**, choose the account, then **Importar extrato** with the bank's CSV or OFX.
2. Check the preview. Fix the columns if needed. Lines imported before are skipped.
3. Confirm the suggestions. **Confirmar … com valor e data únicos** takes only those with a single match.
4. Mark the others by hand. Several can match one. A difference needs an explanation.
5. **Registrar** creates a missing expense, income or transfer from a line, already matched.

Nothing is matched without your confirmation. **Feitas** undoes a match.

## Reading the results

**DRE gerencial** uses the competence date, paid or not. Sales count on the day the customer pays, Fiado included.

- **CMV**: ingredients consumed, losses and count differences. Buying stock is not a cost until it is used.
- **Margem de contribuição**: what is left after ingredients, fees and couriers.
- **Fora do resultado**: stock purchases, loan principal, owners, investments and balance adjustments.

Discounts, rewards and used cashback appear twice: as **Valor dado em descontos** in the gross, and by kind in the deductions. Net revenue is what customers paid.

Tap a line to see its records. **Caixa** shows what really entered and left instead.

### Products and prices

**Rentabilidade** has four views. The first three need both **Ver resultados e rentabilidade** and **Ver custos e CMV**.

- **Precisam de atenção**: what happened in 30 days, why it matters, about how much money and which products. Tap one to open it.
- **Produtos**: eight lists, such as **Menor margem** and **Margem em queda**, by channel, order type or category. **Baixar CSV** saves the list on screen. Tap a product to see which ingredients made its cost, each channel, and then today's recipe.
- **Cardápio**: what sells and what each unit leaves, compared inside its category. Suggestions only.
- **Canais e pedidos**: whole orders by channel, area, hour and more, after fees and couriers.

**Contribuição bruta** is what is left after ingredients and packaging. It is not profit.

**Simular preço**, in a product or in **Estoque → Custos**, tries another price, margin, volume, ingredient cost or quantity, and an extra expense. Nothing is saved, and it does not predict whether customers will buy less. **Abrir no Cardápio** appears for whoever may publish prices.

**Custos e CMV → Preços de compra** compares what suppliers charged with the last purchase before the period, and shows the products each change reaches. **Perdas** adds up recorded losses by ingredient, reason and station.

**Custos e CMV** shows two readings. *Pelas receitas* is what recipes consumed plus losses. *Pelo estoque* is opening plus purchases minus closing. A large gap means missing counts, losses or wrong recipes.

**Ponto de equilíbrio** is fixed expenses divided by the contribution margin: the sales that pay for everything. **Simular** changes nothing real.

**Metas** sets goals and limits per month. **Projeções** uses the average of each weekday. It needs three weeks of sales, and says so when there are not enough.

### The online store

Orders from the store have their own channel, **Loja online**, in Resultados, Rentabilidade and the sales reports. A request is not revenue. The sale counts when the Caixa records its payment, like any other, with no marketplace commission. Discounts, cashback, free delivery and courier pay follow the usual lines.

## Staff, loans and owners

Salaries and similar categories need **Ver despesas com pessoal**. Others see that something was left out, never names or amounts in lists. The DRE without them is marked incomplete.

Pay per delivery is already a cost on the day of the delivery. **Pagar** in **Pessoal** only settles it. Record daily fees with **Diária ou extra**.

For a loan, enter the installments from the contract. Interest is an expense, principal is not. Choose **Não entrou agora** for financed equipment or a loan from before Primos.

**Pró-labore** is a staff expense. **Retirada** and **Distribuição de lucros** are not expenses.

## Closing the month

**Fechamento → Mês**, after the month ends. Go through the checklist, mark each pending item you accept, and close. The figures are kept as they were.

A closed month refuses new financial records with its dates. The restaurant keeps working: sales, shifts and deposits are never blocked. If a late refund or deposit changes the month, the screen shows both figures.

## Correcting mistakes

| Mistake | What to do |
| --- | --- |
| Wrong description, category or date | Open the bill, **Corrigir** |
| Wrong payment | **Estornar** next to it, then pay again |
| Bill that should not exist | Reverse its payments, then **Cancelar conta** |
| Wrong transfer or owner movement | **Movimentações**, open it, **Estornar** |
| Balance differs from the bank | Reconcile first. If the reason is unknown, **Ajustar saldo** |
| Month already closed | Record the correction today, or **Reabrir mês** |

Nothing is erased. The original and its reversal stay, with who did it, in **Histórico**.

## Documents

Attach PDFs, photos, CSV, OFX or text to bills, purchases and loans. They stay on the server PC, inside the database, and go into every backup. The limits are 5 MB per file and 300 MB in total, changed in **Configurações**. More space makes every backup larger.

## Estimates and limits

| Figure | Depends on |
| --- | --- |
| Balances | Opening balances, and an account for each payment method |
| CMV, margins, result | Stock control, costs and recipes. Missing ones are listed on screen |
| Margin of a group of products | Only those with complete costs. The screen says how much of the sales they are |
| Impact of a purchase price | The last 30 days of orders and today's recipes |
| Fees | A fee set before the sale. Without one it is unknown, not zero |
| Projections | At least three weeks of sales |
| Bills marked *est.* | The invoice that has not arrived |

- History before the opening date is not rebuilt.
- Orders paid at iFood are outside revenue.
- The DRE rounds stock costs once per period and Vendas once per day, so they may differ by a few centavos.
- Bank holidays are national only.
- One drawer, in reais. No bank, provider, tax or invoice connection.
