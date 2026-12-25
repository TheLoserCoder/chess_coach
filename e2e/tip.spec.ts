import { expect, test } from './test';

test('an icon tells its name under the pointer, and the sections are level with the page', async ({ page, isMobile }) => {
  test.skip(isMobile, 'A finger does not hover, and there the sections have words.');
  await page.goto('/');
  const bar = await page.locator('.app > nav a').first().boundingBox();
  await expect.poll(async () => (await page.locator('.hero').boundingBox())!.y).toBe(bar!.y);
  const tip = page.locator('.tip-name');
  await expect(tip).toBeHidden();
  await page.getByRole('link', { name: 'Библиотека' }).hover();
  await expect(tip).toHaveText('Библиотека');
  await expect(tip).toBeVisible();
  await page.getByRole('button', { name: 'Настройки' }).hover();
  await expect(tip).toHaveText('Настройки');
  await page.getByRole('button', { name: 'Настройки' }).click();
  await expect(tip).toBeHidden();
});
