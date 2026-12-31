# Installing and running Primos on Windows

## Windows package

From `app`, `npm run package` builds a self-contained folder in `app/data/package/<version>`. It copies this PC's Node.js and the PostgreSQL 17 found on PATH, and includes `app/data/maps` when present. npm needs internet access during the build. The result needs neither Node.js nor PostgreSQL installed.

- Start it with `Primos.cmd` and open the address it prints. Stop it with Ctrl+C or `Primos.cmd stop`.
- Data is created in `%ProgramData%\Primos`, readable only by the Windows user who started it, administrators and the system. Set `PRIMOS_HOME` to use another folder. Keep `config.json` with the database: it holds the passwords. `config-2.json` is the same content, used if the first is damaged. If another program is using the database port saved there, Primos uses another free port until its next start and says so in `logs\primos.log`. If the web port is taken, Primos moves to another one and keeps it: the shortcuts follow, but browsers on the server PC that used the local address sign in again. Other screens use the HTTPS address and notice nothing.
- The first start creates an empty database with the starting menu and no demo orders. It does not touch the development database.
- A newer version saves a copy in `backups` before migrating. An older version refuses a base that a newer one has migrated.
- Other screens connect after the HTTPS setup below.

- If PostgreSQL ends while Primos is open, Primos closes within about 15 seconds, says so in `logs\primos.log`, and Windows starts both again.
- After a power cut, PostgreSQL may need minutes to repair its files. Primos waits for it. If the database folder `pg17` is missing from a data folder already in use, Primos refuses to start rather than open an empty one.

After building, these check the package in temporary folders, without an administrator or a real service. They can run at the same time:

- `node --test tests/package.integration.ts`: first start, restart, taken database port, crash, service host, migration and downgrade.
- `node --test tests/package-recovery.integration.ts`: power cut during a migration, taken web port, slow PostgreSQL, missing database, a version that never starts, and a whole sale without internet.
- `node --test tests/update-recovery.integration.ts`: updates cut off at each step, signatures and broken downloads. The installer's own code runs with a stand-in for Windows Services.

## Windows installer

`npm run installer` builds the package and `app/data/package/Primos-Setup-<version>.exe`. The build PC needs [Inno Setup 6](https://jrsoftware.org/isinfo.php). Raise `version` in `app/package.json` (and its lock file) for each release.

- **Install or update:** run the setup file and approve the Windows prompt. The file is not signed, so Windows may warn about an unknown publisher. Setup adds the new version beside the old one while Primos stays open, then stops Primos, starts the new version and waits for it to answer. Installing the same version again keeps Primos stopped while the files are copied. It refuses to replace a newer version. Orders and settings are kept.
- **Service:** Primos starts with Windows, before anyone signs in, and restarts after a failure. It is the `Primos` entry in Windows Services and runs under its own limited account. Printers must be installed for the whole computer. A network printer added for a single Windows user is not visible to it.
- **Icon beside the clock:** appears for every Windows user who signs in, red while Primos answers and gray otherwise. Tap it to open, restart, stop or start Primos. **Abrir Primos** and the shortcuts open the HTTPS address when one is set and its name can be found, otherwise the local address. Restarting, stopping and starting ask for a Windows administrator and are refused during an update. A stopped Primos starts again with Windows. **Ocultar este ícone** lasts until the next sign-in and does not stop Primos. Windows may keep the icon behind the **^** arrow; drag it out to keep it visible. After an update from Gestão, a running icon moves to the new version by itself. The first update from a version without it shows it at the next sign-in.
- **Shortcuts:** the ones on the desktop and in the Start menu open `Primos.exe` in the Primos folder. With Primos running it opens the browser. With the service stopped it asks for a Windows administrator, starts it, shows a window while it waits and then opens the browser. During an update it waits. An update from inside Primos also changes shortcuts made by older versions. One pinned to the taskbar before that has to be pinned again.
- **Logs:** `%ProgramData%\Primos\logs\primos.log` (five older files of 5 MB) and one PostgreSQL log per weekday in `pg17\log`. Opening the folder needs an administrator.
- **Uninstall:** use Windows Settings → Apps. The data folder stays, and a later install uses it again.
- Close a copy started with `Primos.cmd` before installing. The service then continues with the same data.

`tests/installer.ps1` installs, crashes, upgrades and removes a separate `PrimosTeste` copy from an administrator window. Its header has the instructions.

## Other screens over HTTPS

The installed Primos answers other screens at a name of a domain you keep in Cloudflare, such as `https://caixa.seudominio.com.br`. The name points to the server PC's private address, so it works only inside the restaurant and no router port is opened. Anyone can look up that private address and the name; nothing else is published.

1. On the router, reserve a fixed address for the server PC.
2. In Cloudflare, create an API token with **Zone → DNS → Edit** and **Zone → Zone → Read**, limited to that one domain. The token can change every DNS record of the domain, so a separate domain is safer when the main one carries a website or email.
3. On the server PC, open **Gestão → Integrações → Cloudflare** and save the token. That page lists the permissions each feature needs. Then enter the name in **Telas na rede (HTTPS)** and save. Primos creates the address, gets a Let's Encrypt certificate and shows the address to open, usually within a minute.
4. Open that address on each screen and sign in. Screens and print agents registered at an older address must be registered again.

- **Endereço deste computador na rede** starts on Automático, which uses the network card connected to the router and shows its address. If the PC has a VPN or several networks and the choice is wrong, tap the address that begins like the router's. Primos remembers the card, so a new address on the same card is followed.
- Primos renews the certificate by itself and updates the address if the PC's address changes. It never changes a record it did not create and refuses a name already in use.
- **Internet outage:** the certificate keeps working, but a screen also needs to find the name. Add a local DNS entry on the router for the same name and address, then test with the internet unplugged. Some routers block names that point to private addresses; the same entry solves it.
- Setup opens ports 443 and 80 in the Windows firewall for the local network only. Port 80 only redirects. A problem such as another program using port 443 appears in the same panel.
- Backups, updates, keys, menu editing and printer setup work on the server PC, including through its own network name, and on phones approved for the [managers' address](#managers-away-from-the-restaurant). Other screens of the restaurant network never have them.

### Couriers on mobile data

Couriers can open **Minhas entregas** from anywhere at a second name, such as `https://entregas.seudominio.com.br`. A Cloudflare Tunnel carries it: the server PC makes an outgoing connection, so no router port is opened. Only that screen exists at the address. The other screens stay on the restaurant network.

1. Add **Account → Cloudflare Tunnel → Edit** to the Cloudflare token used above.
2. In **Gestão → Funções**, give couriers a role with only **Registrar as próprias entregas**. An account with any other permission cannot enter from outside. Create each account in **Gestão → Equipe**, which also registers the entregador. Link older accounts with **Login no celular** in **Entregas → Entregadores**.
3. In **Gestão → Integrações → Entregadores fora do restaurante**, enter a name directly below the domain and save. Primos creates the tunnel and its DNS record.
4. The courier opens the address and signs in. The phone waits for approval.
5. With the courier present, approve it in **Gestão → Dispositivos**. The courier taps **Entrar** again.

- An approval is for one phone and one login. Revoke the phone in Dispositivos if it is lost, or clear the address to close the door for everyone.
- Names, phones, addresses and amounts of those deliveries pass through Cloudflare. The restaurant's own screens do not use the tunnel.
- Without internet at the restaurant or signal on the phone, couriers keep recording. See [recording without signal](using-primos.md#recording-without-signal).
- The package carries Cloudflare's `cloudflared` at a pinned version. Raise `tunnelVersion` and its checksums in `app/scripts/package.ts` from time to time.

### Managers away from the restaurant

Managers can open the whole staff app from anywhere at another name, such as `https://gestao.seudominio.com.br`, with everything their role opens: menu, integrations, copies, updates and printers included (owner decision, 2026-12-25). It has a Cloudflare Tunnel of its own, so no router port is opened. Three locks protect it, and Primos checks all of them on every request: a code sent by e-mail through Cloudflare Access, a phone approved for one login, and a role with **Usar o Primos fora do restaurante**.

1. In Cloudflare, open **Zero Trust**. The first time it asks for a team name, such as `restaurante`, and a plan. The free one allowed 50 people when this was written.
2. In **Integrations → Identity providers**, add **One-time PIN**.
3. In **Access controls → Applications**, add a **Self-hosted** application with the public hostname `gestao.seudominio.com.br`, the whole address and no path. Give it one policy, **Allow**, that includes only the e-mails of the people who may enter. A session of 24 hours asks for the code about once a day.
4. Open the application again and copy its **Application Audience (AUD) Tag**.
5. The token in **Integrações → Cloudflare** needs **Account → Cloudflare Tunnel → Edit**, as for the couriers.
6. On the server PC, open **Gestão → Integrações → Gerência fora do restaurante**. Enter the address, the team as `restaurante.cloudflareaccess.com` and the AUD, and save. Without the last two the address stays closed.
7. **Gerente** can already enter from outside. For other roles mark **Usar o Primos fora do restaurante** in **Gestão → Funções**.
8. Open the address on the phone, enter the code and sign in. Approve the phone in **Gestão → Dispositivos**, then tap **Entrar** again.

- **A lost phone:** revoke it in Dispositivos. To shut everyone out, clear the address. To shut one person out of Cloudflare too, remove the e-mail from the policy.
- Everything the manager sees passes through Cloudflare, which can read it, copies and customer data included. Mention it in the privacy notice.
- Whoever controls the owner's Cloudflare account can let any e-mail through the first lock. The password and the approval still stand. Use two-factor sign-in on that account.
- When the visit allowed by Cloudflare ends, the screen asks to confirm the e-mail again. **Tentar novamente** opens Cloudflare's page.
- Changing the address, the team, the AUD or the token from outside can end that manager's own access. Only the server PC opens it again.
- Cloudflare limits the size of an upload and the time of an answer. A large copy may not import from outside, and a long restore can show an error although it goes on. Do those on the server PC.
- It needs the restaurant's PC and internet on. Without them nothing opens from outside.
- A dedicated screen cannot be set up through this address, and a print computer cannot use it.

### Online store

The package carries the store's files beside the staff app's. Its listener starts with the service only when the store is on in **Integrações → Endereço da loja online**, on `127.0.0.1:3080`. The setup, firewall and couriers' tunnel do not change. Saving an address there makes Primos create a tunnel of its own and run a second copy of `primos-tunnel.exe`. [Steps](storefront-deployment.md).

## Moving the current restaurant data

In the current copy, open **Gestão → Dados**, save a copy and download it. Install Primos, create the manager account, then use **Importar cópia** and **Restaurar** there. Enter integration keys again if they were not in an encrypted copy. The HTTPS address, courier address and Cloudflare token always stay as they are on this computer. Keep the old copy stopped afterwards, so orders go to one place.

## Updates

On the installed Primos, a role with **Gerenciar dados e cópias** opens **Gestão → Dados** on the server PC and chooses **Procurar atualizações**. Choose it again to look for a newer one. **Atualizar** downloads and prepares the version while Primos stays open, then closes Primos on every screen for a minute or two and opens it again. Nothing installs by itself, and nothing about the restaurant is sent.

- If orders or charges are in progress when the download ends, Primos stays open and waits for somebody to tap **Instalar agora**. A copy, restore or rehearsal in progress ends first.
- A dropped connection is retried, and a new try goes on from what had arrived, also after a restart. Only without the changed files, or when one is damaged, does Primos download the whole setup.

- Only the files that changed are downloaded. The helper takes the others from the installed version and checks every file against the signed list. If that is not possible, Primos downloads the whole setup instead. This starts with the first update made by a version that includes it: the one installed before still downloads the whole setup.
- A copy of the database is made with Primos stopped, compared with the original and written through to the disk. If the new version does not work, the previous version and that copy return by themselves, and Dados shows why and what to do. Running a setup file by hand has the same protection.
- **The new version proves itself first.** It opens the database, checks that every change of it was made and reads the main tables. Until the installer lets it open, it takes no order and prints, charges and sends nothing, so going back loses and repeats nothing. The installer then waits for some seconds of normal answers.
- A slow start is not a failure. Opening, copying and changing the database may take up to 35 minutes, and a server that does not answer gets 5. A start that fails is tried twice more, except when the database refuses a change.
- A version that returned asks for confirmation before it is tried again on the same computer. One install runs at a time, from Gestão or by hand.
- Updating needs room for two copies of the database plus 1 GB, checked while Primos is still open, and before the download three times its size, two copies of the database and 2 GB.
- If the PC loses power during an update, Primos settles it at the next start: it finishes the update if the new version answers, otherwise the previous version returns with its data. Dados shows which. The steps are kept in `Program Files\Primos\update-steps.txt` while an update runs. This protection starts with the first version that includes it.
- **Orders recorded after an update are never deleted.** If the new version had been in use and then did not open before the update ended, the previous one goes on with the same database when both can read it. Otherwise it returns to the copy, the newer database stays in the data folder as `pg17.….failed`, and Dados says that records may be there. Do not delete that folder. Support can open a copy of it with the PostgreSQL of the newer version, on another port, and read what is missing.
- If neither version opens, nothing is deleted, the shortcut says so, and each start of Windows or of the service tries again.
- For support: `update-result.json` beside the programs holds the last result, `update-attempt.json` in the data folder the last try, `start-stage.txt` how far the last start got, and `version-in-use.txt` the last version that took requests.
- The previous version stays in `Program Files\Primos\versions`. Older ones are removed.
- Kitchen screens and Totem reload after an update. Other screens offer **Atualizar tela**.
- Only files signed with the owner's release key are installed. The `PrimosUpdater` service checks them again before installing.

**Publishing (owner).** Do this once, with the repository public so installed copies can download:

1. Run `npm run release:key` in `app`. Commit `app/installer/release-key.xml`. Keep a private copy of `app/data/release-key.pem` outside this PC. Losing it means installed copies need a new setup run by hand. Anyone holding it can install programs on every Primos PC.
2. Save the contents of `release-key.pem` as the repository secret `RELEASE_KEY`.
3. Zip the files inside `app/data/maps` as `maps.zip` and publish it in a release tagged `maps`, not marked as latest.

For each version, raise `version` in `app/package.json` and its lock file, commit, run the full set (`npm test` in `app`) once on that commit, then push an annotated tag such as `v0.3.0`. Its message becomes the notes shown in Gestão. [The workflow](../.github/workflows/release.yml) builds, tests, signs and publishes. `npm run installer` also makes `Primos-Files-<version>.bin`, every file compressed on its own, and `.idx`, their list. Publish both with the setup: without them, installed copies download the whole setup.

`tests/updates.ps1` rehearses good, damaged, tampered, broken, simultaneous and interrupted updates on a `PrimosTeste` copy. After `npm run package`, `node tests/updates-prepare.ts` builds the test setups with a key of their own and prints one command that runs this and `tests/installer.ps1`.

## Data and backups

Print the [recovery guide](recuperacao.md) and the [emergency sheet](emergencia.md), both in Portuguese, and keep them away from the server PC. What was checked and what is still open is in the [reliability audit](reliability-audit.md).

Primos reads the full archive with pg_restore before saving a new copy or accepting an import. This checks readability without running the archive. In **Gestão → Dados**, **Salvar e testar cópia** saves a fresh local backup and restores the public tables, indexes and constraints in a disposable PostgreSQL cluster on loopback. It compares every row of every table and the numbering with the archive. The test has a random account and password, no Primos workers and no connection to printers or providers. It never runs an upload.

The first daily backup starts a rehearsal. After success the next one runs with the first daily backup at least seven São Paulo calendar days later. Failure retries with the next daily copy. A successful manual rehearsal restarts the week. Allow twice the database size plus 5 GiB free. A space warning skips the test and keeps the backup. **Dados** and **Diagnóstico** show the result and last success. **Testar cópia externa** opens the last file sent with a password typed by hand and restores it the same way. It does not test another computer: check sign-in and the return to service there.

Gerente, or a role with the sensitive **Gerenciar dados e cópias** permission, uses **Gestão → Dados** in a browser on the server PC. Every action is recorded in Registro.

- **Cópias de segurança** keeps 30 daily, 24 hourly and 30 other local copies in `backups`. Imports stay until you delete them. **Salvar cópia agora** saves another. **Baixar** downloads an unencrypted file containing customer data and password hashes. Keep it private.
- **Cópias a cada hora** defaults to **24 horas**, including on upgrades. The server checks every minute while running. **Escolher horário** takes hourly copies starting at the chosen São Paulo time and a final one at closing, even after midnight. **Só a diária** keeps the daily copy alone. Save with **Salvar horário**. The first automatic copy each day covers its hourly slot. After downtime only one catch-up runs. Demo databases never run automatic copies. A damaged schedule falls back to daily and raises a warning. Schedules stay with this computer.
- A copy does not start with less free space than twice the last one plus 500 MB, since PostgreSQL stops on a full disk. The result of the last try is kept beside the copies and shown in **Proteção dos dados**, also after a restart.
- **Importar cópia** accepts a downloaded copy, for example from another computer, and opens the restore review.
- **Restaurar** shows what will change, saves the current data as a new copy and replaces everything. If it fails, the previous data stays. If the PC loses power just as the data is replaced, the next start puts the previous data back and notes it in Registro. Restore again. Everyone signs in again with the accounts and passwords of the copy. Screens registered now stay registered, and revoked ones do not return. The HTTPS address, network card, courier address and Cloudflare token are never taken from the copy. Other integration keys saved on this computer stay too, and the copy only fills in missing ones. Slips that were still waiting in the copy go to Conferir impressão. Copies from an older version are updated; copies from a newer one are refused. Demo and real databases do not mix.
- **Restaurar → Escolher partes** imports only the menu, customers or delivery areas and leaves everything else as it is, with staff still signed in. The review shows what each part would change. The current data is saved as a new copy first, and either every chosen part is imported or none is.
  - **Cardápio** publishes a new menu version. A product or option with the same name keeps its identity here, and products that only this computer has are archived. Missing stations are created and archived ones return. Ingredients match by name and unit: stock balances and costs stay, and new ingredients start outside Estoque. The review names stock items that no recipe would use any more, for example because the copy measures them in another unit. Ingredients marked Esgotado stay as they are here.
  - **Clientes** adds phones that have no profile here and changes no existing one.
  - **Áreas de entrega** replaces the areas, the default fee and the default time. Areas that only this computer has are deactivated.
  - Orders, cash, stock balances, printers, couriers, staff, screens and keys cannot be imported this way.
- **Cópia fora deste computador** sends the newest copy to a USB drive, network share or synced folder. Enter its path as the server PC sees it and a password of at least 12 characters. Record the path privately. To change settings, enter the path again. The encrypted file is read back and checked after each daily, hourly or manual copy. Failed sends retry every 30 minutes and on new backups. If the settings file is damaged, enter the folder and password again. The folder keeps this computer's 24 newest hourly files separately from its 30 newest others. **Primos cannot recover the password. Keep it away from this PC.** Files sent before a password change still need the old one.
- **Recovering on another computer** requires confirmation that only one server will take orders. Keep the old one off and the replacement isolated while checking the data. Install Primos, create the first account, choose **Gestão → Dados → Importar cópia**, pick the newest `.primos` file and enter its password. Follow the [recovery checklist](recuperacao.md#recuperação-em-outro-computador) before reconnecting. The first automatic check or external send after replacement makes a fresh copy if needed. Check the schedule and configure the outside folder again.
- **Exportar planilhas** downloads orders, receipts, customers, menu and stock as CSV for Excel.
- **Importar clientes** reads a CSV with the columns Nome and Telefone and, optionally, Nome do endereço, Endereço, Referência, Latitude and Longitude. Use one line per address. Review the counts before saving. Phones that already have a profile are not changed.

Integration keys stay encrypted in a `.dump` copy and need `settings.key` from the same data folder (see Integration settings). The server needs `pg_dump`, `pg_restore`, `psql`, `initdb`, `pg_ctl` and `postgres` 17.6 or newer on PATH; the Windows package includes them.

Copies include the store: configuration, photos, requests, accounts and feedback. After a restore the store is closed, its customers sign in again, waiting requests end as expired, and past bookings print nothing. The store's address and switch stay with each computer.

## Integration settings

Gerente, or a role with **Gerenciar integrações**, manages service keys and limits in **Gestão → Integrações**. The page lists the services by purpose with the state of each one, and each opens on its own page. Changes are accepted only from a browser on the server PC, so keys do not cross the restaurant network. Saved keys are never shown again: enter a new one to replace it, or choose **Remover**. Each change is recorded in Registro without the value. The OpenAI simulation and the WhatsApp test connection appear only on demo databases.

Values are stored in PostgreSQL, encrypted with `app/data/settings.key`, which the server creates on first use. Database backups do not contain that file. After restoring on another computer, copy the file privately or enter the keys again (**Ilegível neste computador**).

When upgrading, the server copies `GOOGLE_MAPS_API_KEY` and `GOOGLE_GEOCODER_DAILY_LIMIT` from `app/.env` once, on first use, and then ignores them. Check **Gestão → Integrações**, then delete both lines. `app/.env` still holds the generated `DATABASE_URL`, which the server needs before it can read any setting. The listener's port, address and TLS files also remain startup options.
