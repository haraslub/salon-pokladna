# Running the dedicated register

Use this guide with the [installation steps](register.md#administrator-setup). It covers new, single-operator installations. Practice and the developer Playground have separate code, storage and credentials. Local tests use fictional identities with simulated services. They give no evidence of an actual Cloudflare rollout, real renewal, tax acceptance or bank settlement.

## Before entering any private data

1. Use a protected administrator computer and a reviewed release. Confirm the Git revision and all [four checks](testing.md#pull-request-checks) on protected main. Run the tests with disposable data. Keep passwords, private files and the Cloudflare token out of Git, shell history, support reports and chat.
2. Enrol a [Cloudflare second factor](https://developers.cloudflare.com/fundamentals/user-profiles/2fa/). Add a spare factor, save recovery codes separately and test a fresh sign-in before enabling account-wide **2FA Enforcement**. Keep the existing session until recovery works. Check the operator's Google protection separately.
3. Review account members, outstanding invitations, Worker edit access, OAuth grants, deployment integrations, user tokens and account tokens. Remove unused access with the owner's approval. The installer expects exactly one accepted Super Administrator with personal 2FA and account enforcement enabled. It cannot certify the token inventory or monitor future dashboard changes. An administrator with Worker edit rights can still change program behaviour and key use.
4. Use a temporary token scoped to the intended account and zone. Review the installer template and add **Account Settings → Read** for [account](https://developers.cloudflare.com/api/accounts/methods/get/) and [member](https://developers.cloudflare.com/api/accounts/members/methods/list/) checks. Revoke the token when finished. Keep the operator out of the Cloudflare dashboard.

### What gets installed

| Component | Has access to | Where it runs |
| --- | --- | --- |
| Phone | Paired operator's receipts, prices and local payment state | Regular Chrome profile behind Google Access |
| Optional [dashboard](dashboard.md) | Read receipts, export, prepare changes and pause checkout | Separately approved administrator’s browser |
| Register | Journal, receipt recovery key, payment checks and a reference to the paired signer | Dedicated Worker and SQLite Durable Object per release |
| Signer | Signing credential, independent wrapping key, pinned issuers, renewal state, confirmations and optional private webhook | Separate Worker and Durable Object per release, reached through a [service binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/) |
| Owner | Encrypted settings file, initial certificate and recovery access | Trusted computer with separate protected copies |

Only the register has a hostname. The private service offers readiness, a read-only status summary, a structured sale submission, confirmation comparison and fixed notices. It has no general signing or key download API. The signer sends the EET request and verifies the response. It retains an encrypted confirmation tied to that exact sale. The same receipt can recover its earlier POK after a lost reply. A conflicting amount or confirmation code stops new payments. A receipt with disputed evidence stays out of automatic and manual retries, even after restart. Preserve the earlier confirmation and compare the affected records with DIS+ before acting.

The owner tool checks fixed build names and configuration, Access, the selected zone's routes, custom domains, preview settings, service binding, expected secret names, administrator protection and selected logging settings. It repeats checks before enabling. Compare the deployed versions and source with the reviewed release yourself. These checks cannot prove remote code identity, exclude every route in other zones or stop an authorised editor. Check [Worker limits](https://developers.cloudflare.com/workers/platform/limits/) and the plan before use. Review changes in a separate release. Preserve both object namespaces and existing backups.

If an installation stops, review both Workers before retrying. A private settings update alone cannot start a new activation. Reopen on the paired phone after enabling to establish the new pairing between services and start alarms. Use [pause](register.md#pause-reporting) if uncertain. The emergency pause can proceed even when routing or administrator checks fail. It checks the account, zone, dedicated hostname, Worker environment and owner binding before and after confirmation. A mismatch stops the command. If the connection drops or only one Worker changes, treat the stop as unconfirmed. Verify both active versions and run `status` before resuming. Previous [versions](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) and encrypted storage may still exist. A pause does not revoke a certificate.

## When records or backups need attention

- **Záznamy nesouhlasí** means the register needs review. Keep the phone and original backup intact. Record the affected receipt number locally. A rejected receipt and a disputed confirmation require different responses. Only a rejected receipt offers a retry after the underlying cause is resolved.
- **Změny ještě ověříme** means the records changed during the comparison. Salon checks again. An interrupted page resumes from the previous completed page. Three consecutive inconclusive checks on the same page can trigger a notice. Only a stable, complete comparison clears a previous discrepancy in the scan.
- **Změny ještě nejsou zálohované** means changes to prices or transfer checks still need to reach the register. Reconnect and keep Salon open. Three consecutive unsuccessful background uploads, a definitive refusal or an unsuccessful upload during a manual backup can trigger a notice. If a reporting result changes during download, take a fresh backup.
- **Pokladnu je potřeba obnovit** means new payments must stop. During an outage of the signing service, an open register can still save earlier offline receipts within its allowed period. A backup can contain pending EET records. Verify their final status separately. If Salon says records exist only on the phone, keep it intact and call support.

## Recovery rules

| Interrupted operation | What Salon can repeat | What needs a decision |
| --- | --- | --- |
| Cash collection, cash refund or QR display | Reopen the saved basket or refund | Confirm what happened and when before collecting or returning money again. Check transfers separately in the bank. |
| Failed phone save | Rebuild the same request from the original draft and time | Explicitly retry the save. A changed draft or receipt needs review. |
| Report to EET | Retry the same sale with a new message ID. Reuse a saved signer confirmation. | Review a rejection before releasing that attempt. Never recreate the sale. |
| Administrator proposal | Resume the same approved price change on the paired phone | Review conflicting edits. Check current seller settings after a lost response. |
| Certificate renewal | Poll a known request and verify a lost acknowledgement | Check an uncertain initial request in DIS+ before requesting another certificate. |
| Receipt sharing or printing | Rebuild a copy from the original receipt | Choose whether to share or print again. |

A network error schedules a retry. If execution stops before the outcome is saved, the register waits for the current attempt's lease to expire. Repeated interruptions extend the lease from 30 seconds to 60, 120, 240 and at most 300 seconds. A new attempt during the last ten minutes before the original 48-hour mark uses 30 seconds. Three consecutive expired leases queue a reporting alert. The register keeps retrying outstanding reports even after escalation. A verified late reply can still settle the same unchanged sale.

## Optional administrator alerts

During `enable`, press Enter to leave alerts off. To opt in, enter a private HTTPS webhook at the hidden prompt, confirm `UPOZORNENI` and complete activation. Use an owner-approved endpoint that accepts a JSON POST with a single `text` field and returns a 2xx response. The URL is sensitive. Keep it in the signer's [secret settings](https://developers.cloudflare.com/workers/configuration/secrets/) and out of shared channels.

Check that the activation notice arrives after each change of destination. A reply from the previous destination cannot confirm the new one. Under **Nastavení → Správa → Diagnostika** check the last internal comparison, renewal setting and notification status. Delivery means the destination accepted a message. Confirm that the intended person received it.

| Alert | Administrator response |
| --- | --- |
| Rejection, warning, three consecutive interrupted attempts or unresolved report at least 15 minutes old | Check the original receipt under **Pomoc** now. Verify its status before any retry. |
| Reconciliation needs review | Stop taking new payments if records disagree. Protect the original phone and files. Compare the register with DIS+. |
| Backup or sync failed | Reconnect the phone, resolve pending data and verify a fresh independent backup. |
| Certificate, expiry or renewal needs review | Check validity, revocation lists, the owner portal and the renewal procedure below. |

The signer sends fixed messages without names, amounts, items, identifiers, receipt numbers, webhook responses or exception text. The provider can still observe timing and message category. Delivery retries back off from one minute to six hours. Repeated notices of the same kind are suppressed for twelve hours after acceptance. Alerts are best effort. A disconnected phone, disabled signer or failed destination can delay or prevent delivery. A browser cannot confirm that a file remains in Downloads. Verify backups and reports yourself.

## Certificate renewal

Keep the original password-protected file private, with an independent encrypted copy and the password elsewhere. The owner file has separate keys for the register and signer. It contains no signing credential. See the [official CA EET procedure](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/CAEET_postupy_zadost_certifikat_v2.pdf#page=5) and [API definition](https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/caeetapi_jwt.zip).

- **Manual is the default.** Track expiry and replace in advance. Rehearsal always uses manual renewal.
- **Automatic is live-only.** After separate owner agreement, type `OBNOVOVAT` during live activation. A [signer alarm](https://developers.cloudflare.com/durable-objects/api/alarms/) starts the process 21 days before certificate expiry, or at the next opportunity if closer. The phone can be closed. Monitor the first renewal. Alerts and automatic renewal are separate choices.
- The signer records an intent before asking for a replacement. It polls only its own request ID, respects server delays and retries known requests. It checks the package, identity, matching key, pinned chain, usage, policy, validity and revocation lists. It stores the replacement encrypted and checks it again before acknowledging receipt. The previous pair remains available for completing the exchange.
- If the initial response is lost, the software avoids a second request. Once the service assigns a request ID, Salon preserves its waiting period across restarts, including a valid `Retry-After` delay. If the final acknowledgement is uncertain, it checks that same request. A revoked replacement requires immediate review. In a review state, inspect the owner portal and consult the issuing authority before making a new request. Keep the original file and journal. Never adopt another register's pending request.
- Renewal changes the hosted credential. It cannot update a certificate file on the laptop. For reactivation use a valid owner-held credential for the same EIČ. The same starting certificate preserves an already renewed signer. If it has expired or been revoked, arrange a newer dedicated credential with the owner. Never restore an old database just to recover a key.

The [authority's renewal test](https://podpora.mojedane.gov.cz/cs/seznam-okruhu/elektronicka-evidence-trzeb-2-0/pokladni-certifikaty/jak-mohou-vyvojari-otestovat-funkci-obno-4796) uses a genuine, separate test-only certificate and the production CA. The local suite simulates this exchange. Keep automatic renewal off until the owner has approved and verified the real procedure separately. Never use MOJE eet's managed credential or a real sales certificate for development tests.

## Compare a backup with DIS+

The active register scans its encrypted receipts, numbering, line totals, rounding, returns, reporting attempts and private confirmations in pages of 60. It normally repeats every 12 hours and revisits a changing snapshot. It also checks unresolved reports during retries. The screen may show a completed check for an earlier receipt count. **Automatic checks cover local records.** They do not log into DIS+, recover phone-only sales or establish that a transfer arrived.

1. Save a fresh [independent backup](register.md#keep-an-independent-copy). Keep the original files unchanged.
2. In `cloudflare/` run `npm run register -- rehearsal audit`, or substitute `live` for that register. Unlock the corresponding owner file and enter the absolute path to the `.salon` backup. Enter with no date checks the whole backup offline.
3. For an external comparison, obtain the owner's [DIS+ sales CSV](https://podpora.mojedane.gov.cz/cs/seznam-okruhu/elektronicka-evidence-trzeb-2-0/webova-aplikace-moje-eet/jak-pouzivat-sekci-nastaveni-ve-webove-a-4790) for the right unit and period. Enter one Prague date as `YYYY-MM-DD` and the absolute path to that CSV. Keep the download on the private computer. No Cloudflare token, network request, new file or sale is involved.
4. Compare the original sales, reversals, refunds, net amount and [DIS+ totals](https://podpora.mojedane.gov.cz/cs/seznam-okruhu/elektronicka-evidence-trzeb-2-0/jake-informace-jsou-dostupne-na-zalozce-4763). Preserve the files and review missing, extra, duplicate, different or unconfirmed rows. Check timing, register and scope before concluding there is a discrepancy. Never enter a replacement sale to make totals agree.

The importer accepts UTF-8 CSV up to 16 MiB, with a header and semicolon, tab or comma separators. It checks this register's number, receipt sequence, sale time to the second, signed CZK amount and POK. If present it checks EIČ and unit as well. A match requires at least one entry. Warnings require review even when the data matches.

The tested normalised header is `id_pokl;porad_cis;dat_trzby;celk_trzba;pok;id_jednotky;eic_popl`. The last two columns are optional. Use the actual sale timestamp (`dat_trzby`), never the time the authority received the message (`dat_prij`). Include an explicit UTC offset for the repeated October hour. If the instant is ambiguous or missing, stop and check the original source. Keep identifiers as text and exact decimal amounts including negative signs. The importer accepts some Czech headings. The current DIS+ download layout still needs confirmation against an actual owner-approved export. If the format differs, verify the column meanings before adapting a private copy. If any required field is missing, use the manual comparison. A Salon export cannot serve as independent evidence.
