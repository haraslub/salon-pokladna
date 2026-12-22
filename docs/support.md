# Helping by phone

In practice, **Pomoc** opens the guide. On a trial phone, enter the optional number once under **Nastavení → Správa → Telefon na podporu**. Use **Odebrat číslo** there to remove it. Only this browser remembers it, including after sign-out. It stays out of backups and reports. **Pomoc → Zavolat podpoře** opens the dialler after setup.

In the private trial with just the operator, **Pomoc → Sdílet hlášení** opens a preview. **Vybrat příjemce** opens the phone’s share sheet if available. Check the recipient before sending or use **Kopírovat údaje** and paste the text into a private chat. A cancelled share sends nothing. Salon cannot confirm delivery. There is no report upload to the Salon server in this mode. A cached offline start uses the same local option until the service confirms a helper is available.

On the local test build or the hosted trial with a separate helper, the operator can choose **Pomoc → Sdílet hlášení → Odeslat hlášení**. She reads the six digits aloud to the person helping her. Do not send a receipt, certificate or screenshot with the code.

The helper can see that a QR preview, manual check or export screen opened, and whether creating a code or file failed. The destination, QR pixels, transfer decisions, selected dates and file contents stay out of the report.

Only the test build keeps a temporary list of up to 20 screen names, storage and transmission outcomes and error categories in memory. A reload clears the list. Only a deliberate send shares the last hour's available steps, relative seconds, app build, platform family, browser family and major version and online status. The server report also includes window width. No recording, typed text, amounts, catalogue, receipt IDs, account information, URL, stack traces or raw browser identifiers enter this report. Network operators and the access provider may have separate access logs. There is no automatic forwarding to chat or email.

If there is no connection, reconnect and tap send again. No report is queued for automatic delivery. In case the response was lost, retrying on the same screen retrieves the existing code. A code is useful for lookup only. The server refuses requests with unexpected fields or events. Reports expire for reads after seven days. The local service removes expired rows on startup, hourly and on new reports. The Cloudflare candidate uses an alarm. The store permits up to 100 active reports.

## Checking a report on your phone

For the [private Cloudflare trial](cloudflare.md), sign in at the same address with the separately approved helper Google account. Use **Nastavení → Správa → Přečíst hlášení**. Enter the six digits with or without the space and tap **Načíst hlášení**. The report shows its arrival in Prague time, app version, browser and phone details and the last steps in order. Seconds count back from the operator's report. A screen name records a visit. It does not prove that the operator completed a sale.

Use **Zavřít hlášení** when finished. Editing the code also removes the old result. A new search requires the code again. A missing or expired code gives the same short message. Check the digits and which test site she used before asking for a fresh report. The operator has no lookup button. Support never needs her sign-in.

## Private investigation

On the computer running the test journal, in its release directory with Node 22, use the following. Substitute the six digits. For a service installation set SALON_TEST_DIR to its data directory first.

```sh
npm run help:read -- 123456
```

This opens the journal read-only. There is no remote lookup on the local phone preview. Each site has its own journal. On Cloudflare the Worker checks the signed identity independently of the profile the phone sends. Only the designated SUPPORT_USER can look up a report. The code stays out of the URL and individual sale records. Never give someone the administrator's account or session.

Ask when the problem occurred and which screen the operator sees. Match the build and sequence of actions against a fictional reproduction. If an EET result is uncertain, check the separate journal before asking her to try again. A support report does not include transaction records. The journal holds signed amounts, timestamps, fictional register and sequence, outcome, error or warning numbers, acknowledgements and request trace IDs. Keep this data private. Use a minimal test, review the fix, run regression tests and verify the updated phone. A report alone never edits a sale or authorises a release.

## If a sale is missing

The operator can ask an authorised agent on the server to check the help code, reporting queue and time of the incident. For example, “I couldn’t confirm a sale in Salon around 2 pm. I have the report code. Please check the logs and find out what happened. Do not send the sale again.”

Use the reviewed checkout with the installed data directory selected. Run `npm run journal:status` for aggregate totals, overdue count, oldest unresolved time and the last 20 attempt times, states and technical codes in UTC. This command is read-only. An exit code of 2 flags overdue data, a rejection or an accepted warning. A queue can contain records that are still inside the retry window. A phone-only draft or unsent record will not appear here.

- If the server has a confirmed sale, reopen the same browser and address. Do not ring it up again.
- If the journal is retrying, verify connectivity and keep the service available. Check the original time. A late queue item is urgent.
- If the journal reports rejection or a warning, examine the specific status privately before choosing any correction. Do not erase the entry or resubmit an accepted warning.
- If no server row exists, first check the phone's own **Účtenky**, the browser profile and its connection. A new hostname or private tab can look empty.

The database can only account for requests the operator actually sent. No automatic surveillance, scheduled review or notification is configured.
