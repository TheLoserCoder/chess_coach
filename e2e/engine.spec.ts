import { expect, test, type Page } from './test';
import { move } from './helpers';

/** Counts the starts of the engine: in the browser and on the computer. */
async function countStarts(page: Page) {
  const starts = { browser: 0, computer: 0 };
  page.on('worker', (worker) => worker.url().includes('/engine/stockfish') && starts.browser++);
  page.on('response', (response) => /\/engine\/pages\/\w+$/.test(response.url()) && response.ok() && starts.computer++);
  return starts;
}

const state = (page: Page) => page.locator('.engine-state');
const openLines = (page: Page) => page.getByRole('tab', { name: 'Движок' }).click();

test('one engine serves all screens and remembers what it has found', async ({ page }) => {
  const starts = await countStarts(page);
  await page.goto('/#/play');
  await move(page, 'e2e4');
  await openLines(page);
  await expect(page.locator('.lines strong').first()).not.toBeEmpty({ timeout: 30_000 });
  await expect(state(page)).toContainText(/глубина (1[4-9]|2\d)/, { timeout: 30_000 });
  const before = { ...starts };
  await page.goto('/#/sandbox');
  await expect(page.locator('.lines strong').first()).not.toBeEmpty({ timeout: 30_000 });
  await page.goto('/#/play');
  await openLines(page);
  // At once, from memory.
  await expect(state(page)).toContainText(/глубина (1[4-9]|2\d)/, { timeout: 1000 });
  expect(starts).toEqual(before);
});

test('without the program on the computer the engine of the browser takes over', async ({ page }) => {
  await page.route('**/api/engine/pages/**', (route) => (route.request().url().endsWith('/search') ? route.abort() : route.fulfill({ json: { threads: 8 } })));
  await page.goto('/#/play');
  await openLines(page);
  await expect(state(page)).toContainText(/полный|лёгкий/, { timeout: 30_000 });
  await expect(page.locator('.lines strong').first()).not.toBeEmpty({ timeout: 30_000 });
});
