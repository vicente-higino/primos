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
| No script, style or frame from elsewhere. Google's map, when on, runs in a frame with a policy of its own | `policy` in `door.ts`, `server/store/map.ts` |

The optional copy in Cloudflare (`server/store/copy.ts`) has only the public page, menu and photos. The token never leaves this computer except to Cloudflare's API, and orders and accounts have a route that skips the Worker. Test it with `store-copy`.

`cf-connecting-ip` only separates visitors for the limits. It never identifies or authorizes.

Add a public route only when a customer screen needs it, with a limit, a strict body and an answer typed in `src/store/model.ts`. Then run `tests/store-security.integration.ts`, which asks the store for every staff route.

## The Pix key

Whoever changes it decides where customers send their money, so it needs **Gerenciar formas de pagamento**, not only access to the store. Each published version keeps the key it had, and going back never restores an older one. The key leaves the restaurant only inside the code of an accepted order. **Já paguei** calls someone and changes nothing else.

## Never trusted from the browser

Prices, discounts, fee, area, availability, hours, payment state, identity and balances. The browser sends products, choices, a position and the total it showed. The server works everything out and refuses if the total differs.

## Secrets

- **Tracking**: 32 random bytes made in the browser. The database keeps a digest. It travels in a header and sits after `#` in the address, which browsers do not send or log.
- **Accounts**: passkeys through SimpleWebAuthn, with user verification. Sessions are random, kept as digests, in an HttpOnly, SameSite cookie, for 60 days after the last visit. A visit moves the end at most once a day, in the database and the cookie together, and never revives a session that ended.
- **E-mail code**: six digits, 10 minutes, one use, five tries. The database keeps an HMAC of it, whose key is a secret only the asking browser has. See [below](#codes-by-e-mail).
- **Counter code**: eight characters, 30 minutes, one use, kept as a digest.
- **Table PIN**: four digits, eight tries, five hours.

A phone number proves nothing. Typing someone's number shows no name, address, order or balance, and the answer is the same whether it is known or not.

## Codes by e-mail

They exist because a passkey can be lost with the phone, and some browsers have none. `server/store/emailCodes.ts` decides, `mail.ts` sends.

- Asking never looks for an account. The answer, its time and the message are the same either way. Only whoever reads the mailbox finds out, after the code.
- Erasing an account removes the address but keeps its digest for a day, so opening and erasing accounts does not start the limits over.
- A try is counted before it is checked, in one statement, so tries sent together cannot pass the limit.
- An address belongs to one account, compared in lower case. It never joins accounts and never links a profile. When a profile moves with the counter's code, the old account's address is not carried over: whoever still reads that mailbox would keep a way in.
- Removing the last way in is refused. The e-mail counts as one only while sending is set up.
- The key is kept as the other integration secrets are. The log gets only the kind of failure.

| Codes, at most | In an hour | In 24 hours |
| --- | --- | --- |
| One address, a minute apart | 4 | 8 |
| One visitor, or one IPv6 network | 10 | 20 |
| Everyone | a third of the day's | the limit in Integrações, 90 by default |

Someone can still use up the codes of an address, or with many connections those of the day. Passkeys and ordering without an account do not depend on them.

A restored copy has no codes. It never brings back an address removed or changed here since: each account keeps the address it had just before the restore.

## Links from WhatsApp

A link of **Montar pedido** has a random secret after "#", which browsers do not send. The page takes it out of the address at once, gets a cookie of its own (HTTP-only, SameSite Strict, only for `/api/store/whatsapp`) and claims the link by POST. The database keeps only hashes of both. The message waiting to be sent has a mark in place of the secret, which is encrypted beside it with this computer's key. Every refusal is the same sentence. Nothing of the ordinary store in that browser is read or changed: cart, details, table, account and other orders.

## Notices to the browser

The page gives the address this computer sends to, so only the push services of the browsers are accepted, by exact host and HTTPS, and redirects are not followed. Turning notices on needs the secret of the order. The signing key comes from `settings.key` and is stored nowhere else. A restored copy has no notices.

## Personal data

| Where | What | How long |
| --- | --- | --- |
| Customer's browser | Cart, without personal data. Name and address while the tab is open, or longer if they ask | Theirs to clear |
| `OnlineOrder` | Name, phone, address, items | Removed after the days set in Venda. The order itself keeps what the restaurant's records need |
| `StoreAccount` | Name, optional phone and e-mail, addresses, favorites | Until the customer erases it |
| `StoreEmailCode` | Address, and digests of it and of the visitor | The address until the code is used or, within about an hour, expires. The rest a day |
| `StorePush` | Address and keys of a browser that asked for notices | Until the order ends, the browser stops them, or 30 days |
| Google, Mozilla, Microsoft or Apple, for browsers that asked for notices | When a notice was sent and to which browser. The text is encrypted for that browser only, and has no name, phone or address | As their own terms say. Mention it in the privacy notice |
| Resend, when set up | Address and message with the code | As its own terms say. Mention it in the privacy notice |
| Google, when its map is on | The visitor's internet address, the store's address and the part of the map they see, which shows about where they live. Never name, phone or order | As its own terms say. Mention it in the privacy notice |
| `StoreCount` | Counters per hour | No person in them |
| Logs | The kind of error | Never a body, name, address, e-mail or code |

Customers can download and erase their account by themselves. Correcting, exporting and anonymizing a profile stays in Clientes, and anonymizing also clears that person's online orders and account. Ordering never counts as permission for marketing; that is a separate, unmarked choice.

## For the owner's lawyer

Points found in public sources on 2026-12-23, to be confirmed by a professional:

- [Decreto 7.962/2013](https://www.planalto.gov.br/CCivil_03/_Ato2011-2014/2013/Decreto/D7962.htm) asks online sellers to show company name, CNPJ, physical and electronic address, a summary before the contract, all charges, and how to withdraw. The store has fields for these, shows fees before sending and has a review step. How the right to withdraw applies to prepared food needs an answer.
- LGPD: the lawful basis, retention periods and the text of the privacy notice.

## Known risks

- The key of Google's map is public. Its limits in Google Cloud, by address, API and daily quota, are what stop others from using it. The limit in Integrações counts only maps opened through the store, and starts over when the server restarts.
- The store runs in the same process as the restaurant's server. Limits protect it, but a large attack is Cloudflare's job.
- Whoever has the tracking address can see that order and ask to cancel it.
- The PIN of a table can be passed on by the party itself. Staff see every order before accepting it, unless automatic acceptance is on.
