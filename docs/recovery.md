# Backup and recovery

These instructions cover practice and developer trial data. For an encrypted `.salon` backup or a paired register, use the [dedicated register recovery procedure](register.md#backup-and-recovery).

## Move to another phone

1. In the trial, wait for confirmation of all pending sales. Open **Nastavení → Správa → Záloha a obnova → Stáhnout zálohu** (settings → administration → backup and restore → download backup).
2. Check Downloads. The file includes the price list, any draft and the sales history. **It is unencrypted.** Keep it in a safe place off the phone. Never attach it to a support request.
3. On the new phone, open the same version at the same address. Start with an empty store. Go to **Nastavení → Správa → Záloha a obnova → Vybrat zálohu** (choose backup). Check the date and counts, then tap **Obnovit ze zálohy** (restore from backup).
4. Compare the price list, totals and draft. Use only the new phone and leave the old copy closed. If anything differs, ask for help and keep both copies. Do not re-enter sales.

## Limits

Backup is a manual download of a JSON file up to 5 MiB. Verify the file exists after using the system download prompt. Store it privately. Use only a trusted copy. It includes readable labels and amounts. The client checks file format, data relationships and mode. It only restores over a fresh store with the starting catalogue and no activity. A file cannot replace an existing edited catalogue, draft or history. Recover in a clean browser profile before making changes. Never clear a phone in order to test a backup.

Practice files and Playground files are separate. A test backup without receipts starts a fresh fictional register. A test backup with receipts requires the same server journal online. The phone compares every receipt in small batches using the original sequence, time, signed amount and correction links. The server requires matching record counts and confirmed results. It cannot verify labels or payment method, which only exist on the phone. The read-only comparison never enqueues a sale. The restored profile stores verified warnings with the imported records, so clearing the local acknowledgement cache cannot resend them. An incomplete or older file cannot resume a later journal. Recovery is for replacing one phone. There is no multi-device sync.

Phone files exclude operator credentials, the signing materials, the support number, help reports and the detailed transmission journal. They cannot reconstruct missing server history or sales made after their creation. Protect the two stores independently.

## Local server journal

Use the installed release and its selected Node version. A separate service directory must be selected through SALON_TEST_DIR when the default local development journal is not the source. Use private destinations with adequate space on a protected volume. The destination directory must not exist.

```sh
SALON_TEST_DIR=/path/to/current-data npm run journal:copy -- /path/to/new-backup
SALON_TEST_DIR=/path/to/new-backup npm run journal:copy -- /path/to/new-recovery
```

This uses SQLite's online backup API to include committed WAL pages. It removes the short-lived support table rows from the copy, vacuums it, checks integrity and foreign keys, and prints record, attempt and unresolved counts. Trust only a successful run. Do not copy just the active main database file. Do not commit the files. A second directory on the same host cannot protect against host loss.

Test recovery using a private disposable directory. Compare counts and totals before connecting any sending service. If a rollback is needed, stop the test service, preserve its original directory, assess newer and uncertain attempts, then switch the service to the verified recovery directory. Keep only one active sender for the register. A stale snapshot can require manual reconciliation. Never automatically replay the gap. The automated test validates restoration of committed sale data and duplicate protection without network access.

For the Cloudflare candidate the operator must separately verify the Durable Object recovery window, restore into an isolated environment, plan independent offsite copies and account for platform retention before use. The SQLite copy command is local only. No recurring or offsite job is configured here.
