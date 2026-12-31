# Order entry: what each order costs

Novo pedido is measured by `app/tests/live/order-speed.spec.ts`, which takes the shortest way the screen offers, counts every tap and checks the order the server saved. Run it with `npm test -- live:order-speed` from `app`; the figures are the `SPEED` and `TIME` lines of its logs. These are automated counts in Chromium, never the time a person takes.

The menu is the restaurant's own of 2026-12-29, with fictional customers and sales. **Mais pedidos** holds the products those sales make frequent, so an order of rarer products can cost one tap more for its category.

## Taps, before and after 2026-12-31

From opening Novo pedido to **Adicionar à fila**, both included. Going to a text field is not a tap here.

| Order | Computer before | after | saved | Phone before | after | saved |
| --- | --- | --- | --- | --- | --- | --- |
| 1. A burger | 3 | 3 | 0 | 3 | 3 | 0 |
| 2. A burger without onion, with bacon and cheddar | 6 | 6 | 0 | 6 | 6 | 0 |
| 3. Two identical burgers | 4 | 4 | 0 | 4 | 4 | 0 |
| 4. Two similar burgers | 7 | 7 | 0 | 7 | 7 | 0 |
| 5. Burger, fries and a can | 6 | 5 | 1 (17%) | 8 | 7 | 1 (13%) |
| 6. Family order: 4 burgers, fries and 4 cans | 17 | 14 | 3 (18%) | 23 | 20 | 3 (13%) |
| 7. A whole pizza | 4 | 4 | 0 | 4 | 4 | 0 |
| 8. Half-and-half pizza with two add-ons | 9 | 7 | 2 (22%) | 9 | 7 | 2 (22%) |
| 9. A returning delivery customer repeats an order | 5 | 5 | 0 | 5 | 5 | 0 |
| 10. A new delivery customer, with address and Pix | 8 | 7 | 1 (13%) | 9 | 8 | 1 (11%) |
| 11. A combo without onion | 6 | 5 | 1 (17%) | 6 | 5 | 1 (17%) |
| 12. Three burgers, one without onion | 8 | 7 | 1 (13%) | 8 | 7 | 1 (13%) |
| 13. Three changes undone | 9 | 7 | 2 (22%) | 9 | 7 | 2 (22%) |
| 14. The first of three items changed at the end | 7 | 7 | 0 | 9 | 9 | 0 |

- On a computer, 9 and 10 also need one field less: a delivery begins with the cursor in **Telefone**.
- Orders 1 to 4, 7 and 9 have no tap to spare: each one is a product, a choice, or a check that must stay.
- Scrolling fell by one in 8 and 13 on both, and rose in three places: one more in 11 on a computer, since the removals of a combo are open, two more in 5 and one more in 14 on a phone, since the flavours take room in the menu.
- A phone still needs a tap to go back to the menu for each further item. That is most of what 6 costs there.

## Speed

Middle of the tries, in milliseconds until the next frame, with the processor slowed six times, 330 products and about 30 items, one version at a time. Computer: two runs of each. Phone: one run of each, emulated.

| Action | Computer before | after | Phone before | after |
| --- | --- | --- | --- | --- |
| A letter in the search | 172, 173 | 52, 51 | 198 | 47 |
| Another unit | 576, 518 | 243, 230 | 739 | 330 |
| Removing an ingredient | 571, 549 | 250, 260 | 623 | 321 |
| A letter in a note | 560, 538 | 246, 243 | 875 | 336 |
| Adding a product, one try | 355, 353 | 335, 364 | 600 | 504 |

The figure of the search is when the letter shows. The products follow right after. Adding a product did not change on a computer.

## Rules that keep it so

- The menu offers beside a product only what would be the very next tap: the options of its one required choice, up to twelve, or **Meio a meio**. The product itself can always be tapped to choose later.
- Different choices, notes or prices are different items. Tapping the same thing again adds to the untouched line.
- Shortcuts that appear keep their place while they do not apply, so nothing below them moves.
- On a phone the order takes the place of the menu, so a second tap in the same place within 0.3 s is ignored.
- A misspelt search is never added with Enter while more than one product is left.
- Nobody's orders are offered for a phone that several people share until one of them is chosen.
