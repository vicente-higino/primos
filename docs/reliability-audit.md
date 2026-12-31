# Reliability audit

Done on 2026-12-30 on version 0.9.37, with fictional data, disposable databases and simulated printers, providers and power cuts. The fixes are in 0.9.38. Nothing here was tried on the restaurant's computer, a real printer, a physical tablet or a real network.

## Summary

- **No critical defect was found.** Orders, payments and stock were already saved whole or not at all, and a repeated request was already recognized. Twelve operations were cut right before and right after their commit, and 1,000 orders ran through three crashes: every total came out exact.
- **Eleven serious problems were found and fixed.** The worst: an online refund could be marked as returned without being sent, a rush could refuse an order or payment, the server could stay open without its database, and an update could leave the service stopped on a full disk.
- **Recovery on another computer works from the encrypted file and its password alone.** An empty Primos had every row back, and took a new order, in 5 seconds with a small base.
- **It is ready for a supervised trial, not for unattended service.** The [physical checks](../ON-SITE-CHECKS.md#by-equipment) decide the rest, starting with the printer and the restore on a second computer.

## What was reviewed

Copies, restore, partial import, encrypted copies and the rehearsal; launcher, service, installer and updater; HTTPS, tunnels and certificate; orders, cash, stock, delivery, payments, online refunds and the store and WhatsApp workers; the print queue, network and Windows printing and the print agent; live updates, reconnection, repeated forms and the couriers' outbox and service worker; Dados and Diagnóstico. Four separate read-only reviews by area came first, and each finding was checked in the code before it was fixed.

## Problems found and fixed

### High

| Problem | What could happen | Fix |
| --- | --- | --- |
| Two partial refunds of one online payment | If the answer to the first was lost, the second was marked **devolvido** and never sent | A refund on its way counts apart. `store/charges.ts` |
| A rush of orders | With eight people saving at once, some orders got an error after 2 seconds in line | The line waits up to 8 seconds, and there are 16 connections instead of 8. `db.ts` |
| PostgreSQL ending alone | Primos stayed open answering errors, and Windows saw nothing wrong | The launcher notices within about 15 seconds and closes, so Windows starts both. `launcher.ts` |
| Update with little disk space | The new version did not start and there was no room to go back, so the service stayed stopped | Room for going back is checked before anything changes. `PrimosService.cs`, `updates.ts` |
| Power cut inside a restore | The copy's data stayed, without this computer's screens and without customers' later withdrawals of consent, and nobody was told | The next start returns to the data from before. `restore.ts` |
| Paused printer in a kitchen on paper | New slips were never created, without a warning | They wait for the printer, and Pedidos shows **Impressora pausada** |
| Virtual printer as backup | A slip that failed three times was "printed" on a printer without paper | Refused when saving, and ignored where already saved |
| Slip in doubt, then a correction | **Imprimir de novo** printed the old content after the correction or CANCELADO | The newer slip replaces it, also while it is on its way |
| Crash while printing | The other slips of that printer waited up to two minutes | At the start, what was being printed goes to a person at once |
| Screen file missing after an update | The whole page, or the Totem, went blank | That screen says so, the others go on, and the Totem reloads by itself |
| Rehearsal by counts | A copy with wrong values but the same number of orders and customers passed | Every row of every table is compared |

### Medium

| Problem | Fix |
| --- | --- |
| A failed copy was forgotten when the server restarted | Kept beside the copies and in the outside folder's settings |
| The outside copy had one message for every failure | Disconnected, no permission, no space or damaged, each with its next step |
| A copy could take the last of the disk | Refused with less than twice the last copy plus 500 MB free |
| The outside file and its password were never tested | **Testar cópia externa** |
| Damaged `config.json`, the only copy of the database's passwords | A second copy, and a message in Portuguese |
| Damaged `settings.key` closed the address of the other screens | They stay connected, and the problem shows |
| Port 443 busy at the start kept other screens out for up to 30 minutes | Tried again every minute |
| Port chosen and taken by another program meanwhile | Another port is chosen at once |
| Loss, purchase, batch or financial entry typed again after a lost answer and a reload was recorded twice | The same content keeps its id for three minutes |
| Stock users were told that a saved record had no answer | They may ask about their own records |
| An online request saved just before a crash missed the automatic acceptance | Taken up again at the start, for ten minutes |
| A tablet that slept could show old data as current for up to a minute | It reconnects when it wakes or its network returns |
| A lost answer in the kitchen left an error that invited a second tap, which marked the ticket ready | The error goes when the ticket changes, and a refusal gives its reason |
| Clock set back by hours stopped a printer | Such slips count as due |
| Refusals disappeared with the next change on any screen; some buttons could stay saving for minutes | Kept for 12 seconds; 15 seconds of patience |
| One faulty step of the store's worker stopped the others | Each on its own |

### Low

Fixed: half-written certificate account, a locked leftover of a tunnel ending the server, cleaning reported as a failed update, a service that could not start its programs, screens retrying at the same instant, a stopped print service on the agent's computer looking like a computer that is off, a printing program that hung before printing counted as doubt, a network printer that dropped the connection counted as sent.

## The package test that failed now and then

**Cause.** The launcher looks for a free port from 3001 and notes it in its own folder. While it is stopped, that port is free for everyone. `package` stopped and started its Primos while `package-recovery` moved another one to a free port, and both took the same. The tests also shared that range with the Primos installed on this computer.

**Solution.** Each test process holds a block of 400 ports from 16000 (`tests/package-ports.ts`). Windows itself gives the block to one process and takes it back when it ends. The launcher chooses inside it only when `PRIMOS_TEST=1`. In the restaurant it still starts at 3001, and now also survives a port taken between the check and the opening. No timeout was raised and nothing runs apart.

**Result.** 10 of 10 rounds of both suites at the same time passed, 110 to 147 seconds each.

## Simulated failures

| Scenario | Result | Where |
| --- | --- | --- |
| Order, correction, payment, reversal, cancellation with money back, count, drawer, station, packing, courier, departure and delivery cut before and after the commit | Nothing half done, nothing doubled by the repeat | `crash` |
| Copy cut while saved or sent outside | Never offered, removed at the start, sent again | `crash` |
| Loss of the server | Every table equal, prices of their day, no old slip, screen or address back, new order with a new number | `recovery` |
| Wrong password, changed, cut, empty, newer or foreign file | Refused, data untouched | `data` |
| Outside folder missing, full, without permission, damaged while writing, pulled out | Earlier files intact, no folder made again, a next step for each | `data` |
| Restore cut in the middle | Returns to the data from before | `data` |
| Server stopped and back, lost answers, Wi-Fi drops, old tab, no internet | Screens return by themselves, up to date; nothing asked of the internet | `script:outage` |
| Restaurant without internet, busy ports, cut migration, database killed, damaged configuration | Opens, or explains and changes nothing | `package-recovery` |
| Update cut at each step, badly signed, incomplete, without room | The previous or the new version works with its data | `update-recovery` |
| Paused, failing, backup, clock, print computer gone | No slip lost or repeated by itself | `print-safety`, `print-worker`, `print-agent` |
| Courier without signal, repeated, late, near midnight, closed month | One step, with the time at the door | `courier-actions`, `live:courier-offline` |

## Test runs

The complete automatic set ran once on the finished work merged with master: 157 of 160 parts passed. The other three were `partial`, which did not expect the new status file beside the copies; the phone's reload after an update, whose steps assumed the old one-second wait before reconnecting; and `package-recovery`, where on a loaded computer the launcher gave up on a database still opening. The first two were corrected in the tests and the third in the launcher.

A separate review of the finished patch found six defects in it, all corrected. The worst: if a restore and its return both failed, orders taken afterwards would have been lost at the next start. Now the server stays closed until it has returned. That double failure has no test of its own. The suites that these corrections touch, both package suites and the update suite ran again and passed.

Left out: `whatsapp-eval` (paid provider), `installer.ps1` and `updates.ps1` (administrator).

## Measurements

An accelerated shift of 1,000 orders in 90 seconds on this computer (20 threads, 16 GB, about 1 GB free), with 8 people, 3 kitchen screens that dropped every few seconds, one request in ten sent twice, 20 corrections, 25 cancellations, 3 copies and 3 crashes. PostgreSQL ran without waiting for the disk, as in all tests, so the restaurant's figures will be higher.

| | Median | 95% | Worst |
| --- | --- | --- | --- |
| Save an order | 165 ms | 335 ms | 740 ms |
| Order on the kitchen screen | 180 ms | 381 ms | 2.7 s, during a crash |
| Record a payment | 31 ms | 62 ms | 198 ms |
| Station step | 40 ms | 243 ms | 1.0 s |
| Server back after a crash | 1.4 s | | 1.8 s |
| Screen back after a drop | 0.2 s | 1.9 s | 1.9 s |
| Local copy | 0.5 s | | 0.5 s |
| Copy, restore and comparison | 5.7 s | | |

248 requests got no answer during the crashes, and all were repeated. Duplicate orders, payments and stock movements: 0. Stuck slips: 0. Difference between expected and real totals of sales, payments, drawer and every ingredient: 0.

The server's memory went from 232 to 518 MB in this rush. Whether it settles over a real day was not measured.

## Copies

| | Verified automatically | Not verified |
| --- | --- | --- |
| Local copy | Read whole when saved. Weekly rehearsal compares every row | The restaurant's own copies |
| Outside copy | Read back when sent. **Testar cópia externa** opens and restores it | The real drive or network folder, and the password on paper |
| Another computer | A second process with an empty database | A second physical computer |

## Readiness

| Component | Automated verification | Physical verification | Remaining issues | Status |
| --- | --- | --- | --- | --- |
| Orders, payments, stock | Crashes, repeats, 1,000 orders | None | None known | Verified automatically |
| Local copies and restore | All paths, row by row | None | Copies are not encrypted on the server's disk | Verified automatically |
| Outside copy | Failures and full restore | None | Real drive and password | Requires owner testing |
| Recovery on another computer | Second process | None | C1 to C5 | Partially verified |
| Start, crash and database loss | Packaged version, without the service | None | Real service and power | Partially verified |
| Updates and installer | Every step, with stand-ins for Windows | None | `installer.ps1` and `updates.ps1` need an administrator | Partially verified |
| Screens and reconnection | Chrome, emulated touch | None | Real tablets asleep | Partially verified |
| Work without internet | Server and screens | None | The router's local DNS entry | Partially verified |
| Printing | Virtual printers, Windows script, agent | None | No slip has come out on paper yet | Requires owner testing |
| Couriers offline | Browser and server | None | Real phones and networks | Partially verified |
| Online payments and refunds | Stand-in of the provider | None in this audit | Partial refunds with the real provider | Partially verified |
| WhatsApp after a restore | Restore tests | None | Real provider | Partially verified |
| A whole day of service | Accelerated only | None | Memory and disk over 12 hours | Not tested |

## Remaining risks

1. **Paper checks depend on the model.** Test DLE EOT 4 before enabling it for a network printer. A sensor reading cannot confirm that a slip came out.
2. **Boot printing needs a machine-wide Windows queue.** Restart and test before login. User-only queues still need someone to sign in.
3. **Older agents need reinstalling.** A connected agent without a version now triggers a warning. An old one may report a paused printer as printed. Check every computer after updating the server.
4. **Without an outside copy, the loss of the computer loses everything.** The owner must choose the folder. Hourly copies now go there by default when configured. Check the newest file and, for a synced folder, its remote copy.
5. **A second server cannot be detected automatically.** Full recovery from an imported file now requires the operator to confirm that only one server will take orders. Keep the old one off.
6. **A slip in doubt depends on somebody looking.** Whoever follows orders sees it in Pedidos, and a slip that failed too, also with kitchen screens (owner decision, 2026-12-30).
7. **PostgreSQL's weekly log files** may grow on a computer that is always off at midnight.
8. **The same loss typed twice within three minutes, when the first got no answer,** counts once.
9. **A courier's step that the server refuses with 403 or repeated errors** stays waiting on the phone, with no way to dismiss it.

## Updates, reviewed again on 2026-12-31

Not in a version yet. Simulated with the packaged programs and PostgreSQL, the installer's own code and a stand-in for Windows Services. The administrator's rehearsal then passed on real services, on the development PC: a changed-files update, a damaged and an altered release, a broken version, two updates taking turns and one interrupted. A real power cut was not tried.

| Severity | Problem | Fix |
| --- | --- | --- |
| High | A file that could not be deleted after a recovery undid a version that worked and left the service stopped | Tidying up can no longer fail an update |
| High | If saving the data failed and its remains could not be deleted, the previous version was not started | It starts first |
| High | The new version printed, sent and took orders before it was confirmed. Going back lost them and could print again | It waits for the installer, `server/trial.ts` |
| High | A return cut off twice deleted the database it had meant to keep | The decision is written with the steps |
| High | Windows could restart the failed version while its data was being replaced | The restart rule is off during the trial |
| High | A power cut soon after copying could leave the saved database empty inside | Compared and written through to the disk |
| Medium | One failed start, or five slow minutes changing a large database, undid the update | Tried again, and waits by stage |
| Medium | A connection that dropped once cost the whole setup, from zero | Goes on from what arrived |
| Medium | Primos closed before finding out that the disk was full | Looked at while open |
| Medium | Two installs at once could stop each other | They take turns |
| Medium | The installation began whenever the download ended, also in the rush | Waits for **Instalar agora** |
| Medium | A failed download was forgotten on restart, and a power cut could lose the result | Both kept on disk |
| Low | A request for recovery refused while Windows starts was not repeated; the download stayed on the disk | Repeated, and removed |

## Next

1. S1 to S6 and P1 to P5 of the physical checks, before the first service.
2. C1 to C5 with a second computer in the same week.
3. The administrator's rehearsal on the development PC.
4. One supervised night on paper, with somebody comparing every slip.
5. Then K, T and E, and only after them the store and WhatsApp.
