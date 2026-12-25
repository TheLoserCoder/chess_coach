import { expect, test } from './test';

test('an icon tells its name under the pointer, a section with its name written needs none', async ({ page, isMobile }) => {
  test.skip(isMobile, 'A finger does not hover, and there the sections have words.');
  await page.goto('/');
  const tip = page.locator('.tip-name');
  await expect(tip).toBeHidden();
  await page.getByRole('link', { name: 'Библиотека' }).hover();
  await page.waitForTimeout(300);
  await expect(tip).toBeHidden();
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.getByRole('link', { name: 'Партии', exact: true }).hover();
  await expect(tip).toHaveText('Партии');
  await page.getByRole('link', { name: 'Библиотека' }).hover();
  await expect(tip).toHaveText('Библиотека');
  await expect(tip).toBeVisible();
  await page.getByRole('button', { name: 'Настройки' }).hover();
  await expect(tip).toHaveText('Настройки');
  await page.getByRole('button', { name: 'Настройки' }).click();
  await expect(tip).toBeHidden();
});
