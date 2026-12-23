# Administrator dashboard

Use a separate Google identity to help the operator without taking over the phone. The dashboard belongs to the **dedicated register**. The developer trial, local practice app and existing single-account installations keep their current access model.

## Local preview

On a desktop with the [test prerequisites](testing.md#run-local-tests), run these commands from the repository root. They use fictional data and a simulated register. A desktop window opens. Close it to discard the demonstration.

```sh
cd cloudflare
npm run build:register
PLAYWRIGHT_BROWSERS_PATH=../.playwright node register/check-dashboard.js --preview
```

Choose **Ukázat pokladnu** (show checkout), **Ošetření** (treatment), **Hotově** (cash) and **Potvrdit prodej** (confirm practice sale). The practice result says **Nic se neodeslalo** (nothing was sent). Choose **Zpět do správy** to return. The practice checkout uses sample prices, a separate local database and no pairing, reporting, bank destination or payment QR. Its confirmation wording and settings differ from the live register. The presentation stays within the administrator's session. Keep control of the device while presenting.

## Setup

1. Read the [owner checklist](register.md#administrator-setup). Get permission to share the sales history and seller details. Use two different protected Google accounts. The operator needs no dashboard credentials.
2. **For a new register only**, use `npm run register -- rehearsal prepare-admin` from `cloudflare/` instead of `prepare`. Enter the operator first, then the administrator. Check each address twice and approve with `SPRAVCE`. Store the encrypted owner file and protect its password separately. For a separately approved live register, the corresponding preparation command is `npm run register -- live prepare-admin`. Preserve existing owner files and journals. Adding an email to an existing Access rule alone cannot configure this role.
3. Continue the [register setup](register.md#administrator-setup). Review the two approved identities in Access. The installer provisions one operator and one administrator. Signing, renewal consent, notification destination and phone replacement remain under the [owner's controls](operations.md). The dashboard grants no Cloudflare management rights.
4. Sign in from a separate browser profile at the dedicated address with the administrator account. Bookmark `/admin/` there. Confirm **Přístupy** lists the correct roles. Only the operator pairs a phone. Opening the dashboard leaves the signer and phone pairing alone.
5. Before use, verify sign-in, sign-out, phone approval and a practice demonstration. Use the actual phone to test readability and return from the banking app. Keep the existing register in operation until the owner completes the handover.

## Daily use

| Area | How to use it |
| --- | --- |
| **Přehled** | Check today's net amount in Prague time, last phone contact, last server write, confirmations and alerts. The overview refreshes once a minute while visible. Use **Obnovit** for other screens. Sales still on an offline phone are absent. |
| **Účtenky** | Search by receipt number, item, ISO date or confirmation. Expand a row for items, cash rounding, QR checks, corrections, refunds and attempts. The administrator cannot record or alter sales, confirm a bank transfer or submit a report. |
| **Evidence EET** | **Čeká na EET** shows queued, in-flight and retrying receipts. **K prověření** also includes held and rejected records and confirmed receipts with warnings. Inspect the individual status and delivery attempts. Check the original receipt before taking any action. Never recreate a transaction to clear an alert. |
| **Účetnictví** | Choose a day, current month, current year or custom range. Download Excel or CSV. For an independent check choose a Prague date and the UTF-8 CSV obtained from DIS+. Comparison runs in this browser using the same rules as the [owner tool](operations.md). Confirm the file covers the right register and day. |
| **Ceník** | Edit services, products, prices and up to four favourite tiles. Save each draft change, then send the proposal before leaving the screen. |
| **Údaje a platby** | Propose a seller name, address or Czech payment account. Re-enter a new account. Clearing the account disables QR payments. The business identification number stays fixed. |
| **Diagnostika** | Search the last 500 server events and check notification delivery. To share recent steps, the operator opens **Pomoc → Sdílet hlášení → Poslat kroky správci**. Only the latest list of up to 20 known step names is readable for seven days. The optional AI handoff is a preview and copy action. Review it before pasting. No automatic AI connection or raw exception logs are used. |
| **Certifikát** | Review the last phone check, its time, validity dates and renewal history. Opening the dashboard never activates the signer. If the check is missing or out of date, reconnect the register and refresh the view. If renewal has stopped, review the owner status before taking action. An uncertain request must not be repeated. An inactive signer can have no status yet. Private keys remain outside the browser. |
| **Zálohy** | Download an encrypted journal. Reselect the file to compare it to the most recent download prepared in this browser. Select **Ověřit soubor** to compare the checksum of the selected file. The browser keeps the checksum and a random download identifier. With storage disabled, stay in the same view to verify. The reminder clears only after the browser confirms a match for the current snapshot. A newer receipt, delivery update, phone revision or 24 hours since preparation can trigger another reminder. Run the owner's offline audit for a full content check. Protect exported files separately. |
| **Přístupy** | Check the two roles and phone pairing. **Pozastavit prodej** stops new checkout submissions. Contact the operator directly because an offline device may still accept sales until it reconnects. Server retries for existing records continue. Use **Uvolnit pokladnu** and reopen the phone to release this stop. Follow the [owner procedure](register.md#pause-reporting) to suspend signing or replace a phone. |

Only one proposal can wait at a time. Routine sales and delivery retries can continue while you prepare edits. If two people change the same data, compare the current values before preparing a new proposal. Unsent drafts live only in the open screen. Refresh, navigation, sign-out or a lost connection can discard them.

Review a sent proposal in **Ceník** or **Údaje a platby**. Use **Stáhnout návrh zpět** to withdraw a mistake before approval starts. After phone approval begins, keep that phone open to finish saving. If interrupted before the price change reached the phone, reopen **Změny od správce** and select **Dokončit změnu**. Verify the result in both views before sending another proposal.

Finish open sales, let the phone sync, then open **Nastavení → Správa → Změny od správce**. Compare the old and new details, including the numbered favourite positions. Tap **Pokračovat**, then deliberately select **Potvrdit změnu**. To decline, select **Odmítnout návrh** and **Potvrdit odmítnutí**. Check the receiving account against the bank independently. Decline unexpected changes. Confirming reopens the phone. Verify the new tiles or QR destination and preserve an up-to-date copy of approved settings. The journal backup covers transactions, prices and payment checks. The encrypted owner file contains the original installation settings. Keep subsequent seller and account changes separately for disaster recovery.

The dashboard rechecks the journal just before releasing a CSV, Excel file or DIS+ comparison. If a sale, confirmation, transfer check or settings change makes the data stale, use **Obnovit** and retry. A successful comparison refers to the displayed check time. Verify that the phone has finished syncing. If the journal reports a discrepancy, preserve the phone and existing files and follow the [recovery instructions](register.md#backup-and-recovery). Sign out with **Odhlásit se** and close the browser when finished.
