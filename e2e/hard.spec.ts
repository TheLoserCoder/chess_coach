import { expect, test } from './test';

test('hard puzzles open from the start screen and from a module', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => request.url().includes('/api/puzzle?') && asked.push(new URL(request.url()).search));
  await page.goto('/');
  await page.getByRole('link', { name: /Сложная/ }).click();
  await expect(page.getByText(/Найдите лучший ход/)).toBeVisible();
  await page.goto('/#/lessons/traxler?side=black&part=puzzles');
  const row = page.getByRole('listitem').filter({ hasText: 'Сложные задачи на этот дебют' });
  await row.getByRole('link', { name: 'Решать' }).click();
  await expect(page.getByText('Ход чёрных. Найдите лучший ход.')).toBeVisible();
  expect(asked.map((search) => new URLSearchParams(search).get('hard'))).toEqual(['1', '1']);
});
