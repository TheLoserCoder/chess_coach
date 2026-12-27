import { expect, test } from './test';

test('rows of the library keep still under the pointer', async ({ page }) => {
  await page.goto('/#/library');
  // The places held before the games come are rows too, and they are replaced.
  const rows = page.locator('.rows:not([aria-hidden]) .row');
  await expect(rows.nth(3)).toBeVisible();
  const places = () => rows.evaluateAll((all) => all.slice(0, 6).map((row) => row.getBoundingClientRect().toJSON()));
  const before = await places();
  await rows.nth(1).getByRole('button').first().hover();
  expect(await places()).toEqual(before);
  // The highlight goes past the score by 12 px, and the score itself stands on the edge of the page.
  await expect(rows.nth(1)).toHaveCSS('box-shadow', /-12px 0px 0px 0px, .* 12px 0px 0px 0px/);
});
