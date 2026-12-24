import { expect, test } from '@playwright/test';
import { move } from './helpers';

test('a game started in one browser goes on in another', async ({ page, browser }) => {
  await page.goto('/#/play');
  await move(page, 'e2e4');
  await expect(page.locator('.move')).toHaveCount(1);
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).tree?.version ?? 0).toBeGreaterThan(0);

  const other = await (await browser.newContext()).newPage();
  await other.goto(new URL('/#/play', page.url()).href);
  await expect(other.locator('.move')).toHaveText(['e4']);
  await move(other, 'e7e5');
  await expect(other.locator('.move')).toHaveCount(2);
  await expect.poll(async () => (await (await page.request.get('/api/state')).json()).tree.version).toBeGreaterThan(1);

  await page.reload();
  await expect(page.locator('.move')).toHaveCount(2);
});

test('phones can be let in from the settings', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Настройки' }).click();
  await page.getByRole('tab', { name: 'Тренажёр' }).click();
  await page.getByRole('button', { name: 'Есть' }).click();
  const { addresses } = await (await page.request.get('/api/app')).json();
  expect(addresses.length).toBeGreaterThan(0);
  await expect(page.locator('.qr')).toHaveCount(addresses.length);
  const phone = await page.request.get(`${addresses[0]}/api/app`);
  expect(await phone.json()).toMatchObject({ here: false, network: true });
  expect((await page.request.post(`${addresses[0]}/api/app/stop`, { data: {} })).status()).toBe(403);
  expect((await page.request.get(`${addresses[0]}/maia/coach.db`)).status()).toBe(404);
  await page.getByRole('button', { name: 'Нет' }).click();
  await expect(page.locator('.qr')).toHaveCount(0);
  await expect(page.request.get(`${addresses[0]}/api/app`)).rejects.toThrow();
});
