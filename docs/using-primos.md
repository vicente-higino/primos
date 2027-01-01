# Using Primos

## Staff accounts

Open the app after initialization. While the database has no staff account, the first screen is **Criar conta de gerente**: choose a login and a password of 8 to 128 characters, and that browser is signed in as Gerente. The screen never returns once an account exists, even a disabled one. Until then anyone who can reach the server can create this account, so do it before sharing the address. Add the rest of the team in **Gestão → Equipe**.

The server computer also has a recovery command, for example when the only manager loses the password. Run it in `app/`:

```powershell
npm run staff -- list
npm run staff -- roles
npm run staff -- reset ana
npm run staff -- add bia Gerente
```

It prints a generated password once. Give it privately to its owner. The last argument is a role name and defaults to Gerente. Use `npm run staff -- role leo Caixa` to move an account to another role, `npm run staff -- disable leo` to deactivate an account or `npm run staff -- reset leo` to issue a replacement password and re-enable it. Both invalidate existing sessions. Sign in on a new browser with the staff account. The first successful login registers the browser as a general device. The staff session is shared by every tab of that browser and survives closing it. It expires 12 hours after login or the last successful renewal. Taps, clicks, typing and wheel input in the visible tab renew it automatically, normally at most once per minute. Idle tabs, live updates and reconnects do not renew access. Renewal requires the local server. This also applies to dedicated Caixa and Delivery terminals. Select **Sair** before changing operators, especially on a shared screen. A single permitted screen opens automatically. With multiple screens, use **Escolha uma tela** at login, then the navigation buttons or the account menu → **Trocar tela**.

List or revoke registered browsers on the server computer with `npm run devices -- list` and `npm run devices -- revoke <device-id>`.

Managers define roles in **Gestão → Funções** ([details below](#manager-defined-roles)). The four starting roles have this access:

| Role | Access |
| --- | --- |
| Atendente | Pedidos, handoff and Entregas dispatch |
| Cozinha | Cozinha across stations, without customer names or prices |
| Caixa | Pedidos, Entregas and cashier operations |
| Gerente | Locked role with every permission: all general screens, demo reset and menu publishing on the server PC |

### Manager-defined roles

**Funções** lists every role with its permission and account counts. Accounts with **Gerenciar equipe e funções** can create, duplicate, edit, archive and delete roles. Permissions come from a fixed catalog grouped as Pedidos, Cozinha, Entregas, Clientes e promoções, Loja online, Caixa, Cardápio e estoque, Financeiro and Gestão. Each group and permission has a short description, and **Buscar permissão** finds them by name, description or group. **Marcar tudo** marks a whole group, or only what a search found. Each permission has a server-side check. Changes apply to every account with that role on its next action, without signing it out.

- **Gerente** is fixed. It always holds every permission and is the recovery role, together with `npm run staff`.
- At least one active account must be able to manage the team. Nobody can edit their own account or the role they use.
- Granting a sensitive permission (cancel, refund, cash corrections, team or device management) requires an extra confirmation.
- A role in use can be archived: no new assignments, and current holders keep access until moved. Only unused roles can be deleted.
- Without **Ver pedidos e clientes**, roles can open their own courier or kitchen board and any permitted Gestão sections. Caixa, Entregas, Cardápio and Estoque require order visibility.
- Dedicated terminals still narrow access. Caixa terminals need **Operar o próprio caixa**. Delivery terminals need **Registrar pedidos** and **Despachar entregas**. With **Operar o próprio caixa** they also receive deliveries there (see Delivery and entregadores).
- **Registro** records role creation, renames, permission changes as added and removed lists, archiving, deletion and account moves.

### Counter approval

An employee whose role lacks **Cancelar pedidos** or **Registrar reembolsos** can still start the action from **Pedidos**. The review asks someone who holds that permission to type their own login and approval PIN on the same screen. Only that single action is approved. The order history shows who approved, and **Registro** lists every approval.

- Change your own password with **Senha** in the account menu, on any screen with a staff login and on couriers' phones. Enter the current password, then a new one of 8 to 128 characters. This screen stays signed in and your other screens are signed out. Five wrong attempts pause it for 10 minutes. If you forgot the password, ask someone who manages the team to use **Redefinir senha**.
- Set or change your PIN with **PIN** beside **Sair** on a general screen. Re-enter your password, then use 4 to 8 digits that are not repeated or sequential. Only roles that can cancel or refund orders, grant Cortesia, or record batches or losses can set a PIN.
- Five wrong PINs lock that approver for 15 minutes. Ten failures on one screen pause attempts there for 10 minutes. In **Gestão → Equipe**, **Limpar PIN** removes and unlocks a PIN; the owner sets a new one.
- Dedicated Caixa and Delivery terminals offer **Cancelar pedido** next to **Editar pedido**, with the same permission or approval. Delivery terminals cancel delivery orders only and never touch the drawer, so cancel paid deliveries from Caixa. Refunds of completed orders start from **Pedidos → Histórico** on a general screen or from **Caixa → Reembolsar pedido concluído**, including on the dedicated Caixa terminal. They need an open drawer.

## Help inside the app

The **?** beside a screen's title opens short guides in Portuguese for that screen, and **Ajuda** in the account menu lists all of them with a search. A few dialogs where a mistake is costly have their own **?**: closing the drawer, canceling, refunding, applying a stock count, settling with a entregador and setting up a dedicated screen. Everyone sees only the guides for what their role and screen can do. The guides are part of the app, so they work without internet. The Totem has none.

## Touch controls

- In **Pedidos**, search by order number, name or table. **Ver todos** resets both the search and status filter. In **Histórico**, **Todos os dias** searches closed orders of every day by exact number, or by part of the customer's name or phone. In **Entregas**, search by number, customer, phone or address and use **Limpar filtros** to reset the search, the courier filter and **atrasados**.
- In **Cozinha** or a KDS, expand **Ingredientes da fila** to see totals. A search field appears for more than six ingredients. Starting a ticket briefly disables the action to prevent a double tap from marking it ready.
- In **Caixa**, **Valor exato** and the banknote buttons fill the amount received. Check the change and tap **Registrar** to record payment. Long receipt lists support search by order number. On phones, **Voltar à lista de turnos** returns to the selected shift.
- In **Cardápio**, scroll through the product form while the price and publish action stay visible. Use **Publicar alterações** to save. In **Gestão**, search staff, devices and access history within each section.

## Dedicated kitchen displays

1. Open the same server address in two separate browser profiles or devices. Sign in and choose **Pedidos** for order entry.
2. On the kitchen device sign in as a manager, tap **Configurar tela dedicada** and enter a device name. Under **Função desta tela**, tap **Cozinha (KDS)**, then one or more stations. Confirm with **Ativar**, such as **Ativar KDS · Chapa + Fritura**. Use **Tela cheia** where supported. Browser fullscreen may require another tap after reload.
3. Work from the first ticket: possible work comes before blocked work, then the earliest deadline. [How the queue and warnings work](kitchen-flow.md). Tap **Iniciar preparo**, then **Marcar como pronto**. Packing shows which stations must finish first. Offline screens pause actions and reload the queue after reconnecting.

With several stations, an order has one ticket for each, named after its station, and each is started and finished on its own. Embalagem tickets that still wait for another station go last. To change the stations later, use **Gestão → Dispositivos → Alterar estações**; the screen follows at once and is not registered again.

The server stores the station assignment. KDS and Totem reopen without staff login. Only the assigned actions are available through the device credential. This does not lock the operating system.

## Dedicated order screens

Use one browser profile per assignment. A manager with **Gerenciar dispositivos** can choose **Configurar tela dedicada** on the screen picker or under **Gestão → Dispositivos**. Name this browser, choose its function and tap **Ativar**. This rotates the device credential and ends all staff sessions on that device.

| Screen | Access | Workflow |
| --- | --- | --- |
| **Caixa** | Cashier or manager | Use **Novo pedido → Dados → Tipo** to choose **Agora** (eaten in, the default), **Levar** or **Entrega**. Delivery orders enter the Entregas queue. Orders payable at the counter are selected for payment. The drawer owner or any manager can take payment. A dedicated Caixa also has **Pedidos**, with the queue, past days and the search. The Delivery screen has the same for delivery orders. The Caixa also completes counter orders there, with **Receber e finalizar** or **Finalizar pedido**. |
| **Delivery** | Attendant, cashier or manager | Use **Nova entrega** to enter contact details, address, fee, timing and payment arrangement. Choose products and submit. Track preparation and dispatch through the courier queue. Settle payments at Caixa. |
| **Totem de autoatendimento** | Dedicated device only | Choose **Comer aqui** or **Para levar**, customize items with the online store's photos and drawings, open **Ver pedido**, give a name or tap **Pular**, and pay by **Pix** or **Cartão pelo celular** with the QR code on the screen, or tap **Pagar no caixa**. Paid by QR code, the order reaches the kitchen already paid. Otherwise it goes to the kitchen unpaid, and the displayed number is given to Caixa. |

The Totem looks like the online store: its name, colour, logo, photos, descriptions, drawings and category order come from the version published in **Gestão → Loja online**, whether or not the store is open. What the store hides, limits by hour or does not deliver is still sold here. Something out of stock is shown as **Em falta hoje**.

The QR codes appear when Mercado Pago is set up in **Integrações**, **Pix agora** or **Cartão agora** is on in the published store, and that payment method has **Totem** marked in **Gestão → Pagamentos**. Unmark **Totem** there to stop offering one. Without them the only way to pay is the Caixa. The customer has 5 minutes for a Pix and 10 for a card, less if the store's own time is shorter. **Voltar** ends the payment and keeps the order on screen. Whatever is paid after that, or for something that ran out meanwhile, goes back through Mercado Pago by itself. This money stays out of the drawer, like the store's.

The kiosk uses published Totem prices with the menu base price as fallback. **Cancelar** allows clearing the current cart. After 75 seconds of inactivity a prompt appears for 15 seconds before clearing the cart. A successful submission clears the cart immediately and shows the number for 45 seconds, or until **Já anotei o número**. The name typed is the order's customer, so staff can call it. Whoever missed the number taps **Últimos pedidos** on the first screen: the orders of the last 15 minutes, with number, first name, items and time. While the online store is on the internet, the last screen also has a QR code that opens the order's page on the customer's phone, with its progress and notices. Canceling is only at the Caixa. If confirmation is interrupted, use **Tentar novamente** to recover the same order number. After a reload or timeout, check with Caixa before entering a replacement order. An open QR code comes back after a reload.

Reloading preserves the station assignment. On another general screen, a manager can use **Gestão → Dispositivos → Revogar tela** to release it, then sign in again on the released browser to choose a new function. Use **Tela cheia** on supported browsers. A customer-facing device still needs browser or operating system kiosk controls for physical lockdown.

## Recipes and demand

The initial seed in `app/src/catalog.ts` reflects the 29 products visible on the [Primos Lanches iFood listing](https://www.ifood.com.br/delivery/rio-de-janeiro-rj/primos-lanches-jardim-america/f604a833-2ba6-40d9-addf-8fe9f2cb5c1d) on 2026-12-16. This is a manual snapshot. It has no automatic price sync or iFood order intake. Each channel starts with the same base prices. Published overrides apply locally.

Open **Pedidos → Novo pedido**. On wide screens the menu stays on the left. On phones, switch between **Cardápio**, **Dados** and **Pedido**. Use **Dados** to select the channel and order type, identify the customer or table, and enter delivery details. Channel selection applies the corresponding local prices. Orders from external channels still require manual entry.

The menu opens on **Mais pedidos**, the products found in most orders of the last 30 days, with all others below. A product with one choice left to make, such as the flavour of a can or the filling of a hot dog, shows its options beside it: one tap adds it already chosen. Pizzas show **Meio a meio** the same way. The product itself can still be tapped to choose later. The search accepts partial words, initials and flavours: "bat gr", "xd" or "coca". When nothing matches it tries the singular, skipped letters and then a misspelt word ("cheder"). "2x coca" adds two. **Duplicar** adds one more unit with the same choices and note, to change on its own. **Combinações**, above Mais pedidos, adds several items with their choices and notes in one tap. See [Combinations](#combinations). On a computer, press `/` to search, Enter to add the first result and Ctrl+Enter for the main button.

For deliveries, type the phone with DDD first. A saved profile for that number shows **Usar cadastro**, which fills the name and the first saved address. Saved addresses appear as rows under the phone, each with its map pin when one was saved. Tap one, or **Outro endereço** to type a new one. When the phone has no profile, **Salvar cliente para os próximos pedidos** saves the name, phone and address with the order. A new address for a linked customer offers **Adicionar este endereço ao cadastro**, with **Casa**, **Trabalho** or a custom name. A changed reference or pin offers to update the saved address. Saving happens in the same transaction as the order, so a failed order saves nothing. **Buscar cliente** opens the full customer book, including on Caixa and Delivery screens.

Search or select a category. Tap a product, fill in required choices, then set extras, removals and a kitchen note of up to 140 characters. Use **+ Outra versão** for a separate configuration. Use the quantity controls for identical units. When one of several is different, **Separar 1** takes a single unit out to be changed on its own. **Voltar ao padrão** clears removals, add-ons and the note, and keeps required choices such as flavours. **Desfazer** restores the most recently removed line, including its choices and notes, or what an item had before **Voltar ao padrão**.

Pizza flavours are buttons: one tap for **Inteira**, or one per half for **Meio a meio**. Medium pizzas default to no drink. The two larger sizes require an explicit drink selection. Pizza additions are charged per half. The whole pizza uses two of the ten available applications.

Review **Pedido** and the total including any delivery fee. **Completar item** opens the first unfinished item. **Revisar entrega** returns to delivery details. For a delivery, **Continuar** opens **Recebimento** (Dinheiro with troco, Pix, Cartão or Já pago) as the last step. For counter, table and pickup orders, whoever runs the open drawer sees a green **Pagar**, which saves the order and opens its payment in the Caixa. **Adicionar à fila** (**Falta pagar**) saves it to be paid later. Everyone else, and deliveries, use **Adicionar à fila**. Closing the workspace keeps the draft in memory for this page, and the button reads **Continuar pedido**. During a disconnect, wait for the server to reconnect before sending. Reloading the page loses an unsent draft.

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

Open **Ingredientes da fila** to see units, grams and portions. A portion is one serving or application when no weight was listed. Pizza portions refer to half of a specific size. Cozinha counts unfinished preparation once per order line across stations. A station filter or KDS limits demand to its stations. On a KDS with several, choose one in the list to pick its summary ingredients. Embalagem beside other stations adds only its own items. Embalagem keeps the full contents for checking until packing finishes. Chapa shows individual and total patty counts. Legacy lines without snapshots use estimates when recognized. Free-text notes do not change totals. The live demand display never deducts inventory. Tracked ingredients are posted separately at packing completion.

## Pedidos and Cozinha

On a general board, use **Pedidos** to create orders, search by number, name or table, and filter by status. Ready orders appear first. Expand **Detalhes** to check items and notes. Station progress is read-only here. Use **Finalizar pedido** at handoff once the order is ready and paid.

Use **Cozinha** to start and finish individual station tickets. Station counts include blocked packing tickets. The workload indicator compares unblocked tasks, including work in progress. Available tickets appear by earliest deadline, followed by blocked packing. A single order may have several tickets. The displayed age starts at order entry.

**Som** plays two short notes when a ticket the station can work on joins the queue. It starts on for dedicated station screens and off in **Cozinha**, and each screen remembers its own choice. Browsers block sound until the first tap after the page loads, so the button shows **Tocar para ativar o som** until then. Cozinha sounds only for the station being shown. Embalagem sounds when the other stations finish. Edits to a ticket already in the queue are silent. Set the volume on the tablet.

Both tabs share the same device permissions. Set up a separate KDS for server-enforced station restrictions.

## Caixa

Payment methods, machines, fees, split payments, deposits, Fiado and Cortesia: [Payments](payments.md).

1. Sign in as a cashier or manager. In **Caixa**, enter the actual opening float under **Fundo inicial** and choose **Abrir caixa**. When the last shift recorded the cash it left, that amount shows beside the count with any **Falta** or **Sobra**. There is one shared drawer. The employee who opened it and any manager can register receipts. Each receipt shows who registered the payment. Logging out leaves the drawer open.
2. In **Pedidos**, tap **Receber** or select an unpaid order in **Caixa**. The server calculates the outstanding balance from the saved total and net active receipts. Enter the cash tendered for **Dinheiro** and check **Troco**, or **Falta** when it is not enough. Change of R$ 200 or more asks for a confirmation. For **Pix** or **Cartão**, confirm the external payment yourself first. Registration is manual. Each checkout collects the full outstanding balance. There is no arbitrary split tender, payment processing, bank verification, fiscal receipt or automatic refund.
3. Record the full amount once, before or after prep. Hand off the order in **Pedidos** when it is ready and paid. Existing completed orders retain their original history. No payments are inferred from old orders.
   If the connection drops while registering, the screen shows the operation as unconfirmed. Do not charge again. **Verificar agora** asks the server whether it was recorded. If it was not, **Registrar agora** sends the same operation, which can never be recorded twice, and **Descartar** drops it. The notice survives a page refresh in the same tab. If another screen receives the order first, the form says so and stops.
4. At shift end, choose **Fechar caixa**. **Fica para o próximo turno** lists courier settlements, deliveries on the road and unpaid orders; it does not block closing. Enter the physical count, tap **Conferir valor**, then **Confirmar fechamento** or **Corrigir valor**. A payment recorded on another screen meanwhile keeps the typed amount and asks for another check. The expected cash and any **Falta** or **Sobra** appear only after closing, so the count is not adjusted to match. The Caixa then asks for the reason and for the cash that stays in the drawer (**Fica na gaveta**). Both are optional, are recorded once and move no money. **Completar fechamento** opens them again. Employees who cannot see every shift do not see the expected cash while the shift is open, though the receipts still add up to it. Expected cash equals the opening float plus net cash sales after change and deposits, less withdrawals. Pix and card receipts appear separately. A manager can close another employee’s drawer. Unpaid orders remain available for the next shift.
5. The screen shows the current or most recent applicable shift. Previous shifts and payments stay in PostgreSQL. Demo reset is unavailable after the first drawer opens. Use a disposable database for repeatable checkout exercises.

Use fictional accounts, credentials and orders for HTTP tests. When offline, sign out to clear the local tab. A failed logout request can leave the server session valid until expiry or account revocation.

## Cashier corrections and history

- In **Caixa**, managers can choose **Sangria ou suprimento** during an open shift. **Sangria** removes physical cash and **Suprimento** adds float. Enter a positive amount, tap a common reason or type one, check the projected balance and confirm. Neither changes sales.
- Choose **Estornar** beside an active receipt to reverse its full amount. Check the order number, payment method and reason. The original remains visible alongside the manager and reversal time. Any actual refund must be handled separately. The system rejects a withdrawal or cash reversal that would leave a negative expected balance.
- When only the method was wrong, open the receipt and choose **Corrigir forma de pagamento**. Choose the correct method, for cash check the change, and give a reason. The old receipt stays reversed and linked to the new one, which keeps the amount and original date. The order stays paid, also after handoff. It needs the same permission as **Estornar** and an open shift, and is not available after a refund.
- Before handoff, reversal returns the order to **A receber**. The drawer owner or any manager can record the correct payment. A reversal after handoff leaves the completed order final and prevents another payment. Corrections cannot change closed shifts.
- **Histórico de turnos** shows closed shifts newest first. Cashiers see shifts they opened and managers see all shifts. Filter by days, **Com diferença** and, for managers, **Aberto por**. Select a shift to inspect the opening float, net totals by method, cash adjustments, counted amount, difference and receipts. **Imprimir fechamento** prints the summary again, and each receipt has **Imprimir comprovante**, both through the browser's print dialog. Use **Carregar anteriores** for older shifts.

## Manager panel

On a general board, the navigation bar keeps **Pedidos**, **Cozinha**, **Entregas** and **Caixa** together, subject to permissions. With up to four screens, all are on the bar. Wide screens also show **Pedidos online** and **WhatsApp** when available. **Mais** groups the remaining screens by subject. Escape closes the list and returns keyboard focus to **Mais**.

**Pedidos online** counts orders awaiting a response. With live WhatsApp enabled, **WhatsApp** counts the conversations in **Precisam da equipe**. A conversation counts once even if several messages need attention. **Mais** adds up only the channels inside it. Open it for the individual counts. The numbers disappear at zero or when the connection drops. Above 99, the bar shows **99+** and screen readers still get the exact counts.

As a manager, select **Mais → Administração → Gestão**. It opens on a page with the day's numbers and every section you may use, grouped by subject. Open one, then go back with the **‹** button at its top left. On a phone, choose the subject first. **Loja online** has a first page of its own. Staff accounts, registered devices and menu publishing have separate controls. The menu editor still requires a manager connecting from loopback.

- **Hoje** shows daily sales by tender, open orders and current drawer status. **Operação agora** shows each station, which one needs help, the orders that need attention and the ready ones still waiting; tap a row to open it. Receipts count on their original payment date in America/Sao_Paulo. Reversed receipts are excluded. Drawer float, deposits and withdrawals affect expected physical cash only. The dashboard updates with live order snapshots.
- **Tempos** splits each station's time into **Fila** (until Iniciar preparo), **Preparo** (until Pronto) and **Total**, next to the period before. Embalagem's queue starts once the other stations are ready. When both taps come within 15 seconds the ticket has only a total. **Cozinha cheia no prazo** says whether a station's open orders are added to new deadlines: it needs 20 measured tickets in 28 days, under 30 % unusable and under 30 % marked ready in bursts.
- **Turnos** opens read-only statements for the active drawer and closed shifts. Use **Caixa** for corrections.
- **Equipe** creates accounts, changes roles, resets passwords, disables accounts and reactivates them with a new password. For creation, reset or reactivation, enter 8–128 characters in **Nova senha** or tap **Gerar senha aleatória** to generate an editable password. Leaving the field blank generates one on confirmation. Share generated passwords privately before closing the result. A change to an existing account signs it out across devices. Another manager must edit your account. The server CLI remains available for recovery. For a role with **Registrar as próprias entregas** and without **Ver pedidos e clientes**, the same form also registers the entregador, or links one already in **Entregas → Entregadores**.
- **Dispositivos** lists registered browsers and unexpired sessions, including tabs that may have closed. Ending a session keeps the device registered. Revoking the device ends its sessions and removes its assignment. Staff can register it again by signing in. Disable the account to block future logins. Rename a screen to identify its location. Use another screen to revoke the current device.
- **Estações** creates, renames, orders and archives kitchen stations, with **Gerenciar estações**. Each row shows the products, screens and open orders using it. A station in use cannot be archived: first move its products in **Cardápio**, take it off its screens in **Dispositivos** (**Alterar estações**, or revoke a screen that shows only it) and finish its orders. Archiving removes it from printers and ingredient summaries and keeps its history. A new or reactivated station is added to every printer that already served all the others; **Nenhuma impressora** marks one that would not print. The name must be unique, archived stations included. Embalagem can be renamed, always comes last and cannot be archived.
  - **Como a cozinha recebe os pedidos** chooses between **Telas** and **Só comandas**, for a kitchen without KDS. On **Só comandas** nobody marks each station: **Pronto**, in Pedidos or Entregas, finishes the whole order. **Receber e finalizar**, **Finalizar pedido** and **Registrar saída** also work before it. Ingredients still leave the stock and payment is still required. The packing slip prints with the kitchen slips. A slip that fails or is uncertain shows in Pedidos and Entregas with **Imprimir de novo**. Below the choice, a warning lists stations without a printer that puts slips on paper. Tempos does not measure the stations, and open orders add nothing to new deadlines.
- **Diagnóstico** opens for roles that manage devices, printers or data, and shows each only its own part. Every warning has a button to the section that fixes it, and Hoje → Operação agora shows the warning count. It refreshes every 15 seconds while open. With store.publish it also shows the local storefront and tunnel, independently of whether orders are open. With settings.manage it shows Mercado Pago configuration only, without contacting the provider.
  - A screen is **Ativo** while it is connected and confirms the server's signal, sent about every 30 seconds. After 75 seconds without one it is **Desconectado**, and after 24 hours **Inativo**. **Revogados** lists the last ten revocations. Only KDS screens, the Totem and signed-in Caixa or Delivery terminals raise a warning. Times survive a restart to within ten minutes.
  - **Último envio concluído** means the last slip was handed to the printer, not that paper came out. A network or server printer is not contacted between slips, so a fault appears with the next slip and clears with the next good one. A printer on another computer also shows as unavailable while that computer is off.
  - The disk warning starts below 5 GB free on the disk holding Primos' data folder.
- **Registro** shows the 50 most recent access changes with actor, target and time. Terminal commands are labeled by source because they have no signed-in operator. Earlier actions are not backfilled.

## Online store

**Pedidos online** receives what customers send from the restaurant's own store, and **Gestão → Loja online** configures it. It starts off. An online order enters Pedidos, Cozinha and Caixa only after someone accepts it. [Guide](online-ordering.md).

## Delivery and entregadores

1. A manager opens **Entregas → Entregadores** to register couriers and mark them available or unavailable. A courier who uses the phone screen is registered with the account in **Gestão → Equipe**; register here only those without a login. **Login no celular** lists the courier accounts not linked yet. A courier with an assignment or outstanding attempt must finish, return or transfer the assignment first.
2. Tap **Nova entrega** in **Entregas**, which starts as a phone delivery and returns to the queue after saving, or choose **Entrega** under **Tipo** in **Pedidos → Novo pedido → Dados**. Enter the phone, address, optional landmark, fee, travel minutes (**Trajeto**) and payment arrangement. The initial default is 45 minutes. Published area settings replace the manual fee and time controls. The server adds the fee to the priced items. The preparation deadline comes from the slowest product's **Preparo (min)** in Cardápio, or 20 minutes when no product has one. The arrival estimate is that deadline plus the travel minutes. For cash at the door, leave **Troco para** blank for exact cash.

   Under **Recebimento**, choose **Dinheiro**, **Pix** or **Cartão** na entrega, or **Já pago** when the customer already paid (Pix online, or in person at the counter). New orders start with no choice and cannot be sent without one. **Já pago** asks **Pago com**: Pix or card can be recorded by anyone who takes orders, including the Delivery terminal. Check the receipt first, because no bank transaction is verified. Cash needs drawer permission (cash.operate on the shift's own operator, or cash.allShifts). On the Delivery terminal cash.operate is enough, whoever opened the drawer. Enter **Valor recebido** to see the change. The receipt goes into the open Caixa shift in the same transaction as the order, recorded by the signed-in employee. If no shift is open, the order is refused. To undo it, reverse the receipt in Caixa. The old **No caixa** choice (pay at Caixa before departure) appears only when editing orders placed with it.
3. An attendant, cashier or manager assigns a courier in **Entregas** with one tap on their name. With more than six couriers available, choose from the list and tap **Atribuir**. **Desfazer**, beside the message, takes the choice back. Before departure, **Mais** has **Reatribuir** and **Tirar entregador**, which leaves the order without a courier. **Registrar saída** requires completed packing and, for prepayment, a receipt in **Caixa**. Kitchen and KDS screens do not receive the delivery contact fields. When a courier has two or more packed orders, **Registrar saída de todos** sends them together and records the **Troco levado** typed on each cash order. The list is grouped by what comes next, from **Sem entregador** to **Para acerto**. Each order shows the minutes left, in amber from 5 minutes and in red when late, and **atrasados** at the top lists only the late ones. **Pronto há** says how long a packed order has waited, in amber after 5 minutes without a courier or 10 waiting to leave. **Mais** on an order has the customer's phone, **Editar pedido**, **Imprimir entrega**, **Reatribuir**, the history and **Cancelar pedido**. A departure recorded by mistake is taken back with **Desfazer**, beside the message right after it, or with **Mais → Desfazer saída** while the order is on the road. The order returns to **Prontos para sair** with the same courier, both steps stay in the history, and the change taken must be confirmed again. A customer or iFood may already have been told of the departure, and a printed slip is not called back.
4. Confirm delivery on site from the courier's report. A prepaid order closes immediately. For a failed attempt tap a common reason or type one, then record the physical return and reason. Returned orders remain available for another assignment. There is no automatic cancellation or refund.
5. For cash on delivery confirm the actual tender and change. **Entregadores** groups outstanding amounts by courier and method. Under **Para acerto**, use **Acertar no caixa**. The drawer owner or a manager verifies net cash or external payment evidence, then confirms once. This posts the receipt and completes the order together. The shift statement groups settlements by courier. Sales use the settlement date. Until settlement, the collection stays outside the recorded drawer balance and can carry into another shift.

6. On a dedicated **Delivery** screen, **Receber** on a prepaid delivery and **Acertar** under **Para acerto** or **Entregadores** open the same payment and settlement forms in place, without the Caixa. Any employee whose role has **Operar o próprio caixa** can record there into the drawer opened at the front, and each receipt keeps who recorded it. Opening, closing, sangria, suprimento, reversals and refunds stay in the Caixa. Counter sales cannot be received there. There is still one drawer and one count at closing, so cash taken at the Delivery desk must reach that drawer before it closes.

**Abrir rota no mapa** in **Minhas entregas** opens Google Maps with the way from the phone to the delivery, for a motorcycle. It uses the point marked in the order, or the address when there is none. Google gets that place, never the customer's name, phone or order. It needs internet, and is not shown after a failed attempt.

### Recording without signal

In **Minhas entregas** a courier records **Registrar entrega**, **Tentativa falhou** and **Registrar retorno** with or without signal. **Registros neste telefone** shows each one:

- **Aguardando envio**: kept on the phone. The restaurant does not know yet. It is sent when the signal returns, or with **Tentar enviar agora**. Reloading or closing the browser does not lose it.
- **Enviando…**: on its way.
- **Confirmado**: recorded by the restaurant. The last five stay listed for up to 12 hours.
- **Conflito**: not recorded, because the delivery was reassigned, canceled or changed meanwhile, or the amount no longer covers it. Tell the restaurant, then tap **Já avisei**.

A record sent late counts from when the courier confirmed it, in the history, in **Tempos** and for the day of their pay. It never counts from before the departure. When that day is in a month already closed in Financeiro, it counts from when it arrived.

If the session ended, the sign-in screen says how many records wait. Sign in with the same account to send them. Another courier on the same phone neither sees nor sends them. After a phone is revoked and approved again, older unsent records are only shown, never sent. Clearing the browser's data deletes unsent records.

The phone keeps order numbers, amounts, reasons and states, never the customer's name, phone or address. After a reload without signal those return with the connection.

Change is assumed to come from the courier's own float. If cash leaves the drawer to fund change, record and reconcile that movement separately. Dispatch is manual on restaurant devices. No remote driver app, GPS tracking, payment processing or third-party delivery connection is included. Use fictional contact details in HTTP tests.

## Menu management

The API imports the initial catalog once on startup. You can also run `npm run db:menu` before startup. Rerunning the importer preserves published revisions. The demo reset uses the original sample orders and does not reset the menu.

1. Open the loopback URL on the server PC using a general board. Select **Cardápio**. Only managers on general boards connecting from loopback can publish. Keep the API and Vite proxy private.
2. Search for a product or choose **Novo produto**. Edit the category, availability, base price, prep time, main station and recipe. Use **Preços por canal** to override the base. Option charges are added to that base. Expand existing groups to edit option prices. Prep times are informational.
3. Check the price preview and choose **Publicar alterações**. Each publication writes a complete PostgreSQL revision with its timestamp and publishing device. Connected screens refresh through SSE. Open carts require review before submission. Archived and sold-out products stay in the editor and disappear from order entry. Accepted orders retain their prices, portions and routing.

### Changing many products and using a spreadsheet

**Selecionar** marks several products, also across searches. **Alterar** sets the category, station or availability, or adjusts prices by percentage, by an amount in R$ or to a fixed base price. A percentage or amount applies to the base price, channel prices, options and add-ons you choose; options and add-ons at R$ 0,00 stay free. Option prices by channel change only when both **Preços por canal** and **Opções** or **Adicionais** are chosen. **Conferir alterações** lists every affected product with old and new values, including products that change only because they share a linked group. Everything is published as one version.

**Planilha** downloads the menu or an empty template in XLSX or CSV, and imports either. One table holds a row per product, option and add-on:

- Rows match by **Código** and **Código do produto** only. A row without a code is new, and one whose name already exists is refused.
- Missing rows and empty cells change nothing. Write `remover` in a channel price, of a product or an option, or in **Preparo (min)** to erase it.
- **Preço da opção** is the normal price. **Preço da opção iFood** and the other channels hold only what differs from it.
- New products get a one-item recipe with their own name and stay archived. Complete the recipe and make them available in Cardápio.
- Recipes, group names and the fee per extra unit are not in the file.
- **Versão** records the menu the file came from. A cell you did not edit never undoes a later change. One edited in both places is reported.
- The review separates new products, changes, products changed by a link, unchanged rows and problems with their line. Any problem blocks the whole file, and nothing is saved before **Publicar**.

Files can have up to 2 MB and 20,000 rows. Paste values instead of formulas, and save old XLS files as XLSX.

### Choices and station routing

- **Grupo de opções** creates a named group. Set minimum zero for an optional group. Set maximum one for a single choice with an optional default. Higher maximums allow multiple distinct selections by default. Use **Adicionais por quantidade** for separate extras with a shared limit or half-pizza placement.
- For singles and doubles, link the same patty group with **Usar de outro produto → Vincular**. In **Cardápio → Grupos → Editar grupo**, select each burger, enable **Permitir repetir e misturar opções neste produto**, and set **Quantidade inclusa**, **Máximo total** and **Preço por unidade extra**. Switch between burgers to set their quantities and fees, then publish together. Option names and recipes stay linked. **Mesmo preço das opções em todos** copies the selected burger’s option prices only.
- Set **Opção padrão** on each product to preselect the included quantity on new items. For example, **Hambúrguer** starts a single with one beef patty and a double with two. Choose **Nenhuma** to require a manual choice. A sold-out default leaves the quantity group empty. Use **− / +** to substitute, mix or add units. Changing the default preserves the choices saved on existing orders.
- For a double with two included and a maximum of three, a third patty costs the fixed fee. Set the standard option to R$ 0 and premium options to their upgrade price per patty, including the first two. If the base recipe already contains the patties, move them into the option recipes to avoid counting them twice. Review any separate **Carne** add-on so it cannot bypass the group limit.
- **Preços por canal**, above the options of a group or the add-ons, switches the prices shown to one channel. Type only what differs there: an empty field charges the normal price, shown in grey. A channel price stays as it is when the normal price changes. Orders take the price of their channel, for each half, size, add-on and combo item. The fee per extra unit is the same in every channel.
- Expand **Receita e destino** to assign an option to a station and enter its ingredient quantities and units. Ingredients can have their own destinations. Removing a routed ingredient removes that work unless the station is still needed elsewhere.
- **Estações adicionais fixas** always receive a ticket. Selected options, extras and components add destinations as needed. Each station gets one ticket per order. Stations prepare in parallel. Embalagem joins orders with two or more stations and waits for all of them. A combo made entirely by one station skips it.

### Combinations

Cards under **Combinações** in Novo pedido add existing products or combos, with their choices and notes. Each item becomes a normal order line: change it, use **Duplicar** or remove it before sending. Prices always come from the current menu and channel. There is no discount, and the kitchen gets the same tickets as when the items are entered one by one. For a price of its own, publish a combo in Cardápio.

- **Pinned:** whoever may edit the menu enters the items, taps **Fixar combinação** below them and gives it a name. **Organizar** changes the order and names or removes a card. Up to 6, shared by every screen. Notes are pinned too, so do not include a customer's name.
- **Suggested:** up to 3 in the places left, for an exact combination found in at least 5 orders in the last 30 days. Whole orders of two or more items count, as do single items with choices. Items with a note and canceled orders do not count, nor does what the menu already adds in one tap, such as a can with its flavour.

A pinned card names what is out and adds the rest. Items with a sold-out or changed option show **Confira**. Suggestions with anything out are hidden. Other screens show a new pin after they close Novo pedido or reload.

### Combos

**Embalagem para levar e entrega** lists what one unit takes to leave the restaurant, such as a pizza box. Open the same item in **Estoque** with its balance, minimum and cost. Pickups and deliveries take it, and orders eaten in do not. Without a balance, the product can be sold only to eat in. When a table takes leftovers home, open the order in **Pedidos** and use **Embalar sobras**.

Choose **Novo combo**, set a selling price and select individual products in **Itens do combo**. Adjust quantities and publish. The default assembly station is Embalagem. Components keep their own preparation routes. A sold-out or archived component hides the combo from new orders until it becomes available again.

The combo price includes each component’s least expensive required choices. Upgrades and extras are charged per included unit. Two identical units share the same choices. Use separate order lines for different versions of a combo. Combos cannot contain other combos. Changes never rewrite an accepted order.

## Corrections and refunds

Tap **Editar pedido** on the order in **Pedidos** or **Entregas**, or select the order in **Caixa**. Paid orders and deliveries outside the payment queue appear under **Outros pedidos em andamento**. Dedicated Caixa and Delivery screens use the same cart as the general board. Change items, quantities, customizations and kitchen notes. Check current menu prices and options, review the new total and enter a reason.

Open **Dados** to edit the name or table, phone, delivery address, reference, fee and payment arrangement. **Ver pedido original** shows the saved items. Contact edits apply to this order only and preserve the linked profile. A changed address uses current delivery areas. Confirm the area and adjust **Taxa de entrega** for this order if necessary. The original arrival time stays in place unless staff select **Atualizar previsão** after changing the destination, which counts the travel minutes from the preparation deadline. Adding items, more units or different options moves the preparation deadline to the added items' Preparo time from the moment of saving, if that is later, and delays an agreed arrival by the same amount. The review shows both changes. Changes to details alone keep food prices, stock reservations and kitchen progress unchanged.

For unpaid orders, **Forma de pagamento** preselects the method at checkout. It does not register a payment. For collection on delivery, choose **Recebimento** and check **Troco para** for cash. To correct an existing receipt, a manager must use the general board or Caixa during the original open shift, with the same total and no previous refund. Confirm the actual method before saving. The original receipt is reversed and the replacement retains the original payment date. For cash, enter the amount received and verify the change. No bank transaction runs.

Cashiers and attendants can edit new unpaid orders. Managers can also edit paid, preparing and ready orders before handoff or departure, including after a recorded return. Changing items on a ready order sends it back to **Em preparo**. Changed stations and packing must confirm again before handoff or dispatch. Check the revised ticket against the food already prepared. Stock reservations cover only requirements above prior consumption. Record any extra ingredients discarded during a remake separately in Estoque.

For an addition, open the ticket in **Pedidos → Editar pedido**, add items or increase quantities, then choose **Revisar correção**. Check **Já recebido** and **Saldo a receber**, enter the reason and save. A pure addition preserves the accepted subtotal, prices only the added units from the current menu and sends each station only its unfinished quantities. A changed recipe or note requires a fresh check. Original items remain on the sale.

For example, adding R$ 10 to a R$ 40 order paid by Pix leaves R$ 10 to collect. Choose **Receber** or, when ready at the counter, **Receber e finalizar**. Caixa records the R$ 10 in the open shift using the selected method and preserves the R$ 40 receipt in its original shift. Handoff and prepaid dispatch require full payment. Each reversal affects only that receipt. Method replacement requires one fully covering receipt.

Only a decrease below the net amount collected needs a manual refund. Confirm the actual amounts shown for each method before saving. Refunds use the newest active receipts first and record each affected receipt separately. Use Caixa or the general board for changes requiring refunds. Dedicated Delivery devices can edit deliveries only and cannot refund.

Managers can **Cancelar pedido** before handoff or departure, including after a recorded return. Record the reason and confirm any full refund. For partial or full refunds after handoff, use **Pedidos → Histórico → Detalhes → Reembolsar**. Confirm the actual return of funds separately before recording it. No bank transaction runs. Refunds use the original tender, reduce sales on the refund date and appear in the current open drawer. They cannot exceed the remaining receipt or cash balance. Review the original payment and any manual refunds under **Caixa**. A refunded receipt cannot also be reversed.

## Delivery areas

On a general board, a manager opens **Entregas → Áreas**. Save the store fee and travel minutes (**Trajeto**), which are added to each order's preparation time. Until the first publication the original manual fee and time fields remain available. Use **Nova área**, enter a name and tap at least three points in order around the perimeter. Leave either override empty to use the corresponding store default. The boundary closes automatically.

Drag a numbered point to move it, or select it on the map and tap the new position or enter coordinates. With a keyboard, use Tab to focus a visible point and Enter or Space to select it. Double-click or double-tap a numbered point to remove it. You can also select it and choose **Remover ponto**. **Desfazer** below the map restores a removed point in its original position.

With no point selected, drag a **+** to insert and position a new point between its neighbors in one gesture. Release to place it. A tap on the **+** inserts at the midpoint, and a tap on the line inserts at the tapped location. Tap away from the boundary to append a point. Zoom in for closely spaced points. **Desfazer** reverses one edit, including a whole drag. Save to publish the boundary.

Tap a colored area or choose it from the list to edit it. Use the list for overlapping or disabled areas. Drag to pan and pinch to zoom, or use the arrows and **+** and **−** controls. **Enquadrar** brings the current boundary, active areas or delivery pin back into view. To retire an area, uncheck **Disponível para entregas** and save. Older orders keep their fee, area name and promised time.

### Offline maps, house numbers and delivery entrances

In **Pedidos**, **Caixa** or **Delivery**, choose the street and locality, then enter **Número** (for example, **12A**) or tap **Sem número**. Keep apartment details in **Complemento** and directions in **Referência**. House numbers appear from zoom 17 where available. An estimate uses a mapped number range and still needs confirmation. The December 2026 extract has just one mapped number among 75 Jardim América street entries.

The map shows a short preview once there is a pin. To move the pin without changing the selected street, tap **Corrigir no mapa**, mark the gate and tap **Confirmar ponto**. CEP appears when it can place an estimated number. Check the fee and time. For a numbered address with a district and city, open **Salvar ou corrigir entrada** and name the gate. Use a physical description such as **Portão azul** and omit personal details. Saving takes effect immediately, independently of submitting the order. The same name updates the location for future searches. A different name adds another choice. Unnumbered addresses can use a manual pin but cannot share a saved gate.

The on-site database stores the revision history separately from the public map tiles. Map imports keep these records. Staff can find saved gates by the same street, district, municipality and number. Previously accepted orders keep their own locations.

In **Novo pedido → Dados** or **Editar pedido → Dados**, type at least three characters in **Endereço**. Add a neighborhood or municipality for common names. Select a result to center the pin. A number can be entered separately or after a comma. Exact house points are sparse. A street match is approximate, so check the pin, number, complement and reference before choosing **Confirmar ponto**.

Without a chosen street, tap **Marcar no mapa**, then tap the map, move the pin, or use **Usar coordenadas** to look up the closest named road within 120 m. Tagged numbers within 15 m may be suggested. The selected coordinates stay where you marked them. Changing the street clears the previous point. For an unmapped destination, enter the address manually and use **Remover ponto** under **Corrigir no mapa** if needed. Choose an area or the store default when the point falls outside all active areas. Review overlaps, fee, ETA and cash change before saving. Repeating the same delivery address reuses its saved point and applies current fees. Historical orders and customer profiles are independent.

**CEP** is optional, sits beside **Número** and is saved in the address text. When an order is saved with a street, a house number and a confirmed pin, that position is remembered on the restaurant server. The next order to the same number starts there, labeled **Posição de um pedido anterior**. Gates saved by staff take priority.

#### Google Maps fallback for missing house numbers

Off by default. To turn it on, open **Gestão → Integrações → Google Maps (demonstração)** on the server PC and save a Google Maps Platform key with the Geocoding API enabled. The key and the daily limit apply at once, without a restart.

When staff choose a street and enter a number the offline map lacks (or only estimates), or no CEP is known for it, the server asks Google for that address. An empty **CEP** field is filled from Google or from the newest earlier order to that number. A CEP typed by staff is kept. When the offline map already has the number, its pin stays and only the CEP comes from Google. It sends the street, number, neighborhood, city and CEP only. A result is used only if Google returns that exact number on that street within 3 km. Staff see **Posição do Google Maps (online, demonstração)** and still confirm the pin. Once the order is saved, the position is remembered like any other confirmed delivery. Lookups stop for the day at the limit (300 by default), and without internet the local result stays. Each answer is kept in memory for a day, so the same address is asked once. With the key set, a manager with **Gerenciar áreas de entrega** can switch the lookup off and on again in **Entregas → Áreas → Números pelo Google Maps**; each change is recorded in the audit log. Google bills per request. Known limits: Google’s terms allow caching its coordinates for only 30 days and forbid showing them on a non-Google map. Primos stores them and shows them on the OpenStreetMap tiles anyway, at the owner’s request. Customer addresses typed for these lookups leave the restaurant network.

## Unfinished orders

An order being keyed in is saved on the server about half a second after each change. After a refresh, a closed browser or a restart, the same employee on the same screen sees **Pedido não finalizado** with **Continuar pedido** and **Descartar**. Other employees and other screens never see it. A draft holds no stock, reaches no kitchen screen and expires 12 hours after its last change.

Continuing checks the order against today's menu. Unavailable products are left out and listed, and changed options, prices and delivery fees are marked on the order. An order open in one browser tab is not offered in another.

**Envio não confirmado** means the server did not answer. The items stay locked: tap **Tentar novamente**. The same order is never saved twice.

## Customers and repeat orders

On general boards, use **Pedidos → Clientes** or **Novo pedido → Dados → Buscar cliente**. Search by name or phone, create a profile, and add up to twelve named addresses. One normalized phone number identifies one profile. Choose the appropriate address and tap **Usar no pedido**. Staff can still enter an unlinked sale. Caixa and Delivery terminals can open the customer directory too. KDS, Totem and kitchen roles cannot.

Tap **Repetir** on a previous order to bring its items into Novo pedido at current channel prices. It is offered under the phone as soon as a known number is typed, in Dados once a customer is chosen, in **Clientes → Pedidos anteriores** and in **Histórico**. Novo pedido offers the last two different orders, plus the one made most often in the last 30, each with its changes, what is no longer available and the new price when it moved. When several people share the number, nothing is offered until one is chosen in **Quem está pedindo?**. Unavailable products are left out and named, and lines whose options changed show **Confira**. Check them and the address shown, then submit as a new order. The previous payment, deadlines and courier are never copied. Existing orders keep their original name and address after profile edits. Earlier unlinked sales can be repeated from **Pedidos → Histórico**. Choose a profile in Dados. Names alone never link records.

Profiles, segments, points and offers have their own guides: [customers](crm.md), [loyalty](loyalty.md), [promotions](promotions.md) and [campaigns](campaigns.md). While none is on, Novo pedido looks and works as described here. With one on, **Benefícios** appears under the items, and in the Caixa for orders not paid yet.

## Inventory

Managers on general boards open **Estoque**. No opening balances or suppliers are created for you.

- **Saldos → Novo ingrediente** starts tracking an ingredient. Choose a recipe entry or match its name and unit exactly. Accents, case and repeated spaces are normalized. Grams, milliliters, units and portions are distinct. Enter the physical amount including any committed units, minimum and cost in reais per unit (up to six decimal places). **Digitar em** switches between g and kg, or ml and L, in every form. Balances always stay in g and ml. Unregistered ingredients do not block sales. Check the restaurant's portions before enabling control.
- Existing new and preparing orders with saved recipe quantities are reserved on registration. Orders without recipe snapshots are not estimated for stock. Acceptance reserves the actual selected recipe, including extras, removals and combo quantities. Corrections apply only the difference. Cancellation before packing releases reservations. Confirm any ingredients already discarded under **Movimentar → Desperdício**.
- Completing the last kitchen ticket converts reservations to consumption once. Refunds leave that consumption intact. When cancelling an order that is already **Pronto**, **Devolver ao estoque** lists each item with a counter. Mark only units that went back unused, such as closed drinks, and their recipe ingredients return as **Devolução de pedido** movements. Prepared food that was discarded stays consumed. Returns never exceed what the order consumed. For anything else, record a separate adjustment. Count shortfalls can leave negative availability. Replenish or resolve outstanding orders. The server blocks reservations that exceed free stock. Selling screens update automatically without changing published menu availability.
- With **Gerenciar compras**, **Nova compra** and **Comprar** open Financeiro → Compras, the only place where you create purchases. With **Gerenciar fornecedores**, suppliers are edited in Financeiro too. Roles with only **Gerenciar o estoque** use the short forms here: **Fornecedores → Novo fornecedor**, then **Compras → Nova compra** records a purchase by ingredient. Use **Receber compra** for partial or complete deliveries. The received quantity increases physical stock and updates weighted average unit cost. Canceling an open balance preserves earlier receipts. This does not post payments in Caixa.
- Use **Movimentar** for waste, spoilage and manual adjustments. Losses have buttons for the usual reasons. **Contar** shows the discrepancy before confirmation and needs no reason. If an order changes the balance while you count, it asks you to check and keeps what you typed. **Movimentos** filters the ledger by ingredient and event, including expected and actual counts, reasons and order or purchase references. Low stock means free quantity at or below the configured minimum.
- **Custos** lists products from the lowest margin up, and those without a complete cost under **Sem custo**. Tap one to see its ingredients and try other options. It estimates cost and margin at menu base prices using the chosen options. Missing ingredient costs, zero included, are listed and suppress margin. Each option shows what it adds to the price and to the cost. **Simular preço** tries another price without saving anything. Labor, taxes, fees and overhead are excluded.

### Counting the whole stock

1. **Estoque → Contagem → Começar contagem**. Several phones can fill the same count, and you can stop and return later.
2. Type each quantity, including reserved units. It is saved when you leave the field; the keyboard's next key goes to the next ingredient. **Falta contar** lists what is missing.
3. **Conferir diferenças** shows what was expected, the difference and its value. The expected balance is hidden until then.
4. **Aplicar contagem** corrects the balances at once. Until then nothing moves. Ingredients nobody counted stay as they are.

Service can go on. Each line remembers the balance of the moment it was counted, so an order finished later is not taken for a loss. If someone also uses **Contar** in Saldos for the same ingredient, the review asks you to take it off the list or count it again.

### Losses recorded by the kitchen

**Cozinha → Perdas**: choose the ingredient, type the quantity and tap the reason. It shows balances but no costs, and needs **Registrar perdas**, which roles that record batches already have. Correct a mistake in **Estoque → Movimentar → Ajuste de entrada**. On a dedicated KDS, **Perdas** asks for the user and PIN of someone with that permission with each loss, as **Produção** does.

### Expiry dates

**Validade** is optional when you register an ingredient, receive goods or record a batch. Leave it empty and nothing changes. With a date, Saldos shows when it expires, in amber from three days before, and **Vencendo** filters those ingredients. Gestão → Hoje lists them under **Validade**, for accounts with `stock.manage` and `orders.view`. Primos does not know which package was opened, so it takes the oldest as used first and the quantity is an estimate. Throw expired goods away in **Movimentar → Validade / perda**, which clears the oldest date. Correct a date in **Mais → Validades**.

### Ingredients made in the restaurant

**Estoque → Produção** is for what the kitchen makes ahead, such as pizza dough, sauce or shredded chicken.

1. In **Saldos → Novo ingrediente**, register the finished ingredient, such as **Disco Gigante 45cm**, and each one it takes. A dough not made yet can start with balance and cost 0.
2. In **Produção → Nova receita**, enter how much one recipe yields and the quantity of each ingredient. A recipe can take another ingredient made here: flour makes dough, and dough makes each size of disc.
3. After each batch, tap **Produzir**, enter how many recipes were made and correct **Rendeu** to what really came out. The ingredients leave the stock and the result enters it, worth the same total. A lower yield makes each unit cost more.

- Cooks record batches in **Cozinha → Produção**, with quantities and no costs. This takes the permission **Registrar produção**, which roles that work only in the kitchen already have. Set it for others in **Gestão → Equipe**. Recipes, counts and undoing stay with **Gerenciar o estoque**. On a dedicated KDS nobody is signed in, so **Produção** asks for the cook's user and PIN with each batch, and records it in their name. Each cook sets the PIN once, in **PIN**, signed in on any general screen. Five wrong ones lock it for 15 minutes.
- Products keep using the finished ingredient, so their cost and margin follow the dough without changing Cardápio. **Custo no estoque** is the average of the batches in stock. **Custo hoje** is what a new batch would cost at the current average cost of its ingredients.
- A batch needs enough physical balance of every ingredient. Count the stock if the balance is wrong. Ingredients without a cost are named, and the cost is then partial. Labor and gas are not included.
- **Mais → Desfazer produção** corrects a batch recorded by mistake, while all of it is still free in stock. Otherwise use **Contar**. The latest 30 batches are listed, and **Movimentos** keeps them all.
- Editing a recipe changes only later batches. An ingredient used in a recipe cannot be hidden.
- In **Comprar em breve**, batches count as use of their ingredients, and what is made here gets **Produzir** instead of **Registrar compra**. In **Custos e CMV**, the **Produção** column shows value moving from ingredients to what they became. It is never an expense, and orders count the dough when they consume it.

### Shortage forecast

**Estoque → Comprar em breve** estimates when each controlled ingredient runs out and how much to buy. Gestão → Hoje shows how many may run out during the next service, for accounts with `stock.manage` and `orders.view`. The minimum-stock alert is separate and works as before. Primos never places a purchase or changes a balance from an estimate. **Registrar compra** opens the usual form with the suggested quantity, for you to check and save.

**Estoque registrado** comes from the ledger. **Estimativa** is a projection, rounded to two digits and shown as a range when busy days differ from ordinary ones. **Como foi calculado** lists the figures for each ingredient:

- **Livre** is physical stock less reservations. It is negative when accepted orders need more than there is.
- **Daily use** reads up to 28 complete service days (05:00 to 05:00) since the ingredient was registered. It adds what orders consumed, including extras, removals and combos, to waste and spoilage. An order canceled before it was ready consumed nothing. Items returned to stock are taken off the day they were consumed.
- **Unusual days:** a day above three times the ordinary day counts only up to that amount, and is listed.
- **Dia comum** is the average. **Dia forte** is a busy day: about one in ten is busier. They give the two ends of **Dura** and **Falta prevista**.
- **Closed weekdays**, those without orders more than half the time, are skipped. Today counts only what is still expected beyond what was used and reserved. After the hour when the last order usually arrives, the next service is the next open day. Projections stop at 30 days.
- **Suggested purchase** is the expected use until the coverage ends, plus the minimum, less free stock and purchases still to receive, rounded up. Choose 3, 7, 14 or 30 days under **Comprar para**, or for one ingredient inside **Como foi calculado**. When the supplier has **Entrega costuma levar** in Financeiro, those days are added and **Pedir até** shows the last day to order. With **Ingredientes fornecidos**, the suggestion comes in whole packs, such as 2 boxes of 24. The supplier is the last one you bought the ingredient from.
- **Por fornecedor** groups the suggestions into one list per supplier. **Montar compra** fills a purchase with all of it, for you to add prices and confirm.

| State | Meaning |
| --- | --- |
| Dados insuficientes | Fewer than 7 complete service days, or used on fewer than 3. No estimate; the suggestion only reaches the minimum |
| Sem consumo | Enough days and no use. No shortage date |
| Estimativa pouco confiável | The records contradict the estimate, for a reason shown on the card: negative physical balance, not in any current recipe, the same name used in recipes in another unit without control, counts and manual exits above 30% of recorded use, or use that varies too much. The first two show no projection |

Grams, milliliters, units and portions are never converted into each other. Thousands of grams and milliliters are only displayed as kg and L. Recipe ingredients without stock control and products without a recipe are listed as **Fora da previsão**. A recent recipe change, a holiday or days when the ingredient had already run out are not recognized, so check the estimate then.

## Automatic thermal printing

The queue starts with one virtual 80 mm printer named Compartilhada. The server runs it, so no browser has to stay open.

On a general screen, use **Gestão → Impressoras** as Gerente or grant the sensitive `printers.manage` permission. Holders can read and repeat financial and customer delivery slips. Print jobs, including virtual output, persist locally in PostgreSQL and its backups. Protect them as customer data. The queue list contains summaries only. Open **Ver via** to inspect a capture. A physical job shows a preview using the current layout. No fiscal document or payment is issued.

1. Start with **Testar** on Compartilhada. Check **Simulado** and **Ver via**. The virtual device sends nothing to paper.
2. For a dedicated grill printer, choose **Nova impressora**, give it a name, choose Chapa and select Comanda, Acréscimo, Correção and Cancelamento. Save and test. All active dedicated matches receive a job. With **Só comandas**, a slip whose only printers are paused waits for them for 30 minutes, and Pedidos shows **Impressora pausada**. When none match, the shared printer takes the station and event if enabled on it. Pausing a printer excludes it from new routing and holds its pending jobs, which count as a problem to check. A job that waits more than 30 minutes, on a paused printer or while the server is off, goes to **Falha** instead of coming out late. With no matching route the event generates no job. Only station events need a station selection. Conferência uses Embalagem. For orders eaten in and pickups, it shows what was typed in **Nome ou identificação**, such as "Mesa 4" or "Ana". With **Só comandas**, changing it prints a new one. Other station slips never show it. A delivery has the customer on its own slip. Every slip prints its number in the largest letters, items and notes for the kitchen in bold, and values at the right edge, with lines between the sections.
   - **Pedido** prints the whole order when the kitchen receives it, with the amount left to receive. Deliveries add the customer, phone, address and change. Every edit prints a new one marked **SUBSTITUI O PEDIDO ANTERIOR**, and a cancellation prints **CANCELADO**.
   - **Tipos de pedido** (Agora, Levar and Entrega) limits which orders a printer takes for Pedido, Comanda, Acréscimo, Correção, Cancelamento and Conferência. Receipts, refunds, departures and closings ignore it. A warning names an order type left without a printer that the others have.
   - **Comandas da cozinha → Uma por pedido** puts all stations of the printer in one slip, under the name of each. A correction or addition also comes in one slip. Embalagem then lists only its own items.
   - **Configuração pronta** sets the rules of three active printers at once: Caixa (Pedido of Agora and Levar, Comprovante, Devolução, Fechamento), Entrega (Pedido of Entrega) and Cozinha (one slip per order, every station except Embalagem). It replaces their stations, events and order types and keeps the destination, roll and copies. Nothing else prints Conferência or Saída para entrega unless a printer, such as Compartilhada, still has them.
3. Choose 58 or 80 mm, one to three copies, letter size, spacing and optionally an active backup trusted with the same data. A new printer without triggers can serve as backup only. Changing the target holds old jobs for review instead of sending them to a different device.
4. The queue covers station tickets, additions, revised or canceled work, a full packing checklist on ready, a receipt per payment, refunds and reversals, delivery slips on departure, and cash counts on closing. Queued replacements supersede older pending station work. The original browser print controls remain available separately.
5. Exercise **Sem rede**, **Sem papel**, **Falha** or **Envio incerto** on a virtual destination. Restore **Normal** afterwards. A printer on paper cannot have a virtual one as backup. An offline or paper-out job retries after three and six seconds. After the third confirmed failure it goes once to the configured active backup, otherwise to **Falha**. Jobs left in progress by a crash become **Conferir impressão** after the 90-second timeout and the next recovery scan. Check the paper before requesting a marked **2ª via**. Confirmed failures allow **Tentar novamente** or **Redirecionar**. Manual actions require a reason and are recorded in Gestão → Registro.

**Physical printers (hardware verification pending).** On the server PC, open **Gestão → Impressoras** using the loopback URL. Choose **Configurar** on Compartilhada for one shared device or **Nova impressora** for a dedicated device. The saved destination in PostgreSQL takes effect immediately. The former PRIMOS_PRINT_TARGETS environment list no longer controls access. Review saved destinations before upgrading or restoring a database.

- **Windows** lists queues visible to the API account. Install the driver first, then use **Atualizar lista**. File and PDF queues are unsuitable for automatic printing.
- **Rede por IP** accepts a private IPv4 address, for example 192.168.1.50. Reserve the address in your router. **Testar conexão** checks TCP 9100 without sending a ticket. It cannot identify the printer or confirm ESC/POS support.
- **Sem consulta** keeps the existing behavior. For a model supporting [ESC/POS DLE EOT 4](https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/dle_eot.html), try **Consultar ESC/POS** and **Testar conexão** with and without a roll before saving. A wrong or missing reading means you should leave the check off. Change profiles with the queue clear, since a saved destination change stops waiting slips for review.
- Primos checks enabled sensors about every 30 seconds and again immediately before each slip. **Pouco papel** allows printing. **Sem papel**, a connection failure or no valid reply stops the attempt before sending the slip. Normal retries and backup routing apply. Readings expire after 90 seconds. Open **Gestão → Impressoras** for the last reading and **Ver falhas** for jobs needing attention. A warning in **Diagnóstico** groups these with computer and Windows queue problems.
- Select the roll width, save and use **Testar**. Check the printed number line for clipping. For a new dedicated printer leave triggers empty until this succeeds, then configure events and stations. Changing the shared destination keeps its automatic rules, so test it during a quiet period.

- **Outro PC** prints on a USB printer of another Windows computer through the print agent below, without Windows printer sharing.

**USB printers on other computers.** The agent runs in Windows PowerShell and opens no inbound ports. Update the server first. Use **Reinstalar** for an existing PC to keep its printer assignments. Older agents still work but show **Agente desatualizado** when connected.

1. Install the printer driver on that computer and print a Windows test page.
2. In **Gestão → Impressoras**, choose **Conectar computador** for a new PC. Check its name and the server address. The printer computer must be able to reach that address, so avoid localhost. Choose the startup mode below and **Baixar instalador**. Take the file to that PC. It works once, within 30 minutes. Keep it private.
3. For **Ao ligar o PC**, install the printer for the whole computer. Right-click **Primos-Impressora.cmd** and choose **Executar como administrador**. The installer creates the **Primos-Impressao** [Windows startup task](https://learn.microsoft.com/en-us/powershell/module/scheduledtasks/new-scheduledtasktrigger) under Local Service. It restricts the folder in `%ProgramFiles%\Primos-Impressao` to administrators, SYSTEM and Local Service. The credential uses [Windows machine protection](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.dataprotectionscope?view=netframework-4.8.1). Keep the file in that restricted folder.
4. For **Ao entrar no Windows**, open the installer as the Windows user who prints. No elevation is needed. This uses a startup shortcut, that user's protected credential and `%LOCALAPPDATA%\Primos-Impressao`. Use it if Local Service cannot see or print to the queue. Keep this account signed in.
5. Wait for **Pronto** and verify **Conectado**, agent version, startup mode and printer name in Primos. On the server PC choose **Outro PC**, save and use **Testar**. For boot mode, also test after restarting the printer computer before signing in.

The agent connects out to the server, reports its Windows queues about every minute and receives only slips addressed to it. The server keeps the queue, retries and backup. Failures before handoff or a confirmed refusal before printing follow the retry and backup rules. A slip handed over without an answer becomes **Conferir impressão** and is never repeated automatically. Over HTTP the credential and slips cross the network unencrypted, so use fictional data only.

Reinstalling invalidates the previous credential upon enrollment. **Remover** revokes access immediately. To uninstall or clean up an old startup mode, stop and delete its **Primos-Impressao** task in Task Scheduler or stop its agent process and remove the **Primos - Impressora** shortcut in that user's `shell:startup`. Remove only the corresponding old program folder. Logs omit slip text. Boot mode writes `Primos-Impressao.log` under Local Service's local app data and sign-in mode writes `agente.log` beside the script.

A Windows queue requires a locally installed driver visible to the API account, and Windows PowerShell. Primos allows its own script `server/printing/windows.ps1` for each slip, so the computer's execution policy only matters when a Group Policy sets it. Anything that fails before the script starts printing is a confirmed failure. After that, the paper has to be checked. Configure continuous paper, width, margins and cutting in the driver. USB and shared devices use this route. Direct ESC/POS targets use unencrypted TCP 9100 on a trusted private network, plain ASCII with Portuguese accents, fractions, dashes and curly quotes transliterated (½ prints as 1/2), 32 or 48 columns and optional partial cutting. Keep printers off public networks. Verify the actual model, text width, paper feed, cut, offline behavior and accepted character set with fictional data. **Enviado** means the local spooler or socket accepted the job. Even a recent sensor reading cannot confirm that the slip came out. Before restoring a database, disconnect physical destinations and reconcile pending jobs to avoid duplicate output.

## Browser thermal printing

In Pedidos open the order and choose Imprimir comprovante. In Caixa the same button is in the order being received, below the confirmation after a payment, and in each receipt of the current shift while its order is in the live list. In Entregas, Imprimir entrega, under **Mais**, prints a slip for the courier with the customer's name, phone, address, deadline and amount to collect. On a kitchen ticket use Imprimir comanda. Choose 58 or 80 mm and confirm in the browser print dialog using the same roll, 100% scale, no margins and no page headers or footers. Content widths are 48 and 72 mm respectively. Set continuous paper and cutting in the local driver if supported. Test on actual hardware before relying on it. Repeating the action prints another copy. This browser dialog is independent of the server queue and has no delivery confirmation or fiscal issuance. Receipts show quantities and the saved order total, since ticket lines have no saved unit price.

## Financial reports

On a general screen with `reports.view`, open Gestão → Vendas. For bills, accounts, purchasing and results, see [Financial management](financial-management.md). Choose today, seven days including today, this month to date or an inclusive period of up to 366 days from 2020. Baixar CSV exports days with activity in BRL with decimal commas. Each receipt counts separately. Revenue uses São Paulo payment dates, excludes reversals and deducts refunds on their own dates. The result subtracts recorded ingredient consumption less returns, waste and spoilage at the stored movement cost, plus each courier rate saved at delivery. Stock costs round to cents per day. No purchase double counting. Deposits, withdrawals, untracked ingredients, payroll, rent, processing fees and taxes are outside the calculation. A missing-consumption warning counts distinct paid orders per day without any recorded consumption, so split payments on different dates can count twice. Zero-cost movements and missing courier rates also suppress the margin percentage. Partial ingredient coverage may go undetected. This is an operational estimate. **Pagamento por entregador** shows each courier's deliveries and the amount owed for the period, by delivery date. It is a figure to check: Primos does not record that a courier was paid.

**Produtos** shows quantity, sales, discounts, refunds, cost with packaging, gross contribution and margin per product against the period before, with a CSV of the list on screen. Eight buttons reorder or filter it: **Mais vendidos**, **Maior contribuição**, **Maior margem**, **Menor margem**, **Margem em queda**, **Prejuízo**, **Sem custo completo** and **Maior aumento de custo**. **Filtros** narrows it by channel, order type, category or name. Financeiro → Rentabilidade adds product details, alerts and the price simulator.

- An order counts once, on the São Paulo day of the receipt that completed its payment, with all its refunds and ingredient use. Reversed receipts never count. The older **Resultado** page puts refunds and consumption on their own dates, so the two pages can differ for the same period.
- Order lines have no saved price. The report works prices out from the menu revision the order was accepted under and checks them against the order total. If they disagree, such as an addition after a price change, the amount charged is shared by value and marked **Preço rateado**. Orders without product IDs that hold different products are listed as **Sem preço por produto** and stay out of the products.
- Refunds name no item, so they are shared by value over the items and the delivery fee. Items removed from an order after payment are not counted as sold.
- Discounts exist only on iFood orders. Orders paid online at iFood have no receipt in the Caixa and are listed apart.
- Cost is the one saved with the stock movement when the order was packed. If an ingredient has none, today's price is used and marked as an estimate. With no price at all, or no recipe, the cost is incomplete, the margin is hidden and the contribution reads **até** (at most).
- Gross contribution subtracts ingredients only. It is not net profit: couriers, waste, payroll, rent, fees and taxes are not deducted.

**Horários** shows orders by weekday and hour of creation, sales by hour of payment, and the average ticket, filtered by channel and order type. It can be compared with the days just before or with chosen dates. Periods of different lengths compare by daily average. Later refunds count against the hour of their receipt. The average ticket includes delivery fees and leaves out fully refunded orders. Canceled orders are counted apart. Produtos and Horários reload with **Atualizar painel**, not with every order.
