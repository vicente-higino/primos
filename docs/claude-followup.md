# Operations follow-up

Candidates for review with the owner. The kitchen warning now uses the same five-minute window as Gestão → Hoje. Gestão → Tempos now says how many tickets of each station can be measured and why its load estimate is off. Whether staff should record preparation differently is still the owner's decision.

## Offline courier actions

Check how the phone distinguishes a failed request from a lost acknowledgement. Before queuing actions, design server-side deduplication, conflict handling, session isolation and a visible pending state. Test reconnects and reassigned deliveries with fictional orders.

## System health

Review the connection indicator and Gestão → Dispositivos. Decide which roles need alerts for other screens and how long a screen can be quiet before raising one. Distinguish a missing heartbeat from a device last seen yesterday.

## HTTPS, updates and recovery

Follow [Windows setup](windows.md) and the [on-site checks](../ON-SITE-CHECKS.md). Verify HTTPS, rehearse an update on the isolated PrimosTeste installation and test recovery on a separate PC.

## Faster order entry and combinations

Coordinate with the order-entry owner. Measure taps for existing repeat-order and combo flows before proposing shortcuts. Confirm which bundles staff sell frequently.

## Menu bulk editing and spreadsheet imports

Ask for a fictional sample spreadsheet and confirm which fields are editable. Match stable product and option IDs, preview changes, flag ambiguous matches and preserve the existing publication process.

## Payment mistakes and duplicates

Test double taps and lost acknowledgements with fictional receipts. Review the existing correction flow and preserve manager approval, permissions and audit records.

## Ingredient shortage prediction

Existing minimum alerts account for reserved stock. Compare recent consumption against available quantity and restocking lead time before suggesting a forecast. Check the impact of missing recipe quantities.

## Profitability and peak hours

Review Financeiro coverage and historical cost data. Agree on the margin calculation and whether peak hours should measure incoming orders or paid sales.
