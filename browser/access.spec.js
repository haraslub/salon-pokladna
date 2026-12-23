import { AxeBuilder } from '@axe-core/playwright';
import { test, expect, fits } from './helpers.js';

async function doubleText(page) {
  const size = await page.evaluate(() => {
    const root = document.documentElement;
    const px = parseFloat(getComputedStyle(root).fontSize);
    root.style.fontSize = 2 * px + 'px';
    return getComputedStyle(document.body).fontSize;
  });
  expect(size).toBe('40px');
}

test('removing a line returns focus to the total instead of another removal button', async ({ salon, page }) => {
  const { tap, button, sum } = salon;
  for (const step of [/Ošetření/, 'Přidat položku', /Krém/, 'Upravit nebo dát slevu', 'Více · Krém']) await tap(step);
  await expect(page.locator('#announcement')).toContainText('Krém · 2×. Celkem 1 300 Kč');
  await expect(button('Více · Krém')).toHaveAccessibleDescription('2×');
  await tap('Odebrat · Ošetření');
  await sum('500');
  await expect(page.locator('h1')).toBeFocused();
  await expect(page.locator('#announcement')).toHaveText('Položka odebrána. Celkem 500 Kč');
  await tap('Méně · Krém');
  await sum('250');
  await expect(page.locator('h1')).toBeFocused();
  await expect(button('Odebrat · Krém')).toHaveAccessibleDescription('1×');
});

test('favourites and categories stay readable between standard and double text size', async ({ salon, page }) => {
  for (const px of [22, 24, 25, 28, 30, 32, 35, 38]) {
    await page.evaluate(size => { document.documentElement.style.fontSize = size + 'px'; }, px);
    await fits(page);
  }
});

test('200% text keeps checkout, corrections, training and the price list in bounds', async ({ salon, page }) => {
  const { tap, fill, sum, heading } = salon;
  await doubleText(page);
  await fits(page);
  await tap('Pomoc');
  await fits(page);
  await tap('Vyzkoušet prodej');
  await tap(/Ošetření/);
  await fits(page);
  for (const method of ['Hotově', 'QR platba']) {
    await expect(salon.button(method)).toBeInViewport({ ratio: 1 });
  }
  await tap('Přidat položku');
  await tap(/Krém/);
  await tap('Upravit nebo dát slevu');
  await tap('Více · Krém');
  await sum('1 300');
  await fits(page);
  await tap('QR platba');
  await fits(page);
  await tap('Potvrdit prodej');
  await heading('Uloženo nanečisto');
  await fits(page);
  await tap('Účtenka č. 1');
  await fits(page);
  await tap('Opravit nebo zrušit');
  await tap('Vrátit část');
  await fits(page);
  await tap(/250.*Krém/);
  await fits(page);
  await tap('Potvrdit vrácení');
  await tap('Účtenky');
  await sum('1 050');
  await fits(page);
  await tap('Nastavení');
  await fits(page);
  await tap('Ceník');
  await fits(page);
  await tap('Přidat službu');
  await fits(page);
  await fill('Název', 'Velmi dlouhé jméno služby pro zkoušku na malém telefonu');
  await fill('Cena v Kč', '999999,99');
  await page.getByRole('checkbox').check();
  await tap('Uložit');
  await fits(page);
  await tap('Prodej');
  await fits(page);
  await tap(/Velmi dlouhé/);
  await sum('999 999,99');
  await fits(page);
});

test('keyboard focus and validation remain visible with a reduced viewport', async ({ page, salon }) => {
  await salon.tap('Nastavení');
  await salon.tap('Ceník');
  await salon.tap('Přidat produkt');
  const width = page.viewportSize().width;
  await page.setViewportSize({ width, height: 300 });
  async function focusedInView(locator) {
    await expect(locator).toBeFocused();
    await expect.poll(() => locator.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const header = document.querySelector('header').getBoundingClientRect();
      return rect.top >= header.bottom && rect.bottom <= innerHeight &&
        el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
  }
  const name = page.locator('#name');
  const price = page.locator('#price');
  await page.keyboard.press('Tab');
  await focusedInView(name);
  await page.keyboard.type('Balzam');
  await page.keyboard.press('Tab');
  await focusedInView(price);
  await page.keyboard.type('-3');
  await page.keyboard.press('Tab');
  await focusedInView(page.getByRole('checkbox'));
  await page.keyboard.press('Tab');
  await focusedInView(salon.button('Uložit'));
  await page.keyboard.press('Enter');
  await focusedInView(price);
  await expect(page.locator('#field-error')).toBeInViewport();
  await price.fill('108,50');
  await page.keyboard.press('Enter');
  await focusedInView(salon.button(/Balzam.*Upravit/));
  await fits(page);
});

test('a keyboard-sized viewport leaves room for both double text and the price error', async ({ page, salon }) => {
  await doubleText(page);
  await salon.tap('Jiná částka');
  await page.setViewportSize({ width: page.viewportSize().width, height: 300 });
  const price = page.locator('#price');
  for (const invalid of ['-3', '0', '1000000']) {
    await price.fill(invalid);
    await price.press('Enter');
    await expect(price).toBeFocused();
    await expect(page.locator('#field-error')).toBeInViewport({ ratio: 1 });
    const header = await page.locator('header').boundingBox();
    expect((await price.locator('..').boundingBox()).y).toBeGreaterThan(header.height);
    await fits(page);
  }
});

test('axe checks critical screens, including errors and pending recovery', async ({ page, salon }) => {
  test.setTimeout(60_000);
  const { tap } = salon;
  const audit = async () => {
    const result = await new AxeBuilder({ page }).analyze();
    const issues = result.violations.map(v => ({
      rule: v.id, nodes: v.nodes.map(n => [n.target, n.failureSummary])
    }));
    expect.soft(issues, await page.locator('h1').innerText()).toEqual([]);
  };
  await audit();
  await tap('Pomoc');
  await audit();
  await tap('Vyzkoušet prodej');
  await tap('Nastavení');
  await audit();
  await tap('Správa');
  await tap('Čekání na odpověď');
  await tap('Prodej');
  await tap(/Ošetření/);
  await audit();
  await tap('Hotově');
  await audit();
  await tap('Potvrdit prodej');
  await audit();
  await tap('Obnovit odpověď');
  await audit();
  await tap('Účtenka č. 1');
  await audit();
  await tap('Opravit nebo zrušit');
  await tap('Vrátit část');
  await audit();
  await tap('Účtenky');
  await audit();
  await tap('Nastavení');
  await tap('Ceník');
  await audit();
  await tap('Přidat produkt');
  await audit();
  await tap('Uložit');
  await audit();
});

test('four familiar tiles, help, receipts and the saved larger text setting', async ({ salon, page }) => {
  const { tap, button, heading } = salon;
  await expect(page.locator('.tile-name')).toHaveText(['Ošetření', 'Krém', 'Obočí', 'Jiná částka']);
  for (const label of ['Nastavení', 'Další služby a produkty', 'Účtenky', 'Pomoc']) {
    await expect(button(label)).toBeInViewport({ ratio: 1 });
  }
  await expect(button('Další služby a produkty').locator('.grow')).toHaveCSS('text-align', 'center');
  await expect(button('Ceník')).toHaveCount(0);
  await tap('Nastavení');
  await tap('Větší písmo');
  await expect(button('Větší písmo')).toHaveAttribute('aria-pressed', 'true');
  await fits(page);
  await page.reload();
  await heading('Co přidat?');
  await expect(page.locator('body')).toHaveCSS('font-size', '24px');
  await fits(page);
  await tap('Pomoc');
  await heading('Jak na prodej');
  await tap('Zpět k prodeji');
  await tap('Účtenky');
  await heading('Účtenky');
  await tap('Nastavení');
  await tap('Větší písmo');
  await expect(button('Větší písmo')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('body')).toHaveCSS('font-size', '20px');
});
