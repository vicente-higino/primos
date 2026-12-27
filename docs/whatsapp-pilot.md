# WhatsApp order pilot · 26 December 2026

**Passed for one personal tester in the demo. Production remains off.** See the [runbook](../app/server/messaging/README.md), [simulation guide](whatsapp-demo.md) and [Claude Code prompt](whatsapp-production-prompt.md).

## Verified path

Regular WhatsApp on a personal phone contacted the existing restaurant Business number through Action Connect Coexistência. A temporary Cloudflare Quick Tunnel exposed only the isolated Docker relay, with separate PostgreSQL storage. The local demo pulled signed events outbound. The staff API stayed private.

The dedicated loopback demo used verify_whatsapp_demo, a pinned phone and profile, a restricted sending key and fictional order details. OpenAI Responses used gpt-6-luna with structured output, no tools and store=false. New fictional text, menu options and the current selection could reach OpenAI. Local code controlled recipient, prices, confirmation and order creation.

A fresh phrase allowed one order, six replies and five model calls within 15 minutes. The tester had to send the current coded confirmation. PARAR, takeover, safety checks and uncertain results could end the session.

## Final run in São Paulo time

| Time | Evidence |
| --- | --- |
| 23:26:53 | Activation and fictional delivery request received. |
| 23:26:58 | Agent asked about payment. |
| 23:27:16 | Generic clarification after a follow-up. Improve this exchange. |
| 23:27:28 | Pix summary with two X-tudo, one without raw onion, and one Guaravita. Demo delivery fee R$0.00. Total R$46.00. |
| 23:27:55 | Agent repeated the confirmation instruction. |
| 23:28:10–12 | Coded confirmation linked to exactly one order, **#1057**. Provider accepted the final reply. The tester reported success. |

Five provider-accepted replies and three model calls (3,294 input and 146 output tokens). Provider acceptance alone does not prove delivery. No payment was recorded. Pix was a payment choice only. No actual preparation or delivery was requested. Earlier supervised order #1056 is excluded.

## What went wrong

- An earlier OpenAI request exhausted its credit balance. A successful model lookup did not establish usable quota. The owner added credits.
- A standalone “Ok” cleared the summary. Commit b469256 preserves the current code through simple acknowledgments. Actual edits invalidate the old code.
- A manual reply left the chat paused after release. Commit 9cfee7b checks eligibility before issuing a phrase. Explicit resume after release is audited. Assignment and other safety holds still block activation.
- Agent baseline f137321 followed the one-reply check in 90c3cc1. All 19 affected suites passed with `npm test -- changed --low` on the final implementation. [Relay tests](../app/tests/relay.integration.ts) use fake providers. Browser checks used desktop and emulated touch. The physical phone run was separate.

## Closeout

The one-order session ended and the local receiver and demo server were stopped. The last queue check showed zero pending, stalled or retried events. The order and saved keys were retained, including the read-only account check key at owner request. No account unlinking, subscription cancellation or key revocation was performed.

The provider dashboard required a fresh login. The restricted keys lacked webhook administration scope. Treat the webhook and tunnel as live until verified inactive. Pause only the endpoint matching the temporary pilot URL. Reconcile any arrivals without sending replies, then stop the tunnel and pilot containers while preserving volumes. Check shutdown and review credentials and retention with the owner. Never reuse the stale URL or codes.

The pilot supports simple text items without option groups. Durable multi-chat recovery, real delivery zones, complex modifiers and payment collection remain unproven. The PostgreSQL client warning about overlapping queries was traced to Prisma, not to Primos ([details](whatsapp-production.md#known-limits)). The release candidate for real customers is described in [whatsapp-production.md](whatsapp-production.md).
