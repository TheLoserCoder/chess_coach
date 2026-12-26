import { expect, test } from './test';
import { move } from './helpers';

test('plays a game on the clock from the start screen and keeps its result', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Главная' })).toBeAttached();
  await page.getByRole('button', { name: 'Белые' }).click();
  await page.getByRole('button', { name: /^3\+2/ }).click();
  await expect(page.getByRole('timer')).toHaveText(['3:00', '3:00']);
  await expect(page.getByRole('button', { name: /Claude/ })).toHaveCount(0);
  await move(page, 'e2e4');
  await expect(page.locator('.move')).toHaveCount(2, { timeout: 30_000 });
  // Both sides have moved, so the player's clock runs.
  await expect(page.getByRole('timer').nth(1)).not.toHaveText('3:00', { timeout: 5000 });

  // A game that was left waits with its clock stopped.
  await page.goto('/#/');
  await expect(page.getByText('Партия не закончена')).toBeVisible();
  // It must not push the tiles down: games and puzzles stand in the same rows.
  if (page.viewportSize()!.width > 1200) {
    // A tile under the pointer is lifted.
    await page.mouse.move(0, 0);
    const top = async (tiles: string) => (await page.locator(tiles).first().boundingBox())!.y;
    await expect.poll(async () => (await top('.paces .tile')) - (await top('.tasks .tile'))).toBe(0);
  }
  await page.getByRole('link', { name: /Партия не закончена/ }).click();
  await expect(page.getByText('Часы стоят.')).toBeVisible();
  const left = await page.getByRole('timer').nth(1).textContent();
  await page.waitForTimeout(1500);
  await expect(page.getByRole('timer').nth(1)).toHaveText(left!);
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await expect(page.getByText('Ваш ход.')).toBeVisible();

  await page.getByRole('button', { name: 'Сдаться' }).click();
  await page.getByRole('button', { name: 'Точно сдаться?' }).click();
  await expect(page.getByText('Вы сдались.')).toBeVisible();
  await expect.poll(async () => (await (await page.request.get('/api/games')).json()).find((g: { clock: string }) => g.clock === '3+2')?.result).toBe('0-1');
  await page.getByRole('button', { name: 'Разобрать' }).click();
  await expect(page.locator('.move')).toHaveCount(2);

  await page.goto('/#/');
  await expect(page.locator('.history').getByText('3+2').first()).toBeVisible();
  await expect(page.getByText('Партия не закончена')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('gives a random puzzle, and one from an opening once its main part is done', async ({ page }) => {
  await page.goto('/');
  const answer = page.waitForResponse((response) => response.url().includes('/api/puzzle?'));
  await page.getByRole('link', { name: /Случайная/ }).click();
  const puzzle = await (await answer).json();
  await expect(page.getByText('Найдите лучший ход.')).toBeVisible();
  await page.getByRole('button', { name: 'Показать решение' }).click();
  await expect(page.getByText('Решение показано.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Ваш рейтинг в задачах/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Откуда позиция' })).toHaveAttribute('href', puzzle.url);
  await page.getByRole('button', { name: 'Дальше' }).click();
  await expect(page.getByText('Сделайте ход на доске.')).toBeVisible();

  await page.goto('/#/');
  // Until then the tile leads to the module that is closest to the end of its main part.
  await expect(page.getByRole('link', { name: /Пройденный дебют/ })).toHaveAttribute('href', /^#\/lessons\//);
  // Tests share one player, and no other test learns the basics of this course for Black.
  const course = await (await page.request.get('/api/courses/scholars-mate')).json();
  for (const section of course.sections.filter((s: { kind: string; side?: string }) => s.side !== 'white' && ['article', 'opening'].includes(s.kind))) {
    for (const lesson of section.lessons) {
      for (const step of lesson.steps) {
        await page.request.post('/api/course-progress', { data: { course: 'scholars-mate', lesson: lesson.id, step: step.id, mistakes: 0, repeat: 1 } });
      }
    }
  }
  await page.reload();
  await page.getByRole('link', { name: /Пройденный дебют/ }).click();
  await expect(page.getByRole('heading', { name: course.title })).toBeVisible();
  await expect(page.getByText('Ход чёрных. Найдите лучший ход.')).toBeVisible();
});
