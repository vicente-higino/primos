# WhatsApp and iFood simulations

Use fictional content only. The default simulation connects to no external account.

See the [personal pilot results and production limits](whatsapp-pilot.md) and [Claude Code handoff](whatsapp-production-prompt.md).

## Simulated WhatsApp inbox

For the optional Action Connect trial (receive-only by default, with a separately armed [single test reply](../app/server/messaging/README.md#optional-one-reply-check-from-a-personal-phone)) see the [isolated relay runbook](../app/server/messaging/README.md). The normal demo needs no provider or network access to WhatsApp. The separately armed [one-order AI pilot](../app/server/messaging/README.md#one-autonomous-order-on-the-personal-phone) can use paid APIs for the verified personal phone only.

For the local PostgreSQL helper, run `npm run demo:whatsapp` from `app` after `npm run db:start`. This builds the client and serves a separate loopback demo at http://127.0.0.1:35832/#/whatsapp. It creates or reuses `verify_whatsapp_demo` without changing the regular database URL. On first launch the page asks you to create the manager account. If its password is lost, run `npm run demo:whatsapp -- --reset-password <login>` to issue a new one. Without a login it resets `simulacao`, the account earlier launches created. Stop with Ctrl+C. Messages and orders persist between runs. Physical printer output and online geocoding are disabled in this launcher.

On any migrated demo database, use a general screen with Gerente or grant Ver pedidos e clientes, Registrar pedidos, Ver conversas and Responder conversas. Open **WhatsApp → Iniciar conversas de exemplo**, choose a contact and simulate a message from Equipe, Cliente, Celular, 2º celular or Web. **Novo pedido** uses the latest customer message and defaults to Levar. Confirm the profile and choose a saved address for Entrega. A saved order appears on its message. Simulate another customer message for a new order. Use only fictional data. No Action Connect account or external messages are involved.

To exercise handoff and recovery as Gerente, try these steps in a fictional conversation.

1. Choose **Ativar automático** and simulate a Cliente message. After 15 seconds the simulator acknowledges the latest message. Try again and reply from Web before the timer expires. A manual reply or **Assumir atendimento** cancels the response. A customer asking for an “atendente” goes to the queue.
2. Use **Atribuir atendimento** to choose an eligible staff login or **Devolver à fila** to release the chat. **Retomar automático** clears the assignment and waits for a new customer message.
3. Use **Simular queda** and simulate replies from a second phone. The pending count survives a reload. Choose **Reconectar e sincronizar** to restore messages without automatic replies, then **Repetir último evento** to test deduplication. Check **Registro de atendimento** for the latest 30 actions.
4. With an empty message field, **Simular anexo ou localização** inserts a fictional text example. No file or coordinates are transferred. **Mensagens anteriores** loads older local messages in pages of 100.

### Pausing and resuming assistance

In the fictional inbox, **IA pausada** shows why the simulator stopped. A staff or linked-device reply, takeover, outage, changed recap or safety warning clears the scheduled acknowledgment and keeps the draft for manual review. A new message after a recap or confirmation also returns the order to draft. These are local Portuguese rules. Staff must still check every request, particularly allergy and cancellation messages. The simulator cannot cancel an accepted order or make safety guarantees.

- Send “Tenho alergia a leite”, “Quero cancelar o pedido” or “Na verdade, quero outro”. Review the request manually. **Retomar assistência** restores per-message review without enabling automatic replies. Send a fresh customer message after a safety stop. **Retomar automático** also clears the assignment and enables the delayed demo acknowledgment for future messages.
- Send “Não autorizo o uso de IA”. Both resume options stay blocked until a connected **Cliente** sends the exact text “Autorizo o uso de IA”. Then staff must resume explicitly. The assistant cannot reuse the withdrawn messages as context. “PARAR” also withdraws order notice permission, which remains separate.
- To test recovery, send “um xis tudo”, tap **Analisar mensagem → Simular falha de IA**, choose **Sem resposta** or **Limite de solicitações** and tap **Autorizar e simular OpenAI**. This needs recovery permission. Reload, review the pause and choose **Retomar assistência** to retry manually. There is no automatic retry. If the monthly simulation cap is reached, check **Gestão → Integrações** before retrying. The draft remains available throughout.

### Simulated guided orders

From a fictional chat on a general screen, choose **Simular pedido guiado**. Use a manager or a role with Ver pedidos e clientes, Registrar pedidos, Ver conversas and Responder conversas. The same operator plays the customer and the staff member in this demo.

1. Choose pickup or delivery. To unlock saved choices, enter the fictional customer’s name under **Nome informado pelo cliente**, check the matched phone and tap **Conferi nome e telefone**. Repeat this staff check each time you reopen a saved delivery. Select a saved address or enter a fictional one, check the local delivery area and fee, and choose a payment preference. This never records a payment.
2. Customize items from the current menu or repeat the latest eligible order at today's WhatsApp prices. **Salvar rascunho** saves one cart per conversation across reloads. **Chamar atendente** saves the cart and puts the chat in the staff queue.
3. **Gerar resumo** posts the server's quote in the chat. Check it and choose **Confirmar como cliente** or send “Confirmo o pedido” as **Cliente** immediately after the recap. Only **Aceitar e enviar à cozinha** creates an order and reserves stock. A new customer message or a saved change requires another review and confirmation.
4. To abandon the saved cart, use **Outras ações → Descartar rascunho**. For manual entry use **Novo pedido** on an unused customer message.

### Optional message assistance and data handling

Use fictional conversations only. The operator simulates the customer's permission for one text or fictional voice transcript at a time. Permission for order notifications is separate. Declining leaves the manual and guided order paths available. Closing the suggestion review clears its temporary results. The original message stays in the demo inbox under the existing chat history rules. No microphone, audio file, external inference service, analytics or extra transcript store is used.

1. In a fictional chat, choose **Cliente**, type “Quero dois X-tudo sem cebola e uma batata” and tap **Simular**. For a voice example, use **Simular anexo ou localização → Áudio**, edit the fictional transcript if desired and tap **Simular**.
2. Tap **Analisar mensagem** or **Analisar transcrição** under the latest customer message. Choose **Recusar** to exit or **Autorizar e analisar** for a single local review. Choose a size, adjust quantities or ignore a suggestion. **Preparar pergunta ao cliente** puts a question in the composer for review. **Encaminhar à equipe** returns the chat to the staff queue, preserving any previously saved cart.
3. Choose **Revisar no pedido guiado** or **Acrescentar ao rascunho**, verify customizations and continue the normal customer confirmation and staff acceptance steps. Nothing is added to a saved draft until you save, hand off from the editor or generate the summary.

For the **OpenAI simulation**, send “Quero um xis tudo” and then “mais dois” as two consecutive **Cliente** messages. On the latest message choose **Analisar mensagem → Autorizar e simular OpenAI**. This separate permission covers the current message, the draft and the preceding customer text for a follow-up. A single clear, unmodified item can carry over. A phone or staff reply interrupts context except for the exact prepared size question. Try “uma batata” for clarification or an **Áudio** transcript with “[inaudível]” for staff review. Review suggestions before adding anything. The simulator never calls OpenAI or sends a reply.

To try cart changes, start with an empty fictional chat draft. Simulate each customer turn separately. Choose **Analisar mensagem → Autorizar e simular OpenAI** each time. Check the quantities, customizations and WhatsApp item subtotal before tapping **Aplicar ao rascunho**. **Fechar** leaves the draft unchanged.

- “Adiciona dois xis tudo sem cebola” adds a customized line. “Muda o xis tudo para três” changes its final quantity and keeps the removal.
- “Duas batatas” needs a size. Use **Preparar pergunta ao cliente**, simulate the staff reply unchanged, tap **Retomar assistência**, then answer “a média” as **Cliente**. Check the proposal for two medium fries.
- “Tira a batata média” removes that entire line. If there are multiple matching lines, clarify with the customer or use **Continuar rascunho** to edit manually.

For checkout, simulate “Repete o último pedido, entrega em casa, pix” in a chat with a registered fictional customer and a previous order. Choose **Analisar mensagem → Autorizar e simular OpenAI → Revisar no pedido guiado**. Verify the name and phone, select the address and tap **Repetir #… com preços de hoje**. Check quantities, customizations, area, fee and payment before **Gerar resumo**. A repeat uses the most recent eligible order from the matched profile. It requires an empty cart. No payment is copied or collected. The identity check is a simulated staff step, not customer authentication.

For a current cart, try “Entrega na Rua das Flores 20, dinheiro” or “Retirada, cartão”. Use comma-separated choices. Complete the neighborhood and check coverage manually. The simulated text reply “Confirmo o pedido” must refer to the latest recap. An intervening message or changed quote requires a fresh review. Voice transcripts never confirm an order.

Use one quantity change or whole-line removal per turn. Simple additions can include multiple items. The simulator uses Portuguese rules and asks for details when it cannot resolve an edit. Applying a preview saves only the guided draft. Continue through the existing summary, customer confirmation and staff acceptance flow.

On the server PC, **Gestão → Integrações → OpenAI (simulação)** turns server assistance on or off and sets the estimated limit per São Paulo calendar month. It starts on with US$ 10 and accepts 0,01 through 999,99. Changes apply at once. The browser-only option remains available. PostgreSQL keeps an estimate per message and conversation, catalog and stock version combination. Identical retries count once. No message text is copied to the usage ledger.

### Evaluating fictional conversations

From `app` with the project's Node.js and local PostgreSQL tools installed, run `npm run db:start` and then `npm run eval:whatsapp`. Each run creates and migrates a fresh randomly named `verify_wa_eval_*` database on the local helper, seeds fictional data and removes that database on exit. It leaves the restaurant and interactive WhatsApp demo databases alone. No browser, provider key, microphone or live WhatsApp account is needed.

The [hand-labelled conversations](../app/tests/whatsapp-cases.ts) exercise the in-process API. The runner prints a summary and writes per-turn results to `app/node_modules/.tmp/whatsapp-evaluation.json`. Edit the fixtures to add examples. Expected item identities, quantities, removals and prices are independent of the parser. Prices are in cents. Review the expectations when changing the demo menu.

- Exact cart accuracy counts all intended cart edits, including missed edits. The “xis tudu” transcription challenge permits a pause or clarification but still counts a missed cart. Every other outcome must match. A wrong cart always fails.
- A clarification requires a question and no applicable cart change. The interruption checks create four additional pending previews, cancel scheduled replies and reject stale applications after a staff, phone, companion or Web reply.
- The run fails on unsafe actionable previews, duplicate edits, extra chat messages, orders, payments, notices, print jobs or stock reservations. Checkout stops before acceptance.
- Latency measures local event submission through the preview or refusal, including database reads and excluding operator approval. The ledger estimates tokens, fictional audio seconds and cost in millionths of a US dollar. No real model accuracy, speech recognition, provider latency or billing is measured.

### Reviewing simulated AI usage

Open **Gestão → Integrações → OpenAI (simulação)**. **Atualizar consumo** reloads the current São Paulo month. The dashboard shows analyses, estimated input and output tokens, fictional audio duration, text and audio costs in USD, and the percentage of the saved monthly budget. An on-screen warning appears at 80% and changes at 100%. There are no billed tokens or minutes and no provider calls. The estimate excludes WhatsApp, Action Connect, currency conversion and taxes. **Desligar assistência agora** saves only the off switch on the server PC. It stops new server analyses and applications. Existing drafts and manual ordering remain available.

**Revisar conversas** requires Ver conversas and Ver pedidos e clientes in addition to Gerenciar integrações. Open an entry to compare the original fictional customer message with the suggestion, clarification or pause, its cost, the operator and any recorded application or subsequent manual change to the last applied item set. Checkout cues still require manual review in the guided editor. The review list starts with new events after the migration. Earlier usage counts toward monthly estimates.

Review metadata is visible for 30 days and pruned when the next review is recorded. Original messages are read from the existing simulated inbox on demand. On the server PC, **Remover revisão** deletes only the selected review after confirmation and logs the removal. It does not delete chat history, drafts or budget entries. A repeated preview does not recreate a removed review.

Estimates use one token per three UTF-8 bytes of simulated input and output, and three words per second of fictional audio (maximum 60 seconds). Planning rates are US$0.10 and US$0.50 per million input and output tokens for [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) and US$0.0045 per minute for [GPT-Transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe). Actual prompts, model usage and audio duration will differ. These figures exclude WhatsApp, Action Connect and taxes.

Matching uses Portuguese rules for simple names, quantities and one supported removal per item. Long requests, alternatives and unclear intent need staff review. Payment, contact details and addresses are entered separately.

The browser compares the selected message with the local menu. Only reviewed menu selections go into the editable cart. Saving or handing off a draft uses the existing local guided order flow. A clarification is a draft reply until the operator chooses **Simular**. The relay and real customers are excluded. Before any live use, define how to obtain and revoke permission, limit access and retention, remove stored media and review any external processor.

### Simulated order notifications

Open **Avisos de pedidos → Aceitar avisos** before creating an order from the conversation. The choice is fictional and starts off for each chat. The demo posts confirmation, pickup readiness or courier departure to the same conversation after the matching transaction commits. Assigning a courier alone does nothing. For a canceled order, review the pending cancellation and choose **Confirmar envio**. A simulated customer message of **PARAR** stops pending notices. Accepting again only enables future events.

Under **Configurar avisos e testar falhas**, use the stage buttons to enable preparation or completion. Choose **Falha** before the next notice to try **Tentar novamente**, then simulate delivery and reading. **Limite de 15 s** delays a retry. **Sem confirmação** simulates a lost response and checks for an existing message after five seconds. After 24 hours without a customer message, notices wait for a new message or **Modelo após 24 h**, a fictional template. Unsent notices expire after 24 hours and outdated stages are skipped. The last 50 notices and their outcomes are visible in each conversation. These notices are separate from automatic chat replies and have no actual provider cost. The relay test conversation is excluded.

Custom roles need Distribuir conversas, Controlar o atendente virtual or Resolver envios sem confirmação for the corresponding controls in addition to inbox and reply permissions. The outage only affects the selected simulated chat. Keep the local server and browser connected.

## Simulated iFood orders

The WhatsApp demo above also has a simulated **iFood** screen at http://127.0.0.1:35832/#/ifood. Use its Simulador box to receive example orders (one of them scheduled), drop the connection, refuse the next cancellation, or change, dispute or cancel an order as the customer. Nothing is sent to iFood. Run `node --test tests/marketplace.test.ts` for item matching and `node --test tests/ifood.integration.ts` on a fresh migrated `verify_*` database for the full order flow.
