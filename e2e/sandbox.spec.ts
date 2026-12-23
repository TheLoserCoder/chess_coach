import { expect, test, type Page } from '@playwright/test';

/** Clicks the centre of a square on the board (White at the bottom). */
async function square(page: Page, name: string) {
  const box = (await page.locator('cg-board').boundingBox())!;
  const size = box.width / 8;
  await page.mouse.click(box.x + (name.charCodeAt(0) - 97 + 0.5) * size, box.y + (8 - Number(name[1]) + 0.5) * size);
}

async function play(page: Page, ...moves: string[]) {
  for (const move of moves) {
    const before = await page.locator('.move').count();
    await square(page, move.slice(0, 2));
    await square(page, move.slice(2, 4));
    await expect(page.locator('.move')).toHaveCount(before + 1);
  }
}

test('plays both sides, reviews a blunder and offers a replay, all without outside requests', async ({ page }) => {
  const outside: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => !/^(http:\/\/localhost:\d+|data:|blob:)/.test(r.url()) && outside.push(r.url()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByText(/Stockfish 19, .*глубина/)).toBeVisible({ timeout: 60_000 });
  await play(page, 'e2e4', 'e7e5', 'd1h5');
  await play(page, 'e8e7');
  await expect(page.locator('.review.blunder')).toContainText('Сильнее было', { timeout: 60_000 });
  await page.screenshot({ path: `test-results/${test.info().project.name}.png`, fullPage: true });
  await page.getByRole('button', { name: 'Переиграть с подсказкой' }).click();
  await expect(page.locator('.move')).toHaveCount(3);
  await page.reload();
  await expect(page.locator('.move')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

test('makes branches, promotes a pawn and hides hints', async ({ page }) => {
  await page.goto('/');
  await play(page, 'e2e4', 'e7e5');
  await page.getByRole('button', { name: 'Назад' }).click();
  await play(page, 'c7c5');
  await expect(page.locator('.variation')).toHaveCount(1);
  await page.getByRole('button', { name: 'Играть без подсказок' }).click();
  await expect(page.locator('.bar')).toHaveCount(0);
  await expect(page.locator('.review')).toHaveCount(0);

  await page.getByRole('button', { name: 'Вставить партию' }).click();
  await page.getByRole('textbox').fill('8/P6k/8/8/8/8/8/K7 w - - 0 1');
  await page.getByRole('button', { name: 'Открыть' }).click();
  await square(page, 'a7');
  await square(page, 'a8');
  await page.getByRole('button', { name: 'Конь' }).click();
  await expect(page.locator('.move')).toHaveText('a8=♘');
});

test('Maia shows human moves, plays Black and leaves the review on my move', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.people button')).toHaveCount(4, { timeout: 30_000 });
  await expect(page.locator('.people button').first()).toContainText('e4');
  await page.screenshot({ path: `test-results/${test.info().project.name}-maia.png`, fullPage: true });
  await page.getByLabel('Maia-3').selectOption('black');
  await page.evaluate(() => scrollTo(0, 0));
  await square(page, 'f2');
  await square(page, 'f3');
  await expect(page.locator('.move')).toHaveCount(2);
  await expect(page.locator('.review h2')).toContainText('f3');
  await expect(page.locator('.review.pending')).toHaveCount(0, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Вернуть ход' }).click();
  await expect(page.locator('.move')).toHaveCount(0);
});

test('a move against Maia reaches the analyst', async ({ page, request }) => {
  await page.goto('/');
  await page.getByLabel('Maia-3').selectOption('black');
  await page.evaluate(() => scrollTo(0, 0));
  await square(page, 'g1');
  await square(page, 'h3');
  await expect(page.locator('.move')).toHaveCount(2, { timeout: 20_000 });
  await expect
    .poll(async () => (await (await request.get('/api/moves')).json()).filter((m: { san: string }) => m.san === 'Nh3').length, { timeout: 20_000 })
    .toBeGreaterThan(0);
});
