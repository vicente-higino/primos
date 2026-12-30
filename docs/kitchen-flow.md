# Kitchen queue, bottlenecks and warnings

What the kitchen screens, **Pedidos**, **Entregas** and **Gestão → Hoje → Operação agora** say about work in progress. The calculations are pure functions in `app/src/kitchenFlow.ts`, `kitchen.ts` and `ticketLabels.ts`. They use the live list and the shared clock, which moves every 30 seconds, without another request or timer. Everything shown was observed. Nothing is predicted, so it does not depend on the times in **Tempos**, and no promised time is changed.

## Deadline levels

The same on every screen. Constants: `warningMinutes` and `criticalMinutes` in `ticketLabels.ts`.

| Level | When | Text |
|---|---|---|
| Normal | More than 5 minutes left | Prazo 19:40 |
| Attention | 5 minutes or less | Prazo em 5 min |
| Due now | The minute of the deadline | Prazo agora |
| Late | A whole minute past | 3 min de atraso |
| Critical | 10 minutes or more | 12 min de atraso, on a solid red strip |

**Próximos do prazo** counts attention and due now. **Atrasados** counts late and critical. **Tempos** uses the same limits. The kitchen's deadline and the arrival promised to the customer are never mixed: an arrival always says **Entrega**.

## Order of the queue

1. Tickets that can be worked on, before those that wait for other stations.
2. The earliest deadline, to the minute, which puts the latest first.
3. In the same minute, the ticket that frees a whole order, then the oldest.

Time passing never moves a ticket. While somebody touches the list its tickets keep their places for 2.5 seconds, and new ones go to the end. After tickets move, their buttons ignore taps for 0.4 seconds, so a tap meant for one ticket never reaches another.

**Última estação · Libera o pedido** shows when every other station finished and only this one is left. An order with a single station does not show it.

## Station figures

- Waiting, in preparation, late and close to the deadline count only tickets that can be worked on.
- A blocked Embalagem ticket is counted apart, without a warning colour. Its delay belongs to the stations it waits for.
- **Todas** and Gestão count each order once. A station counts its own tickets, so an order late at two stations counts in both.
- **Aguardam só ela**: orders whose other stations finished.
- **Precisa de ajuda** goes to one station with a ticket late or close to its deadline: the most late tickets, then the most orders held by it, then the most close deadlines, then the longest delay. A long queue with time to spare is not marked.

## Times that may be missing

- When a station finished comes from its ticket, which is written only when its state changes.
- **Mais antigo** is left out for iFood, online store and WhatsApp orders, which may have been scheduled or waited for a Pix, and for edited orders. When they reached the station is not in the list.
- A ready order without a recorded time says only **Pronto**. The age of the order never replaces it.

## Ready orders

| Waits for | Highlighted from |
|---|---|
| A courier | 5 minutes (`noCourierAlert`) |
| Departure, payment or the customer's pickup | 10 minutes (`readyWaitAlert`) |

A delivery that has not left is also flagged when the time to its arrival is the trip's minutes plus 5 or less. Orders eaten in the restaurant are left out, since the food is already at the table.

## Kitchen screens

A kitchen screen receives only its own stations. Of the others it learns one thing, when it is the last: that they finished (`lastStation`), never which they are or when. Embalagem still receives every station it waits for.

## Kitchen on paper

With **Só comandas** nobody records the stations, so station figures, **Precisa de ajuda** and **Última estação** are hidden. Deadlines of the orders and the waits of ready ones stay. An unpaid table counts as in the kitchen until **Pronto** or the payment, so it can show as late after it was served.
