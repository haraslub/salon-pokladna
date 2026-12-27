import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { fits, quickRepeat } from './helpers.js';
import { cashierPhone as phone } from './hosted.js';

const labels = ['Ceník', 'Oblíbené položky', 'Větší písmo', 'Návod', 'Pokladna', 'Přehledy'];

const appearance = element => {
  const style = getComputedStyle(element);
  return [style.backgroundColor, style.color, style.border, style.borderRadius, style.minHeight,
    style.textDecorationLine, style.justifyContent];
};

test('six settings tiles and a full-width secondary sign-out button fit on a phone', async ({ page }) => {
  await phone(page, async ({ tap, button, heading }) => {
    await tap('Nastavení');
    await heading('Nastavení');
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('.preferences .tile-name')).toHaveText(labels);
    await expect(page.getByText('Další nastavení')).toHaveCount(0);
    const tiles = await page.locator('.preferences button').all();
    const logout = button('Odhlásit se');
    await expect(logout).toBeInViewport({ ratio: 1 });
    const grid = await page.locator('.preferences').boundingBox();
    const box = await logout.boundingBox();
    expect(box.x).toBeCloseTo(grid.x);
    expect(box.width).toBeCloseTo(grid.width);
    expect(box.y).toBeGreaterThan(grid.y + grid.height);
    expect(box.height).toBeGreaterThanOrEqual(56);
    const bounds = await Promise.all(tiles.map(tile => tile.boundingBox()));
    for (let i = 0; i < bounds.length; i += 2) {
      const [left, right] = bounds.slice(i, i + 2);
      expect(left.height).toBeGreaterThanOrEqual(56);
      expect(left.y).toBe(right.y);
      expect(left.x + left.width).toBeLessThan(right.x);
      if (i) expect(left.y).toBeGreaterThan(bounds[i - 2].y + bounds[i - 2].height);
    }
    await fits(page);
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
    const style = await logout.evaluate(appearance);
    await tap('Pokladna');
    await heading('Pokladna');
    expect(style).toEqual(await button('Údaje na účtence').evaluate(appearance));
    await tap('Zpět na nastavení');
    await tap('Větší písmo');
    await expect(button('Větší písmo')).toHaveAttribute('aria-pressed', 'true');
    await fits(page);
    await page.evaluate(() => { document.documentElement.style.fontSize = '250%'; });
    await fits(page);
    await logout.focus();
    await expect(logout).toBeInViewport();
  });
});

test('each settings shortcut opens directly and returns without an intermediate menu', async ({ page }) => {
  await phone(page, async ({ tap, button, heading }) => {
    await tap('Nastavení');
    for (const [label, title, back] of [
      ['Ceník', 'Ceník', 'Zpět na nastavení'],
      ['Oblíbené položky', 'Oblíbené položky', 'Zpět'],
      ['Návod', 'Jak na prodej', 'Zpět'],
      ['Pokladna', 'Pokladna', 'Zpět na nastavení'],
      ['Přehledy', 'Přehledy', 'Zpět na nastavení']
    ]) {
      await button(label).press('Enter');
      await heading(title);
      if (label === 'Pokladna') {
        await expect(button('Účet pro QR platby')).toBeVisible();
        await button('Údaje na účtence').press('Enter');
        await heading('Údaje na účtence');
        await page.goBack();
        await heading('Pokladna');
      }
      if (label === 'Přehledy') await expect(page.getByText('Zatím žádné prodeje.')).toBeVisible();
      await button(back).press('Enter');
      await heading('Nastavení');
    }
    await quickRepeat(page, button('Přehledy'));
    await heading('Přehledy');
    await page.goBack();
    await heading('Nastavení');
    await button('Zpět k prodeji').press('Enter');
    await heading('Výběr položek');
  });
});
