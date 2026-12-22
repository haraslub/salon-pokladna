# Salon and EET 2.0

Checked 22 December 2026 for a single Czech salon, direct payments for its own services and goods, one non-VAT operator and no vouchers. Confirm the owner's actual status with the accountant before cutover. The [compliance matrix](compliance.md) links each requirement to implementation, local evidence and outstanding owner checks. Start with the [local rehearsal](rehearsal.md).

## When to send

Under [Act 180/2026 Sb., §§ 14–20](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/Uplne_zneni_Zakon_o_EET.pdf#page=8), report each qualifying payment by receipt or by the customer's earlier payment order. Cash taken in the salon and transfers initiated in the salon by scanning a QR code normally qualify. Showing a QR code alone does not establish a payment order or settlement. A transfer made later from home without personal contact can fall outside this rule. See [Finanční správa's examples](https://eet.gov.cz/cs/koho-se-eet-tyka/kdo-musi-evidovat-trzby).

Review the day at closing time. Do not collect completed sales for a first submission in the evening. A genuine exceeded response limit permits retry without delay after recovery, at the latest 48 hours after the original sale. The configured response limit must be at least two seconds and appropriate to the connection. Treat a network failure, an explicit rejection and an acknowledgement with a warning differently. A rejected message needs action. Losing the response does not mean the tax office lost the sale.

## Making a correction

- Before payment, fix the draft. A cancellation of an unsent draft has no tax effect.
- If 900 Kč was reported for a sale that was actually 800 Kč, one clear method is to reverse 900 Kč and enter 800 Kč correctly. Keep all three events linked. If only 100 Kč is refunded, record the partial return as −100 Kč instead. Never do both for the same adjustment.
- If a reported transfer finally fails, reverse the sale. A later separate cash payment is recorded once. Check an unresolved transfer before taking the money a second time.
- A negative record cannot itself issue a refund. Money moves separately. For an ordinary sale the authority receives the total and identifiers, not individual product names or the chosen tender. A wrong local description with an unchanged reportable amount does not by itself warrant another tax submission.
- Provide the required consumer proof on request. The practice printout is unsuitable for customers. [ČOI guidance](https://coi.gov.cz/faq/d-musi-mi-podnikatel-vystavit-doklad-o-poskytnuti-sluzby-2/)

See [§ 8 of the Act](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/Uplne_zneni_Zakon_o_EET.pdf#page=4), [official correction and duplicate rules](https://eet.gov.cz/cs/zacinam-s-eet/chyby-a-jejich-reseni), [timing](https://eet.gov.cz/cs/zacinam-s-eet/prakticke-informace) and [submitted fields](https://eet.gov.cz/cs/zacinam-s-eet/evidence-trzeb-v-praxi).

## Developer environment

Follow the [official downloads](https://eet.gov.cz/cs/pro-vyvojare/dokumenty-ke-stazeni), [16 December interface description](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/EET_popis_rozhrani_v1.2b_EN.pdf), [Playground operations guide](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/EET_pristupove_provozni_informace_playgr-5.pdf) and [I.CA trust material](https://www.ica.cz/korenove-certifikaty). XML schema 4.1 on SOAP v4. The trial client targets only the developer Playground. There is no taxpayer registration required for this developer check. It uses a published shared fixture and a unique fictional register.

The verification mode returns an unsigned error-shaped response with code 0 on success. A normal test submission returns a signed test confirmation ending in `-ff`. Validate the signer, SOAP body, exact attempt UUID and test flag before accepting. A fresh message UUID and send time are required on retry. Keep the same taxpayer, unit, register, sequence, sale timestamp and amount. The local total counts each event once. A repeated submission can produce another acknowledgement. Only the authority can verify totals in its own records.

A change in the pinned test bundle, I.CA files or reply signer stops the check. Review replacements against the official publications. Do not bypass these checks. This Playground trust configuration does not establish production readiness.

## Before using real sales

1. Confirm EET applicability and any exemptions. [General operation begins on 1 January 2027](https://eet.gov.cz/cs/eet-2-0-je-ve-zkusebnim-provozu-dostupna-verejnost-1568). January's announced penalty relief does not move that date.
2. The owner activates EET in MOJE daně, enters the salon as a reporting unit (evidenční jednotka) in DIS+ and arranges a dedicated register certificate. [Official procedure](https://eet.gov.cz/cs/zacinam-s-eet/jak-zacit-evidovat). The software itself needs no state certification under the [developer guidance](https://eet.gov.cz/cs/pro-vyvojare/zakladni-informace-pro-vyvojare).
3. Keep the certificate, private key, passphrase and tax identifiers out of messages, support reports, source, notes and browser assets. Prepare owner-controlled access, key custody, expiry, rotation, revocation and an immediate response to suspected misuse under § 14. Do not assume the certificate managed by MOJE eet can be exported.
4. Verify the production endpoint and signer policy separately, reconcile test results, confirm the phone and connectivity, restore backups, check receipt information and rehearse a lost device and prolonged outage. Test only with explicit owner involvement in the approved environment. Never replay a test sale as live.
5. Keep [MOJE eet](https://eet.gov.cz/cs/zacinam-s-eet/webova-aplikace-moje-eet) available until a supervised handover. Use a single register for each sale. Before switching registers resolve any unconfirmed records to avoid a second submission with new identifiers.

## Owner trial and handover

The [18 December announcement](https://eet.gov.cz/cs/eet-2-0-je-ve-zkusebnim-provozu-dostupna-verejnost-1568) opens a separate taxpayer trial in the real environment. It supersedes earlier general availability dates for this rehearsal. The authority says trial records made in 2026 are disregarded for regular operation. Check **DIS+ → Evidence tržeb → Součty** within half a day of an owner-authorised rehearsal. Developer Playground totals cannot appear there. Do not send a simulated 2026 rehearsal after the boundary into 2027. Do not change dates to get around system checks.

The [48-hour activation window](https://eet.gov.cz/cs/zacinam-s-eet/jak-zacit-evidovat) refers to first access to DIS+ itself. [EET activation inside DIS+](https://podpora.mojedane.gov.cz/cs/seznam-okruhu/elektronicka-evidence-trzeb-2-0/jak-aktivuji-elektronickou-evidenci-trze-4762) has its own success notice. In **DIS+ → Evidence tržeb → Správa evidenčních jednotek**, check the existing salon before adding one. [Finanční správa's guide](https://podpora.mojedane.gov.cz/cs/seznam-okruhu/elektronicka-evidence-trzeb-2-0/jake-informace-jsou-dostupne-na-zalozce-4763) says that **Profily MOJE EET** and **Pokladní certifikáty** appear after at least one unit has been created. Confirm the correct salon privately.

Leave the official app's [managed certificate](https://eet.gov.cz/cs/zacinam-s-eet/webova-aplikace-moje-eet) in place. For an independent register, the owner can issue a separate free certificate via DIS+ and CA EET. This is a recommended separation for independent revocation. The Google sign-in on the private trial grants no tax authority access. Keep DIS+ for administration.

The [production operations guide](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/EET_pristupove_provozni_informace_produk-5.pdf) specifies its own authority, certificate profile, revocation lists, signed-response identity, network requirements and register certificate validity of 366 days. Plan renewal and revocation tests with the owner. Re-check the current guidance at handover. Never switch endpoints on the Playground client or reuse its trust assumptions. Follow the [separate register checklist](register.md) for private activation, device checks, recovery and the comparison of accepted amounts with DIS+. Tests for this release use an offline service double until a separately authorised handover. The existing trial cannot load its credentials or send to its endpoint.

The register targets the standard regime. Recheck applicability if the owner switches to the limited [EET OFF regime](https://eet.gov.cz/cs/eet-off/co-je-rezim-eet-off) or qualifies for another exception. Being a non-VAT sole trader alone is insufficient to decide. An exception is a separate question from a delayed submission. Confirm gifts, vouchers, deposits, tips, payments for other businesses and transfers made remotely before enabling any of them.

## Recovery in the dedicated register

The register commits the phone receipt before sending it. The Worker then journals that receipt, its signed amount and links to previous entries before making a government request. A retried receipt number must match the stored entry. A lost phone response can therefore recover the existing acknowledgement. Receipt lines, a catalogue and manual transfer checks can be restored to an authorised replacement phone. The [encrypted download](register.md#backup-and-recovery) also works as an independent read-only copy. It cannot repopulate the sending queue.

The current [production profile](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/EET_pristupove_provozni_informace_produk-5.pdf#page=6) and [I.CA authorities](https://www.ica.cz/korenove-certifikaty) are pinned separately from the Playground. A failure to refresh a required public revocation list leaves the receipt waiting before the first send. A lost SOAP response leaves an uncertain attempt. The next attempt repeats the original six values with a new UUID, time and repeat flag. The register checks the signed body, signer, POK, environment and request UUID before displaying acceptance. As allowed in §3.5.2 of the [interface specification](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/EET_popis_rozhrani_v1.2b_EN.pdf#page=32), an early error may omit a UUID. A mismatched UUID or unverified success never closes a sale.

The first protected setup uses a closed Worker. The owner-side format check runs on the trusted computer. A separate approval enables the selected release. Verify the actual Worker, the phone and the government totals while supervised. A local simulation cannot exercise those external dependencies.

## Recovery behaviour of the developer trial

The phone first commits the immutable receipt and a stable fictional register ID to its own IndexedDB database. Its saved receipts form the outbox. The API accepts only the register, sequence, time, signed haléře, correction type and original sequence. A replay must match the existing record. Acknowledgements are cached on the device. Losing this cache causes a safe status lookup. The server persists each attempt before making the network call. An interrupted attempt is eligible for recovery after a 30-second lease. Timeout is eight seconds. Retries use a fresh message ID. A rejection stays visible for intervention. An accepted warning is never resubmitted as a new sale.

Exercise offline behaviour by confirming a fictional sale without network access, reopening at the same address, restoring the connection and checking **Účtenky**. If the phone is closed before the server sees a record, reopen it to resume delivery. Browser suspension or clearing site storage can prevent delivery. A server process can only retry receipts that reached it. Never assume a phone-only queue is protected against loss. The server stores neither the editable catalogue nor customer details.
