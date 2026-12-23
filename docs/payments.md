# QR payments and accountant export

The [Android instructions](telefon.md#verify-the-qr-account) cover the first scan. The [operator guide](zkouska.md#try-a-qr-payment) covers checkout and checking the transfer. No client connects to a bank. This guide covers practice and the developer trial. Use fictional sales for both.

## Test a receiving account privately

On **Nastavení → Správa → Účet pro QR platby** enter the Czech domestic account including bank code, with the prefix if used, or paste the Czech IBAN from the owner’s bank. Never enter login details, a card number, a banking code or a customer name. Compare the displayed numbers with the statement. If they match, tap **Účet souhlasí**, then **Vyzkoušet kód na 1 Kč**. Scan the test on a separate phone, check the destination and amount and **cancel before authorizing**. A QR for an actual destination can initiate a real transfer in a banking app, including in this trial. Do this privately, away from customers.

The simple [MOJE eet settings](https://podpora.mojedane.gov.cz/cs/seznam-okruhu/elektronicka-evidence-trzeb-2-0/webova-aplikace-moje-eet/jak-pouzivat-sekci-nastaveni-ve-webove-a-4790) were a reference for this flow. The trial does not use or change the official app.

| Version | Where the account goes |
| --- | --- |
| Nanečisto | No generator and no account entry. The QR choice is only a practice label. |
| Local trial | Memory of the open page only. Refreshing or closing it clears the account. |
| Private hosted trial | The checkout profile remembers its account in this browser on a trusted device. Helpers cannot display a payment code. |
| No destination | No code appears. Use **Nastavit účet** to add and confirm the receiving account. |

Use **Změnit účet** to repeat the verification or **Odebrat účet** to clear it. A change in another tab hides an open code. The app does not send the destination to EET, a QR service, support or the hosting provider. Neither the destination nor the QR image is part of the backup or export. Browser storage on an unlocked device is accessible to anyone who controls it. Use a screen lock, separate browser profiles, and a private phone. Recheck the account after moving or restoring. Before real operation, require owner-controlled changes and independent verification of the beneficiary.

## Checkout and reconciliation

Choose **QR** to see the code and the saved receiving account below it. On a recovered draft, check whether payment was already initiated before using **Ukázat QR kód**. The requested amount includes quantities and discounts. Return with **Zpět**. Showing or reading the code leaves the draft untouched. There is no receipt or outgoing request until the operator explicitly confirms the fictional sale. Only the developer Playground receives the test amounts. It cannot confirm payment.

Use one window for checkout. When a second window on the same phone changes the saved basket, the first checks the latest revision and withdraws its stale code. Browsers without tab messaging recheck when the page becomes visible again. Always check the amount before scanning. Hiding a code cannot retract an order already prepared in another app.

At a future live in-person checkout, distinguish displaying the request, the customer placing the transfer order and eventual receipt of the money. For a qualifying payment, follow the [EET timing and correction rules](eet.md) at the relevant event. Do not wait for bank reconciliation to report it. The operator should check her own bank records before concluding that funds arrived.

In the trial, use **Účtenky → Převody ke kontrole** for QR payments and bank transfers, including earlier days. For each sale or outgoing adjustment, record the check manually. A failed transfer and a correction without movement of money are separate from an actual refund. **Nechat na později** keeps the check open. **Ne, nepřišly** (incoming) or **Ne, neodešly** (outgoing) records that no money moved and closes the check. It does not reverse a sale. Use the linked correction on the receipt if needed. On the receipt, open **Další → Kontrola** to see the last check and its time. Changing the decision keeps the previous check in the history. No manual check changes the amount or triggers a second report. The check timestamp records when a person marked it. Use the statement for the bank value date.

## What to give the accountant for a trial review

Open **Nastavení → Správa → Export pro účetní**. By default the file includes every record on this phone in the current version and profile. **Změnit období** selects a year or inclusive dates in Prague time, using the local saved date, or creation date for an unresolved exercise. Later returns are negative on their own dates. Checks are attached to the selected receipts even if done later. A draft is excluded. Make a separate backup for recovery.

- **Stáhnout Excel** produces an offline workbook with a payment-method summary, one row per receipt, item detail and totals by day. If manual checks exist it also includes their history. Monetary cells are numbers. Item names remain literal text.
- **Stáhnout CSV** is UTF-8 with a byte order mark, semicolons and a decimal comma. Import as Czech data. One row represents one local record, including reversals and corrected entries. Original references can point outside the selected period. UTC timestamps distinguish repeated hours on a clock change. Use **Započteno Kč** to reproduce the phone total. Do not add item rows to receipt rows or combine overlapping exports.
- The total reflects saved records. Pending and failed local exercises have zero counted value. A saved trial sale can have a pending or rejected EET test or an unchecked transfer. Inspect those separate columns before relying on any total. Compare with the bank statement, cash records and accountant’s own evidence. The file does not establish settlement.

Stay on the export screen while the phone prepares Excel. Formatting runs locally in the background. Leaving that screen cancels preparation. If the register or an EET result changes during preparation, follow the message and download a fresh copy. CSV is available separately if the browser cannot create a large workbook.

All files are marked **NANEČISTO** or **ZKOUŠKA EET**. Keep downloads private. They are unsuitable for filing taxes. A sales export alone cannot establish the owner’s tax base. Check the [Financial Administration's OSVČ guidance](https://financnisprava.gov.cz/cs/dane/dane/dan-z-prijmu/fyzicke-osoby/podnikatel-osvc) and agree on the real register, reconciliation and record-keeping requirements with her accountant before cutover.

## Verification

The local encoder implements [QR Platba](https://qr-platba.cz/pro-vyvojare/specifikace-formatu/) with one Czech IBAN, CZK, exactly two fractional digits and no free text. It uses integer haléře up to 9 999 999,99 Kč, a four-module quiet zone and error correction M. The [domestic checks](https://www.cnb.cz/export/sites/cnb/cs/legislativa/.galleries/vyhlasky/vyhlaska_169_2011.pdf#page=3) and [IBAN validation](https://www.cnb.cz/cs/platebni-styk/iban/iban-mezinarodni-format-cisla-uctu/index.html) verify structure only. They cannot establish account existence, ownership or bank support.

Run the [local tests](../README.md#run-the-tests). The tests use artificial accounts. An independent decoder reads actual browser pixels. Tests cover failure and retry, role separation, omitted account data, signed corrections, cross-year dates, offline export and the relationship between payment checks, backup history and the test API. A physical phone and bank-app scan remain a separate owner check.
