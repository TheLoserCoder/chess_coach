import { chooseOpponent, move } from './helpers';
import { expect, test, type Page } from './test';

const moves = (page: Page) => page.locator('.move');
const pgn = '[White "me"]\n[Black "guest"]\n[Date "2026.02.01"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1';

// Tests share one player: a board left here must not come up in others.
test.beforeEach(({ page }) => page.route('**/api/state**', (route) => route.abort()));

test('a game from the list opens once, the way back leads to the list, and the game it replaced can return', async ({ page }) => {
  await page.request.post('/api/games/import', { data: { nick: 'me', pgn } });
  await page.goto('/#/play');
  await page.locator('cg-board').waitFor();
  const before = await moves(page).count();
  await move(page, 'e2e4');
  await expect(moves(page)).toHaveCount(before + 1);
  await page.goto('/#/games');
  await page.getByRole('link', { name: /guest/ }).first().click();
  // It opens at the player's last move.
  await expect(moves(page)).toHaveCount(3);
  await expect(page.getByText('Прежняя партия убрана с доски')).toBeVisible();
  await page.getByRole('button', { name: 'Вернуть', exact: true }).click();
  await expect(moves(page)).toHaveCount(before + 1);
  await page.goBack();
  await expect(page).toHaveURL(/#\/games$/);
});

test('a game from a position keeps its moves on the way back', async ({ page }) => {
  await page.goto(`/#/play?fen=${encodeURIComponent('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1')}`);
  await expect(page).toHaveURL(/#\/play$/);
  await move(page, 'e2e4');
  await expect(moves(page)).toHaveCount(1);
  await page.goto('/#/games');
  await expect(page).toHaveURL(/#\/games$/);
  await page.goBack();
  await expect(moves(page)).toHaveCount(1);
});

test('asks before a new game takes the place of an unfinished one', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Белые' }).click();
  await page.getByRole('button', { name: /^3\+2/ }).click();
  await move(page, 'e2e4');
  await expect(moves(page)).toHaveCount(2, { timeout: 30_000 });
  await page.goto('/#/');
  await page.getByRole('button', { name: /^3\+2/ }).click();
  const question = page.getByRole('dialog', { name: 'Партия не закончена' });
  await question.getByRole('button', { name: 'Продолжить' }).click();
  await expect(moves(page)).toHaveCount(2);
  await page.goto('/#/');
  await page.getByRole('button', { name: /^3\+2/ }).click();
  await question.getByRole('button', { name: 'Начать новую' }).click();
  await expect(page.getByRole('timer')).toHaveText(['3:00', '3:00']);
  await expect(moves(page)).toHaveCount(0);
});

test('moves made while the trainer is silent are saved when it answers again', async ({ page }) => {
  let silent = true;
  await page.route('**/api/games', (route) => (silent && route.request().method() === 'POST' ? route.abort() : route.fallback()));
  await page.goto(`/#/play?fen=${encodeURIComponent('4k3/8/8/8/8/8/3P4/4K3 w - - 0 1')}`);
  // Only games with an opponent are kept.
  await chooseOpponent(page, 'Чёрные');
  await move(page, 'd2d4');
  await expect(page.getByText('Тренажёр не отвечает.')).toBeVisible();
  const game = await page.evaluate(() => JSON.parse(localStorage.getItem('game')!));
  const saved = async () => (await (await page.request.get('/api/games')).json()).some((other: { id: string }) => other.id === game);
  expect(await saved()).toBe(false);
  silent = false;
  await page.reload();
  await expect.poll(saved, { timeout: 10_000 }).toBe(true);
  await expect(page.getByText('Тренажёр не отвечает.')).toHaveCount(0);
  await chooseOpponent(page, 'Нет');
});

test('a long list comes back at the place it was left', async ({ page }) => {
  await page.goto('/#/lessons');
  await page.locator('.card').first().waitFor();
  const top = () => page.locator('.page').evaluate((element) => Math.round(element.scrollTop));
  await page.locator('.page').evaluate((element) => element.scrollTo(0, 1500));
  await expect.poll(top).toBeGreaterThan(1000);
  // The place is noted a moment after the scrolling ends.
  await page.waitForTimeout(400);
  const left = await top();
  await page.evaluate(() => (location.hash = '#/games'));
  await expect(page).toHaveURL(/#\/games$/);
  await page.goBack();
  await expect.poll(async () => Math.abs((await top()) - left)).toBeLessThan(3);
});

test('a solved puzzle is still there after a look at another screen', async ({ page }) => {
  await page.goto('/#/puzzle');
  await page.getByRole('button', { name: 'Показать решение' }).click();
  await expect(page.getByText('Решение показано.')).toBeVisible({ timeout: 20_000 });
  const source = await page.getByRole('link', { name: 'Откуда позиция' }).getAttribute('href');
  await page.evaluate(() => (location.hash = '#/stats'));
  await expect(page).toHaveURL(/#\/stats/);
  await page.goBack();
  await expect(page.getByText('Решение показано.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Откуда позиция' })).toHaveAttribute('href', source!);
});

test('the moves of a shown solution are live', async ({ page }) => {
  await page.goto('/#/puzzle');
  await page.getByRole('button', { name: 'Показать решение' }).click();
  await expect(page.getByRole('link', { name: 'Откуда позиция' })).toBeVisible({ timeout: 20_000 });
  const moves = page.locator('.panel-body .move-link');
  const arrow = page.locator('.arrows .text');
  await expect(arrow).toHaveCount(0);
  await moves.first().hover();
  await expect(arrow).not.toHaveCount(0);
  await moves.first().click();
  const back = page.getByRole('button', { name: 'К задаче' });
  await expect(back).toBeVisible();
  await back.click();
  await expect(back).toBeHidden();
});
