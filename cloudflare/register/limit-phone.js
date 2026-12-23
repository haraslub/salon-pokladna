// Synthetic phone only. A stale copy must never invite another payment.
import assert from 'node:assert/strict';

export async function limitJourney({ getPage, secondTab, tap, visible, confirmed, confirmation, suite, stage,
  disconnect, reopen, downloaded, interruptOpening }) {
  const page = getPage();
  const problems = [];
  const check = (ok, reason) => { if (!ok) problems.push(reason); };
  const button = name => page.getByRole('button', { name, exact: true });
  const unready = 'Částka je příliš vysoká. Upravte prodej.';
  await tap('Otevřít pokladnu');
  await visible('Co přidat?');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const renewalStyle = await page.evaluate(async () => {
    const { profile } = await import('./connection.js');
    const { summary } = await import('./report.js');
    const { renewal, expires } = profile;
    profile.expires = Date.now() + 45 * 86400000;
    profile.renewal = 'review';
    const notice = summary(true);
    Object.assign(profile, { renewal, expires });
    return [notice.className, notice.textContent];
  });
  assert.equal(renewalStyle[0], 'notice attention');
  assert.match(renewalStyle[1], /Obnovu pokladny musí prověřit podpora/);
  // Fill a legal structure near the amount boundary through the public
  // model and database modules to avoid hundreds of setup taps.
  const invalid = await page.evaluate(async () => {
    const { change } = await import('./model.js');
    const { localData } = await import('./storage.js');
    const { trial } = await import('./mode.js');
    let state = await localData();
    for (const action of [{ type: 'custom', name: 'Sada', price: '999999,99' },
      { type: 'quantity', index: 0, qty: 99 }, { type: 'custom', name: 'Krémy', price: '999999,99' },
      { type: 'custom', name: 'Doplněk', price: '1' }]) state = change(state, action);
    await localData(state);
    const ready = (method, lines = state.draft.lines) => trial.valid({
      ...state, draft: { ...state.draft, lines, method }
    });
    const tiny = [{ ...state.draft.lines[0], price: 49, qty: 1 }];
    return [ready('cash'), ready('qr'), ready('cash', tiny), ready('card', tiny), ready('qr', tiny)];
  });
  assert.deepEqual(invalid, [false, false, false, false, true]);
  await page.reload();
  await visible('100 000 000 Kč');
  await tap('QR platba');
  await visible('Částka je pro QR platbu příliš vysoká. Zkontrolujte prodej.');
  assert.equal(await page.locator('canvas').count(), 0);
  await tap('Hotově');
  await page.locator('#alert .notice, main .sheet .item-line').first().waitFor();
  check(await page.getByText(unready).isVisible() && !await button(confirmation).count(), 'cash limit before collection');
  if (await button('Upravit prodej').count()) await tap('Upravit prodej');
  await tap('Upravit nebo dát slevu');
  await tap('Zrušit prodej');
  await tap('Ano, zrušit prodej');
  await tap(/Ošetření/);
  await tap('Hotově');
  await visible(confirmation);
  const second = await secondTab();
  await second.getByRole('button', { name: 'Upravit prodej' }).tap();
  await second.getByRole('button', { name: 'Upravit nebo dát slevu' }).tap();
  await second.getByRole('button', { name: 'Více · Ošetření' }).tap();
  await second.getByText('1 600 Kč', { exact: true }).first().waitFor();
  await second.close();
  await page.bringToFront();
  await button(confirmation).waitFor({ state: 'hidden', timeout: 2500 }).catch(() => {});
  check(!await button(confirmation).isVisible(), 'stale cash collection after another tab changes amount');
  await page.reload();
  await visible('1 600 Kč');
  assert.equal(suite.service.requests.length, 0);
  await tap('Hotově');
  await tap(confirmation);
  await visible(confirmed);
  assert.equal(suite.service.requests.length, 1);
  assert.equal(suite.service.requests[0].sale.celk_trzba, '1600.00');
  const [pok] = suite.service.results.values();

  // The owner pauses the register while the operator is on the cash
  // screen. Recheck the real simulated Worker without reloading the UI.
  await tap('Nový prodej');
  await tap(/Ošetření/);
  await tap('Hotově');
  await visible(confirmation);
  const gate = suite.env.SALON_GATE;
  // Returning from another app must not immediately expose the old
  // payment instructions while an updated readiness check is pending.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal(await button(confirmation).isVisible(), false);
  await page.evaluate(() => {
    const send = window.fetch;
    window.fetch = async (...args) => {
      if (args[0] !== './api/readiness') return send(...args);
      window.fetch = send;
      await new Promise(resolve => { window.resumeReadiness = resolve; });
      return send(...args);
    };
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(() => Boolean(window.resumeReadiness), null, { timeout: 2500 });
  assert.equal(await button(confirmation).isVisible(), false);
  await page.evaluate(() => window.resumeReadiness());
  await visible(confirmation);
  const refresh = () => page.evaluate(async () => (await import('./mode.js')).trial.refresh(true));
  // A second tab has just saved a pause. The tap runs before this tab
  // receives the storage event. Neither a tap nor a repaint may miss it.
  const blocked = await page.evaluate(async () => {
    const { trial } = await import('./mode.js');
    const { profile } = await import('./connection.js');
    const { phoneHolds } = await import('./holds.js');
    const { paint } = await import('./report.js');
    const state = await (await import('./storage.js')).localData();
    phoneHolds(localStorage, 'salon:' + trial.stage + ':').record({ ...profile }, 'closed', 0);
    let message = '';
    try { trial.guard(state, { type: 'confirm' }); } catch (error) { message = error.message; }
    paint();
    return message;
  });
  assert.equal(blocked, 'Pokladna je pozastavená. Zavolejte podpoře.');
  assert.equal(await button(confirmation).isVisible(), false);
  assert.equal(suite.service.requests.length, 1);
  await page.reload();
  if (stage === 'live') {
    await visible('Už zákaznice zaplatila?');
    assert.equal(await button(confirmation).isVisible(), false);
    await tap('Ještě nezaplatila');
  }
  await visible(confirmation);
  await suite.change({ SALON_GATE: 'closed' });
  // No visibility change, navigation or test-only refresh. An active
  // payment screen must withdraw its instructions on its own.
  await button(confirmation).waitFor({ state: 'hidden', timeout: 12500 }).catch(() => {});
  check(!await button(confirmation).isVisible() && !await page.getByText('Potvrďte po převzetí peněz.').isVisible(),
    'paused cash collection');
  await tap('Upravit prodej');
  await tap('Upravit nebo dát slevu');
  await tap('Zrušit prodej');
  await tap('Ano, zrušit prodej');
  await tap('Účtenky');
  await tap(/Prodej č. 1/);
  await tap('Opravit nebo zrušit');
  await tap('Vrátit část');
  await tap(/1 × 800 Kč/);
  await visible('Potvrdit vrácení?');
  check(!await button('Potvrdit vrácení').isVisible() && !await page.getByText(/V hotovosti vraťte/).isVisible(),
    'paused refund');
  await tap('Nechat beze změny');
  await suite.change({ SALON_GATE: gate });
  await refresh();
  await tap('Opravit nebo zrušit');
  await tap('Stornovat prodej');
  await visible('Potvrdit storno?');
  await page.evaluate(async () => {
    const { profile } = await import('./connection.js');
    profile.expires = Date.now() - 1;
    (await import('./report.js')).paint();
  });
  check(!await button('Potvrdit storno').isVisible(), 'expired register reversal');
  await refresh();
  await tap('Nechat beze změny');
  assert.equal(suite.service.requests.length, 1);
  assert.deepEqual(problems, []);

  // A readable older copy can have a different amount for the same
  // receipt number and timestamp. Never attach the cached POK to it.
  const changeSyntheticPrice = price => getPage().evaluate(async price => {
    const { localData } = await import('./storage.js');
    const state = await localData();
    state.entries[0].lines[0].price = price;
    await localData(state);
  }, price);
  await changeSyntheticPrice(85000);
  await disconnect(true);
  await reopen();
  await getPage().locator('dialog[open], main h1').first().waitFor();
  check(await getPage().getByText('Připojte se k internetu.', { exact: true }).isVisible(),
    'cached POK on a different amount');
  await disconnect(false);
  await reopen();
  await getPage().locator('dialog[open], main h1').first().waitFor();
  check(await getPage().getByText('Pokladna potřebuje kontrolu.', { exact: true }).isVisible(),
    'online review for different amount');
  assert.equal(suite.service.requests.length, 1);
  // Restore the synthetic phone, independently of the read-only server.
  await changeSyntheticPrice(80000);
  await reopen();
  await visible(confirmed);

  await openingFailures({ getPage, disconnect, reopen, visible, confirmed, suite });

  // The phone's local copy and its cached acceptance still agree with
  // each other. A server restored to the same count can still disagree.
  const context = getPage().context();
  await context.addInitScript(() => {
    if (!localStorage.getItem('simulate-different-journal')) return;
    const original = window.fetch;
    window.fetch = async (url, opts) => {
      const reply = await original(url, opts);
      if (url !== './api/confirmations') return reply;
      const rows = await reply.json();
      rows[0].cents++;
      return Response.json(rows);
    };
  });
  await getPage().evaluate(() => localStorage.setItem('simulate-different-journal', 'yes'));
  await reopen();
  await visible('Pokladna potřebuje kontrolu.');
  assert.equal(suite.service.requests.length, 1);
  await getPage().evaluate(() => localStorage.removeItem('simulate-different-journal'));
  await reopen();
  await visible(confirmed);

  // The account check succeeds but connectivity drops immediately after
  // it. Keep the existing paired phone usable within the offline window.
  interruptOpening(true);
  await reopen();
  await visible('Připojte se k internetu.');
  interruptOpening(false);
  await disconnect(true);
  await reopen();
  await visible(confirmed);
  await disconnect(false);
  await reopen();
  await visible(confirmed);

  // An incomplete cached acknowledgement has no confirmation code.
  // Show it as pending offline and re-read the server without a second send.
  await getPage().evaluate(() => {
    const key = Object.keys(localStorage).find(key => /^salon:(?:live|rehearsal):(?:SAL|ZK)-\w+:1$/.test(key));
    const data = JSON.parse(localStorage.getItem(key));
    delete data.result.pok;
    localStorage.setItem(key, JSON.stringify(data));
  });
  await disconnect(true);
  await reopen();
  await visible('Co přidat?');
  check(!await getPage().getByText(confirmed, { exact: true }).isVisible(), 'incomplete offline confirmation');
  await disconnect(false);
  await reopen();
  await visible(confirmed);
  await tap('Účtenky');
  await tap('Nastavení');
  await tap('Správa');
  await tap('Export pro účetní');
  check((await downloaded('Stáhnout CSV')).toString('utf8').includes(pok), 'confirmation recovery in CSV');
  assert.equal(suite.service.requests.length, 1);
  await tap('Účtenky');
  await tap(/Prodej č. 1/);
  await tap('Opravit nebo zrušit');
  await tap('Stornovat prodej');
  await visible('Potvrdit storno?');
  // Simulate the phone clock moving behind the original transaction.
  const sold = await getPage().evaluate(async () => (await (await import('./storage.js')).localData()).entries[0].createdAt);
  await getPage().clock.setFixedTime(new Date(sold - 1000));
  await tap('Potvrdit storno');
  await getPage().locator('#alert .notice, main .result').first().waitFor();
  check(await getPage().getByText('Zkontrolujte čas v telefonu. Zavolejte podpoře.').isVisible(),
    'reversal dated before its original receipt');
  assert.equal(suite.service.requests.length, 1);

  // The phone now has an older snapshot than the last known server count.
  // This is a throwaway test profile. The main journal stays intact.
  const receipts = await getPage().evaluate(async () => {
    const { localData } = await import('./storage.js');
    const state = await localData();
    await localData({ ...state, entries: [] });
    return state.entries;
  });
  await disconnect(true);
  await reopen();
  await getPage().locator('dialog[open], main h1').first().waitFor();
  check(!await getPage().getByText('Co přidat?', { exact: true }).isVisible(), 'shortened offline receipt history');
  await disconnect(false);
  await reopen();
  await visible('Pokladna potřebuje kontrolu.');
  assert.equal(suite.service.requests.length, 1);
  await getPage().evaluate(async entries => {
    const { localData } = await import('./storage.js');
    await localData({ ...await localData(), entries });
  }, receipts);
  await reopen();
  await visible('Co přidat?');

  // The competing receipt reaches the journal between reviewing the
  // amount and tapping confirm, after the last foreground refresh.
  const other = await secondTab();
  await other.getByText('Co přidat?', { exact: true }).waitFor();
  await getPage().bringToFront();
  await tap(/Ošetření/);
  await tap('Hotově');
  await visible(confirmation);
  assert.equal(await other.evaluate(async () => {
    const { localData } = await import('./storage.js');
    const { change, samples } = await import('./model.js');
    const { post } = await import('./mode.js');
    const previous = { ...await localData(), draft: samples().draft };
    const state = [{ type: 'custom', name: 'Sada', price: '750' }, { type: 'method', method: 'cash' },
      { type: 'confirm' }].reduce((state, action) => change(state, action), previous);
    const reply = await post('./api/report', { register: state.register, entries: state.entries.slice(-1) });
    return reply.status;
  }), 200);
  const clash = getPage().waitForResponse(r => r.url().endsWith('/api/report'));
  await tap(confirmation);
  assert.equal((await clash).status(), 409);
  await visible('Pokladna potřebuje kontrolu.');
  await visible('Prodej neopakujte. Zavolejte podpoře. Žádné prodeje nemažte.');
  await other.close();
  await disconnect(true);
  await reopen();
  await visible('Připojte se k internetu.');
  await disconnect(false);
  await reopen();
  await visible('Pokladna potřebuje kontrolu.');
  assert.deepEqual(suite.service.requests.map(x => x.sale.celk_trzba), ['1600.00', '750.00']);
  assert.deepEqual(problems, []);
  console.log('Limits, pauses during opening and payment, storage errors, confirmation recovery, clock reversal and journal conflict passed.');
}

async function openingFailures({ getPage, disconnect, reopen, visible, confirmed, suite }) {
  const context = getPage().context();
  await context.addInitScript(() => {
    const scenario = localStorage.getItem('simulate-opening');
    if (scenario === 'full') {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('salon:') && key.endsWith(':settings')) throw new DOMException('Full', 'QuotaExceededError');
        return set.call(this, key, value);
      };
    } else if (scenario === 'phone') {
      const send = window.fetch;
      window.fetch = (...args) => args[0] === './api/open' ? Promise.resolve(new Response(null, { status: 423 })) : send(...args);
    } else if (scenario === 'pause') {
      // Another tab paused during history reconciliation, before sync
      // installed its listener. Simulate the write without a queued event.
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        if (key.startsWith('salon:') && key.endsWith(':last')) {
          Storage.prototype.getItem = get;
          const prefix = key.slice(0, -4);
          const { register, generation } = JSON.parse(get.call(this, prefix + 'settings'));
          this.setItem(prefix + 'stop', JSON.stringify({ register, generation,
            condition: 'closed', expires: 0, id: crypto.randomUUID() }));
        }
        return get.call(this, key);
      };
    }
  });
  const simulate = value => getPage().evaluate(value => value ? localStorage.setItem('simulate-opening', value) :
    localStorage.removeItem('simulate-opening'), value);
  await simulate('pause');
  await disconnect(true);
  await reopen();
  await visible('Co přidat?');
  assert.equal(await getPage().evaluate(async () => (await import('./connection.js')).profile.condition), 'closed');
  await visible('Pokladna je pozastavená. Zavolejte podpoře.');
  await disconnect(false);
  for (const [scenario, message] of [['full', 'Uložené prodeje nejdou otevřít.'],
    ['phone', 'Salon je nastavený pro jiný telefon.']]) {
    await simulate(scenario);
    await reopen();
    await visible(message);
  }
  await simulate(null);
  await reopen();
  await visible(confirmed);
  const couldConfirm = await getPage().evaluate(async () => {
    const { trial } = await import('./mode.js');
    const state = await (await import('./storage.js')).localData();
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (key.endsWith(':stop')) throw new DOMException('Unavailable', 'SecurityError');
      return get.call(this, key);
    };
    try { trial.guard(state, { type: 'confirm' }); return true; }
    catch { return false; }
    finally { Storage.prototype.getItem = get; }
  });
  assert.equal(couldConfirm, false);
  await visible('Uložené prodeje nejdou otevřít.');
  await reopen();
  await visible(confirmed);
  assert.equal(suite.service.requests.length, 1);
}
