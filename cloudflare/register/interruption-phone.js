// A phone can close before the operator taps the final button. Use a
// simulated Prague midnight and a disposable authority, never a bank.
import assert from 'node:assert/strict';
import { decoded, refuseNextWrite } from './money-phone.js';

export const afterMidnight = Date.parse('2027-01-03T00:00:15+01:00');

export async function interruptionJourney({ suite, tap, visible, confirmed, confirmation, inspect,
  getPage, reopen, secondTab, disconnect }) {
  const { service } = suite;
  const time = value => getPage().locator('#paid-time').fill(value);
  const review = 'Uložit bez další platby';
  const save = async () => {
    const button = getPage().getByRole('button', { name: review, exact: true });
    await button.tap({ trial: true });
    await button.evaluate(node => { node.click(); node.click(); });
  };
  const noCollection = async () => {
    assert.equal(await getPage().locator('canvas').count(), 0);
    for (const name of [confirmation, 'Platba zadána']) {
      assert.equal(await getPage().getByRole('button', { name, exact: true }).count(), 0);
    }
  };

  await tap('Otevřít pokladnu');
  await visible('Co přidat?');
  await getPage().waitForFunction(() => !!navigator.serviceWorker.controller);
  await getPage().clock.setFixedTime(new Date('2027-01-02T23:59:30.456+01:00'));
  await tap(/Ošetření/);
  await tap('Hotově');
  await visible(confirmation);
  await reopen();
  await visible('Už zákaznice zaplatila?');
  await noCollection();
  await tap('Ano, peníze mám');
  await visible('Kdy jste převzala peníze?');
  await inspect('cash-day');
  assert.equal(await getPage().locator('#paid-time').inputValue(), '');
  assert.equal(await getPage().getByRole('radio').count(), 2);
  assert.equal(await getPage().getByRole('radio', { checked: true }).count(), 0);
  await tap('Zkontrolovat');
  await visible('Vyberte den této platby.');
  await getPage().getByRole('radio', { name: '2. 1. 2027', exact: true }).check();
  await time('235928');
  await tap('Zkontrolovat');
  await visible('Čas nesouhlasí s prodejem. Zkontrolujte ho nebo zavolejte podpoře.');
  await time('235945');
  await tap('Zkontrolovat');
  await visible('2. 1. 2027 · 23:59:45');
  await noCollection();
  await inspect('cash-recovered');
  assert.equal(service.requests.length, 0);
  await save();
  await visible(confirmed);
  assert.equal(service.requests.length, 1);
  assert.equal(service.requests[0].sale.dat_trzby, '2027-01-02T23:59:45+01:00');
  assert.equal(service.requests[0].sale.celk_trzba, '800.00');

  await tap('Nový prodej');
  await tap(/Krém/);
  await getPage().clock.setFixedTime(new Date('2027-01-03T00:00:01+01:00'));
  await tap('QR platba');
  await decoded(getPage(), '250.00');
  await reopen();
  await visible('Už zákaznice zadala platbu?');
  await noCollection();
  await tap('Ano, platbu zadala');
  await visible('Kdy zákaznice zadala platbu?');
  assert.equal(await getPage().locator('#paid-day').count(), 0);
  await inspect('qr-time');
  await time('000005');
  await tap('Zkontrolovat');
  await visible('3. 1. 2027 · 00:00:05');
  await tap('Opravit čas');
  await time('00:00:06');
  await tap('Zkontrolovat');
  await visible('3. 1. 2027 · 00:00:06');
  await noCollection();
  await disconnect(true);
  await refuseNextWrite(getPage());
  await save();
  await visible('Prodej se neuložil. Peníze už nevybírejte.');
  await reopen();
  await visible('Prodej se neuložil. Peníze už nevybírejte.');
  await noCollection();
  assert.equal(service.requests.length, 1);
  await tap('Zkusit uložit');
  await visible('EET čeká na spojení. Prodej neopakujte.');
  await disconnect(false);
  await visible(confirmed);
  await tap('Účtenka č. 2');
  await tap('Další');
  await tap('Kontrola');
  await visible('Přijetí neověřeno');
  await tap('Zpět');
  assert.equal(service.requests.length, 2);
  assert.equal(service.results.size, 2);
  assert.equal(service.requests[1].sale.dat_trzby, '2027-01-03T00:00:06+01:00');
  assert.equal(service.requests[1].sale.celk_trzba, '250.00');

  // Do not save an earlier amount after someone changed the draft in
  // a second window, even while the operator is entering a recovery time.
  await tap('Prodej');
  await tap(/Obočí/);
  await tap('QR platba');
  await decoded(getPage(), '150.00');
  await reopen();
  await tap('Ano, platbu zadala');
  await time('120000');
  const second = await secondTab();
  await second.getByRole('button', { name: 'Upravit prodej' }).tap();
  await second.getByRole('button', { name: 'Hotově' }).waitFor();
  await second.close();
  await visible('Prodej se změnil v jiném okně. Zde se nic neuložilo.');
  await noCollection();
  assert.equal(service.requests.length, 2);
  console.log('Recovered cash across midnight and QR offline once each. No repeat request, time change or bank confirmation.');
}
