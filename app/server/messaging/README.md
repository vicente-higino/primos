# Action Connect test connection

**Demo only. Receive-only unless explicitly armed for a single real acknowledgment.** The regular app never starts the relay or its consumer. The WhatsApp demo works without credentials. Even with the receiver enabled, employee replies stay local and messages never create orders automatically. Use fictional text and one consenting tester on regular WhatsApp. A separate business number is safest. No subscriptions, messages, webhook registrations or account changes are made by the CLI.

## Verify before connecting a number

1. Confirm the provider identity and authorizations in Meta's own Embedded Signup. Check that the restaurant owns its business portfolio and WhatsApp account, can revoke the provider and understands the trial start, retention and charges. The provider's Tech Provider claim has not been independently verified.
2. Use Action Connect's dashboard to onboard the test number via **Coexistência**. Do not choose Cloud-only migration. Check the actual Meta consent screen and verify the business assets after signup. Before using the restaurant's number, get explicit approval for the provider and webhook, back up chats and review the privacy impact. The provider and relay endpoint may receive real customer messages before filtering. Keep request logs off. Stop if the number is ineligible for coexistence.
3. Run `npm run demo:whatsapp` and open **Gestão → Integrações → WhatsApp · teste de conexão** on the server PC. Save a restricted read-only key scoped to that profile in **Chave de leitura**, plus the provider IDs in **ID do perfil** and **ID da conta**, then choose **Conferir conta**. This calls only GET /v1/me and GET /v1/accounts/{id}. It expects top-level id and profile_id on the latter. Response shape still needs confirmation. A failure to match should be investigated against the current API reference. A match verifies access only. Choose **Remover** on the key after the check. Neither service needs this key.
4. Confirm that the account is in Coexistence mode, the primary phone still works and linked devices can be reconnected. Use WhatsApp Web for the desktop trial. Validate the actual echo format before relying on it for handoff.

## Isolated relay

Use a separate host and database with no restaurant data, credentials or file mounts. Run one instance and one receiver. Use Node 26, PostgreSQL and the project's pinned dependencies. Set `DATABASE_URL` on the relay host to a dedicated empty database named `verify_whatsapp_relay`. From app run `npm ci`, `npm run db:generate` and `npx prisma migrate deploy`. Do not seed or import restaurant data. Migrations create the shared schema. The relay checks the database name and refuses an initialized restaurant. Keep the relay database and backups private.

Put a trusted HTTPS reverse proxy in front of loopback port 35833. Route only POST /action-connect and POST /queue/{next,ack,status}. Restrict /queue to the receiver network where possible. Preserve the raw body and signature header, cap bodies at 64 KiB, limit requests and omit authorization, body and query data from logs. Never forward paths to Primos. Set a deadline below five seconds for webhook requests. Failure must return a retryable error, never a synthetic success.

Create a webhook in the provider dashboard at https://YOUR-RELAY/action-connect, filtered to the test profile and account. Subscribe to message.received, message.echo, account.connected, account.disconnected, account.token_expired, whatsapp.account.status_updated, whatsapp.account.alert_received and whatsapp.account.quality_updated. Save its one-time secret privately. The dashboard test event checks signature delivery only.

On the restaurant PC, save these settings in **Gestão → Integrações** of the demo. The isolated relay host has no Primos interface, so provide the same values there at runtime as private service secrets under the names below. Never use browser variables, command-line secrets or committed files.

| Setting | Value |
| --- | --- |
| ACTION_PROFILE, ACTION_ACCOUNT | Exact IDs of the test profile and connected number |
| ACTION_TEST_PHONE | The tester's sender number in E.164, including +, distinct from the business number |
| ACTION_WEBHOOK_SECRET | Webhook signing secret, at least 16 characters |
| WA_RELAY_KEY | 32 random bytes encoded as 64 lowercase hex characters |
| WA_RELAY_TOKEN | Independent 32 random bytes encoded the same way, for authenticated pulls |

Start `npm run whatsapp:relay` on the isolated host. On the restaurant PC, save the HTTPS origin without a path in **Endereço do relay**, stop the demo and restart it with `npm run demo:whatsapp -- --relay`. The launcher migrates only its demo database. The receiver requires verify_whatsapp_demo with demo origin and disabled physical output. Without the flag, the demo never contacts the relay.

## Optional one-reply check from a personal phone

1. First verify reception with `--relay` alone. Confirm the exact personal number on both sides, with country and area code. The relay drops other senders before storage. The receiver verifies the signature and phone again. Use a dedicated demo database for this tester. The tester's texts remain in the demo history.
2. Only after approval, save a separate restricted sending key for that profile in **Chave de resposta de teste** on the demo PC. Never give the relay this key. Stop the demo and run `npm run demo:whatsapp -- --relay --test-reply` from app. Saving the key alone never enables a reply.
3. Within ten minutes, send the exact phrase shown in the terminal from the personal phone to the business number. Use synchronized clocks. The signed message must arrive within a minute. Only this phrase can trigger a real, potentially billable acknowledgment. Check the personal phone for “Primos · Teste recebido. Nenhum pedido foi criado.” No order is placed. All manual orders in this demo stay in verify_whatsapp_demo.
4. Cancel before sending with Ctrl+C on the PC or remove the sending key. A processed PARAR or a phone echo also disarms the check. A request already handed to the provider cannot be recalled. Primos consumes the attempt even on failure and does not resend. The provider may retry. Check the phone before starting a new session.
5. Remove and revoke the sending key after the test. Stop both processes and disable the webhook when finished. Changing the relay settings requires a restart.

## Acceptance and recovery

- Send a fictional text from the tester. Check **WhatsApp → Teste de conexão**. Reply on the primary phone and Web and verify **Celular da equipe**. Only text from or to the allowlisted tester is imported. The displayed phone is fictional. Avoid any sensitive information in text, including in quoted content. Unsupported media records only a local event marker.
- Check the receiver console for account alerts, token expiry, quality, retries and stalled packets. Events are processed in arrival order. No bot, history synchronization or automatic replay from the provider dashboard is implemented.
- Stop the demo, send a test text, restart with the relay flag and verify one copy. The relay encrypts signed bodies using AES-256-GCM, checks delivery credentials and removes packets only on acknowledgment following local commit or after expiry. The active relay sweeps expired packets every minute and on startup. Retention is 72 hours. Backup retention is separate. Demo messages and receipt metadata persist locally.
- After 20 pulls without acknowledgment, a packet is parked. Correct the failure first. Run `npm run whatsapp:relay -- --retry-stalled` on the relay host before expiry. Preserve existing encryption and signature keys until the queue drains. If provider delivery failed, check retries, dead letters and endpoint activation in Action Connect's dashboard. Reconcile missed traffic manually before any future automation.
- To stop, disable the provider webhook and revoke access in the provider and Meta dashboards. Stop both processes. Check the test phone still operates. Review retention and remove test access before considering a restaurant rollout.

For offline verification run `node --test tests/relay.integration.ts` on a fresh migrated verify_* database with PRIMOS_TEST=1. It exercises physical loopback HTTP and uses one disposable database for both sides. The public TLS proxy and live credentials remain external checks.

References include [Action Connect's integration guide](https://actionconnect.com.br/guia), [API reference](https://actionconnect.com.br/docs) and [Meta's onboarding requirements](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users).
