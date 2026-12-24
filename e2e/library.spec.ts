import { expect, test } from './test';

test('rows of the library keep still under the pointer', async ({ page }) => {
  await page.goto('/#/library');
  const rows = page.locator('.rows .row');
  await expect(rows.nth(3)).toBeVisible();
  const places = () => rows.evaluateAll((all) => all.slice(0, 6).map((row) => row.getBoundingClientRect().toJSON()));
  const before = await places();
  await rows.nth(1).getByRole('button').first().hover();
  expect(await places()).toEqual(before);
  // The score does not touch the end of its row.
  const [row, count] = await Promise.all([rows.nth(1).boundingBox(), rows.nth(1).locator('.count').boundingBox()]);
  expect(row!.x + row!.width - count!.x - count!.width).toBeGreaterThanOrEqual(12);
});
