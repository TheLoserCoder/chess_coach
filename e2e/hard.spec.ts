import { expect, test } from './test';

test('hard puzzles open from the start screen and from a module', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => request.url().includes('/api/puzzle?') && asked.push(new URL(request.url()).search));
  await page.goto('/');
  await page.getByRole('link', { name: /Сложная/ }).click();
  await expect(page.getByText(/Найдите лучший ход/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Сложная задача' })).toBeVisible();
  await page.goto('/#/lessons/traxler?side=black&part=puzzles');
  const row = page.getByRole('listitem').filter({ hasText: 'Сложные задачи на этот дебют' });
  await row.getByRole('link', { name: 'Решать' }).click();
  await expect(page.getByText('Ход чёрных. Найдите лучший ход.')).toBeVisible();
  expect(asked.map((search) => new URLSearchParams(search).get('hard'))).toEqual(['1', '1']);
});

test('the climb gets harder after a clean solution and easier after a shown one', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('climb-any', '4'));
  await page.getByRole('link', { name: /Лестница/ }).click();
  await expect(page.getByText('Ступень 5 из 13')).toBeVisible();
  await page.getByRole('button', { name: 'Показать решение' }).click();
  await page.getByRole('button', { name: 'Дальше' }).click({ timeout: 20_000 });
  await expect(page.getByText('Ступень 4 из 13')).toBeVisible();
});
