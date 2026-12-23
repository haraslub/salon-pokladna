# Set up Salon on Android

Use **Nanečisto** (practice) for a local exercise [over USB](#practice-over-usb). The phone needs no DIS+ access. For **Zkouška EET** (the private trial), you need Chrome, an internet connection and a Google account approved for the [private site](cloudflare.md).

Read the [checkout and corrections guide](zkouska.md) first. Use fictional sales in both versions. These steps assume you can see **Nastavení** (settings). In older versions tap the mode name at the top for settings and look under **Přehled** for receipts.

## First Google sign-in

1. Open the private Salon address in Chrome on the operator’s phone.
2. Select the approved Google account. Check for **Zkouška EET** at the top.
3. In Chrome’s three-dot menu, choose [Add to Home screen or Install](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en) if offered.
4. Open Salon from the home screen. Check **Nastavení → Správa** (settings → administration) for the offline access deadline or a message asking you to connect.

Try an interruption. Tap **Prodej → Ošetření** (sale → treatment), lock the phone, unlock it and reopen Salon. If the total is **800 Kč**, tap **Hotově → Potvrdit prodej** (cash → confirm sale). Check for exactly one new 800 Kč sale in **Účtenky** (receipts).

If **Přihlásit znovu** appears, go online and sign back in with the same account. If you already confirmed a sale, check the receipts. Never enter it again. **Test EET potvrzen** confirms only a test submission. If it is pending, reconnect and check **Účtenky** again.

## Support number

In the trial, open **Nastavení → Správa → Telefon na podporu**. Enter the helper’s phone number and tap **Uložit číslo** (save number). Choose **Pomoc → Zavolat podpoře** (help → call support). Check the number and return without calling.

The number stays in this browser after sign-out. Use **Odebrat číslo** (remove number) before handing the phone to someone else. Enter it again on a replacement phone.

## Sign out

1. Open **Nastavení** and tap **Odhlásit se** (sign out) at the bottom.
2. Confirm with **Ano, odhlásit se** or cancel with **Zůstat v Salonu** (stay in Salon).
3. Wait for **Odhlášeno.** (signed out). If you see **Dokončit odhlášení** (finish signing out), Salon is locked. Reconnect and tap the button.

Signing out also ends sessions for other apps on the same Cloudflare team. Google stays signed in. Lock the phone when you leave.

To return, tap **Přihlásit přes Google** with the same account and browser. The phone retains sales, the price list and any draft. Check **Účtenky** for pending sales. Sign-out appears only in the Google-protected version. After an update, close all Salon tabs and windows and reopen the app. Keep the site data.

## Verify the QR account

Work privately with the owner. Use the bank’s own records and keep the account number out of messages.

1. Open **Nastavení → Správa → Účet pro QR platby**. Enter the full domestic account number with bank code or a Czech IBAN.
2. Tap **Zkontrolovat účet** (check account). Compare the account, any prefix and the bank code with the statement.
3. If everything matches, tap **Účet souhlasí** (account matches). Otherwise choose **Zadat znovu** (enter again).
4. Tap **Vyzkoušet kód na 1 Kč**. Scan the test code in a banking app on a second phone. Check the recipient and **1 Kč**. **Cancel the order. Do not send money.**

The local preview forgets the account on reload. The protected trial remembers it in the operator’s browser. Without a saved account, no code appears. Backups exclude the account, so repeat verification on a new phone. To change or remove it, use **Změnit účet** or **Odebrat účet**.

Try **Ošetření → QR**. The code should appear immediately for **800 Kč**. Try a fractional price and a discount too. Return and cancel the sale before confirmation if you wish. [Test a QR payment and check transfers](zkouska.md#try-a-qr-payment)

## Practice over USB

Use a trusted computer and Android phone with Chrome, plus a USB data cable. The computer listens only on `127.0.0.1`. The phone loads the page through the cable. You can keep the site off the public internet.

1. From the [project folder](../README.md#try-a-sale-on-your-computer), start the practice server and leave it running.

   ```sh
   npm ci --ignore-scripts
   npm start
   ```

2. With the owner’s consent, enable **USB debugging** in the phone’s developer options. Open `chrome://inspect/#devices` in desktop Chrome, enable **Discover USB devices** and connect the phone. Approve only the trusted computer. [Chrome device instructions](https://developer.chrome.com/docs/devtools/remote-debugging/)
3. Under **Port forwarding**, enter `8078` on the left and `127.0.0.1:8078` on the right. Choose **Enable port forwarding** and **Done**. This exercise needs just one rule. [Chrome port forwarding](https://developer.chrome.com/docs/devtools/remote-debugging/local-server)
4. In a regular Chrome tab on the phone, open [http://localhost:8078/](http://localhost:8078/). Under **Nastavení → Správa**, wait for **Připraveno i bez internetu** (ready offline). Bookmark the page or add a home-screen icon.
5. Remove the forwarding rule, unplug the cable and restore the previous USB debugging setting. Stop the server with Ctrl+C. Close the phone tab and reopen the bookmark or icon. Check for **Nanečisto** and make sure a draft survives a reload.

Keep the same browser profile, address and port. Chrome stores `localhost` and `127.0.0.1` separately. If site data is cleared or evicted, you may need to repeat setup. [Make a backup](recovery.md) before changing phones. Backups are manual.

For the first sale, open **Pomoc** (help) or **Nastavení → Návod** (guide). Follow the [one-page practice card](jak-na-prodej.pdf). After an interruption, look for the draft or latest receipt before starting again.

## Update the USB installation

1. Reconnect as above, start the updated server and reopen the same address.
2. Open **Nastavení** and wait for **Nová verze je připravená** (new version ready). Close every Salon tab and window. Leave Chrome running.
3. Reopen Salon. If Chrome closed during the download, the previous version may appear once more. Keep the cable connected and try again.
4. Check the price list, latest sale and **Připraveno i bez internetu** under **Nastavení → Správa**. Disconnect as in step 5 above.

If **Neuloženo** (unsaved) appears, keep the page open. If saved data cannot be read, preserve it, check the app version and tap **Zkusit načíst znovu** (try loading again).

## Check the actual phone

- Let the operator try both practice sales without hints. Note any hesitation and whether favourites or [manual prices](zkouska.md#change-a-price) feel easier.
- Enlarge the text, open the keyboard and enter **99,50**. Check the amount, errors and **Uložit** (save) remain visible.
- Try Back, an incoming call, screen lock and reopening offline. In practice, simulate a pending reply under **Nastavení → Správa** and recover the same sale after closing the browser.
- With TalkBack, check control order, totals, quantity changes, errors and results. Try printing or saving a PDF.

Complete these checks with the operator on the actual device before handover. [Full test checklist](testing.md)
