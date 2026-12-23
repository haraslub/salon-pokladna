# Salon register · operator and administrator guide

**Status on 22 December 2026.** This dedicated register is ready for local testing. The [private developer trial](cloudflare.md) has its own address and uses fictional sales. Set up the owner’s identity, credentials and reporting only with the owner present and with approval. Keep MOJE eet in use until you verify the switch. Enter each real sale in one register only.

[Operator card (A4)](salon-pokladna.pdf) · [Handover tests](testing.md) · [Administrator setup](#administrator-setup) · [Troubleshooting](#daily-use-and-troubleshooting) · [Recovery](#backup-and-recovery) · [Certificate renewal, alerts and DIS+ comparison](operations.md)

## Show the operator

These screens show fictional prices in a local browser at 360 pixels wide. The interface is in Czech. The instructions below quote the buttons exactly.

| Choose a service | Take payment | Open settings |
| --- | --- | --- |
| ![Four large tiles on the home screen](obrazovky/prodej.png) | ![An 800 Kč treatment and payment choices](obrazovky/platba.png) | ![Price list, larger text, guide and administration](obrazovky/nastaveni.png) |

1. On the intended phone, open the link in Chrome, select the operator’s Google account and tap **Otevřít pokladnu** (open register). Under **Nastavení → Správa**, choose **Přidat na plochu** (add to home screen). If installation is missing, try Chrome’s three-dot menu.
2. Select a service. Add a product with **Přidat položku**. For a one-off service, choose **Jiná částka** and enter its name and price. To discount an item, use **Upravit nebo dát slevu → Sleva** before payment.
3. For cash, choose **Hotově**. Check the total and collect the money. Only then tap **Peníze jsem převzala** (cash received).
4. For **QR platba**, show the code. Once the customer enters the payment order in their bank, tap **Platba zadána** (payment ordered). Check your own bank for incoming funds and record the result in **Kontrola převodu** (transfer check). From a saved receipt, use **Další → Kontrola** to review or update it. Salon has no bank login.
5. **EET potvrzeno** means the authority accepted the report. If the result is pending, leave the original sale in place, reconnect and reopen Salon. Use **Pomoc** (help) to call support if needed.

The home screen shows favourites and **Jiná částka**. Use **Další služby a produkty** for other services and products. Open **Nastavení** (settings) for **Větší písmo** (larger text), **Ceník** (price list) or **Návod** (in-app instructions adapted to your payment options).

## Share or print a receipt

1. Tap **Účtenka č. …** (receipt number) after checkout or open a saved sale under **Účtenky** (receipts). Check the items and total.
2. For a PDF, tap **Sdílet účtenku** (share receipt) and choose an app such as WhatsApp or Gmail.
3. Check both the recipient and attachment in that app before sending. For paper, use **Vytisknout** (print).

If the phone offers **Uložit účtenku jako PDF** (save as PDF), save the file, open it in Downloads and choose **Sdílet** (share). If file preparation fails, try **Tisk nebo uložit PDF** (print or save PDF) and check the preview.

Salon prepares only the selected receipt on the phone and keeps no recipient details. Downloads or the chosen app may retain a copy. Cancelling leaves the sale intact. If delivery is uncertain, check the message in the chosen app. **Never enter the sale again.**

## Amount due

For cash, collect **Celkem** (total) on the **Hotově** screen. Salon rounds the discounted basket once to the nearest crown, rounding up from 50 haléře (half a crown). One item at 99,50 Kč costs 100 Kč in cash. Two together cost 199 Kč. QR payments keep the exact fractional amount. The register prevents a cash sale under half a crown from becoming a zero-value transaction.

You can see the difference during checkout and on the receipt. Excel and CSV include it in the total and show it under **Zaokrouhlení Kč** (rounding). It also has its own row in the **Položky** (items) sheet. Receipts, day totals and EET use the same amount. See [Czech National Bank guidance](https://www.cnb.cz/cs/casto-kladene-dotazy/Jak-postupovat-pri-zaokrouhlovani-po-ukonceni-platnosti-50halerovych-minci) and the [Financial Administration examples on page 11](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/EET_popis_polozek_datove_zpravy.pdf#page=11).

For successive cash refunds, Salon rounds the cumulative value of returned items and subtracts what you have already returned. For the 199 Kč purchase, refund 100 Kč for the first item and 99 Kč for the remainder. Compare the preview with the actual refund. If they differ, go back before confirming. Choose **Jiná částka** or call support. Review corrections and partial refunds with the accountant during setup.

### If payment is interrupted

If the phone closes before you confirm, reopen the same app and check **Rozdělaný prodej** (unfinished sale). Compare the items and amount, the last receipt and any earlier reporting before continuing.

- If no cash changed hands and the customer placed no order, select **Ještě nezaplatila** (has not paid yet) or **Platbu ještě nezadala** (has not placed the order yet). Only then show the code again or take cash.
- If you know payment happened and the sale was never recorded elsewhere, choose **Ano, peníze mám** (cash received) or **Ano, platbu zadala** (order placed). Enter the actual Prague time including seconds. For 14:30:05 enter **143005**. If the date changed, select the actual day too. Verify the amount, date and time, then choose **Uložit bez další platby** (save without another payment). Check any transfer separately in your bank.
- If the time or outcome is uncertain, an older draft lacks the option, or the transaction may already have been reported, **do not guess, repeat payment or start a fresh sale**. Leave the screen open and call support via **Pomoc**. A failed final save with **Zkusit uložit** has its own recovery path [below](#daily-use-and-troubleshooting).

### If a cash refund is interrupted

The live register saves the proposed partial cash refund on the phone before showing a payout instruction. This reserves the amount without posting a refund. Keep using the same phone and browser. If Salon reopens with **Už jste vrátila peníze?** (have you already returned the money?), check the original receipt and amount.

- If you have handed over the cash, tap **Peníze jsem už vrátila**. Enter the actual handover time as above. Check the original receipt number, amount, date and time and tap **Uložit vrácení**. Keep the cash drawer closed.
- If you have definitely given nothing back, tap **Peníze jsem nevrátila** to cancel the pending step. Then start again if necessary.
- If uncertain, leave the question open and call support through **Pomoc**. Resolve this step before switching phones. The independent backup contains committed receipts only.

The same question appears after switching apps. Opening a refund screen records when you started the step. It cannot establish when you paid out the money. If the time is unknown or ambiguous, call support.

## Before installation

Read the [administrator checklist](operations.md#before-entering-any-private-data). These instructions cover a new register. Older single-Worker installations and owner files without the separate wrapping key need a reviewed migration. Preserve the existing site, owner file, phone and journal. Never run a fresh install over them.

- **Owner.** Check the salon and its unit number in **DIS+ → Evidence tržeb → Správa evidenčních jednotek** (sales reporting → manage reporting units). Record the EIČ identifier with its CZ prefix privately. Avoid creating a duplicate unit. [Official registration instructions](https://eet.gov.cz/cs/zacinam-s-eet/jak-zacit-evidovat)
- **Together.** Verify the seller’s name, business identification number (IČO), registered address, actual prices, up to four favourites and optional Czech bank account. This release covers one non-VAT payer in the standard regime selling their own services and goods in Czech crowns, with cash and in-person QR transfers. Discuss vouchers, deposits, tips, third-party sales, remote payments and other regimes with the accountant first. [Scope and exceptions](https://eet.gov.cz/cs/koho-se-eet-tyka/kdo-musi-evidovat-trzby)
- **Owner.** After approval, obtain a dedicated [register certificate](https://podpora.mojedane.gov.cz/cs/seznam-okruhu/elektronicka-evidence-trzeb-2-0/pokladni-certifikaty/jak-vygeneruji-pokladni-certifikat_-2-4771) in PKCS#12 format. Keep [MOJE eet](https://eet.gov.cz/cs/zacinam-s-eet/webova-aplikace-moje-eet) and its own certificate intact. Store the file and password in separate protected locations. Keep both out of chat.
- **Administrator.** Prepare a phone with a screen lock, automatic time, current Chrome, mobile data and the operator’s Google account. Allow only that exact operator address and, if the owner chooses the [optional dashboard](dashboard.md), the separate approved administrator address. Check the Google Auth Platform audience and test user list if applicable. Set up [Google sign-in through Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/google/). The phone needs no Cloudflare administrator permissions.

## Choose a release

| Release | Separate hostname | Permitted use in this release |
| --- | --- | --- |
| Developer trial | Your private test hostname | Fictional examples sent only to the Playground |
| `rehearsal` | `zkouska-salon.` followed by your domain | 18–31 December 2026 only. Owner-approved test data signed with the owner’s certificate goes to the real system. |
| `live` | `pokladna-salon.` followed by your domain | From 1 January 2027, after separate activation. Real sales only. |

The [Financial Administration announcement](https://eet.gov.cz/cs/eet-2-0-je-ve-zkusebnim-provozu-dostupna-verejnost-1568) describes how the 2026 rehearsal records are excluded from normal operation. Salon uses Prague time. Each release has its own identity, numbering, storage, queue and recovery file. Midnight never converts a rehearsal into a live register. Preserve the old messages without resending them. If you miss the December window, keep MOJE eet in use until an agreed verification and switch. Never enter fictional sales in the live register.

## Administrator setup

Use a verified clean checkout, protected disk, private interactive terminal without recording, Node.js 22.22.3 or later and Python 3.10 or later with `cryptography` 38 or later available in isolated mode. Activate your virtual environment first if needed. Avoid directories containing `.env` or `.dev.vars`. Store private files outside Git and shared folders. Set certificate file permissions to `0600`. Finish local tests with artificial data before entering real details.

```sh
python3 -I -c "from cryptography.hazmat.primitives.serialization.pkcs12 import PBES"
npm ci --ignore-scripts
npm run browsers
cd cloudflare
npm ci --ignore-scripts
npm run test:register
npm run test:register:phone
npm run register -- --help
```

Stay in `cloudflare/`. Run each step separately. The examples below use `rehearsal`. For the separate live installation, use `live` and its own settings. Press Ctrl+C before confirmation to cancel. Enter sensitive data only at the hidden prompts on your own computer. The tool expects the exact Czech confirmation phrases shown below.

### 1. Prepare settings and check the certificate

For a new two-account installation, use [prepare-admin](dashboard.md#setup) in place of the preparation command below. Choose one setup path per register.

`npm run register -- rehearsal prepare` works offline. It reuses only the domain and team from `$HOME/.config/eet-salon/trial.json` or asks for them. Enter the sole Google address and unit number twice, the EIČ, seller details for receipts and an optional account. Leaving the account blank enables cash only. The tool generates a new register identifier and preserves existing files.

To import prices, enter the full path to a private UTF-8 file with no header. Use one semicolon-separated item per line. Keep the Czech type and favourite values exactly as shown in this fictional example.

```text
služba;Masáž obličeje;350;ano
produkt;Krém;249,50;ne
```

`služba` means service and `produkt` means product. The last column marks a favourite with `ano` (yes) or `ne` (no). Keep the JSON representation within 5,000 bytes. Add more items later under **Ceník**. Without a file, rehearsal starts with samples and live starts empty. Choose **Přidat první službu** (add first service). **Mezi oblíbené** (favourite) is preselected for the first item. Use **Vytvořit kopii** (make a copy) for similar services.

Choose a separate passphrase of at least 16 characters. Confirm with `ULOZIT`. Copy the encrypted `$HOME/.config/eet-salon/rehearsal.owner` or `live.owner` file to a second protected location. Keep the passphrase separately. The file holds independent journal and signer keys, identity, optional account and initial prices. It excludes the passphrase and certificate private key. You need both the correct file and its passphrase to read independent backups.

`npm run register -- rehearsal check` reads the `.p12` or `.pfx` file and its password into memory. It checks the EIČ, key, issuer, validity and current public revocation lists. It downloads public certificate authority data without reporting a sale or changing Cloudflare. Resolve any mismatch with the owner before continuing.

### 2. Install with reporting paused

Proceed only with approval. Verify [plan limits](https://developers.cloudflare.com/workers/platform/limits/), SQLite Durable Objects, hostname availability and the correct zone. Approve any paid services separately. Local tests cannot measure actual Cloudflare limits or latency.

`npm run register -- rehearsal install` repeats local checks. Use a short-lived token scoped to the correct account and zone. Review the template for Access Apps and Policies and Workers Scripts management, plus read access to team settings, zone, DNS and Workers Routes. Add **Account Settings → Read**. Confirm personal 2FA and account-wide enforcement for the sole Cloudflare administrator. Revoke the token after use. Never supply a Google password or OAuth secret here. Confirming `INSTALOVAT` creates separate access controls, a register Worker with a protected address and a private signing Worker. The initial version has no usable signing key.

`npm run register -- rehearsal status` reads the settings and checks anonymous redirection to Access, the hostname, sole allowed Google account, administrator protection, signing service connection and owner file associations. Configuration alone cannot prove successful reporting. After an interrupted install, inspect the Cloudflare dashboard for completed steps. Preserve storage and avoid adding a public route.

### 3. Check the operator’s phone together

- The first **Otevřít pokladnu** pairs the browser profile. Use regular Chrome on the intended phone. Avoid private tabs and other devices for this step. Verify denial for an unapproved account and sign back in through Google after signing out. Sign-out can end other sessions on the same team. Google stays signed in.
- Under **Příprava pokladny** (register setup), verify prices and **Údaje na účtence** (receipt details). For QR, select **Zkontrolovat QR kód**, compare the account and 1 Kč in a second device’s banking app and cancel the transfer. Displaying the code sends nothing to EET. Add the correct home-screen icon and check that it opens the paired profile.
- Try large text, TalkBack, returning from a banking app, printing or saving a PDF and [backup recovery](#backup-and-recovery). Check the previous register for pending records. Ask the operator to explain when to confirm cash and QR payments. Practise only in a test environment.

### 4. Check the format and approve activation separately

The owner must be present and explicitly agree. Verify the deployed source and the [current rules and certificates](https://eet.gov.cz/cs/pro-vyvojare/dokumenty-ke-stazeni). Anyone with Worker editing rights can affect how the key is used. Protect administrator access with multi-factor authentication.

1. `npm run register -- rehearsal enable` checks the installation and certificate. Confirming `OVERIT FORMAT` sends a signed 1 Kč format check with `overeni=true` **from the administrator’s computer to the real interface**. Code 0 means success. No sale is registered. You can stop here. [Interface specification](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/EET_popis_rozhrani_v1.2b_EN.pdf)
2. Review [optional alerts](operations.md#optional-administrator-alerts) and, for live only, [automatic renewal](operations.md#certificate-renewal). Press Enter at the optional prompts to keep both off. At the separate activation prompt, recheck all details. `SPUSTIT ZKOUSKU` activates the December rehearsal. The live release requires `SPUSTIT EET`. Activation supplies the private credential only to the separate signer through [Cloudflare Secrets](https://developers.cloudflare.com/workers/configuration/secrets/). Pending entries may be sent on resumption. Reopen Salon on the paired phone to start background checks. Verify **Nastavení → Správa → Diagnostika** and receipt of the activation message if enabled.
3. In the approved December window only, follow the [six-record rehearsal](rehearsal.md) with the owner’s consent. Compare the original sales, reversal, partial return, POK confirmation codes, backup and **DIS+ → Evidence tržeb → Součty** (totals) within half a day. Resolve discrepancies before switching. Resolve pending work, download a backup and pause rehearsal before December ends.
4. Verify the separately approved live register on its first genuine sale. The computer’s format check cannot verify Worker connectivity, payment or acceptance of a sale. Never repeat the same payment in MOJE eet. Check acceptance and totals with the authority. Keep an agreed fallback available for subsequent new sales.

## Daily use and troubleshooting

Confirm promptly when you receive money or when the customer places the payment order, whichever happens first. Use the evening review for reconciliation. If the response limit is genuinely exceeded, resume transmission without delay and within 48 hours of the sale. See [Act 180/2026 Sb., sections 16–20](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/Uplne_zneni_Zakon_o_EET.pdf#page=8) and [practical guidance](https://eet.gov.cz/cs/zacinam-s-eet/prakticke-informace).

| Situation | What to do |
| --- | --- |
| Wrong price before confirmation | Choose **Upravit prodej** (edit sale) and change or cancel the draft. |
| Save failed before payment | Wait before collecting money. Tap **Zkusit uložit** (retry save) and wait for payment instructions. |
| Save failed after confirming a sale or correction | **Keep Salon open.** Tap **Zkusit uložit**. Never repeat the payment or refund. If the phone shut down and the same prompt and amount return, retry saving. Call support if needed. |
| **Rozdělaný prodej** (unfinished sale) asks about payment | Follow the [interrupted payment check](#if-payment-is-interrupted). The question returns even after opening receipts or help. If uncertain, call support before further action. |
| Wrong price after confirmation | In **Účtenky**, select the receipt and choose **Další → Opravit cenu**. This creates a negative reversal and a corrected sale. For an actual partial refund use only **Vrátit část**. Move the money separately. [Correction rules](https://eet.gov.cz/cs/zacinam-s-eet/chyby-a-jejich-reseni) |
| **EET čeká** (pending) | Reconnect the same phone, open Salon and wait. If available, use **Pomoc → Zkusit spojení znovu** (retry connection). Until the Worker receives it, the sale exists only on the phone. Keep Salon open, preserve its data and never assign a new number to this sale. |
| **Záznamy nesouhlasí** (records disagree) | Stop taking payments. Call support. Leave the disputed receipt as it is. Compare the original records and [independent evidence](operations.md#compare-a-backup-with-dis). |
| **Změny ještě nejsou zálohované** (changes awaiting backup) | Keep Salon open on this phone. Reconnect and try **Záloha dat** again. If the warning persists, call support. Never clear browser data or move to another phone while records are missing. |
| **Uložené prodeje nejdou otevřít** (saved sales unavailable) | Keep the phone and its data intact. Call support to check storage. **Salon je nastavený pro jiný telefon** instead means the register expects a different phone. |
| Register paused or recovery required | Stop taking or refunding money. If a transaction happened, leave it alone. Call support to verify what was saved. |
| **Pokladna potřebuje kontrolu.** (register needs checking) | Call support and read the message. Preserve the phone and copies. Before continuing, the administrator must reconcile history, amounts, prices, transfer checks and reporting status. Never repeat the sale or delete records. |
| Rejection or warning | Contact support immediately with the number, status and code under **Pomoc**. Rejections appear first. Tap **Ukázat další záznamy** for more. Check rejections with the authority. After resolving the cause, resume the same rejected entry. Never resend an accepted sale with a warning. |
| Customer requests a receipt | Check seller, IČO, registered address, date, items and price. [Share the PDF or print it](#share-or-print-a-receipt). See [consumer receipt guidance](https://coi.gov.cz/faq/d-musi-mi-podnikatel-vystavit-doklad-o-poskytnuti-sluzby-2/). |
| Accountant requests records | Choose **Nastavení → Správa → Export pro účetní** and a period. Excel includes items, payments, totals, transfer checks and EET status. CSV contains payment rows. Downloading a file does not file a tax return. |

A previously connected register can reopen offline while its Access session remains valid. Check the exact expiry under **Nastavení → Správa**. Sign-out or expiry requires an internet connection. Once the Worker has the record, the server can retry with the phone closed. A record still on the phone requires reopening Salon. If uncertain, compare the register, summary and DIS+ immediately, before the 24-hour warning.

### Share a report with support

Choose **Pomoc → Sdílet hlášení** to preview the app version, connection status, error codes and up to 20 recent steps from the past hour in this open session. **Vybrat příjemce** opens the share sheet. Check the recipient. **Kopírovat údaje** copies only the preview. The operator decides whether to share it.

On a managed register, **Poslat kroky správci** sends the displayed sequence of step names to the dashboard. The latest report is visible for up to seven days. The preview excludes amounts, receipts, service names, personal data, tax identifiers and the bank account. Closing the page clears the steps. Avoid screenshots containing sales.

| Code | Check |
| --- | --- |
| E4 | Certificate and signature with the owner |
| E3 | Message format |
| E-1 | The register retries later |
| W4 or W5 | Clock and sale time |
| W6 | Reporting unit |

E indicates an error. W indicates a warning. Never repeat an accepted sale. See the [official code list, sections 3.4.4 and 3.5.4](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/EET_popis_rozhrani_v1.2b_EN.pdf#page=30).

## Backup and recovery

### Keep an independent copy

The phone checks each page against the reporting revision at the start of the download. If a reply arrives during a multi-page download, wait for the results to settle and download again. The recovery tool also rejects a mixture of revisions. Older copies without revision information remain readable. The phone and offline reader share a 96 MiB file limit. If a copy exceeds it, preserve the phone, server journal and previous backups and contact support.

After work, reconnect and download a `.salon` file from **Nastavení → Správa → Záloha dat**. Store it securely outside the phone and Cloudflare. Repeat regularly and before changes. The copy includes records, EET results at download time, the catalogue and manual checks. Drafts remain on the phone. Phone-only pending sales block download. Recheck unresolved reports when connected.

On a private computer, run `npm run register -- live recover` for live data, or substitute `rehearsal` for that release. Supply the matching `.owner` file, passphrase and downloaded backup. Confirm `EXCEL` to create a readable, owner-only workbook under `$HOME/.config/eet-salon/recovery/`. Protect it. Compare the count, final sequence number, POK, total and price list. This read-only recovery cannot send sales, overwrite the server or start a new number sequence.

Run `npm run register -- live audit` to check a backup without creating an Excel file. The [offline comparison guide](operations.md#compare-a-backup-with-dis) describes the optional DIS+ CSV check.

### Pause reporting

Contact the operator directly before pausing and verify the stop on the phone. While a payment or correction is open, the phone checks readiness before revealing the instructions and checks again about every five seconds while visible. On returning from another app or unlocking the screen, wait for the payment instructions to reappear. A pause can take time to reach a connected phone and each open tab. Use one tab and confirm that it shows **Pokladna je pozastavená**. Salon remembers the stop when reopening offline. Reconnect and reopen after the administrator has verified that it is safe to resume. A disconnected phone cannot learn of a new pause until it reconnects. **Bez spojení** means the last verified offline session is in use. When in doubt, stop collecting and refunding money until the administrator confirms the current state.

`npm run register -- live pause` with `POZASTAVIT` closes the register first and then clears the active signing settings. The encrypted signer database remains intact. If either step is uncertain, check both deployments immediately. Verify the pause on a connected phone. An in-flight request may still finish. Check its result. Previous versions may retain the prior settings. If misuse is suspected, immediately discuss notifying the tax authority and revoking the certificate with the owner under [section 14](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/Uplne_zneni_Zakon_o_EET.pdf#page=8).

### Replace a phone

Use the latest owner file. New installations keep a numbered binding for each phone generation. If the file is outdated, a marker is missing or a deployment predates these markers, activation and replacement stop. Emergency pause remains available with a matching register identity. Preserve the journal and all owner files. Verify the current generation with the administrator before migration. Never guess a generation, create a second register or remove a marker to resolve a mismatch.

1. If lost, lock the device and revoke Google and Access sessions first. Stop using Salon for sales. Remote deletion of offline data is unreliable. For a planned replacement, resolve pending records and verify a backup first. Review any sales that may never have reached the server with the owner.
2. Run `npm run register -- live replace`. After `NOVY TELEFON`, the owner file records the replacement in progress. The tool pauses the register and records the new device number after confirmation.
3. If interrupted, run `status`. Only if it reports an unfinished replacement, run `replace` with the same owner file to reuse the same number. Activation stays blocked until completion. Never repeat a completed replacement.
4. Refresh the protected copy of the `.owner` file. Open the same address on the new phone with the same account. The server restores history, prices and checks without replaying sales. Compare against backups and verify rejection of the old phone. Only then resume with `enable`.

### Renew the certificate

The administrator tracks expiry. The phone warns during the final 30 days for manual renewal and 14 days for automatic renewal. Review [automatic renewal and recovery](operations.md#certificate-renewal) before opting in. For manual replacement, obtain a newer dedicated certificate for the same EIČ in advance. Use the original `.owner` file, `check`, `status` and a controlled `enable`. Verify the new validity under **Nastavení → Správa → Diagnostika**. Identity, numbering and history stay intact. Review any change of account, seller or unit with the owner before acting. A cash-only replacement can still record a return or price adjustment against an earlier QR receipt. It cannot start a new QR payment. Check any actual transfer or refund separately. Avoid manual edits to the deployed service.

### Recover from a server failure or rollback

Pause transmission, separate uncertain transactions and preserve the data before changes. Plan [Cloudflare SQLite recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) with administrator access, a stopped queue and the original register and signer object identities. Reconcile both histories together. Reverting code without review or restoring an old database into an active register risks repeated sales or restored access for a revoked device. Before enabling, verify completeness and ordering against the phone, independent backup and DIS+. Resolve uncertainty with the authority.

## What local tests cover

The [test checklist](testing.md#run-local-tests) lists commands and expected amounts. The phone verifies receipt contents when reading an acknowledgement. Before every send or retry, the server compares queued data with the original receipt. It blocks mismatches while allowing other independent accepted entries to finish. Preserve numbering and the register identity until any discrepancy is explained.

If an IndexedDB write fails after confirmation, Salon tries to keep retry details in local storage, including the sequence, time, data version and necessary correction amounts. On reopening, it compares the instruction with the original record. **Zkusit uložit** preserves the amount and time. Opening the app alone creates no sale. If both stores fail, the page may hold the only retry information. Keep it open until the outcome is clear.

Local tests build both releases, generate temporary certificates, simulate Google, network changes, time and the authority, and check signed replies. They cover outages, rejection, price correction, device isolation, downloading and checking backups, and phone replacement. No live register is activated.

The phone stores IndexedDB data and settings in its Chrome profile. Protect the unlocked device. The server encrypts receipt lines and the price list. The queue needs access to amounts, times, correction links and reporting outcomes. Keep sales and sensitive details out of diagnostics, chat and Git. No customer data is required. The dedicated register has no remote support account. The preview stays on the phone until the operator shares it. Opt-in [administrator alerts](operations.md#optional-administrator-alerts) send separate fixed messages.

Before real use, verify accounts, permissions, current certificates and revocation lists, the Worker’s connection to the authority, response time, actual DIS+ totals, session expiry and usability on the operator’s device. [Reporting background](eet.md) · [Handover tests](testing.md)
