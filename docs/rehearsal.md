# Six-record owner rehearsal

**Use the local simulation first.** From a prepared checkout with both sets of dependencies, Chromium and the browser system libraries, run these commands from the project root.

```sh
npm run browsers
npm --prefix cloudflare run test:register:phone -- --rehearsal --walkthrough
```

This [browser test](../cloudflare/register/walkthrough-phone.js) uses two local Workers, a disposable identity and a simulated authority. It checks all six amounts, acknowledgements, cash total, CSV, Excel and an encrypted backup after a restart. Replace `--walkthrough` with `--tiles` to test the cash-only sample favourites and recovery from an interrupted backup. No DIS+ access, money, deployment or government submission is involved.

## Separate decision for the real interface

**Only with the owner present and explicitly approving each step.** The [Financial Administration's December announcement](https://eet.gov.cz/cs/eet-2-0-je-ve-zkusebnim-provozu-dostupna-verejnost-1568) covers the public trial from 18 December 2026. Records registered in that trial in 2026 are disregarded for regular operation. Salon's separate `rehearsal` installation stops at midnight in Prague as 2027 begins. Leave enough time for reconciliation and resolving problems. If the window has closed or there is too little time left, stop. Do not change the clock, replay a test or enter fictional data in `live`.

1. **Owner** checks **DIS+ → Evidence tržeb → Správa evidenčních jednotek**, the exact unit, EIČ and business details. Keep MOJE eet and its certificate intact. Obtain a separate register certificate privately. Never send keys, passwords, codes or owner records through chat or Git.
2. **Administrator and owner** review the [scope and outstanding checks](compliance.md), then follow the [register setup](register.md#administrator-setup) for **rehearsal only**. Confirm [administrator protection and signer isolation](operations.md#before-entering-any-private-data). Keep automatic renewal off. Check paused status, exact Google access, correct phone, automatic time, seller details and support contact. Use a fresh register with no pending work. Plan a quiet interval with no other test reports affecting the same totals. Record the settled DIS+ baseline for this unit and day privately.
3. **Administrator** gets separate permission for the [format probe and activation](register.md#4-check-the-format-and-approve-activation-separately). The probe contacts the authority. Code 0 checks the format only. Stop there unless the owner also approves activation and all six fictional records. Verify the phone says **Zkouška EET** and the cash screen says **Zkouška s úřadem. Bez platby.** Neither the developer trial nor a live installation is suitable.

## On the phone

For the first three sales tap the matching favourite if its name and price agree. Otherwise use **Jiná částka** (one-off item), enter the name and price, then tap **Přidat k prodeji**. For each sale choose **Hotově → Potvrdit zkoušku**. Wait for **Zkouška potvrzena úřadem** without a warning after each record. Use **Nový prodej** between sales. Take and return no money. There is no need to open a bank app.

| Record | Action | Change in Kč | Running total in Kč |
| --- | --- | ---: | ---: |
| 1 | Ošetření, 800 Kč | +800 | 800 |
| 2 | Krém, 250 Kč | +250 | 1,050 |
| 3 | Obočí, 150 Kč | +150 | 1,200 |
| 4 | Maska, 249 Kč. Before choosing cash, tap **Upravit nebo dát slevu → Sleva**, enter 50 and tap **Použít slevu**. Check 199 Kč. | +199 | 1,399 |
| 5 | **Účtenky → Prodej č. 3 → Opravit nebo zrušit → Stornovat prodej → Potvrdit storno** | −150 | 1,249 |
| 6 | **Účtenky → Prodej č. 2 → Opravit nebo zrušit → Vrátit část**. Under **Krém** choose **Jiná částka**, enter 50, then **Zkontrolovat → Potvrdit vrácení**. | −50 | 1,199 |

## Reconcile and stop

- Reopen **Účtenky**. Expect four sales, one full reversal and one partial return. Under **Nastavení → Správa → Export pro účetní**, download CSV and Excel. Compare all six sequence numbers, amounts, links to receipts 3 and 2, accepted states and POK confirmation codes. Sales total 1,399 Kč, negatives total 200 Kč and net cash is **1,199 Kč**. The phone displays **1 199 Kč**. Keep rehearsal exports separate from tax records.
- Verify there are no unresolved records. Under **Nastavení → Správa → Záloha dat** download a protected copy. Use the [offline recovery procedure](register.md#backup-and-recovery) with the matching rehearsal file. Compare the workbook, count, last sequence, confirmations and net amount. Run `npm run register -- rehearsal audit` for an offline check and optionally compare the [DIS+ sales CSV](operations.md#compare-a-backup-with-dis) when available.
- With the operator informed and all records resolved, run `npm run register -- rehearsal pause` in `cloudflare/`. Verify the pause in `status` and on the connected phone. Check **DIS+ → Evidence tržeb → Součty** for the same day and scope. Allow up to half a day for totals to appear. Expect the baseline plus **1,199 Kč** if no other activity affected it. Check the aggregate separately from the six individual local confirmations.
- If anything differs, **stop and preserve the original phone and files**. A pending response may follow acceptance. Do not invent a seventh record, collect money, repeat an entry in MOJE eet or clear the browser. Review the original number, time, status and any authority code with support. Escalate unresolved discrepancies to the authority promptly. The [incident guide](register.md#daily-use-and-troubleshooting) covers retries and rejection.

Keep the decision, version, date, manual checks and any open issues in an owner-controlled record. Neither a passed rehearsal nor the change of year authorises a live switch.
