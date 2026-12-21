# Primos Restaurant Operations Prototype

This repository contains an incremental local-first prototype for the restaurant operations system.

The on-site Node.js server runs a [Hono API](app/server/http/README.md) with Zod 4 request validation. The React client, kitchen screens and order terminals share the same local PostgreSQL database through Prisma. The server streams change notifications over SSE and clients reload authorized snapshots.

## Run locally

Use Node.js 26, npm and PostgreSQL 17. The Windows helper requires PowerShell 7.4+ and the PostgreSQL bin directory on PATH. Run these commands from the repository root.

```powershell
cd app
npm ci
npm run db:start
npm run db:deploy
```

The helper creates a dedicated cluster in `app/data/pg17` on 127.0.0.1 port 55432. It writes a generated application URL to `app/.env` and the separate administrator password to `app/data/pg-admin.local`. Restrict both to the server operator. For an existing PostgreSQL installation, skip `db:start` and set `DATABASE_URL` to a dedicated empty database owned by the application role before deploying. Use the public schema.

### Initialize once

- **Upgrading from SQLite** — Stop the old API, back up the SQLite database including its WAL, and run `npm run db:import`. It reads schema version 4 from `app/data/restaurant.sqlite`, checks all six row counts and only commits to an empty database. Keep the source file for recovery. If reverting after new orders have arrived, reconcile those writes first.
- **Fresh demonstration** — Run `npm run db:demo` instead. Only demo databases without cashier or tracked ingredient history allow the reset command. Imported databases retain their registered devices and history.

### Simulated WhatsApp inbox

For the optional, receive-only Action Connect trial see the [isolated relay runbook](app/server/messaging/README.md). The normal demo needs no provider or network access to WhatsApp.

For the local PostgreSQL helper, run `npm run demo:whatsapp` from `app` after `npm run db:start`. This builds the client and serves a separate loopback demo at http://127.0.0.1:35832/#/whatsapp. It creates or reuses `verify_whatsapp_demo` without changing the regular database URL. On first launch the page asks you to create the manager account. If its password is lost, run `npm run demo:whatsapp -- --reset-password <login>` to issue a new one. Without a login it resets `simulacao`, the account earlier launches created. Stop with Ctrl+C. Messages and orders persist between runs. Physical printer output and online geocoding are disabled in this launcher.

On any migrated demo database, use a general screen with Gerente or grant Ver pedidos e clientes, Registrar pedidos, Ver conversas and Simular mensagens. Open **WhatsApp → Iniciar conversas de exemplo**, choose a contact and simulate a message from Equipe, Cliente, Celular, 2º celular or Web. **Novo pedido** uses the latest customer message and defaults to Retirada. Confirm the profile and choose a saved address for Entrega. A saved order appears on its message. Simulate another customer message for a new order. Use only fictional data. No Action Connect account or external messages are involved.

To exercise handoff and recovery as Gerente, try these steps in a fictional conversation.

1. Choose **Ativar automático** and simulate a Cliente message. After 15 seconds the simulator acknowledges the latest message. Try again and reply from Web before the timer expires. A manual reply or **Assumir atendimento** cancels the response. A customer asking for an “atendente” goes to the queue.
2. Use **Atribuir atendimento** to choose an eligible staff login or **Devolver à fila** to release the chat. **Retomar automático** clears the assignment and waits for a new customer message.
3. Use **Simular queda** and simulate replies from a second phone. The pending count survives a reload. Choose **Reconectar e sincronizar** to restore messages without automatic replies, then **Repetir último evento** to test deduplication. Check **Registro de atendimento** for the latest 30 actions.
4. With an empty message field, **Simular anexo ou localização** inserts a fictional text example. No file or coordinates are transferred. **Mensagens anteriores** loads older local messages in pages of 100.

#### Pausing and resuming assistance

In the fictional inbox, **IA pausada** shows why the simulator stopped. A staff or linked-device reply, takeover, outage, changed recap or safety warning clears the scheduled acknowledgment and keeps the draft for manual review. A new message after a recap or confirmation also returns the order to draft. These are local Portuguese rules. Staff must still check every request, particularly allergy and cancellation messages. The simulator cannot cancel an accepted order or make safety guarantees.

- Send “Tenho alergia a leite”, “Quero cancelar o pedido” or “Na verdade, quero outro”. Review the request manually. **Retomar assistência** restores per-message review without enabling automatic replies. Send a fresh customer message after a safety stop. **Retomar automático** also clears the assignment and enables the delayed demo acknowledgment for future messages.
- Send “Não autorizo o uso de IA”. Both resume options stay blocked until a connected **Cliente** sends the exact text “Autorizo o uso de IA”. Then staff must resume explicitly. The assistant cannot reuse the withdrawn messages as context. “PARAR” also withdraws order notice permission, which remains separate.
- To test recovery, send “um xis tudo”, tap **Analisar mensagem → Simular falha de IA**, choose **Sem resposta** or **Limite de solicitações** and tap **Autorizar e simular OpenAI**. This needs recovery permission. Reload, review the pause and choose **Retomar assistência** to retry manually. There is no automatic retry. If the monthly simulation cap is reached, check **Gestão → Integrações** before retrying. The draft remains available throughout.

#### Simulated guided orders

From a fictional chat on a general screen, choose **Simular pedido guiado**. Use a manager or a role with Ver pedidos e clientes, Registrar pedidos, Ver conversas and Simular mensagens. The same operator plays the customer and the staff member in this demo.

1. Choose pickup or delivery. To unlock saved choices, enter the fictional customer’s name under **Nome informado pelo cliente**, check the matched phone and tap **Conferi nome e telefone**. Repeat this staff check each time you reopen a saved delivery. Select a saved address or enter a fictional one, check the local delivery area and fee, and choose a payment preference. This never records a payment.
2. Customize items from the current menu or repeat the latest eligible order at today's WhatsApp prices. **Salvar rascunho** saves one cart per conversation across reloads. **Chamar atendente** saves the cart and puts the chat in the staff queue.
3. **Gerar resumo** posts the server's quote in the chat. Check it and choose **Confirmar como cliente** or send “Confirmo o pedido” as **Cliente** immediately after the recap. Only **Aceitar e enviar à cozinha** creates an order and reserves stock. A new customer message or a saved change requires another review and confirmation.
4. To abandon the saved cart, use **Outras ações → Descartar rascunho**. For manual entry use **Novo pedido** on an unused customer message.

#### Optional message assistance and data handling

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

#### Evaluating fictional conversations

From `app` with the project's Node.js and local PostgreSQL tools installed, run `npm run db:start` and then `npm run eval:whatsapp`. Each run creates and migrates a fresh randomly named `verify_wa_eval_*` database on the local helper, seeds fictional data and removes that database on exit. It leaves the restaurant and interactive WhatsApp demo databases alone. No browser, provider key, microphone or live WhatsApp account is needed.

The [hand-labelled conversations](app/tests/whatsapp-cases.ts) exercise the in-process API. The runner prints a summary and writes per-turn results to `app/node_modules/.tmp/whatsapp-evaluation.json`. Edit the fixtures to add examples. Expected item identities, quantities, removals and prices are independent of the parser. Prices are in cents. Review the expectations when changing the demo menu.

- Exact cart accuracy counts all intended cart edits, including missed edits. The “xis tudu” transcription challenge permits a pause or clarification but still counts a missed cart. Every other outcome must match. A wrong cart always fails.
- A clarification requires a question and no applicable cart change. The interruption checks create four additional pending previews, cancel scheduled replies and reject stale applications after a staff, phone, companion or Web reply.
- The run fails on unsafe actionable previews, duplicate edits, extra chat messages, orders, payments, notices, print jobs or stock reservations. Checkout stops before acceptance.
- Latency measures local event submission through the preview or refusal, including database reads and excluding operator approval. The ledger estimates tokens, fictional audio seconds and cost in millionths of a US dollar. No real model accuracy, speech recognition, provider latency or billing is measured.

#### Reviewing simulated AI usage

Open **Gestão → Integrações → OpenAI (simulação)**. **Atualizar consumo** reloads the current São Paulo month. The dashboard shows analyses, estimated input and output tokens, fictional audio duration, text and audio costs in USD, and the percentage of the saved monthly budget. An on-screen warning appears at 80% and changes at 100%. There are no billed tokens or minutes and no provider calls. The estimate excludes WhatsApp, Action Connect, currency conversion and taxes. **Desligar assistência agora** saves only the off switch on the server PC. It stops new server analyses and applications. Existing drafts and manual ordering remain available.

**Revisar conversas** requires Ver conversas and Ver pedidos e clientes in addition to Gerenciar integrações. Open an entry to compare the original fictional customer message with the suggestion, clarification or pause, its cost, the operator and any recorded application or subsequent manual change to the last applied item set. Checkout cues still require manual review in the guided editor. The review list starts with new events after the migration. Earlier usage counts toward monthly estimates.

Review metadata is visible for 30 days and pruned when the next review is recorded. Original messages are read from the existing simulated inbox on demand. On the server PC, **Remover revisão** deletes only the selected review after confirmation and logs the removal. It does not delete chat history, drafts or budget entries. A repeated preview does not recreate a removed review.

Estimates use one token per three UTF-8 bytes of simulated input and output, and three words per second of fictional audio (maximum 60 seconds). Planning rates are US$0.10 and US$0.50 per million input and output tokens for [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) and US$0.0045 per minute for [GPT-Transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe). Actual prompts, model usage and audio duration will differ. These figures exclude WhatsApp, Action Connect and taxes.

Matching uses Portuguese rules for simple names, quantities and one supported removal per item. Long requests, alternatives and unclear intent need staff review. Payment, contact details and addresses are entered separately.

The browser compares the selected message with the local menu. Only reviewed menu selections go into the editable cart. Saving or handing off a draft uses the existing local guided order flow. A clarification is a draft reply until the operator chooses **Simular**. The relay and real customers are excluded. Before any live use, define how to obtain and revoke permission, limit access and retention, remove stored media and review any external processor.

#### Simulated order notifications

Open **Avisos de pedidos → Aceitar avisos** before creating an order from the conversation. The choice is fictional and starts off for each chat. The demo posts confirmation, pickup readiness or courier departure to the same conversation after the matching transaction commits. Assigning a courier alone does nothing. For a canceled order, review the pending cancellation and choose **Confirmar envio**. A simulated customer message of **PARAR** stops pending notices. Accepting again only enables future events.

Under **Configurar avisos e testar falhas**, use the stage buttons to enable preparation or completion. Choose **Falha** before the next notice to try **Tentar novamente**, then simulate delivery and reading. **Limite de 15 s** delays a retry. **Sem confirmação** simulates a lost response and checks for an existing message after five seconds. After 24 hours without a customer message, notices wait for a new message or **Modelo após 24 h**, a fictional template. Unsent notices expire after 24 hours and outdated stages are skipped. The last 50 notices and their outcomes are visible in each conversation. These notices are separate from automatic chat replies and have no actual provider cost. The relay test conversation is excluded.

Custom roles need Distribuir conversas, Controlar respostas automáticas or Testar recuperação for the corresponding controls in addition to inbox and reply permissions. The outage only affects the selected simulated chat. Keep the local server and browser connected.

### Simulated iFood orders

The WhatsApp demo above also has a simulated **iFood** screen at http://127.0.0.1:35832/#/ifood. Use its Simulador box to receive example orders (one of them scheduled), drop the connection, refuse the next cancellation, or change, dispute or cancel an order as the customer. Nothing is sent to iFood. Run `node --test tests/marketplace.test.ts` for item matching and `node --test tests/ifood.integration.ts` on a fresh migrated `verify_*` database for the full order flow.

### Windows package

From `app`, `npm run package` builds a self-contained folder in `app/data/package/<version>`. It copies this PC's Node.js and the PostgreSQL 17 found on PATH, and includes `app/data/maps` when present. npm needs internet access during the build. The result needs neither Node.js nor PostgreSQL installed.

- Start it with `Primos.cmd` and open the address it prints. Stop it with Ctrl+C or `Primos.cmd stop`.
- Data is created in `%ProgramData%\Primos`, readable only by the Windows user who started it, administrators and the system. Set `PRIMOS_HOME` to use another folder. Keep `config.json` with the database: it holds the passwords.
- The first start creates an empty database with the starting menu and no demo orders. It does not touch the development database.
- A newer version saves a copy in `backups` before migrating. An older version refuses a base that a newer one has migrated.
- Other screens connect after the HTTPS setup below.

After building, `node --test tests/package.integration.ts` checks the package in a temporary folder.

### Windows installer

`npm run installer` builds the package and `app/data/package/Primos-Setup-<version>.exe`. The build PC needs [Inno Setup 6](https://jrsoftware.org/isinfo.php). Raise `version` in `app/package.json` (and its lock file) for each release.

- **Install or update:** run the setup file and approve the Windows prompt. The file is not signed, so Windows may warn about an unknown publisher. Setup stops Primos, adds the new version beside the old one, starts it and waits for it to answer. It refuses to replace a newer version. Orders and settings are kept.
- **Service:** Primos starts with Windows, before anyone signs in, and restarts after a failure. It is the `Primos` entry in Windows Services and runs under its own limited account. Printers must be installed for the whole computer. A network printer added for a single Windows user is not visible to it.
- **Logs:** `%ProgramData%\Primos\logs\primos.log` (five older files of 5 MB) and one PostgreSQL log per weekday in `pg17\log`. Opening the folder needs an administrator.
- **Uninstall:** use Windows Settings → Apps. The data folder stays, and a later install uses it again.
- Close a copy started with `Primos.cmd` before installing. The service then continues with the same data.

`tests/installer.ps1` installs, crashes, upgrades and removes a separate `PrimosTeste` copy from an administrator window. Its header has the instructions.

### Other screens over HTTPS

The installed Primos answers other screens at a name of a domain you keep in Cloudflare, such as `https://caixa.seudominio.com.br`. The name points to the server PC's private address, so it works only inside the restaurant and no router port is opened. Anyone can look up that private address and the name; nothing else is published.

1. On the router, reserve a fixed address for the server PC.
2. In Cloudflare, create an API token with **Zone → DNS → Edit** and **Zone → Zone → Read**, limited to that one domain. The token can change every DNS record of the domain, so a separate domain is safer when the main one carries a website or email.
3. On the server PC, open **Gestão → Integrações → Telas na rede (HTTPS)**, enter the name and the token and save. Primos creates the address, gets a Let's Encrypt certificate and shows the address to open, usually within a minute.
4. Open that address on each screen and sign in. Screens and print agents registered at an older address must be registered again.

- **Endereço deste computador na rede** starts on Automático, which uses the network card connected to the router and shows its address. If the PC has a VPN or several networks and the choice is wrong, tap the address that begins like the router's. Primos remembers the card, so a new address on the same card is followed.
- Primos renews the certificate by itself and updates the address if the PC's address changes. It never changes a record it did not create and refuses a name already in use.
- **Internet outage:** the certificate keeps working, but a screen also needs to find the name. Add a local DNS entry on the router for the same name and address, then test with the internet unplugged. Some routers block names that point to private addresses; the same entry solves it.
- Setup opens ports 443 and 80 in the Windows firewall for the local network only. Port 80 only redirects. A problem such as another program using port 443 appears in the same panel.
- Backups, updates, keys, menu editing and printer setup still work only on the server PC, including through its own network name.

#### Couriers on mobile data

Couriers can open **Minhas entregas** from anywhere at a second name, such as `https://entregas.seudominio.com.br`. A Cloudflare Tunnel carries it: the server PC makes an outgoing connection, so no router port is opened. Only that screen exists at the address. The other screens stay on the restaurant network.

1. Add **Account → Cloudflare Tunnel → Edit** to the Cloudflare token used above.
2. In **Gestão → Funções**, give couriers a role with only **Registrar as próprias entregas**. An account with any other permission cannot enter from outside. Link each login in **Entregas → Motoboys**.
3. In **Gestão → Integrações → Motoboys fora do restaurante**, enter a name directly below the domain and save. Primos creates the tunnel and its DNS record.
4. The courier opens the address and signs in. The phone waits for approval.
5. With the courier present, approve it in **Gestão → Dispositivos**. The courier taps **Entrar** again.

- An approval is for one phone and one login. Revoke the phone in Dispositivos if it is lost, or clear the address to close the door for everyone.
- Names, phones, addresses and amounts of those deliveries pass through Cloudflare. The restaurant's own screens do not use the tunnel.
- Without internet at the restaurant or signal on the phone, the screen shows that it is offline and cannot record a delivery until it reconnects.
- The package carries Cloudflare's `cloudflared` at a pinned version. Raise `tunnelVersion` and its checksums in `app/scripts/package.ts` from time to time.

**Moving the current restaurant data.** In the current copy, open **Gestão → Dados**, save a copy and download it. Install Primos, create the manager account, then use **Importar cópia** and **Restaurar** there. Enter integration keys again if they were not in an encrypted copy. Keep the old copy stopped afterwards, so orders go to one place.

### Updates

On the installed Primos, a role with **Gerenciar dados e cópias** opens **Gestão → Dados** on the server PC and chooses **Procurar atualizações**. **Atualizar** downloads the version, closes Primos on every screen for a few minutes and opens it again. Nothing installs by itself, and nothing about the restaurant is sent.

- A copy of the database is made with Primos stopped. If the new version does not answer, the previous version and that copy return by themselves, and Dados shows what happened. Running a setup file by hand has the same protection.
- The previous version stays in `Program Files\Primos\versions`. Older ones are removed.
- Kitchen screens and Totem reload after an update. Other screens offer **Atualizar tela**.
- Only files signed with the owner's release key are installed. The `PrimosUpdater` service checks them again before installing.

**Publishing (owner).** Do this once, with the repository public so installed copies can download:

1. Run `npm run release:key` in `app`. Commit `app/installer/release-key.xml`. Keep a private copy of `app/data/release-key.pem` outside this PC. Losing it means installed copies need a new setup run by hand. Anyone holding it can install programs on every Primos PC.
2. Save the contents of `release-key.pem` as the repository secret `RELEASE_KEY`.
3. Zip the files inside `app/data/maps` as `maps.zip` and publish it in a release tagged `maps`, not marked as latest.

For each version, raise `version` in `app/package.json` and its lock file, commit, then push an annotated tag such as `v0.3.0`. Its message becomes the notes shown in Gestão. [The workflow](.github/workflows/release.yml) builds, tests, signs and publishes.

`tests/updates.ps1` rehearses good, damaged, tampered and broken updates on a `PrimosTeste` copy. Its header has the instructions.

### Data and backups

Gerente, or a role with the sensitive **Gerenciar dados e cópias** permission, uses **Gestão → Dados** in a browser on the server PC. Every action is recorded in Registro.

- **Cópias de segurança:** the server saves a full copy once a day while it is running, except on demo databases. **Salvar cópia agora** saves another. The 30 newest daily copies and the 30 newest others are kept in `backups` inside the data folder; imported files stay until you delete them. **Baixar** saves one elsewhere, such as a USB drive. Copies are not encrypted and hold customer data and password hashes, so keep them private.
- **Importar cópia** accepts a downloaded copy, for example from another computer, and opens the restore review.
- **Restaurar** shows what will change, saves the current data as a new copy and replaces everything. If it fails, the previous data stays. Everyone signs in again with the accounts and passwords of the copy. Screens registered now stay registered, and revoked ones do not return. Slips that were still waiting in the copy go to Conferir impressão. Copies from an older version are updated; copies from a newer one are refused. Demo and real databases do not mix.
- **Cópia fora deste computador** sends the newest copy to a folder you choose: a USB drive, a network share or a folder synced by OneDrive or Google Drive. Enter its path as the server PC sees it and a password of at least 12 characters. The file is encrypted (AES-256-GCM), read back and checked. It is sent after each daily or manual copy. If the folder is unavailable, Dados shows the failure and the server tries again every 30 minutes. The folder keeps this computer's 30 newest files. **Primos cannot recover the password: keep it away from this PC.** Files sent before a password change still need the old one.
- **Recovering on another computer:** install Primos, create the first account, choose **Gestão → Dados → Importar cópia**, pick the newest `.primos` file and enter its password. Integration keys come back too. Then set the outside folder again.
- **Exportar planilhas** downloads orders, receipts, customers, menu and stock as CSV for Excel.
- **Importar clientes** reads a CSV with the columns Nome and Telefone and, optionally, Nome do endereço, Endereço, Referência, Latitude and Longitude. Use one line per address. Review the counts before saving. Phones that already have a profile are not changed.

Integration keys stay encrypted in a `.dump` copy and need `settings.key` from the same data folder (see Integration settings). The server needs `pg_dump`, `pg_restore` and `psql` 17.6 or newer on PATH; the Windows package includes them.

### Command-line backup

`npm run db:backup` saves the database in `DATABASE_URL` to `app/data/backups/<base>-<date>-<time>.dump` and keeps the 30 newest copies it made, apart from the daily ones (other files in the folder are never deleted). `npm run db:deploy` saves one first, labelled `before-deploy`. To bring a copy back, run `npm run db:restore -- data/backups/<file>.dump`. It recreates a deleted database, or fills one that has no tables, and refuses one with tables. Add a name, for example `npm run db:restore -- data/backups/<file>.dump primos_copia`, to restore into a new database alongside. Restoring needs the admin password in `app/data/pg-admin.local`. Copies hold customer data and stay on this PC; use Gestão → Dados for encrypted copies outside it.

### Staff accounts

Open the app after initialization. While the database has no staff account, the first screen is **Criar conta de gerente**: choose a login and a password of 8 to 128 characters, and that browser is signed in as Gerente. The screen never returns once an account exists, even a disabled one. Until then anyone who can reach the server can create this account, so do it before sharing the address. Add the rest of the team in **Gestão → Equipe**.

For an existing installation run `npm run db:deploy` and `npm run db:generate` before upgrading the API. Its accounts keep working.

The server computer also has a recovery command, for example when the only manager loses the password. Run it in `app/`:

```powershell
npm run staff -- list
npm run staff -- roles
npm run staff -- reset ana
npm run staff -- add bia Gerente
```

It prints a generated password once. Give it privately to its owner. The last argument is a role name and defaults to Gerente. Use `npm run staff -- role leo Caixa` to move an account to another role, `npm run staff -- disable leo` to deactivate an account or `npm run staff -- reset leo` to issue a replacement password and re-enable it. Both invalidate existing sessions. Sign in on a new browser with the staff account. The first successful login registers the browser as a general device. Each tab has a staff session that expires 12 hours after login or the last successful renewal. Taps, clicks, typing and wheel input in the visible tab renew it automatically, normally at most once per minute. Idle tabs, live updates and reconnects do not renew access. Renewal requires the local server. This also applies to dedicated Caixa and Delivery terminals. Select **Sair** before changing operators. A single permitted screen opens automatically. With multiple screens, use **Escolha uma tela** at login, then the navigation buttons or the account menu → **Trocar tela**.

Managers define roles in **Gestão → Funções** (see Manager-defined roles below). The four starting roles keep the access the fixed roles had before Milestone 39:

| Role | Access |
| --- | --- |
| Atendente | Pedidos, handoff and Entregas dispatch |
| Cozinha | Cozinha across stations, without customer names or prices |
| Caixa | Pedidos, Entregas and cashier operations |
| Gerente | Locked role with every permission: all general screens, demo reset and menu publishing on the server PC |

### Integration settings

Gerente, or a role with **Gerenciar integrações**, manages service keys and limits in **Gestão → Integrações**. Changes are accepted only from a browser on the server PC, so keys do not cross the restaurant network. Saved keys are never shown again: enter a new one to replace it, or choose **Remover**. Each change is recorded in Registro without the value. The OpenAI simulation and the WhatsApp test connection appear only on demo databases.

Values are stored in PostgreSQL, encrypted with `app/data/settings.key`, which the server creates on first use. Database backups do not contain that file. After restoring on another computer, copy the file privately or enter the keys again (**Ilegível neste computador**).

When upgrading, the server copies `GOOGLE_MAPS_API_KEY` and `GOOGLE_GEOCODER_DAILY_LIMIT` from `app/.env` once, on first use, and then ignores them. Check **Gestão → Integrações**, then delete both lines. `app/.env` still holds the generated `DATABASE_URL`, which the server needs before it can read any setting. The listener's port, address and TLS files also remain startup options.

### Daily startup

```powershell
# From app, start the helper cluster if stopped
npm run db:start
npm run dev
```

Open the address printed by Vite. Sign in with a staff account. Use the same browser profile and origin to keep its device registration. Existing registrations still work. If port 3001 is occupied, add `API_PORT=3301` to `app/.env` before starting both processes. Stop the app before `npm run db:stop`. For external clusters, manage PostgreSQL independently.

For schema development use Prisma Migrate on a separate development database with shadow database access. Commit reviewed migrations and run `npm run db:generate` after schema changes. On-site, back up PostgreSQL before deploying pending migrations with `npm run db:deploy`.

## Browser tests

From `app`, run `npx playwright install chromium --only-shell` once after installing dependencies and again after Playwright upgrades. Run `npm run test:browser` to check Pedidos (ticket order, details, handoff, the ready-wait display and row status colours), Entregas (next-action order, courier filter and roster) , courier settlement in the Caixa and the courier phone screen, plus Back and Forward between views, Gestão sections, Pedidos filters, the Caixa history and dialogs with scroll restore, the item editor's Retirar ingredientes and Adicionais headers the missing-choice marks from Completar item and the order-wide note, with desktop mouse and emulated phone touch. The tests start Vite on loopback port 5297 and use fictional orders without the API or PostgreSQL. `npm run test:live` runs flows that need the API: point `DATABASE_URL` at a fresh, migrated `verify_*` database and set `PRIMOS_TEST=1`. It seeds fictional orders, starts the API on loopback port 35651 and a production build on 5298, and checks Receber e finalizar from Pedidos through the Caixa with desktop mouse and phone touch. Use a new database for each run.

## Run the built app on-site

Build the frontend, then start the local server:

```powershell
cd app
npm run build
npm start
```

By default the server listens on this computer only at `http://127.0.0.1:3001`. To serve kitchen tablets over a private LAN, provide a trusted TLS certificate whose name matches the address the tablets will use:

```powershell
$env:API_HOST = "0.0.0.0"
$env:API_PORT = "8443"
$env:API_TLS_CERT_PATH = "C:\restaurant-certs\primos.pem"
$env:API_TLS_KEY_PATH = "C:\restaurant-certs\primos-key.pem"
npm start
```

Open `https://<the-certificate-name>:8443` from each tablet and sign in. The normal server refuses non-loopback binding without both TLS files. For production, a publicly trusted certificate for a domain you control plus local DNS avoids manually installing a CA on each compatible device. DNS-01 validation allows renewal without exposing the app publicly. Make sure the certificate authority is trusted by every device and that the restaurant firewall limits access to the restaurant network.

## Shared HTTP phone testing without certificates (Windows)

With the local `db:start` cluster running, run `npm run build` and `npm run phone:http` in `app/`. For a Wi-Fi adapter use `npm run phone:http -- -InterfaceAlias Wi-Fi`. Stop other API processes first. Open the printed loopback URL on the PC and the LAN URL on the phone. Sign in on each browser. Use a trusted private network without guest isolation.

Use only fictional data. HTTP exposes staff credentials and orders to network interception. The same process serves the PC and same-subnet phone clients on port 8088 of one private interface. Both use the configured DATABASE_URL, shared SSE notifications and persistent devices. Press Ctrl+C to stop. No database is created, seeded or dropped. Tokens from the previous disposable phone demo require a new login.

## HTTPS phone testing over private Wi-Fi (Windows)

With PostgreSQL running, run `npm run build` and then `npm run phone` in `app/`. This serves the built interface and API together on port 8443 of the private Ethernet adapter. For a PC connected over Wi-Fi use `npm run phone -- -InterfaceAlias Wi-Fi`. Keep one API process running so all screens share live updates.

1. Connect the phone to the same trusted private network. Guest Wi-Fi may isolate devices.
2. Transfer only the printed `Primos-Phone.crt` file over a trusted channel such as USB. Install it as a trusted test CA on the phone. Never share the server key or the data directory. The signing key is discarded after issuance.
3. Open the printed HTTPS address and sign in. Stop if the browser shows a certificate warning. If the address changes or the 30-day certificate expires, remove the old test CA and install the new one.
4. Press Ctrl+C to stop serving and remove the test CA from the phone when finished. This command leaves the default localhost configuration unchanged.

## Touch controls (Milestone 23)

- In **Pedidos**, search by order number, name or table. **Ver todos** resets both the search and status filter. In **Entregas**, search by number, customer, phone or address and use **Limpar filtros** to reset the search and courier filter.
- In **Cozinha** or a KDS, expand **Ingredientes da fila** to see totals. A search field appears for more than six ingredients. Starting a ticket briefly disables the action to prevent a double tap from marking it ready.
- In **Caixa**, **Valor exato** and the banknote buttons fill the amount received. Check the change and tap **Registrar** to record payment. Long receipt lists support search by order number. On phones, **Voltar à lista de turnos** returns to the selected shift.
- In **Cardápio**, scroll through the product form while the price and publish action stay visible. Use **Publicar alterações** to save. In **Gestão**, search staff, devices and access history within each section.

## Dedicated kitchen displays (Milestone 12)

After upgrading, run `npm run db:generate`, `npm run db:deploy` and `npm run build` in `app/` before restarting the server.

1. Open the same server address in two separate browser profiles or devices. Sign in and choose **Pedidos** for order entry.
2. On the kitchen device sign in as a manager, tap **Configurar tela dedicada** and enter a device name. Under **Função desta tela**, open the list and select **KDS · Chapa**, **Fritura**, **Bebidas**, **Cachorro-quente**, **Pizza** or **Embalagem**. Confirm with **Ativar**. Use **Tela cheia** where supported. Browser fullscreen may require another tap after reload.
3. Work from the earliest deadline. Tap **Iniciar preparo**, then **Marcar como pronto**. Packing shows which stations must finish first. Offline screens pause actions and reload the queue after reconnecting.

The server stores the station assignment. KDS and Totem reopen without staff login. Only the assigned actions are available through the device credential. This does not lock the operating system.

## Dedicated order screens (Milestone 22)

After upgrading, run `npm run db:generate`, `npm run db:deploy` and `npm run build` in `app/`, then restart the API. Use one browser profile per assignment. A manager with **Gerenciar dispositivos** can choose **Configurar tela dedicada** on the screen picker or under **Gestão → Dispositivos**. Name this browser, choose its function and tap **Ativar**. This rotates the device credential and ends all staff sessions on that device.

| Screen | Access | Workflow |
| --- | --- | --- |
| **Caixa** | Cashier or manager | Use **Novo pedido → Dados → Tipo** to choose **Consumo no local** (default), **Retirada** or **Entrega**. Delivery orders enter the Entregas queue. Orders payable at the counter are selected for payment. The drawer owner or any manager can take payment. |
| **Delivery** | Attendant, cashier or manager | Use **Nova entrega** to enter contact details, address, fee, timing and payment arrangement. Choose products and submit. Track preparation and dispatch through the courier queue. Settle payments at Caixa. |
| **Totem de autoatendimento** | Dedicated device only | Choose **Comer aqui** or **Para levar**, customize items and tap **Confirmar pedido**. The order goes to the kitchen unpaid. Give the displayed number to Caixa for manual payment. |

The kiosk uses published Totem prices with the menu base price as fallback. **Cancelar** allows clearing the current cart. After 75 seconds of inactivity a prompt appears for 15 seconds before clearing the cart. A successful submission clears the cart immediately and shows a receipt for 20 seconds. If confirmation is interrupted, use **Tentar novamente** to recover the same order number. After a reload or timeout, check with Caixa before entering a replacement order.

Reloading preserves the station assignment. On another general screen, a manager can use **Gestão → Dispositivos → Revogar tela** to release it, then sign in again on the released browser to choose a new function. Use **Tela cheia** on supported browsers. A customer-facing device still needs browser or operating system kiosk controls for physical lockdown.

## Recipes and demand (Milestone 13)

The initial seed in `app/src/catalog.ts` reflects the 29 products visible on the [Primos Lanches iFood listing](https://www.ifood.com.br/delivery/rio-de-janeiro-rj/primos-lanches-jardim-america/f604a833-2ba6-40d9-addf-8fe9f2cb5c1d) on 2026-12-16. This is a manual snapshot. It has no automatic price sync or iFood order intake. Each channel starts with the same base prices. Published overrides apply locally.

Open **Pedidos → Novo pedido**. On wide screens the menu stays on the left. On phones, switch between **Cardápio**, **Dados** and **Pedido**. Use **Dados** to select the channel and order type, identify the customer or table, and enter delivery details. Channel selection applies the corresponding local prices. Orders from external channels still require manual entry.

For deliveries, type the phone with DDD first. A saved profile for that number shows **Usar cadastro**, which fills the name and the first saved address. Saved addresses appear as rows under the phone, each with its map pin when one was saved. Tap one, or **Outro endereço** to type a new one. When the phone has no profile, **Salvar cliente para os próximos pedidos** saves the name, phone and address with the order. A new address for a linked customer offers **Adicionar este endereço ao cadastro**, with **Casa**, **Trabalho** or a custom name. A changed reference or pin offers to update the saved address. Saving happens in the same transaction as the order, so a failed order saves nothing. **Buscar cliente** opens the full customer book, including on Caixa and Delivery screens.

Search or select a category. Tap a product, fill in required choices, then set extras, removals and a kitchen note of up to 140 characters. Use **+ Outra versão** for a separate configuration. Use the quantity controls for identical units. **Desfazer** restores the most recently removed line, including its choices and notes.

Both pizza halves must be selected, including for a single flavor. Medium pizzas default to no drink. The two larger sizes require an explicit drink selection. Pizza additions are charged per half. The whole pizza uses two of the ten available applications.

Review **Pedido** and the total including any delivery fee. **Completar item** opens the first unfinished item. **Revisar entrega** returns to delivery details. For a delivery, **Continuar** opens **Recebimento** (Dinheiro with troco, Pix, Cartão or Já pago) as the last step. Tap **Adicionar à fila** to submit. Closing the workspace keeps the draft in memory for this page. During a disconnect, wait for the server to reconnect before sending. Reloading the page loses an unsent draft.

The API validates selections, computes the total and saves portions and instructions with each line. Earlier orders keep their history. No reset is needed. Only new demo initializations and explicit demo restores use the updated fixture.

| Product | Preparation |
| --- | --- |
| Burgers and misto quente | Chapa |
| Cachorro quente | Cachorro-quente |
| Fries including toppings | Fritura |
| Pizza | Pizza, plus Bebidas when a drink is selected |
| Drinks | Bebidas |
| Packaged sweets | Embalagem directly |

An order made by a single station is packed there: marking it **Pronto** finishes the order. Orders with two or more stations finish at Embalagem, which gathers everything. Sweets and ingredients assigned to Embalagem also get a ticket there. Routing is inferred from the restaurant's existing stations. Confirm who handles packaged sweets and fry toppings. H2OH uses the displayed R$ 18 total with Limoneto. Large fries include bacon. Free ingredient removals are local conveniences. Confirm in-store prices and repeated extra limits before operational use.

Open **Ingredientes da fila** to see units, grams and portions. A portion is one serving or application when no weight was listed. Pizza portions refer to half of a specific size. Cozinha counts unfinished preparation once per order line across stations. A station filter or KDS limits demand to that station. Embalagem keeps the full contents for checking until packing finishes. Chapa shows individual and total patty counts. Legacy lines without snapshots use estimates when recognized. Free-text notes do not change totals. The live demand display never deducts inventory. Tracked ingredients are posted separately at packing completion.

## Pedidos and Cozinha (Milestone 16)

On a general board, use **Pedidos** to create orders, search by number, name or table, and filter by status. Ready orders appear first. Expand **Detalhes** to check items and notes. Station progress is read-only here. Use **Finalizar pedido** at handoff once the order is ready and paid.

Use **Cozinha** to start and finish individual station tickets. Station counts include blocked packing tickets. The workload indicator compares unblocked tasks, including work in progress. Available tickets appear by earliest deadline, followed by blocked packing. A single order may have several tickets. The displayed age starts at order entry.

Both tabs share the same device permissions. Set up a separate KDS for server-enforced station restrictions.

## Caixa (Milestone 17)

1. Sign in as a cashier or manager. In **Caixa**, enter the actual opening float under **Fundo inicial** and choose **Abrir caixa**. There is one shared drawer. The employee who opened it and any manager can register receipts. Each receipt shows who registered the payment. Logging out leaves the drawer open.
2. In **Pedidos**, tap **Receber** or select an unpaid order in **Caixa**. The server calculates the outstanding balance from the saved total and net active receipts. Enter the cash tendered for **Dinheiro** and check **Troco**. For **Pix** or **Cartão**, confirm the external payment yourself first. Registration is manual. Each checkout collects the full outstanding balance. There is no arbitrary split tender, payment processing, bank verification, fiscal receipt or automatic refund.
3. Record the full amount once, before or after prep. Hand off the order in **Pedidos** when it is ready and paid. Existing completed orders retain their original history. No payments are inferred from old orders.
4. At shift end, choose **Fechar caixa**, enter the physical count, check **Diferença** and confirm. Expected cash equals the opening float plus net cash sales after change and deposits, less withdrawals. Pix and card receipts appear separately. A manager can close another employee’s drawer. Unpaid orders remain available for the next shift.
5. The screen shows the current or most recent applicable shift. Previous shifts and payments stay in PostgreSQL. Demo reset is unavailable after the first drawer opens. Use a disposable database for repeatable checkout exercises.

Use fictional accounts, credentials and orders for HTTP tests. When offline, sign out to clear the local tab. A failed logout request can leave the server session valid until expiry or account revocation.

## Cashier corrections and history (Milestone 18)

Stop the old app before upgrading. Run `npm run db:deploy` (includes a backup), `npm run db:generate` and `npm run build` from `app/`. Restart the API and reload all screens. Migrations 202612200004 and 202612200005 track completed station quantities and allow additional receipts while preserving prior payments.

- In **Caixa**, managers can choose **Sangria ou suprimento** during an open shift. **Sangria** removes physical cash and **Suprimento** adds float. Enter a positive amount and reason, check the projected balance and confirm. Neither changes sales.
- Choose **Estornar** beside an active receipt to reverse its full amount. Check the order number, payment method and reason. The original remains visible alongside the manager and reversal time. Any actual refund must be handled separately. The system rejects a withdrawal or cash reversal that would leave a negative expected balance.
- Before handoff, reversal returns the order to **A receber**. The drawer owner or any manager can record the correct payment. A reversal after handoff leaves the completed order final and prevents another payment. Corrections cannot change closed shifts.
- **Histórico de turnos** shows closed shifts newest first. Cashiers see shifts they opened and managers see all shifts. Select a shift to inspect the opening float, net totals by method, cash adjustments, counted amount, difference and receipts. Use **Carregar anteriores** for older shifts.

## Manager panel (Milestone 19)

Sign in on a general board as a manager and select **Gestão**. Staff accounts, registered devices and menu publishing have separate controls. The menu editor still requires a manager connecting from loopback.

- **Hoje** shows daily sales by tender, open orders, overdue station tasks and current drawer status. Receipts count on their original payment date in America/Sao_Paulo. Reversed receipts are excluded. Drawer float, deposits and withdrawals affect expected physical cash only. The dashboard updates with live order snapshots.
- **Turnos** opens read-only statements for the active drawer and closed shifts. Use **Caixa** for corrections.
- **Equipe** creates accounts, changes roles, resets passwords, disables accounts and reactivates them with a new password. For creation, reset or reactivation, enter 8–128 characters in **Nova senha** or tap **Gerar senha aleatória** to generate an editable password. Leaving the field blank generates one on confirmation. Share generated passwords privately before closing the result. A change to an existing account signs it out across devices. Another manager must edit your account. The server CLI remains available for recovery.
- **Dispositivos** lists registered browsers and unexpired sessions, including tabs that may have closed. Ending a session keeps the device registered. Revoking the device ends its sessions and removes its assignment. Staff can register it again by signing in. Disable the account to block future logins. Rename a screen to identify its location. Use another screen to revoke the current device.
- **Estações** creates, renames, orders and archives kitchen stations, with **Gerenciar estações**. Each row shows the products, screens and open orders using it. A station in use cannot be archived: first move its products in **Cardápio**, revoke its screens and finish its orders. Archiving removes it from printers and ingredient summaries and keeps its history. A new or reactivated station is added to every printer that already served all the others; **Nenhuma impressora** marks one that would not print. The name must be unique, archived stations included. Embalagem can be renamed, always comes last and cannot be archived.
- **Registro** shows the 50 most recent access changes with actor, target and time. Terminal commands are labeled by source because they have no signed-in operator. Earlier actions are not backfilled.

### Manager-defined roles (Milestone 39)

**Funções** lists every role with its permission and account counts. Accounts with **Gerenciar equipe e funções** can create, duplicate, edit, archive and delete roles. Permissions come from a fixed catalog grouped as Pedidos, Cozinha, Entregas, Caixa, Cardápio e estoque and Gestão. Each permission has a server-side check. Changes apply to every account with that role on its next action, without signing it out.

- **Gerente** is fixed. It always holds every permission and is the recovery role, together with `npm run staff`.
- At least one active account must be able to manage the team. Nobody can edit their own account or the role they use.
- Granting a sensitive permission (cancel, refund, cash corrections, team or device management) requires an extra confirmation.
- A role in use can be archived: no new assignments, and current holders keep access until moved. Only unused roles can be deleted.
- Without **Ver pedidos e clientes**, roles can open their own courier or kitchen board and any permitted Gestão sections. Caixa, Entregas, Cardápio and Estoque require order visibility.
- Dedicated terminals still narrow access. Caixa terminals need **Operar o próprio caixa**. Delivery terminals need **Registrar pedidos** and **Despachar entregas**. With **Operar o próprio caixa** they also receive deliveries there (see Delivery and motoboys).
- **Registro** records role creation, renames, permission changes as added and removed lists, archiving, deletion and account moves.

To upgrade, stop old API processes, back up PostgreSQL, then run `npm run db:generate`, `npm run db:deploy` and `npm run build` from `app/` before restarting. Migration 202612180002 creates the four starting roles and assigns every account by its previous role. The old role column stays, unused, for rollback.

### Counter approval (Milestone 40)

An employee whose role lacks **Cancelar pedidos** or **Registrar reembolsos** can still start the action from **Pedidos**. The review asks someone who holds that permission to type their own login and approval PIN on the same screen. Only that single action is approved. The order history shows who approved, and **Registro** lists every approval.

- Set or change your PIN with **PIN** beside **Sair** on a general screen. Re-enter your password, then use 4 to 8 digits that are not repeated or sequential. Only roles that can cancel or refund can set a PIN.
- Five wrong PINs lock that approver for 15 minutes. Ten failures on one screen pause attempts there for 10 minutes. In **Gestão → Equipe**, **Limpar PIN** removes and unlocks a PIN; the owner sets a new one.
- Dedicated Caixa and Delivery terminals offer **Cancelar pedido** next to **Editar pedido**, with the same permission or approval. Delivery terminals cancel delivery orders only and never touch the drawer, so cancel paid deliveries from Caixa. Refunds of completed orders start from **Pedidos → Histórico** on a general screen or from **Caixa → Reembolsar pedido concluído**, including on the dedicated Caixa terminal. They need an open drawer.

To upgrade, back up PostgreSQL, then run `npm run db:generate`, `npm run db:deploy` and `npm run build` from `app/` and restart the API. Migration 202612180003 only adds columns.

### Upgrading to the manager panel

Stop old API processes, back up PostgreSQL, then run `npm run db:generate`, `npm run db:deploy` and `npm run build` from `app/` before restarting. Migration 008 adds session identifiers and the access log. Migration 009 normalizes existing timestamps for UTC Prisma connections. It assumes existing data was written by this app using the same PostgreSQL session time zone as the migration. For external imports or a changed database time zone, review a restored copy before upgrading. The app still uses São Paulo calendar days for reporting.

To verify the cutoff with PostgreSQL running, run `node --test tests/manager.integration.ts`. The test uses an isolated temporary payment table.

## Delivery and motoboys (Milestone 20)

Upgrade with the API stopped. Back up PostgreSQL, then run `npm run db:generate`, `npm run db:deploy` and `npm run build` in `app/`. Migration 010 adds the local courier roster, delivery details and dispatch events. Older delivery orders without dispatch details retain their previous manual handoff workflow.

1. A manager opens **Entregas → Motoboys** to register couriers and mark them available or unavailable. A courier with an assignment or outstanding attempt must finish, return or transfer the assignment first.
2. In **Pedidos → Novo pedido → Dados**, choose **Entrega** under **Tipo**. Enter the phone, address, optional landmark, fee, travel minutes (**Trajeto**) and payment arrangement. The initial default is 45 minutes. Published area settings replace the manual fee and time controls. The server adds the fee to the priced items. The preparation deadline comes from the slowest product's **Preparo (min)** in Cardápio, or 20 minutes when no product has one. The arrival estimate is that deadline plus the travel minutes. For cash at the door, leave **Troco para** blank for exact cash.

   Under **Recebimento**, choose **Dinheiro**, **Pix** or **Cartão** na entrega, or **Já pago** when the customer already paid (Pix online, or in person at the counter). New orders start with no choice and cannot be sent without one. **Já pago** asks **Pago com**: Pix or card can be recorded by anyone who takes orders, including the Delivery terminal. Check the receipt first, because no bank transaction is verified. Cash needs drawer permission (cash.operate on the shift's own operator, or cash.allShifts). On the Delivery terminal cash.operate is enough, whoever opened the drawer. Enter **Valor recebido** to see the change. The receipt goes into the open Caixa shift in the same transaction as the order, recorded by the signed-in employee. If no shift is open, the order is refused. To undo it, reverse the receipt in Caixa. The old **No caixa** choice (pay at Caixa before departure) appears only when editing orders placed with it.
3. An attendant, cashier or manager assigns a courier in **Entregas**. Reassignment is allowed before departure. **Registrar saída** requires completed packing and, for prepayment, a receipt in **Caixa**. Kitchen and KDS screens do not receive the delivery contact fields.
4. Confirm delivery on site from the courier's report. A prepaid order closes immediately. For a failed attempt enter the reason, then record the physical return and reason. Returned orders remain available for another assignment. There is no automatic cancellation or refund.
5. For cash on delivery confirm the actual tender and change. **Motoboys** groups outstanding amounts by courier and method. Under **Para acerto**, use **Acertar no caixa**. The drawer owner or a manager verifies net cash or external payment evidence, then confirms once. This posts the receipt and completes the order together. The shift statement groups settlements by courier. Sales use the settlement date. Until settlement, the collection stays outside the recorded drawer balance and can carry into another shift.

6. On a dedicated **Delivery** screen, **Receber** on a prepaid delivery and **Acertar** under **Para acerto** or **Motoboys** open the same payment and settlement forms in place, without the Caixa. Any employee whose role has **Operar o próprio caixa** can record there into the drawer opened at the front, and each receipt keeps who recorded it. Opening, closing, sangria, suprimento, reversals and refunds stay in the Caixa. Counter sales cannot be received there. There is still one drawer and one count at closing, so cash taken at the Delivery desk must reach that drawer before it closes.

Change is assumed to come from the courier's own float. If cash leaves the drawer to fund change, record and reconcile that movement separately. Dispatch is manual on restaurant devices. No remote driver app, GPS tracking, payment processing or third-party delivery connection is included. Use fictional contact details in HTTP tests.

## Menu management (Milestone 15)

When upgrading, stop the old API and run `npm run db:generate`, `npm run db:deploy` and `npm run build` from `app/`. The API imports the initial catalog once on startup. You can also run `npm run db:menu` before startup. Rerunning the importer preserves published revisions. The demo reset uses the original sample orders and does not reset the menu.

1. Open the loopback URL on the server PC using a general board. Select **Cardápio**. Only managers on general boards connecting from loopback can publish. Keep the API and Vite proxy private.
2. Search for a product or choose **Novo produto**. Edit the category, availability, base price, prep time, main station and recipe. Use **Preços por canal** to override the base. Option charges are added to that base. Expand existing groups to edit option prices. Prep times are informational.
3. Check the price preview and choose **Publicar alterações**. Each publication writes a complete PostgreSQL revision with its timestamp and publishing device. Connected screens refresh through SSE. Open carts require review before submission. Archived and sold-out products stay in the editor and disappear from order entry. Accepted orders retain their prices, portions and routing.
### Choices and station routing

- **Grupo de opções** creates a named group. Set minimum zero for an optional group. Set maximum one for a single choice with an optional default. Higher maximums allow multiple distinct selections by default. Use **Adicionais por quantidade** for separate extras with a shared limit or half-pizza placement.
- For singles and doubles, link the same patty group with **Usar de outro produto → Vincular**. In **Cardápio → Grupos → Editar grupo**, select each burger, enable **Permitir repetir e misturar opções neste produto**, and set **Quantidade inclusa**, **Máximo total** and **Preço por unidade extra**. Switch between burgers to set their quantities and fees, then publish together. Option names and recipes stay linked. **Mesmo preço das opções em todos** copies the selected burger’s option prices only.
- Set **Opção padrão** on each product to preselect the included quantity on new items. For example, **Hambúrguer** starts a single with one beef patty and a double with two. Choose **Nenhuma** to require a manual choice. A sold-out default leaves the quantity group empty. Use **− / +** to substitute, mix or add units. Changing the default preserves the choices saved on existing orders.
- For a double with two included and a maximum of three, a third patty costs the fixed fee. Set the standard option to R$ 0 and premium options to their upgrade price per patty, including the first two. If the base recipe already contains the patties, move them into the option recipes to avoid counting them twice. Review any separate **Carne** add-on so it cannot bypass the group limit.
- Expand **Receita e destino** to assign an option to a station and enter its ingredient quantities and units. Ingredients can have their own destinations. Removing a routed ingredient removes that work unless the station is still needed elsewhere.
- **Estações adicionais fixas** always receive a ticket. Selected options, extras and components add destinations as needed. Each station gets one ticket per order. Stations prepare in parallel. Embalagem joins orders with two or more stations and waits for all of them. A combo made entirely by one station skips it.

### Combos

Choose **Novo combo**, set a selling price and select individual products in **Itens do combo**. Adjust quantities and publish. The default assembly station is Embalagem. Components keep their own preparation routes. A sold-out or archived component hides the combo from new orders until it becomes available again.

The combo price includes each component’s least expensive required choices. Upgrades and extras are charged per included unit. Two identical units share the same choices. Use separate order lines for different versions of a combo. Combos cannot contain other combos. Changes never rewrite an accepted order.

Run `node --test tests/*.test.ts` in `app/` to check the original listing, choice limits, routing, combo pricing and recipe calculations.

## Prototype features

- Portuguese order dashboard with sample orders from counter, kiosk, WhatsApp, and iFood.
- Manual order entry using the local Primos Lanches catalog.
- Filters for Chapa, Fritura, Bebidas, Cachorro-quente, Pizza and Embalagem.
- Per-station ticket start/ready controls, with an order becoming ready only after its required stations finish.
- Orders from a single station skip Packing. Otherwise Packing stays blocked until every assigned prep station is ready. Packaged sweets can go directly to Packing.
- Order progression from new to preparing to ready to completed.
- Elapsed time, promised time, and overdue indicators.
- Per-browser device credentials, issued by the first staff login. A manager dedicates a screen from the app.
- Device list/revocation from the server computer: `npm run devices -- list` and `npm run devices -- revoke <device-id>`.

## Live updates

Run one local API process for all screens. Each registered screen opens an authenticated SSE stream at `/api/events`. A connection or change notification triggers a fresh order snapshot. Writes still use HTTP. The stream carries no order details. Direct database edits and writes from a second process do not trigger notifications.

Heartbeats run every 15 seconds and check for revoked devices. On disconnect or 40 seconds of silence the board disables editing and retries automatically, with delays from 1 to 15 seconds. A successful snapshot restores editing.

## Current limitations

This is a UI and workflow prototype, not a production POS. Staff login registers a browser for API access. Registered devices can be inspected or revoked from the server computer with `npm run devices -- list` and `npm run devices -- revoke <device-id>` in `app/`. LAN serving with actual orders requires configured TLS files; the certificate must be trusted on every device. Channel, payment and fiscal integrations remain future work. Labels indicate a local demo state; external services are not connected.

## Project notes

- [Restaurant system plan](RESTAURANT_SYSTEM_PLAN.md)
- [Progress log](PROGRESS.md)
- [On-site checks](ON-SITE-CHECKS.md)

Milestones 10 and 11 added PostgreSQL with Prisma and live updates via SSE. KDS browser checks passed. Milestone 13 browser and catalog checks passed. Milestone 15 includes a PostgreSQL-backed editor, combos, custom groups and station routing. Physical Wi-Fi verification is pending. Milestone 16 separates Pedidos for order management from Cozinha for kitchen supervision. Milestone 17 adds employee login, cashier shifts and manual payment records. Milestone 18 adds audited corrections and shift history. Milestone 19 adds live sales reporting and manager controls for staff and devices. Milestone 20 adds on-site courier dispatch, delivery events and collection settlement. Milestone 21 adds full-screen touch order entry. Milestone 22 adds dedicated cashier, delivery and kiosk screens. Milestones 26, 25, 27 and 24 add audited corrections, delivery areas, customer profiles and inventory. Milestone 14, local HTTPS with Caddy, remains deferred until final rollout.

## Corrections and refunds (Milestone 26)

Upgrade with the API stopped after backing up PostgreSQL. From `app`, run `npm run db:deploy`, `npm run db:generate`, then `npm run build`. Restart the API and reload every screen.

Tap **Editar pedido** on the order in **Pedidos** or **Entregas**, or select the order in **Caixa**. Paid orders and deliveries outside the payment queue appear under **Outros pedidos em andamento**. Dedicated Caixa and Delivery screens use the same cart as the general board. Change items, quantities, customizations and kitchen notes. Check current menu prices and options, review the new total and enter a reason.

Open **Dados** to edit the name or table, phone, delivery address, reference, fee and payment arrangement. **Ver pedido original** shows the saved items. Contact edits apply to this order only and preserve the linked profile. A changed address uses current delivery areas. Confirm the area and adjust **Taxa de entrega** for this order if necessary. The original arrival time stays in place unless staff select **Atualizar previsão** after changing the destination, which counts the travel minutes from the preparation deadline. Adding items, more units or different options moves the preparation deadline to the added items' Preparo time from the moment of saving, if that is later, and delays an agreed arrival by the same amount. The review shows both changes. Changes to details alone keep food prices, stock reservations and kitchen progress unchanged.

For unpaid orders, **Forma de pagamento** preselects the method at checkout. It does not register a payment. For collection on delivery, choose **Recebimento** and check **Troco para** for cash. To correct an existing receipt, a manager must use the general board or Caixa during the original open shift, with the same total and no previous refund. Confirm the actual method before saving. The original receipt is reversed and the replacement retains the original payment date. For cash, enter the amount received and verify the change. No bank transaction runs.

Cashiers and attendants can edit new unpaid orders. Managers can also edit paid, preparing and ready orders before handoff or departure, including after a recorded return. Changing items on a ready order sends it back to **Em preparo**. Changed stations and packing must confirm again before handoff or dispatch. Check the revised ticket against the food already prepared. Stock reservations cover only requirements above prior consumption. Record any extra ingredients discarded during a remake separately in Estoque.

For an addition, open the ticket in **Pedidos → Editar pedido**, add items or increase quantities, then choose **Revisar correção**. Check **Já recebido** and **Saldo a receber**, enter the reason and save. A pure addition preserves the accepted subtotal, prices only the added units from the current menu and sends each station only its unfinished quantities. A changed recipe or note requires a fresh check. Original items remain on the sale.

For example, adding R$ 10 to a R$ 40 order paid by Pix leaves R$ 10 to collect. Choose **Receber** or, when ready at the counter, **Receber e finalizar**. Caixa records the R$ 10 in the open shift using the selected method and preserves the R$ 40 receipt in its original shift. Handoff and prepaid dispatch require full payment. Each reversal affects only that receipt. Method replacement requires one fully covering receipt.

Only a decrease below the net amount collected needs a manual refund. Confirm the actual amounts shown for each method before saving. Refunds use the newest active receipts first and record each affected receipt separately. Use Caixa or the general board for changes requiring refunds. Dedicated Delivery devices can edit deliveries only and cannot refund.

Run `node --test tests/additions.integration.ts` on a fresh migrated `verify_*` database with `PRIMOS_TEST=1`. The live browser suite also checks a paid order, an extra unit and cash collection of the difference on desktop and emulated phone.

Managers can **Cancelar pedido** before handoff or departure, including after a recorded return. Record the reason and confirm any full refund. For partial or full refunds after handoff, use **Pedidos → Histórico → Detalhes → Reembolsar**. Confirm the actual return of funds separately before recording it. No bank transaction runs. Refunds use the original tender, reduce sales on the refund date and appear in the current open drawer. They cannot exceed the remaining receipt or cash balance. Review the original payment and any manual refunds under **Caixa**. A refunded receipt cannot also be reversed.

Feature integration tests require a separate empty migrated local database named `verify_*` with `PRIMOS_TEST=1` and its own DATABASE_URL. Use a fresh database per scenario. Run `node --test tests/corrections.integration.ts`, `node tests/corrections.browser.ts` or `node tests/editing.browser.ts` from `app`. Browser scripts use Chrome and Playwright available to Node. Never point these at the restaurant database.

## Delivery areas (Milestone 25)

On a general board, a manager opens **Entregas → Áreas**. Save the store fee and travel minutes (**Trajeto**), which are added to each order's preparation time. Until the first publication the original manual fee and time fields remain available. Use **Nova área**, enter a name and tap at least three points in order around the perimeter. Leave either override empty to use the corresponding store default. The boundary closes automatically.

Drag a numbered point to move it, or select it on the map and tap the new position or enter coordinates. With a keyboard, use Tab to focus a visible point and Enter or Space to select it. Double-click or double-tap a numbered point to remove it. You can also select it and choose **Remover ponto**. **Desfazer** below the map restores a removed point in its original position.

With no point selected, drag a **+** to insert and position a new point between its neighbors in one gesture. Release to place it. A tap on the **+** inserts at the midpoint, and a tap on the line inserts at the tapped location. Tap away from the boundary to append a point. Zoom in for closely spaced points. **Desfazer** reverses one edit, including a whole drag. Save to publish the boundary.

Tap a colored area or choose it from the list to edit it. Use the list for overlapping or disabled areas. Drag to pan and pinch to zoom, or use the arrows and **+** and **−** controls. **Enquadrar** brings the current boundary, active areas or delivery pin back into view. To retire an area, uncheck **Disponível para entregas** and save. Older orders keep their fee, area name and promised time.

### Offline maps, house numbers and delivery entrances (Milestones 35 and 37)

On an existing installation, run `npm run db:deploy` from **app** before starting the updated API. Existing free-text addresses remain valid. Rebuild older map bundles as described below for close-zoom labels, mapped entrances and explicit number ranges.

In **Pedidos**, **Caixa** or **Delivery**, choose the street and locality, then enter **Número** (for example, **12A**) or tap **Sem número**. Keep apartment details in **Complemento** and directions in **Referência**. House numbers appear from zoom 17 where available. An estimate uses a mapped number range and still needs confirmation. The December 2026 extract has just one mapped number among 75 Jardim América street entries.

The map shows a short preview once there is a pin. To move the pin without changing the selected street, tap **Corrigir no mapa**, mark the gate and tap **Confirmar ponto**. CEP appears when it can place an estimated number. Check the fee and time. For a numbered address with a district and city, open **Salvar ou corrigir entrada** and name the gate. Use a physical description such as **Portão azul** and omit personal details. Saving takes effect immediately, independently of submitting the order. The same name updates the location for future searches. A different name adds another choice. Unnumbered addresses can use a manual pin but cannot share a saved gate.

The on-site database stores the revision history separately from the public map tiles. Map imports keep these records. Staff can find saved gates by the same street, district, municipality and number. Previously accepted orders keep their own locations.

In **Novo pedido → Dados** or **Editar pedido → Dados**, type at least three characters in **Endereço**. Add a neighborhood or municipality for common names. Select a result to center the pin. A number can be entered separately or after a comma. Exact house points are sparse. A street match is approximate, so check the pin, number, complement and reference before choosing **Confirmar ponto**.

Without a chosen street, tap **Marcar no mapa**, then tap the map, move the pin, or use **Usar coordenadas** to look up the closest named road within 120 m. Tagged numbers within 15 m may be suggested. The selected coordinates stay where you marked them. Changing the street clears the previous point. For an unmapped destination, enter the address manually and use **Remover ponto** under **Corrigir no mapa** if needed. Choose an area or the store default when the point falls outside all active areas. Review overlaps, fee, ETA and cash change before saving. Repeating the same delivery address reuses its saved point and applies current fees. Historical orders and customer profiles are independent.

**CEP** is optional, sits beside **Número** and is saved in the address text. When an order is saved with a street, a house number and a confirmed pin, that position is remembered on the restaurant server. The next order to the same number starts there, labeled **Posição de um pedido anterior**. Gates saved by staff take priority.

#### Google Maps fallback for missing house numbers (optional, demo)

Off by default. To turn it on, open **Gestão → Integrações** on the server PC and save a Google Maps Platform key with the Geocoding API enabled. The key and the daily limit apply at once, without a restart.

When staff choose a street and enter a number the offline map lacks (or only estimates), or no CEP is known for it, the server asks Google for that address. An empty **CEP** field is filled from Google or from the newest earlier order to that number. A CEP typed by staff is kept. When the offline map already has the number, its pin stays and only the CEP comes from Google. It sends the street, number, neighborhood, city and CEP only. A result is used only if Google returns that exact number on that street within 3 km. Staff see **Posição do Google Maps (online, demonstração)** and still confirm the pin. Once the order is saved, the position is remembered like any other confirmed delivery. Lookups stop for the day at the limit (300 by default), and without internet the local result stays. Each answer is kept in memory for a day, so the same address is asked once. With the key set, a manager with **Gerenciar áreas de entrega** can switch the lookup off and on again in **Entregas → Áreas → Números pelo Google Maps**; each change is recorded in the audit log. Google bills per request. Known limits: Google’s terms allow caching its coordinates for only 30 days and forbid showing them on a non-Google map. Primos stores them and shows them on the OpenStreetMap tiles anyway, at the owner’s request. Customer addresses typed for these lookups leave the restaurant network.

The server reads **app/data/maps**. These generated files are intentionally outside Git. Copy that entire folder to another on-site installation or build it using the steps below. The API hosts compressed vector tiles, metadata and staff-only address lookup. MapLibre, the worker, icons, styling and Noto Sans are bundled locally. Browsers need WebGL 2 to render the map. Manual address, coordinates and area controls remain available if rendering or map data is unavailable. Clients still need access to the on-site server.

#### Build or update a map

From **app/** after npm ci, use PowerShell 7, Node 26 and 64-bit Python with the Windows py launcher. Python 3.14 was used for verification. Initial setup needs internet to download the public extract and isolated Python dependencies. The API itself needs neither Python nor internet for these features.

~~~powershell
pwsh -NoProfile -File scripts/maps.ps1
# To fetch a newer state extract instead of using the cached one
pwsh -NoProfile -File scripts/maps.ps1 -Refresh
# Or use an existing Rio de Janeiro state extract
pwsh -NoProfile -File scripts/maps.ps1 -Extract C:\maps\rio.osm.pbf
~~~

Run one command at a time. The script checks the publisher checksum for downloads and stages a new directory under **data/map-build/**. In a maintenance window stop the API, rename any current **data/maps** to a dated backup, then move the staged **maps** directory printed by the script to **data/maps**. Restart the API to reload the street index and reload the clients. Check **/api/map/info**, a familiar street, a house number and an area boundary. Restore the previous directory and restart if needed. The map import makes no database changes.

The source is the [OpenStreetMap France state extract](https://download.openstreetmap.fr/extracts/south-america/brazil/southeast/) for Rio de Janeiro, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The derived tile and address databases are available under the same license. Keep attribution and these build scripts when redistributing them. The importer selects features in the metro bounding box (44.10°W–42.45°W, 23.20°S–22.15°S), creates zoom 9–15 tiles with overzoom to 19 and uses administrative polygons for locality names. It skips incomplete boundaries. House numbers, buildings, water features and district names depend on source coverage. Times are configured estimates without traffic or routing.

## Customers and repeat orders (Milestone 27)

On general boards, use **Pedidos → Clientes** or **Novo pedido → Dados → Buscar cliente**. Search by name or phone, create a profile, and add up to twelve named addresses. One normalized phone number identifies one profile. Choose the appropriate address and tap **Usar no pedido**. Staff can still enter an unlinked sale. KDS, kitchen roles and dedicated terminals cannot open the customer directory.

Use **Pedidos anteriores → Repetir pedido** to review a previous selection at current channel prices. Check missing or changed options, address and delivery terms, then submit as a new order. The previous payment, deadlines and courier are never copied. Existing orders keep their original name and address after profile edits. Earlier unlinked sales remain under **Pedidos → Histórico**, where staff can repeat them and choose a profile in Dados. Names alone never link records.

## Inventory (Milestone 24)

Managers on general boards open **Estoque**. Upgrade as described under Corrections and refunds. The migrations do not invent opening balances, profiles, areas or supplier records.

- **Saldos → Novo ingrediente** starts tracking an ingredient. Choose a recipe entry or match its name and unit exactly. Accents, case and repeated spaces are normalized. Grams, milliliters, units and portions are distinct. Enter the physical amount including any committed units, minimum and cost in reais per unit (up to six decimal places). Unregistered ingredients do not block sales. Check the restaurant's portions before enabling control.
- Existing new and preparing orders with saved recipe quantities are reserved on registration. Orders without recipe snapshots are not estimated for stock. Acceptance reserves the actual selected recipe, including extras, removals and combo quantities. Corrections apply only the difference. Cancellation before packing releases reservations. Confirm any ingredients already discarded under **Movimentar → Desperdício**.
- Completing the last kitchen ticket converts reservations to consumption once. Refunds leave that consumption intact. When cancelling an order that is already **Pronto**, **Devolver ao estoque** lists each item with a counter. Mark only units that went back unused, such as closed drinks, and their recipe ingredients return as **Devolução de pedido** movements. Prepared food that was discarded stays consumed. Returns never exceed what the order consumed. For anything else, record a separate adjustment. Count shortfalls can leave negative availability. Replenish or resolve outstanding orders. The server blocks reservations that exceed free stock. Selling screens update automatically without changing published menu availability.
- **Fornecedores → Novo fornecedor**, then **Compras → Nova compra** records a purchase by ingredient. Use **Receber compra** for partial or complete deliveries. The received quantity increases physical stock and updates weighted average unit cost. Canceling an open balance preserves earlier receipts. This does not post payments in Caixa.
- Use **Movimentar** for waste, spoilage and manual adjustments. **Contar** shows the discrepancy before confirmation. **Movimentos** filters the ledger by ingredient and event, including expected and actual counts, reasons and order or purchase references. Low stock means free quantity at or below the configured minimum.
- **Custos** estimates cost and margin at menu base prices using the chosen options. Missing ingredient costs are listed and suppress margin. Labor, taxes, fees and overhead are excluded.

From `app`, run `npm run build`, `npm run lint` and `node --test tests/*.test.ts`. For PostgreSQL and Chrome scenarios use the disposable database instructions above. Run each integration and browser script against its own empty migrated test database. The scenarios with both checks are `corrections`, `details`, `areas`, `customers` and `inventory`. Chrome also covers `editing`, `dialogs` and `ingredients`. Run the day-boundary check separately with `node --test tests/manager.integration.ts`.

Run `node --test tests/remember.integration.ts` for saving delivery customers with orders, `node --test tests/couriers.integration.ts` for courier rename, archive, settlement, batch dispatch, pay and the courier screen, `node --test tests/links.integration.ts` for linked option groups, `node --test tests/halves.integration.ts` for the pizza Sabores group and its menu upgrade, and `node --test tests/extras.integration.ts` for linked add-ons and removable option ingredients. Run `node --test tests/roles.integration.ts` for manager-defined roles and `node --test tests/approval.integration.ts` for counter approval. Run `node --test tests/settings.integration.ts` for integration settings, `node --test tests/setup.integration.ts` for creating the first manager and `node --test tests/times.integration.ts` for station work times in Tempos, `node --test tests/history.integration.ts` for the live order list's service-day limit and day history. Run `node --test tests/receipts.integration.ts` for Caixa receipt items and their shift scope, `node --test tests/delivery-payments.integration.ts` for receiving deliveries on the Delivery screen, `node --test tests/order-notes.integration.ts` for the order-wide note, and `node --test tests/hono.integration.ts` for handler checks and `node --test tests/http.integration.ts` for the built app, listener, authorization, concurrent writes and SSE. Each requires a fresh migrated `verify_*` database and `PRIMOS_TEST=1`. The listener test defaults to loopback port 35637. To include the private HTTP test listener on port 8088, set `PRIMOS_TEST_PHONE` to the server's private IPv4 address on a trusted test subnet for that run. Use only fictional data.

Run `node tests/area-points.browser.ts` to check delivery area editing in desktop Chrome and emulated touch phones in portrait and landscape. It covers selecting nearby points, tapping and dragging to move them, inserting points on edges, keyboard insertion, undo, saving and reopening an area.

With the local map bundle installed, run `node tests/maps.browser.ts` to check offline lookup, cross-area quotes and reopening on another screen. Run `node --test tests/pins.integration.ts` separately for point-only changes. Use a fresh migrated `verify_*` database per script. The address scenario uses sample OSM street and house data from the December 2026 extract. Recheck those fixtures after a map refresh.

### Simulated shift

With the same fresh database and PRIMOS_TEST setup as `npm run test:live`, run `$env:PRIMOS_SHIFT='1'; npm run test:live -- --project=desktop` from `app` in PowerShell. Clear the switch with `Remove-Item Env:PRIMOS_SHIFT` afterwards. This run owns its drawer from opening to close and signs in its own touch phone alongside desktop Chromium. Use another fresh database for the regular suite.

### Automatic thermal printing

With the API stopped, run `npm run db:deploy` from `app` (backs up first), then `npm run db:generate` and `npm run build` before restarting the upgraded service. Migration `202612200007_print_queue` adds the printer configuration and queue and seeds one virtual 80 mm printer named Compartilhada. Existing orders are not replayed. Start the normal API to run the worker. No browser has to stay open for the queue to drain.

On a general screen, use **Gestão → Impressoras** as Gerente or grant the sensitive `printers.manage` permission. Holders can read and repeat financial and customer delivery slips. Print jobs, including virtual output, persist locally in PostgreSQL and its backups. Protect them as customer data. The queue list contains summaries only. Open **Ver via** to inspect a capture. A physical job shows a preview using the current layout. No fiscal document or payment is issued.

1. Start with **Testar** on Compartilhada. Check **Simulado** and **Ver via**. The virtual device sends nothing to paper.
2. For a dedicated grill printer, choose **Nova impressora**, give it a name, choose Chapa and select Comanda, Acréscimo, Correção and Cancelamento. Save and test. All active dedicated matches receive a job. When none match, the shared printer takes the station and event if enabled on it. Pausing a printer excludes it from new routing and holds its pending jobs. With no matching route the event generates no job. Only station events need a station selection. Conferência uses Embalagem.
3. Choose 58 or 80 mm, one to three copies, letter size, spacing and optionally an active backup trusted with the same data. A new printer without triggers can serve as backup only. Changing the target holds old jobs for review instead of sending them to a different device.
4. The queue covers station tickets, additions, revised or canceled work, a full packing checklist on ready, a receipt per payment, refunds and reversals, delivery slips on departure, and cash counts on closing. Queued replacements supersede older pending station work. The original browser print controls remain available separately.
5. Exercise **Sem rede**, **Sem papel**, **Falha** or **Envio incerto** on a virtual destination. Restore **Normal** afterwards. An offline or paper-out job retries after three and six seconds. After the third confirmed failure it goes once to the configured active backup, otherwise to **Falha**. Jobs left in progress by a crash become **Conferir impressão** after the 90-second timeout and the next recovery scan. Check the paper before requesting a marked **2ª via**. Confirmed failures allow **Tentar novamente** or **Redirecionar**. Manual actions require a reason and are recorded in Gestão → Registro.

**Physical printers (hardware verification pending).** On the server PC, open **Gestão → Impressoras** using the loopback URL. Choose **Configurar** on Compartilhada for one shared device or **Nova impressora** for a dedicated device. The saved destination in PostgreSQL takes effect immediately. The former PRIMOS_PRINT_TARGETS environment list no longer controls access. Review saved destinations before upgrading or restoring a database.

- **Windows** lists queues visible to the API account. Install the driver first, then use **Atualizar lista**. File and PDF queues are unsuitable for automatic printing.
- **Rede por IP** accepts a private IPv4 address, for example 192.168.1.50. Reserve the address in your router. **Testar conexão** checks TCP 9100 without sending a ticket. It cannot identify the printer or confirm ESC/POS support.
- Select the roll width, save and use **Testar**. Check the printed number line for clipping. For a new dedicated printer leave triggers empty until this succeeds, then configure events and stations. Changing the shared destination keeps its automatic rules, so test it during a quiet period.

- **Outro PC** prints on a USB printer of another Windows computer through the print agent below, without Windows printer sharing.

**USB printers on other computers.** Each such computer runs a small agent in the Windows PowerShell already included in Windows. It needs no Node.js, administrator rights or open ports.

1. Install the printer driver on that computer and print a Windows test page.
2. On that computer open Primos and go to **Gestão → Impressoras → Conectar computador**. Name it, check the server address (it must be reachable from that computer, never localhost) and choose **Baixar instalador**. The file can also be generated elsewhere and carried over. It works once, within 30 minutes. Do not share it.
3. Open **Primos-Impressora.cmd** and wait for **Pronto**. Windows may ask to confirm a downloaded file. The agent is installed in `%LOCALAPPDATA%\Primos-Impressao` and starts when this Windows user signs in, so keep the computer on and signed in.
4. On the server PC, configure a printer with the destination **Outro PC**, save and use **Testar**.

The agent connects out to the server, reports its Windows queues every minute and receives only slips addressed to it. The server keeps the queue, retries and backup. A computer that is off, or a printer Windows reports as offline, is a confirmed failure and follows the retry and backup rules. A slip handed over without an answer becomes **Conferir impressão** and is never repeated automatically. **Reinstalar** replaces the credential and keeps the configured printers. **Remover** revokes it immediately. To uninstall, end the hidden Windows PowerShell process, then delete that folder and the **Primos - Impressora** shortcut in `shell:startup`. `agente.log` in the folder records connection and results without slip text. The credential is encrypted for that Windows user. Over HTTP the credential and slips cross the network unencrypted, so use fictional data only.

A Windows queue requires a locally installed driver visible to the API account, Windows PowerShell and permission to run `server/printing/windows.ps1`. Configure continuous paper, width, margins and cutting in the driver. USB and shared devices use this route. Direct ESC/POS targets use unencrypted TCP 9100 on a trusted private network, plain ASCII with Portuguese accents transliterated, 32 or 48 columns and optional partial cutting. Keep printers off public networks. Verify the actual model, text width, paper feed, cut, offline behavior and accepted character set with fictional data. **Enviado** means the local spooler or socket accepted the job. Hardware completion, paper sensors and battery status are not confirmed. Before restoring a database, disconnect physical destinations and reconcile pending jobs to avoid duplicate output.

**Checks.** `node --test tests/printers.test.ts` exercises layout and an ESC/POS loopback receiver. On Windows, `tests/print-agent.integration.ts` runs the real installer and agent from a temporary folder with the final print step replaced. Run it, `tests/print-events.integration.ts`, `tests/print-worker.integration.ts` and `tests/hono.integration.ts` separately with `node --test`, each on a fresh migrated verify_* database with PRIMOS_TEST=1. This flag disables Windows discovery, physical connections and output. The live suite covers configuration, capture, uncertainty and reprints. The mixed shift also verifies dedicated routing, privacy and closing totals.

### Browser thermal printing

In Pedidos open the order and choose Imprimir comprovante. On a kitchen ticket use Imprimir comanda. Choose 58 or 80 mm and confirm in the browser print dialog using the same roll, 100% scale, no margins and no page headers or footers. Content widths are 48 and 72 mm respectively. Set continuous paper and cutting in the local driver if supported. Test on actual hardware before relying on it. Repeating the action prints another copy. This browser dialog is independent of the server queue and has no delivery confirmation or fiscal issuance. Receipts show quantities and the saved order total, since ticket lines have no saved unit price.

### Financial reports

On a general screen with `reports.view`, open Gestão → Financeiro. Choose today, seven days including today, this month to date or an inclusive period of up to 366 days from 2020. Baixar CSV exports days with activity in BRL with decimal commas. Each receipt counts separately. Revenue uses São Paulo payment dates, excludes reversals and deducts refunds on their own dates. The result subtracts recorded ingredient consumption less returns, waste and spoilage at the stored movement cost, plus each courier rate saved at delivery. Stock costs round to cents per day. No purchase double counting. Deposits, withdrawals, untracked ingredients, payroll, rent, processing fees and taxes are outside the calculation. A missing-consumption warning counts distinct paid orders per day without any recorded consumption, so split payments on different dates can count twice. Zero-cost movements and missing courier rates also suppress the margin percentage. Partial ingredient coverage may go undetected. This is an operational estimate.

### Mixed shift verification

The 24-order scenario uses 12 pickups, six dine-in orders and six deliveries. It verifies live updates, reconnect, touch preparation, station print filtering, packing interlocks, a duplicate charge race, an addition, a paid cancellation, a partial refund, settlement, counted close and agreement between both reports. It is a correctness simulation with API-driven submissions, not a capacity benchmark.
