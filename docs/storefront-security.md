# Online store: security and privacy

What protects the restaurant and its customers, for whoever maintains it. This describes the software. It is not a statement of legal compliance.

## Boundary

| Rule | Where |
| --- | --- |
| Own listener, on this computer only, off by default | `server/store/door.ts` |
| Own Hono app. Staff routes are not registered in it | `server/store/public.ts` |
| Answers only for its configured name and localhost | `siteOf` |
| Requests that change something need the store's own origin and JSON | first middleware |
| Every body is a strict Zod shape. Unknown fields are refused | `public.ts` |
| Limits per visitor and in total; few database transactions at once | `limits.ts` |
| No script, style or frame from elsewhere | `policy` in `door.ts` |

`cf-connecting-ip` only separates visitors for the limits. It never identifies or authorizes.

Add a public route only when a customer screen needs it, with a limit, a strict body and an answer typed in `src/store/model.ts`. Then run `tests/store-security.integration.ts`, which asks the store for every staff route.

## The Pix key

Whoever changes it decides where customers send their money, so it needs **Gerenciar formas de pagamento**, not only access to the store. Each published version keeps the key it had, and going back never restores an older one. The key leaves the restaurant only inside the code of an accepted order. **Já paguei** calls someone and changes nothing else.

## Never trusted from the browser

Prices, discounts, fee, area, availability, hours, payment state, identity and balances. The browser sends products, choices, a position and the total it showed. The server works everything out and refuses if the total differs.

## Secrets

- **Tracking**: 32 random bytes made in the browser. The database keeps a digest. It travels in a header and sits after `#` in the address, which browsers do not send or log.
- **Accounts**: passkeys through SimpleWebAuthn, with user verification. Sessions are random, kept as digests, in an HttpOnly, SameSite cookie, for 60 days.
- **Counter code**: eight characters, 30 minutes, one use, kept as a digest.
- **Table PIN**: four digits, eight tries, five hours.

A phone number proves nothing. Typing someone's number shows no name, address, order or balance, and the answer is the same whether it is known or not.

## Personal data

| Where | What | How long |
| --- | --- | --- |
| Customer's browser | Cart, without personal data. Name and address while the tab is open, or longer if they ask | Theirs to clear |
| `OnlineOrder` | Name, phone, address, items | Removed after the days set in Venda. The order itself keeps what the restaurant's records need |
| `StoreAccount` | Name, optional phone, addresses, favorites | Until the customer erases it |
| `StoreCount` | Counters per hour | No person in them |
| Logs | The kind of error | Never a body, name or address |

Customers can download and erase their account by themselves. Correcting, exporting and anonymizing a profile stays in Clientes, and anonymizing also clears that person's online orders and account. Ordering never counts as permission for marketing; that is a separate, unmarked choice.

## For the owner's lawyer

Points found in public sources on 2026-12-23, to be confirmed by a professional:

- [Decreto 7.962/2013](https://www.planalto.gov.br/CCivil_03/_Ato2011-2014/2013/Decreto/D7962.htm) asks online sellers to show company name, CNPJ, physical and electronic address, a summary before the contract, all charges, and how to withdraw. The store has fields for these, shows fees before sending and has a review step. How the right to withdraw applies to prepared food needs an answer.
- LGPD: the lawful basis, retention periods and the text of the privacy notice.

## Known risks

- The store runs in the same process as the restaurant's server. Limits protect it, but a large attack is Cloudflare's job.
- Whoever has the tracking address can see that order and ask to cancel it.
- The PIN of a table can be passed on by the party itself. Staff see every order before accepting it, unless automatic acceptance is on.
