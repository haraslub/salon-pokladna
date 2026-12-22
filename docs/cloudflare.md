# Private Cloudflare trial

The private trial accepts synthetic sales only. Use your own Cloudflare account, DNS zone and Access policies. The setup computer can stay offline after deployment. There is no connection to a production bank or tax endpoint. Neither development nor a successful local check publishes a site.

For an existing installation use [the Czech Android guide](telefon.md#první-přihlášení-přes-google). Only an explicitly approved Google account can open the app. It needs no administrative permissions. [One-time setup](#one-time-owner-setup) is for a new site.

## Local verification

From the repository root with Node 22.22.3 or newer on Linux, run the following.

```sh
npm ci --ignore-scripts
cd cloudflare
npm ci --ignore-scripts
npm test
```

The first test builds the client files, runs Wrangler's deployment dry run and executes the compiled Worker under workerd. Miniflare serves the complete asset directory. Each route must reject a signed-out request and return the expected bytes to an approved test identity. This uses no cloud account and sends no request to EET.

Optional online tests send fictional records to the official developer Playground. Run them only when you intend to contact that service.

```sh
npm run test:eet
npm run test:eet:recovery
```

The test:eet command deliberately exercises a signed 800 Kč sale with published developer fixtures in a disposable SQLite-backed object. It checks that a retry creates no second outgoing request and a conflicting amount is declined. The local runtime uses a synthetic identity provider and relays the exact SOAP request to the developer host over HTTPS. This does not measure Cloudflare edge timing or establish the real Access policy.

The optional recovery exercise sends one more synthetic sale, discards the first response and then leaves the simulated phone idle. A Durable Object alarm must make the next attempt itself. The test checks that the transaction data are identical, the send ID is fresh and the repeat flag is set. Only after the second attempt starts does the test use the read-only backup comparison to check acceptance. Reopening the same sale must cause no further exchange. This tests the compiled local Worker with a real Playground endpoint. Cloudflare account operation still requires separate verification.

For the full handoff, install Chromium with `npm run browsers` at the repository root. In `cloudflare/`, run `npm run test:eet:phone`. The first mobile browser loses its simulated sign-in while confirming a fictional 800 Kč sale. It signs back in, obtains one developer Playground confirmation through the compiled Worker and shares a technical report. A second browser signed in as the helper must find that report with the code. The local test uses disposable storage and a loopback-only simulation of Access.

The separate `npm run test:eet:qr` variant adds a fictional account, decodes the phone's QR pixels, simulates a manual transfer check and downloads the workbook. It runs one synthetic developer transaction and never contacts a bank. Use `npm run test:eet:qr -- --site` to check the selected hostname in the local Worker.

Run `npm run test:install` from the repository root after setting up Chromium. It tests a simulated private first launch before the service worker can supply cached responses. Keep the [manifest request authenticated](https://web.dev/articles/add-manifest#add_the_web_app_manifest_to_your_pages). On the real phone, check that installation works after signing in and that the home-screen icon opens the correct trial. Keep Access active on the manifest, icons and worker.

## Hosting trade-off

- Local practice uses a browser and loopback server and requires no cloud account.
- Cloudflare offers a stable HTTPS address, controlled updates and a separate, durable test journal. It requires domain ownership, an access policy, an operational cloud account, tests for session expiry, and an independent restore plan. The browser continues to hold the catalogue, drafts and receipt lines. A new hostname starts with a separate browser store.
- Check [Workers limits and billing](https://developers.cloudflare.com/workers/platform/pricing/) and [Durable Objects storage pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/). Measure signing and verification under the actual plan before relying on it. Do not silently enable paid features.

## On the phone

Use one locked Android phone. Open the private HTTPS address in Chrome and choose her own Google account. Once **Zkouška EET** appears, the usual sale still takes three taps. Choose **Install app** or **Add to Home screen** after checking the test label. She needs no Cloudflare administrator account, tax login or salon password for this hosted trial.

Use [a passkey on her own device](https://support.google.com/accounts/answer/13548313) or Google two-step verification. Review recovery options before relying on the account. The application allows Google only. An email code or magic link would provide another way in without that Google sign-in. Never add a shared password. A second approved Google account can test independently and help with reports.

## One-time owner setup

Pick a fresh subdomain one level below an active zone in your Cloudflare account. Check existing DNS, Workers and Access applications first. The setup command checks Access only. Use the dashboard route below if you prefer to avoid an API token.

Open [Zero Trust](https://developers.cloudflare.com/cloudflare-one/setup/) in your account. Reuse an existing team. If prompted to set one up, the owner chooses a team name and a plan. The Free plan can still ask for payment details. Enter those only in Cloudflare. Before connecting Google, check for other applications that automatically accept every provider in the team.

### Prepare the target privately

The optional local configuration file is `~/.config/eet-salon/trial.json`. Use a private directory with mode 0700 and a regular file owned by the operator with mode 0600. It accepts just the chosen hostname and, when available, the team from **Zero Trust → Settings → Team name and domain**. The placeholders below are fictional. Leave out the team until the actual name appears in Cloudflare. Keep all credentials, emails, account IDs and bank information out of this file.

```json
{ "host": "salon.example.invalid", "team": "example-team.cloudflareaccess.com" }
```

In `cloudflare/`, run `npm run access:prepare` for offline instructions and the two Google URLs. The other owner commands then reuse the saved hostname and stop on a team mismatch. Writes still require retyping the target. Without a file, the existing owner commands prompt for the hostname.

Use `npm run test:site` for a deployment dry run and local simulation of the selected hostname. It does not navigate to the site, inspect the account, grant access, publish DNS or request a certificate. Only the authenticated dashboard and a real login can verify the deployed configuration.

### 1. Connect Google to Cloudflare

If **Zero Trust → Integrations → Identity providers → Google** already works, use **Test** and skip creating a client. For personal Gmail accounts use the [Google integration](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/google/). Google Workspace is optional.

1. Find the team name under **Zero Trust → Settings → Team name and domain**.
2. In [Google Cloud](https://console.cloud.google.com/) create a dedicated project. Set up Google Auth Platform with a clear app name and owner contact. Use [External](https://support.google.com/cloud/answer/15549945) so the operator can sign in. Personal mode is limited to the creator. If testing requires a list, add only the intended test accounts. Use basic sign-in scopes only.
3. Create an OAuth client of type **Web application**. Replace `<team>` below with the actual team name. Use the team domain even though the app has its own address.
4. In Cloudflare, **Add new identity provider → Google**. Transfer the client ID and secret directly from Google to Cloudflare. Enable PKCE on a new client, save and test. Keep credentials, account identifiers and personal emails out of support messages, shell history, chat, source and notes.

| Google field | Exact value |
| --- | --- |
| Authorized JavaScript origins | `https://<team>.cloudflareaccess.com` |
| Authorized redirect URIs | `https://<team>.cloudflareaccess.com/cdn-cgi/access/callback` |

### First installation with one operator

For the first private trial use just the owner's Google account. No helper is added. Complete the provider **Test** in the existing team, confirm the free plan suits the account and choose an unused subdomain directly under its active Cloudflare zone. Use a private Linux terminal with Node 22.22.3, the dependencies above and /usr/bin/python3 with python3-cryptography. No Wrangler login is needed for this path.

Start the installer inside `cloudflare/` with the following command.

```sh
npm run trial:connect
```

1. The installer checks the Worker locally and verifies the published developer materials. If the private site preset is absent it first asks for the hostname and team.
2. Follow its [Cloudflare token template](https://developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template/) link. Use a short-lived account token in the intended account. Restrict zone permissions to the selected zone. Review the resolved permissions before creating it. Allow **Edit** for Access Apps and Policies and Workers Scripts. Allow **Read** for Access Organizations, Identity Providers and Groups, Zone, DNS and Workers Routes. Decline any additional scopes, billing change or paid feature. A token can affect other applications in the selected account. Keep it private.
3. Enter the one Google address twice, then the temporary Cloudflare token. Type them only at the hidden prompts. Keep them out of command arguments, chat and shared terminals. This command never needs the Google client secret.
4. The installer finds the account through the active zone and checks the expected team, Google provider, existing policies, Worker name, routes, exact DNS records and wildcard records. An existing installation with matching routing and Access gets a read-only check. At the final prompt press Enter to cancel or retype the exact hostname to approve installation.
5. Access is created or checked first. Wrangler uploads the dedicated test Worker with previews disabled. Its developer and sign-in settings are installed and checked by name. After another policy and conflict check, the installer [attaches the custom domain](https://developers.cloudflare.com/api/workers/domains/methods/update/). This creates DNS and starts HTTPS certificate issuance. Revoke the temporary token at the end, including after any error or interruption.

If publication was confirmed but HTTPS is still starting, run `npm run trial:verify` later. It sends six signed-out GET requests and verifies redirects to the selected team's Access login without following them. It requires no API token. Complete the [real phone checks](#4-connect-and-test) separately. A redirect cannot establish that the Google account or the test register works.

The installer will leave a conflicting Worker or domain alone. After an interrupted upload, inspect the Worker and its settings in the dashboard. Keep it disconnected until you have verified its origin, settings and policy. Never delete an existing Worker or its journal to retry installation. If registration exists but there was no upload, repeating the command checks and reuses a matching policy. The remaining sections describe the manual path, including recovery or a later helper account.

### 2. Protect the entire hostname first

In **Zero Trust → Access controls → Applications** add one [self-hosted application](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/). Apply these rules to the new application only. Other services may use their own login providers.

| Setting | Required for this trial |
| --- | --- |
| Public hostname | Exact unused test hostname, no path. Protect all files, icons, manifest, worker and APIs. |
| Login methods | Disable accepting all providers. Select only Google, turn on instant authentication and disable Cloudflare One Client authentication. |
| [Policy](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/) | One Allow. **Include → Emails** with her exact Google email and optionally one separate helper. **Require → Login Methods → Google** for every included email. |
| Exceptions | None. No public path, bypass, additional app at a subpath, wildcard, service token, email domain rule or OPTIONS bypass. |
| Session | 12 hours for this app. Use the same length or inherit it in the policy. HttpOnly on. Keep the default RS256 application tokens. Leave the team-wide session unchanged. |

**Optional terminal path.** From `cloudflare/`, `npm run access:create` creates a [dedicated reusable policy](https://developers.cloudflare.com/api/zero-trust/access/policies/methods/create/) for the chosen hostname and links it to the application by ID. Keep this policy exclusive to Salon. The command checks the saved rules and application. It never replaces existing applications, changes existing policies or touches DNS.

`npm run access:check` only reads the configuration and can also check a manually created application. If a check fails, review the dashboard. After a lost response check first. If only the policy was created, repeating the command can reuse the same named policy after verifying it is unassigned and matches the intended accounts. If the application already exists, the command only checks it.

Use your own interactive terminal. The prompts hide all input. Enter the account ID and a [short-lived API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/). The tool passes the account ID to Wrangler when applying settings. It uses the token only for the Cloudflare Access API. Scope the token to this account with `Access: Organizations, Identity Providers, and Groups Read` and `Access: Apps and Policies Read`. Only creation needs `Access: Apps and Policies Write`. If multiple Google integrations exist, set `SALON_GOOGLE_IDP` privately to the selected provider ID. Revoke the temporary token after setup. Never send it to the Worker.

### 3. Prepare the private test Worker

Use an owner-controlled machine and confirm the account, plan and available Worker name. Stop on any conflict or request to enable paid features. Run the local checks above. Use [Wrangler login](https://developers.cloudflare.com/workers/wrangler/commands/general/#login) in the private terminal. Prefer `--use-keyring` with a supported local keychain. Use `--device` for a terminal without a local browser. Complete the interactive step yourself. Keep all codes private.

With owner approval for the private trial, run from `cloudflare/` in the verified account. Leave `workers_dev` and `preview_urls` disabled. The initial deployment has no route and refuses access without its settings.

```sh
./node_modules/.bin/wrangler whoami
npm run build
./node_modules/.bin/wrangler deploy
node provision-fixture.js --install-test-fixture
```

The last command sends only the hash-checked public developer fixture over a pipe to the existing `salon-eet-playground` Worker. Use the dashboard to set these [encrypted secrets](https://developers.cloudflare.com/workers/configuration/secrets/) or use `npm run access:bind`. The latter first verifies Access using the read permissions above, then uses the separate Wrangler login to apply the login settings. The command checks secret names before and after the write. Only a live sign-in can verify the values.

| Secret | Value |
| --- | --- |
| SALON_HOST | Exact lower-case test hostname without protocol or path |
| ACCESS_TEAM | Team name without the cloudflareaccess.com suffix |
| ACCESS_AUD | This application's Audience tag from Access |
| ACCESS_USERS | One operator Google email, optionally followed by a comma and the helper's exact Google email |
| SUPPORT_USER | Only if a helper was included. Use that second email. |
| PLAYGROUND_CERTIFICATE, PLAYGROUND_KEY | The fixture command installs the published developer signer only. Never use a salon certificate. |
| PLAYGROUND_ISSUER, PLAYGROUND_ROOT | The same command installs the checked authorities for developer replies. |

Cloudflare [limits individual settings to 5 KB](https://developers.cloudflare.com/workers/platform/limits/#environment-variables). The four pieces travel together in a single encrypted settings update. Missing pieces keep the test API closed. Never paste the bundle into one variable.

To remove a helper, first revoke their Access sessions and remove the address from the policy. Review the Worker settings privately, remove SUPPORT_USER and update ACCESS_USERS together. The command will stop before silently removing an existing helper. Keep a separate device or browser profile for each person.

### 4. Connect and test

Only after checking Access and the settings, add the unused [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) to the Worker in Cloudflare. This creates DNS and TLS configuration. Keep the same domain on future releases and verify the policy after changes.

- In a clean private window, a visitor should go to Google. An unrelated Google account must get no app, assets, session or reporting access. There must be no alternative emailed code. Check the exact approved accounts on separate devices.
- [Every request goes through the Worker](https://developers.cloudflare.com/workers/static-assets/binding/) and [signed application token checks](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/). Access enforces the login method. The Worker verifies the issuer, audience, signature, time and allowlisted identity. The phone receives the role, expiry and whether help reports are available from `/session`. Without a helper the Worker declines uploads and the phone offers local help. The helper alone can retrieve a [voluntary report](support.md).
- Test a fictional 800 Kč sale, correction, missing reply, offline restart, renewal, phone installation, update and restore. Verify the [SQLite journal](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) and its [retry alarm](https://developers.cloudflare.com/durable-objects/api/alarms/). No routine end-of-day batch.

## Sign-in recovery

The [Access application session](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/) may renew automatically while the team session is valid. She may otherwise see **Přihlásit znovu**. Select the same account. Check **Účtenky** before entering anything again. A saved draft or pending receipt stays in that browser's local store. Unsubmitted form edits can be lost. Reopen after reconnecting to deliver phone-only records. A help report is never automatically resent.

An installed phone can reopen offline until the last verified expiry. Tap **Nastavení → Správa** to see the time in Prague. If the browser cannot remember the session it says a connection is needed. A home-screen icon alone is no guarantee of offline access.

The app keeps the two roles in separate local stores. This is a convenience on a trusted device. A browser cache or offline marker cannot protect against someone who controls an unlocked device. The device holds local data even after cloud access is revoked. For a lost phone revoke Access sessions, block the account in the app policy, secure the Google account and lock the phone remotely. Preserve the journal. Recover from a verified backup before entering any more records.

## Sign out from the phone

Only the hosted build offers **Nastavení → Odhlásit se**. The user can cancel or confirm. [Cloudflare Access logout](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/#log-out-as-a-user) affects the user's sessions across the team. Cloudflare clears the application cookie immediately and allows roughly 20–30 seconds for revocation elsewhere. Google remains signed in, so a later login may skip the password prompt. Always lock the phone as well.

Confirmation locks the register and replaces the local offline permission with a pending sign-out marker. Other open tabs in the same browser profile lock too. The app calls the same-origin `/cdn-cgi/access/logout` and checks `/session` with redirects disabled. Only a successful logout response or redirect followed by denial or a login redirect on the protected route produces **Odhlášeno.** Neither request is cached. There is no new Worker endpoint or Access exception. **Přihlásit přes Google** navigates through the existing protected `/signin` route.

A lost connection, server error or still-open session leaves **Dokončit odhlášení** on the locked screen. Reconnect and tap it again. Keep the tab open if the browser blocks storage. Sign-out preserves saved drafts, catalogue, payment settings and receipts on this device. The phone pauses new submissions while locked. Work already accepted by the server can continue there. After signing in again with the same account, check **Účtenky** before entering anything else. Never clear site data to sign out.

To check a release, close all old Salon tabs after the update downloads. Reopen online, start a fictional draft and sign out. Back, Escape and an offline reload must leave the register locked. Sign in again online and check the draft without confirming a new sale. Use a fresh private window to check the Google prompt independently.

## Update an existing installation

Use the reviewed private commit and the workstation already signed in to the correct Cloudflare account. Check the existing Worker name, current deployment, custom domain and Access policy. Record the current version for rollback. Leave the first installation command, DNS, policy and encrypted settings alone.

For a client update without migrations, run the following in `cloudflare/` after installing the locked dependencies in both directories. The local test also rebuilds the assets.

```sh
npm test
./node_modules/.bin/wrangler versions upload --keep-vars --dry-run
./node_modules/.bin/wrangler versions upload --keep-vars
```

Check the uploaded [Worker version](https://developers.cloudflare.com/workers/versions-and-deployments/) against the previous one, including the `ASSETS` and `JOURNAL` bindings and the list of encrypted setting names. Keep previews and workers.dev disabled. Use `./node_modules/.bin/wrangler versions deploy VERSION_ID@100%` with the returned version ID, then `npm run trial:verify` to check the signed-out redirects. Confirm the authenticated version on a phone. An anonymous redirect alone cannot establish which app code it serves.

## Rollback

Keep the previous tested Worker version, protect the same hostname and retain the Durable Object and its migration history. Roll back the code to a compatible version only. If in doubt, revoke access to the site while preserving the journal. Never erase the database to fix a deployment and never resend a successful test through another register. An old service worker can stay active until the user closes all open windows. A real release needs its own environment, independent trust checks and the gates in [the EET guide](eet.md).
