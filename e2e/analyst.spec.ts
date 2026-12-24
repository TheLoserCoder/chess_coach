import { expect, test } from './test';
import { move } from './helpers';

test('finds typical mistakes in imported games and turns them into tasks', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const game = (day: number) => `[Event "x"]\n[Date "2026.01.0${day}"]\n[White "me"]\n[Black "opponent"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1`;
  await page.goto('/#/games');
  await page.getByRole('button', { name: 'PGN' }).click();
  await page.getByLabel('Ваш ник').fill('me');
  await page.getByLabel('Партии в PGN').fill(`${game(1)}\n\n${game(2)}`);
  await page.getByRole('button', { name: 'Добавить' }).click();
  await expect(page.getByText('Новых: 2.')).toBeVisible();

  await page.getByRole('link', { name: 'Ошибки' }).click();
  await expect(page.getByText('Пропускаете мат')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Повторяете один и тот же ход' })).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByText('Пропускаете мат').click();
  await expect(page.locator('.example')).toHaveCount(2);

  await page.getByRole('button', { name: 'Назад' }).click();

  // The same moves by date and by game.
  await page.getByRole('link', { name: 'По датам' }).click();
  // Other tests on this server play games of their own.
  await expect(page.locator('.table tbody tr').filter({ hasText: 'янв.' })).toHaveCount(2);
  await page.getByRole('link', { name: 'По партиям' }).click();
  await page.locator('.table tbody a').filter({ hasText: 'opponent' }).first().click();
  await expect(page.getByRole('heading', { name: 'Партия: opponent' })).toBeVisible();
  await expect(page.locator('.example')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/#/stats/allowed-mate');

  await page.getByRole('link', { name: 'Тренировать' }).click();
  await expect(page.getByText('Найдите ход сильнее')).toBeVisible();
  await move(page, 'g2g4');
  await expect(page.getByText(/уже был в партии/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Ещё раз' }).click();
  await page.getByRole('button', { name: 'Показать ответ' }).click();
  await expect(page.locator('.task')).toContainText('Сильнее');
  await page.getByRole('button', { name: 'Дальше' }).click();
  await expect(page.getByText('Решено с первого раза: 0 из 1')).toBeVisible();

  // A stored game opens on the board with the opponent's moves restored.
  await page.goto('/#/games');
  await page.locator('.rows a', { hasText: 'opponent' }).first().click();
  await expect(page.locator('.move')).toHaveText(['f3', 'e5', 'g4']);
  expect(errors).toEqual([]);
});
