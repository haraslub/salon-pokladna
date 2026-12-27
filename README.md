# Salon · Mobile checkout for Android

Salon is a Czech-language checkout for one person running a small salon. Pick a service, check the amount and confirm the sale. Large buttons, adjustable text and a short list of favourites keep everyday tasks on one screen.

**Start with practice mode.** It runs in a browser without a domain, Cloudflare account or sign-in. Use fictional sales. The default installation keeps them on this device and sends nothing to the Czech Financial Administration.

| Choose a service | Check the total | Change settings |
| --- | --- | --- |
| ![Home screen with large service tiles](docs/obrazovky/prodej.png) | ![An 800 Kč treatment with payment options](docs/obrazovky/platba.png) | ![Four tiles for prices, text size, help and administration](docs/obrazovky/nastaveni.png) |

These examples use fictional prices. The guides quote the Czech labels you will see on the phone. **Kč** means Czech crowns.

## Try a sale on your computer

Download and unpack the source. Install [Node.js](https://nodejs.org/) 22.22.3 or later with npm. From the project folder, run both commands.

```sh
npm ci --ignore-scripts
npm start
```

Open [Salon on this computer](http://127.0.0.1:8078/). Look for **Nanečisto** (practice) at the top.

1. Choose **Ošetření** (treatment).
2. Choose **Hotově** (cash).
3. Check **800 Kč** and tap **Potvrdit prodej** (confirm sale).

Open **Účtenky** (receipts). You should see a single sale for 800 Kč. Press Ctrl+C in the terminal to stop the server.

[Practise on Android over USB](docs/telefon.md#practice-over-usb) · [Print the practice card](docs/jak-na-prodej.pdf) · [Try a discount or correction](docs/zkouska.md)

## Choose a version

| Version | Where the sale goes | Start here |
| --- | --- | --- |
| **Nanečisto** · Practice | Stays in this browser. The QR option is a simulation. | [Android setup](docs/telefon.md#practice-over-usb) |
| **Zkouška EET** · Private trial | Sends fictional sales to the Financial Administration’s developer Playground when you confirm. | [Cloudflare setup](#host-a-private-trial) |
| Dedicated register | Separate installation, identity and storage. Reporting starts only after explicit setup and activation. | [Owner checklist](docs/register.md), [administration](docs/operations.md) and [handover tests](docs/testing.md) |

EET is the Czech system for electronic sales reporting. **Keep using your current register for real sales** until you have checked the [current requirements](https://eet.gov.cz/), registration, certificate, access controls, recovery and the actual phone with the owner. Review the [reporting and correction notes](docs/eet.md), [compliance matrix](docs/compliance.md) and [six-record rehearsal](docs/rehearsal.md) before considering a switch.

An optional [administrator dashboard](docs/dashboard.md) gives a second approved Google account access to receipts, reporting status, exports, backups and phone support. Choose **Ukázat pokladnu** to demonstrate the checkout with sample products. The operator keeps the same sale screen.

The dedicated register uses a separate private signer. New installations require a single Cloudflare administrator with two-factor authentication and account enforcement. See [renewal, optional alerts and offline DIS+ comparison](docs/operations.md) before enabling either release.

## Host a private trial

For one operator, you need a Linux computer with Node.js as above, `/usr/bin/python3` with `python3-cryptography`, a domain on Cloudflare, Workers with Durable Objects, Zero Trust and the operator’s Google account. Check [Cloudflare pricing and limits](https://developers.cloudflare.com/workers/platform/pricing/) first.

1. Choose an unused subdomain directly under your domain. Create or select your Cloudflare Zero Trust team.
2. [Connect Google to Cloudflare](docs/cloudflare.md#1-connect-google-to-cloudflare). Use the team domain for the Google callback and check sign-in with **Test**.
3. From the project folder, install both sets of dependencies, run local checks and start the [one-operator setup wizard](docs/cloudflare.md#first-installation-with-one-operator).

   ```sh
   npm ci --ignore-scripts
   npm --prefix cloudflare ci --ignore-scripts
   npm --prefix cloudflare test
   npm --prefix cloudflare run trial:connect
   ```

4. Enter the trial hostname without `https://`, the team domain, the operator’s email and a temporary Cloudflare token. Check the hostname before confirming. The wizard restricts access to one account and deploys the trial. Revoke the token even if setup fails.
5. Run `npm --prefix cloudflare run trial:verify`. Open the address in a private window and check that it asks you to sign in.
6. On the operator’s phone, [open the site in Chrome](docs/telefon.md#first-google-sign-in), choose the approved Google account and look for **Zkouška EET**. Use **Add to Home screen** or **Install app** if offered.

**Do not send money during a trial.** A QR code can initiate a real transfer. Cancel in the bank app after checking it. Only the bank can confirm that money arrived. An EET acknowledgement confirms reporting.

[Cloudflare setup, updates and rollback](docs/cloudflare.md) · [Print the trial card](docs/zkouska-eet.pdf)

## Hand the phone to the operator

| Task | Where to go |
| --- | --- |
| Set prices and favourites | **Nastavení → Ceník** (settings → price list). Use **Jiná částka** for a one-off price. |
| Make text larger | **Nastavení → Větší písmo**. The choice survives a restart. |
| Share, print or correct a receipt | Open **Účtenky** and select a sale. Open **Další** for corrections and reversals. For transfers, **Další → Kontrola** opens the manual check. Handle any money separately. |
| Check transfers or export records | [QR payments and Excel or CSV exports](docs/payments.md). After the first sale, open **Nastavení → Správa → Export pro účetní**. |
| Change phones | [Back up practice or trial data](docs/recovery.md) before clearing any browser data. The [dedicated register](docs/register.md#backup-and-recovery) has its own recovery procedure. |
| Get help | In the trial, save **Telefon na podporu** under **Nastavení → Správa**. Use **Pomoc** to call or [preview a support report](docs/support.md). |

## Run the tests

On Linux, install both sets of dependencies as above. Use Python 3.10 or later with `cryptography` 38 or later, system time zone data and `pdftotext` from Poppler. From the project folder, run the local tests and the mobile browser suite.

```sh
npm test
npm run test:money
npm run test:transactions
npm run browsers
npm run test:browser
```

### Local cashier review

After installing the root dependencies, run `node cashier/build.js` and open `dist/salon-local.html` in a browser. Run `PLAYWRIGHT_BROWSERS_PATH=.playwright node cashier/check.js` for the touch and storage checks. Use only sample sales. The self-contained file uses a separate practice database where browser storage is available. An isolated reader keeps data only until reload. No reporting, bank, call or account connection is present.

In this preview, **Účtenky** groups saved receipts by day, newest first. At QR checkout choose **Ano, odeslala** only once the customer confirms sending the transfer. Choose **Nevím · pozastavit** if uncertain. The green result confirms the sale was saved. The cashier can continue without revisiting the receipt.

Between sales, **QR ke kontrole** on the home screen shows how many transfers are still awaiting review. When she has time, the cashier can compare each sale with her own account statement. Use fictional examples in this preview. **Zkontroluji později** keeps the transfer open. Only **Ano, peníze přišly** records that she saw the incoming payment. **Vrátit ke kontrole** immediately reopens a mistaken confirmation. These actions leave the sale and its receipt unchanged. The daily sales totals in **Přehled zkoušky** include transfers awaiting review.

Choose **Přehled zkoušky** below the checkout to simulate a failed final save or a delayed report and review the last 100 diagnostic events. A blocked save retains the original request for **Zkusit uložit**. Keep the window open if storage is unavailable. Delayed reports are simulated separately from receipt storage and manual transfer checks. The review controls are for testing and provide no account separation. This build is independent of the hosted packages.

The [release checklist](docs/testing.md#run-local-tests) explains the four pull request checks, the 100,000-sale simulation and how to reproduce a failing batch. For the complete run, install both browser engines as described there and run `npm run test:release -- --webkit`. All those checks use fictional records and local services. The separate `test:eet` and `start:eet` commands use the remote developer environment.

### Optional simplified trial checkout

The standard hosted build keeps **Správa**, manual backups, all payment methods, discounts, receipt corrections and support sharing. To package the simplified phone for a separate trial, run `npm --prefix cloudflare run build -- --cashier`. The selection is made at build time and applies to checkout profiles only. The regular build command selects the standard phone again. Neither command changes a deployed site or enables the simplified layout on a dedicated register.

Use fictional sales only. Finish any payment or failed save before changing builds. Close all trial windows once the update has installed. Both layouts read the same trial records for the signed-in profile. The simplified phone offers cash and QR for new sales. To edit an existing basket line, choose **Upravit**. A tile uses today's catalogue price, so a discounted or older price stays on its own line. The first three catalogue items fill vacant favourite tiles. **Jiná částka** stays available.

The public package has no automatic backup service. Use **Nastavení → Pokladna → Záloha a obnova**. Keep the original phone until the replacement has verified the copy against the trial journal. Configure the QR account separately. For an existing bank transfer, refund or reversal, **Převody ke kontrole** distinguishes incoming and outgoing money. A recorded absence of a transfer also finishes that check. Reopen a decision later under **Nastavení → Přehledy → Zkontrolované převody**. No bank action or receipt change occurs.

The simplified layout checks that it can draw a QR code before it starts a payment. Leaving setup keeps the basket unpaid. If a sale fails to save, keep the phone open and choose **Zkusit uložit**. Never collect again on a retry. If several windows are open, use **Načíst poslední stav** to see the saved version. A verifiable retry keeps its original time and amount. If both storage methods fail, closing the window can lose an unsaved request.

Use the original checkout window to finish a payment. If the phone is full, free space outside Salon and retry there. Do not clear Salon data. A second window cannot finish a payment held only in the first window. On browsers without Web Locks the service worker asks the other open checkouts before proceeding. A sleeping window can temporarily block this check. Return to the original window and finish the sale there. The browser may not warn before closing a tab.

The phone can resend the same report when a connection breaks after the journal receives it. The journal compares the register, receipt number, time, amount, kind and parent before acknowledging a replay. The browser tests exercise this path with an in-memory journal and simulated delivery.

If the standard trial loses access to browser storage used for an earlier payment, it can still show committed receipts from its database. Payment, correction and backup actions stay closed until the earlier evidence can be checked. Restore storage access on the original phone and reopen it. Do not clear the browser.

Run `npm run test:browser -- browser/cashier-*.spec.js` for catalogue and favourite changes, QR setup, slow saves, competing windows, interrupted payments, transfer decisions and verified manual recovery. The mobile release suite exercises both layouts in the browser. To verify the optional assets against the local Worker, run `npm --prefix cloudflare run check`, then build with `--cashier` as above and run `(cd cloudflare && node check.js --cashier)`. Run `npm --prefix cloudflare run build` to return to the standard package.

## Contribute safely

Keep private configuration, credentials, backups and customer data outside Git. Check the author name and email before committing. Use fictional examples in public issues. Omit real receipts, access codes, statements, diagnostics and screenshots containing personal information.

## License

Salon is available under the [MIT License](LICENSE). Libraries and fonts retain their own licenses.
