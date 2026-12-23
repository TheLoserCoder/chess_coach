import { expect, test } from '@playwright/test';

test('finds typical mistakes in imported games and turns them into tasks', async ({ page }) => {
  const nick = `me-${test.info().project.name}`;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const game = (day: number) =>
    `[Event "x"]\n[Date "2026.01.0${day}"]\n[White "${nick}"]\n[Black "opponent"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1`;
  await page.goto('/');
  await page.getByRole('button', { name: 'Аналитик' }).click();
  await page.getByLabel('Ваш ник').fill(nick);
  await page.getByLabel(/вставьте партии/).fill(`${game(1)}\n\n${game(2)}`);
  await page.getByRole('button', { name: 'Добавить из текста' }).click();
  await expect(page.getByText('Новых партий: 2')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Пропускаете мат' })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole('heading', { name: 'Повторяете один и тот же ход' })).toBeVisible();
  await page.screenshot({ path: `test-results/${test.info().project.name}-analyst.png`, fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.getByRole('button', { name: 'Тренировать это' }).first().click();
  await expect(page.getByRole('heading', { name: 'Найдите ход сильнее' })).toBeVisible();
  const box = (await page.locator('cg-board').boundingBox())!;
  const click = (file: number, rank: number) => page.mouse.click(box.x + ((file + 0.5) * box.width) / 8, box.y + ((7.5 - rank) * box.width) / 8);
  await click(6, 1);
  await click(6, 3);
  await expect(page.getByText(/уже был в партии/)).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: `test-results/${test.info().project.name}-training.png` });
  await page.getByRole('button', { name: 'Показать ответ' }).click();
  await expect(page.locator('.result')).toContainText('Сильнее');
  await page.getByRole('button', { name: 'К аналитику' }).click();
  expect(errors).toEqual([]);
});

test('Maia leaves a line the player has learned', async ({ page, request }) => {
  const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  const after = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
  for (const n of [1, 2, 3]) {
    const game = { id: `seed-${n}`, source: 'import', playedAt: '2026-01-01T00:00:00Z', side: 'white', opponent: 'x', result: '*' };
    const move = { fen, uci: 'g1f3', san: 'Nf3', after, assisted: false };
    expect((await request.post('/api/games', { data: { game, moves: [move] } })).ok()).toBe(true);
  }
  await page.goto('/');
  await expect.poll(async () => { const p = await (await request.get('/api/progress')).json(); return p.total - p.done; }, { timeout: 25_000 }).toBe(0);
  await page.getByLabel('Неудобные ходы').check();
  await page.getByLabel('Maia-3').selectOption('black');
  await page.evaluate(() => scrollTo(0, 0));
  const box = (await page.locator('cg-board').boundingBox())!;
  for (const rank of [1, 3]) await page.mouse.click(box.x + (4.5 * box.width) / 8, box.y + ((7.5 - rank) * box.width) / 8);
  await expect(page.getByText('На e5 вы уже отвечаете хорошо')).toBeVisible({ timeout: 20_000 });
});
