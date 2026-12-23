import { test as base, expect } from '@playwright/test';

export { expect };
export const test = base.extend({
  salon: async ({ page, baseURL }, use) => {
    const errors = [];
    const traffic = [];
    page.on('pageerror', error => errors.push(error.message));
    page.context().on('request', request => {
      const url = new URL(request.url());
      if (url.origin !== baseURL || request.method() !== 'GET' || url.search) traffic.push(request.url());
    });
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Výběr položek');
    await page.evaluate(() => document.fonts.ready);
    await use(controls(page));
    expect(errors).toEqual([]);
    expect(traffic).toEqual([]);
  }
});

export function controls(page) {
  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
  const tap = async name => {
    await button(name).tap();
    await expect(page.locator('main')).not.toHaveAttribute('aria-busy', 'true');
  };
  const heading = name => expect(page.locator('h1')).toHaveText(name);
  const sum = value => expect(page.locator('.sum strong')).toHaveText(value + ' Kč');
  const fill = (name, value) => page.getByLabel(name, { exact: true }).fill(value);
  return { button, tap, heading, sum, fill };
}

export async function quickRepeat(page, button) {
  await expect(button).toBeEnabled();
  await button.scrollIntoViewIfNeeded();
  const bounds = await button.boundingBox();
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.touchscreen.tap(x, y);
  await page.touchscreen.tap(x, y);
}

export async function fits(page) {
  await expect(page.locator('header .mode')).toBeInViewport();
  const clipped = await page.evaluate(() => {
    const bad = [];
    if (document.documentElement.scrollWidth > innerWidth) bad.push('page scrolls horizontally');
    for (const el of document.querySelectorAll('button, input, textarea, summary, h1:not(.sr), h2, strong, .tile-price, .amount, .row, .hint')) {
      const rect = el.getBoundingClientRect();
      if (!rect.width) continue;
      if (rect.left < -1 || rect.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1) {
        bad.push(el.textContent.slice(0, 60) || el.tagName);
      }
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
      if (node.parentElement.closest('.sr')) continue;
      for (const token of node.data.matchAll(/\p{Letter}+|\d+(?:,\d+)?/gu)) {
        const range = document.createRange();
        range.setStart(node, token.index);
        range.setEnd(node, token.index + token[0].length);
        const lines = new Set([...range.getClientRects()].map(r => Math.round(r.y)));
        if (lines.size > 1) bad.push('split word or price in ' + node.data);
      }
    }
    return bad;
  });
  expect(clipped).toEqual([]);
}
