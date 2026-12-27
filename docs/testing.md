# Verify Salon before handover

**Keep real sales in MOJE eet until the owner approves the switch.** The private developer trial and the dedicated register are separate. Passing local tests is only one part of handover. Review the [compliance matrix](compliance.md) and the [six-record rehearsal](rehearsal.md) with the owner.

## Try eight tasks on the operator’s phone

Prepare the phone together using the [register guide](register.md). Use **Nanečisto** for practice and the private trial for support sharing. Let the operator try each task without coaching. If they pause, note where and what they say. Leave receipts out of your notes and photos.

1. **A customer wants a treatment and pays cash.** Can the operator choose the service, check the amount and find the latest receipt?
2. **Add two creams and give a discount.** Can they change quantity and identify the final total? Check the next customer gets the original price.
3. **Today’s service is missing from the price list.** Can they find **Jiná částka**, enter a name and price, then go back before payment?
4. **The last receipt has the wrong price.** Can they find it in **Účtenky**, correct it and identify the original, reversal and corrected sale?
5. **The connection dropped. What would you do?** Show a pending practice record. Check they know to avoid repeating the sale or payment. If saving fails after payment, they should keep the page open and call support.
6. **The text is too small. How would you enlarge it?** Check they can find **Nastavení → Větší písmo**, return to checkout and read the result after reopening.
7. **How would you call support?** In the private trial, check the number and return without calling. Preview a report, cancel recipient selection and confirm nothing was sent.
8. **Where is yesterday’s receipt?** Find it by time and amount under **Starší účtenky**. Locate **Další** and return without changing it.

Test the payment QR code and cash rounding separately in the prepared register. Never enter test sales on the live site.

## Conditions for switching

| Check with the owner | Expected result |
| --- | --- |
| Phone | Text is readable. Try one-handed use, TalkBack, switching apps, locking the phone and opening from the home screen. An interruption preserves saved sales. |
| Access | The operator’s Google account works. An unapproved account is denied. Receipts survive sign-out, expiry and signing back in. |
| Receipts and prices | Verify the seller details, actual prices and favourites. Review cash rounding, corrections, partial returns and Excel totals with the accountant. |
| Receipt sharing | On a practice receipt, tap **Sdílet účtenku** and cancel. With permission, try again and inspect the attachment in an unsent message to yourself. Check the practice label, Czech characters, date, items and total. Discard the message. Receipt count stays the same. Try printing and saving a PDF. |
| Optional QR | Scan the account check, compare the account and 1 Kč in the bank and cancel. A scan or EET acknowledgement cannot prove settlement. |
| Administrator controls | Verify the two separate Workers, single-admin MFA and both backup keys. Reopen the paired phone. Check the last comparison, renewal setting and opt-in test notification under **Nastavení → Správa → Diagnostika**. |
| Independent backup | Store a protected copy off the phone and keep recovery access separately. Recover to a new workbook and compare the latest number, count, total and price list. |
| Authority | Check premises, approved reporting unit, separate certificate and connection. Only with consent, follow the [procedure for the applicable period](register.md#choose-a-release). Compare POK, the correction and DIS+ totals. |

Resolve discrepancies before separate approval. Report each genuine sale once. For an uncertain result, preserve the original data and compare the phone, latest backup and DIS+ before acting.

## Run local tests

Follow the [installation instructions](../README.md#host-a-private-trial) for both dependency sets. Stop before `trial:connect`. Use Node 22.22.3 or later and Python 3.10 or later with `cryptography` 38 or later and time zone data. Install Poppler's `pdftotext` for PDF content checks. From the project root on Linux, prepare the two browser engines, list the stages and run them.

```sh
npm run browsers
PLAYWRIGHT_BROWSERS_PATH=.playwright npx --no-install playwright install webkit
npm run test:release -- --list --webkit
npm run test:release -- --webkit
```

Without `--webkit`, mobile checks use Chromium only. Adding `--site` tests a locally configured hostname in a simulated Worker. The same option works with `--suite=mobile`. Leave it out of the other suites. The suite stops on the first failure. Fix it, rerun the affected scenario and repeat the suite. Record the Git revision, device, browser, outcome and outstanding checks.

The suite uses local servers, temporary databases, fictional records, simulated sign-in and a mock authority. It checks calculations, storage, backup recovery, installation, mobile layouts, accessibility, separation of release periods and failure handling. Worker builds use `--dry-run`. Deployment and remote Playground calls remain separate.

Tests capture the attachment before the phone’s share sheet opens. They never pick a recipient. Try Android’s share sheet and the return from an email app on the actual device. Never send a real receipt during testing.

### Restart and upgrade checks

The [interruption tests](../test/register-interruption.test.js) run in the finance job. A child process exits after the journal write, lease, signer intent, simulated external acceptance, signer confirmation or final journal update. A second process reopens the files and repeats the same QR receipt. Expect one receipt, one confirmation and no bank match. A lost reply before the signer saves its confirmation requires a second call with unchanged sale data and a new message ID. The simulated receiver recognises repeats. These checks cannot establish how an external service handles duplicates.

The [approval tests](../test/register-approval.test.js) interrupt a catalogue sync after recording the price change. Check that the previous catalogue, revision and pending approval survive together. Retry, reopen and repeat the upload. The history must show only one completed change. A phone edit that differs from the approved proposal must survive as a conflict.

The phone's failed-write marker, the reconciliation cursor and the encrypted renewal state use format 1. Untagged records from the previous release remain readable. Preserve the phone marker until the exact receipt is saved. The next persisted scan or renewal step tags the checkpoint. An unsupported format needs a compatible release. Preserve the data, including any unresolved request ID, and check the affected workflow before proceeding. Never reset a renewal to idle to force a new request.

### Signer and reconciliation

From `cloudflare/`, `npm run test:register` builds four Workers locally. It checks both register and signer pairs, then exercises the [renewal scenario](../cloudflare/register/check-renewal.js) with a disposable signing hierarchy and a simulated CA. The private service must finish without phone traffic, survive a restart and sign the next sale with the replacement. The old sale keeps its confirmation. The scenario also checks the acknowledgement delay, completion of the last comparison and quiet state before restart. Activation, backup failure and rejection must each deliver a fixed message to a local receiver.

The [renewal tests](../test/register-renewal.test.js) interrupt storage, initial submission, polling and acknowledgement. Check delays, revoked replacements, competing alarms and notification destination changes. [Reconciliation tests](../test/register-reconciliation.test.js) exercise lost replies, duplicate confirmations, truncation, offsetting amounts and resumed scans. On a repeated confirmation code, verify that the first receipt keeps its evidence, the second is held across restart and no further submission occurs. Confirm that activity on page one cannot hide a discrepancy on page two. [Offline comparisons](../test/register-audit.test.js) include Czech numbers, missing records and the repeated autumn hour. Both rehearsal browser walkthroughs compare the downloaded backup with a separately generated CSV from the simulated authority. In `--walkthrough`, one tab learns of a real pause in the local Worker while a second tab saves an earlier price list. Wait for the browser to deliver the matching storage change with the app listener held back. Verify that checkout still stops and stays paused on offline restart.

The [dashboard integration check](../cloudflare/register/check-admin.js) runs in `test:register`. It covers two signed identities, pairing, suspension, snapshot changes, encrypted backups, withdrawal, interrupted price approval, certificate revocation across restart and an uncertain renewal. The [browser journey](../cloudflare/register/check-dashboard.js) runs in each register browser job. It uses isolated browser contexts and verifies the practice switch, receipt lookup, signed refund rounding, CSV and workbook downloads, DIS+ comparison, held receipts, recovered totals, phone approvals and support. It also checks stale exports, simultaneous sales and edits, lost backup responses, file mismatch, restricted storage, rapid taps, favourite order, delayed sign-in, two-tab logout, timer expiry and denial on refresh. It checks layouts at 320 pixels and enlarged text, with automated accessibility checks in Chromium. See the [interactive preview](dashboard.md#local-preview) for a manual walkthrough.

Real Cloudflare configuration, browser sign-in, webhook delivery, the current DIS+ export and the authority's separate certificate renewal test remain [owner checks](operations.md). Keep them outside CI.

### Pull request checks

The [workflow](../.github/workflows/verify.yml) runs four independent jobs for pull requests targeting `main`. Each uses the [same test plan](../scripts/check-release.js) as the full local run. Both register jobs build their own copies with simulated credentials. Installation needs access to package and browser downloads. The tests need no account, deployment, actual certificate or taxpayer service.

| GitHub check | Repeat locally from the project root | Coverage |
| --- | --- | --- |
| Salon finance | `npm run test:release -- --suite=finance` | Node tests, abrupt process exits, annual accounting and 100,000 randomized sales |
| Salon mobile | `npm run test:release -- --suite=mobile` | Installation, Chromium mobile layouts, accessibility, standard and simplified trial journeys, upgrades and recovery |
| Salon chromium | `npm run test:release -- --suite=chromium` | Register service checks and twelve Chromium phone scenarios |
| Salon webkit | `npm run test:release -- --suite=webkit` | Same register scenarios in WebKit |

On a fork, branch rules are separate repository settings. After the first successful pull request run, require these four exact GitHub Actions check names on `main`. If renaming a job, update required checks alongside it.

### Randomized accounting

`npm run test:transactions` uses seed `20261222` for 200 independent batches of 500 original sales. The [generator](../scripts/register-test/transactions.js) exercises quantities, repeated discounts, mixed baskets, identical consecutive orders, lost replies, duplicate requests, over-refunds, successive partial refunds, reversals, paired corrections and manual transfer checks. Dates span changes of clock, year and leap day.

The register’s scheduled comparison also runs against each generated batch and checks its signed totals. An [independent Python calculation](../scripts/register-test/reconcile.py) starts with the generated orders and uses decimal arithmetic. It compares every journal entry, QR payload, outbound sale, message ID, send time, attempt result, retry count, Czech CSV amount, outstanding transfer count, daily total and remaining refundable balance. The default run produces 209,729 records including 59,612 partial refunds and 10,174 corrected sales, with 7,138 simulated retries. A separate annual check covers the Excel file.

The [negative controls](../test/transaction-controls.test.js) run during `npm test`. A fixed sample of 64 sales must first reconcile. The test then changes one fact at a time in fresh copies. The calculation must reject all 24 cases, including a different QR account, a missing retry, the wrong autumn time offset, a mismatched confirmation time and two errors that cancel out in the total.

To reproduce a problem, use the seed and zero-based batch printed on failure, for example `npm run test:transactions -- 20261222 159`. Omit the batch to run the entire seed. Keep the tested revision fixed through the run. The test starts a new Python process for each batch.

### Purchases and corrections

The `--money` scenario starts empty. Double taps, lost replies, reconnection and retrying a failed save must leave no extra records. After an interrupted payment, the live build must first ask whether the customer paid. After a failed write, reopening should offer to save the same sale, correction or refund without asking for payment again.

Amounts below use the Czech decimal comma shown on the phone.

| Receipts | Event | Change in Kč |
| --- | --- | ---: |
| 1–2 | Two customers pay the same price | +800 and +800 |
| 3–4 | Reverse the second sale and correct it to 799,49 Kč in cash | −800 and +799 |
| 5 | Treatment and two creams by QR, discounted by 19,99 Kč per cream | +1 260,02 |
| 6–7 | Return one cream and reverse the rest | −230,02 and −1 030 |
| 8 | Corrected QR sale with 25 Kč off each cream | +1 250 |
| 9–11 | Two masks at 99,50 Kč each in cash, then two successive returns | +199, −100 and −99 |

Expect **2 849 Kč** overall, with **1 599 Kč cash** and **1 250 Kč by QR**. Two transfers still need manual checks. Verify each CSV row’s amount, rounding and acknowledgement. [Cash rounding](register.md#amount-due)

After checking the first eleven receipts, add a twelfth sale for 800 Kč. It must reach the server even when checking an earlier record fails. Help should show all twelve cases, including the code and next action for a new rejection. If local history loses a manual transfer check, the register must stop even when receipt counts match.

### Interruptions and accessibility

- Add a discounted cream and a full-price cream with the same name. On the quantity and refund screens, verify TalkBack distinguishes price and line position. Repeat with enlarged text.
- On the local live simulator, leave two windows on the same cash refund picker. Start a refund in one. The other must never show a second payout instruction. Close and reopen the first before confirmation. Try both answers to the recovery question in separate runs. Only the already-paid path should create a refund.
- Pause the simulated register while cash instructions are visible. Leave the phone in the foreground without navigating. Check the instructions and confirmation button disappear. Repeat the check before making a payment and confirm there was no submission.
- Switch apps during a cash refund and return without reloading. Expect the recovery question. Repeat across Prague midnight. Enter only the verified payout time and check that day's totals.
- The `--interruption` scenario reopens an unfinished 800 Kč cash sale across Prague midnight and a 250 Kč QR order during an outage. Verify one report each, the actual payment time and no second collection request. The transfer still needs a bank check. Entering a time must never change a different window’s updated basket.
- The `--rehearsal --walkthrough` scenario runs the [six-record rehearsal](rehearsal.md) against a local authority. Expect 1,199 Kč after a reversal and a partial return.
- The `--rehearsal --tiles` scenario starts from the three sample favourites on a cash-only register. It also checks a failed backup download, the fixed failure notice and a successful second download with all six records.
- Check a previously rejected sale in two windows. Resolve it in one. Both should show the same final confirmation without re-entering the sale. Compare a cached confirmation against a same-length journal with a different amount. The app should stop and request a review.
- During a multi-page backup, change a reporting result between receipt 40 and receipt 41. Reject the inconsistent copy and retry. Also check that an old owner file cannot roll back a completed phone replacement.

- With TalkBack, enter 99,50 Kč. Selecting cash should announce 100 Kč. Returning and choosing QR should announce 99,50 Kč again. After removing an item, focus should move to the total. Check item names and quantities are clear.
- In the price list, Enter in the name field moves to price. Enter in price or **Uložit** saves the item.
- Restore an unfinished payment, visit **Účtenky** and return using Back and then **Prodej** in separate runs. Require an explicit decision before another payment prompt or QR code appears.
- With large text, tap **Odhlásit se** and immediately press Tab. The confirmation stays in the keyboard order. A second touch at the same spot during the 400 ms guard must have no effect. Verify that deliberate keyboard activation still works.
- In `--limits`, pause the register during startup and again while payment is visible. Check the last tap before another tab receives the event. Hide the collection controls during screen lock and a delayed recheck. Keep receipt counts unchanged after a storage failure, a different pairing or a failed sign-in refresh.
- In `--cash-only`, record three offline sales with the simulated signer unavailable. Recover the backup with the original confirmation and three pending receipts. Restore signing and verify exactly one submission for each. Check the response to a duplicate confirmation code.
- The Worker checks cover a replacement phone without QR collection, a reversal against its original QR receipt and a backup with 12,001 transfer checks in batches of at most 1,000.
- For two identical QR sales, double-tap confirmation rapidly. A single sale result must remain open. After checking the first transfer and reopening, only the second should await review.
- The local database test records 60,001 manual checks for one transfer. Each completed thousand has its own encrypted row. A failed write must preserve readable, complete history. A missing part must stop recovery. This test does not measure phone speed.

### Two full-year tests

- **Accounting.** In `test:money`, an independent Python calculation compares 3,272 fictional receipts with the database, XML, QR amounts, daily totals, CSV and an Excel workbook recovered from backup. It covers clock changes, year boundaries and leap day. Expect a net **5 100 384,03 Kč**. The test must detect an intentional one-haléř error.
- **Phone volume.** The `--volume` case loads 3,000 practice receipts over 250 working days. After disconnecting and reopening twice, expect one new sale. Excel should show 3,001 payment rows, 251 days and 996 manual checks totalling **1 700 300 Kč** in sales. This scenario sends nothing.
