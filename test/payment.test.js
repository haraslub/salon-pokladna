import test from 'node:test';
import assert from 'node:assert/strict';
import { composeIBAN } from 'ibantools';
import jsQR from 'jsqr';
import { exampleAccount, paymentGrid, paymentText, receivingAccount } from '../payments/qr.js';
import { assetsFor } from '../scripts/assets.js';

// All-zero BBAN and bank code. The structural checksum is for an offline
// decoder test. Never use a real beneficiary or save a payment QR image.
const fixture = composeIBAN({ countryCode: 'CZ', bban: '0'.repeat(20) });

test('Czech payment instructions preserve precise haléře and reject invalid inputs', () => {
  for (const [cents, expected] of [[1, '0.01'], [9950, '99.50'], [130000, '1300.00'], [999999999, '9999999.99']]) {
    const spaced = fixture.toLowerCase().match(/.{4}/g).join(' ');
    assert.equal(paymentText(spaced, cents), 'SPD*1.0*ACC:' + fixture + '*AM:' + expected + '*CC:CZK');
  }
  for (const cents of [0, -1, 0.1, 1e9, '150', NaN]) assert.throws(() => paymentText(fixture, cents), RangeError);
  for (const invalid of ['', null, 'DE' + fixture.slice(2), fixture.slice(0, -1) + '1', fixture + '*MSG:bad']) {
    assert.throws(() => paymentText(invalid, 80000), TypeError);
  }
});

test('an independent reader decodes the rendered grid without any bank interaction', () => {
  const { size, cells, quietZone } = paymentGrid(fixture, 9950);
  const scale = 6;
  const width = (size + quietZone * 2) * scale;
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const col = Math.floor(x / scale) - quietZone;
      const row = Math.floor(y / scale) - quietZone;
      if (col < 0 || col >= size || row < 0 || row >= size || !cells[row * size + col]) continue;
      const i = 4 * (y * width + x);
      pixels.fill(0, i, i + 3);
    }
  }
  const decoded = jsQR(pixels, width, width);
  assert.equal(decoded?.data, paymentText(fixture, 9950));
});

test('the domestic account and Czech IBAN identify the same destination with or without a prefix', () => {
  assert.equal(fixture, exampleAccount);
  for (const [domestic, iban] of [['19-123/9999', 'CZ3699990000190000000123'], ['123/9999', 'CZ5099990000000000000123']]) {
    assert.deepEqual(receivingAccount(domestic), { iban, domestic });
    assert.deepEqual(receivingAccount(iban.toLowerCase().match(/.{4}/g).join(' ')), { iban, domestic });
  }
  assert.equal(receivingAccount('000019 - 0000000123 / 9999').domestic, '19-123/9999');
  for (const invalid of [fixture, '19-124/9999', '21-123/9999', '123/0000', '00/9999', '123/999',
    '19-123/9999*MSG:bad', '123/9999\n', 'CZ3799990000190000000123', null, [], '']) {
    assert.equal(receivingAccount(invalid), null);
  }
});

test('practice stays free of payment codes and the separate trials include a local generator', () => {
  const practice = assetsFor(false);
  assert.ok(!practice.has('/qr-tools.js') && !practice.has('/qr.js'));
  for (const [path, content] of practice) {
    if (/\.(?:html|js)$/.test(path)) assert.doesNotMatch(content.toString(), /SPD\*1\.0|paymentGrid|ibantools/);
  }
  for (const cloud of [false, true]) {
    const trial = assetsFor(true, { cloud });
    assert.ok(trial.has('/qr.js'));
    assert.match(trial.get('/qr-tools.js'), /SPD\*1\.0/);
    assert.match(trial.get('/sw.js'), /qr-tools\.js/);
  }
});
