import { createTree, playMove } from '../src/lib/tree';
import { expect, test, type Page } from './test';
import { chooseOpponent, move, square } from './helpers';

async function play(page: Page, ...moves: string[]) {
  for (const uci of moves) {
    const before = await page.locator('.move').count();
    await move(page, uci);
    await expect(page.locator('.move')).toHaveCount(before + 1);
  }
}

test('plays both sides, reviews a blunder and offers a replay, all without outside requests', async ({ page }) => {
  const outside: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => !/^(http:\/\/localhost:\d+\/|data:|blob:)/.test(r.url()) && outside.push(r.url()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/#/play');
  await play(page, 'e2e4', 'e7e5', 'd1h5', 'e8e7');
  await expect(page.locator('.review.blunder')).toContainText('Сильнее было', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Переиграть с подсказкой' }).click();
  await expect(page.locator('.move')).toHaveCount(3);
  await page.reload();
  await expect(page.locator('.move')).toHaveCount(3);
  await page.getByRole('tab', { name: 'Движок' }).click();
  await expect(page.locator('.lines strong').first()).not.toBeEmpty({ timeout: 30_000 });
  await expect(page.locator('.people strong').first()).not.toBeEmpty({ timeout: 30_000 });
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

test('makes branches, promotes a pawn and switches help off', async ({ page }) => {
  await page.goto('/#/play');
  await play(page, 'e2e4', 'e7e5');
  await page.getByRole('button', { name: 'Назад' }).click();
  await play(page, 'c7c5');
  await expect(page.locator('.variation')).toHaveCount(1);
  await page.getByRole('button', { name: 'Разбор хода' }).click();
  await expect(page.locator('.review')).toHaveCount(0);
  await page.getByRole('button', { name: 'Стрелки движка' }).click();
  await expect(page.locator('.arrows polygon')).toHaveCount(0);

  await page.getByRole('button', { name: 'Ещё' }).click();
  await page.getByRole('button', { name: 'Вставить партию' }).click();
  await page.getByRole('textbox').fill('8/P6k/8/8/8/8/8/K7 w - - 0 1');
  await page.getByRole('button', { name: 'Открыть', exact: true }).click();
  await square(page, 'a7');
  await square(page, 'a8');
  await page.getByRole('button', { name: 'Конь' }).click();
  await expect(page.locator('.move')).toHaveText('a8=♘');
});

test('Maia plays Black, the review stays on my move and takeback removes both', async ({ page, request }) => {
  await page.goto('/#/play');
  await chooseOpponent(page, 'Чёрные');
  await move(page, 'f2f3');
  await expect(page.locator('.move')).toHaveCount(2, { timeout: 20_000 });
  await expect(page.locator('.review h2')).toContainText('f3');
  await expect(page.locator('.review.pending')).toHaveCount(0, { timeout: 30_000 });
  await expect
    .poll(async () => (await (await request.get('/api/moves?help=assisted')).json()).moves.some((m: { san: string }) => m.san === 'f3'), { timeout: 20_000 })
    .toBe(true);
  await page.getByRole('button', { name: 'Вернуть ход' }).click();
  await expect(page.locator('.move')).toHaveCount(0);
  // That move was made with the engine's arrows on. Without them, in a new game, it is the player's own.
  await page.getByRole('button', { name: 'Стрелки движка' }).click();
  await page.getByRole('button', { name: 'Ещё' }).click();
  await page.getByRole('button', { name: 'Новая доска' }).click();
  await move(page, 'a2a4');
  await expect
    .poll(async () => (await (await request.get('/api/moves')).json()).moves.some((m: { san: string }) => m.san === 'a4'), { timeout: 20_000 })
    .toBe(true);
});

test('Maia leaves a line the player has learned', async ({ page, request }) => {
  const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  const after = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
  for (const n of [1, 2, 3]) {
    const game = { id: `seed-${n}`, source: 'import', playedAt: '2026-01-01T00:00:00Z', side: 'white', opponent: 'x', result: '*' };
    const own = { fen, uci: 'g1f3', san: 'Nf3', after, assisted: false };
    expect((await request.post('/api/games', { data: { game, moves: [own] } })).ok()).toBe(true);
  }
  await page.goto('/#/play');
  await expect.poll(async () => {
    const state = await (await request.get('/api/progress')).json();
    return state.total - state.done;
  }, { timeout: 25_000 }).toBe(0);
  await page.getByRole('button', { name: 'Соперник' }).click();
  await page.getByLabel('Неудобные ходы').check();
  await page.keyboard.press('Escape');
  await chooseOpponent(page, 'Чёрные');
  await move(page, 'e2e4');
  await expect(page.getByText('На e5 вы уже отвечаете хорошо')).toBeVisible({ timeout: 20_000 });
});

test('nothing around the board moves while moves are played', async ({ page }) => {
  await page.goto('/#/play');
  await expect(page.locator('cg-board')).toBeVisible();
  for (const tab of ['Разбор', 'Движок']) {
    await page.getByRole('tab', { name: tab }).click();
    await page.waitForTimeout(3000);
    // Records every position the main blocks take, frame by frame.
    await page.evaluate(() => {
      const seen = ((window as never as { seen: Set<string> }).seen = new Set());
      const names = ['.cg-host', '.toolbar', '.panel', '.panel-body > :nth-child(2)', '.panel-body > :nth-child(3)'];
      const watch = () => {
        if (seen !== (window as never as { seen: Set<string> }).seen) return;
        seen.add(names.map((name) => {
          const box = document.querySelector(name)!.getBoundingClientRect();
          return `${name} ${[box.x, box.y, box.width, box.height].map(Math.round).join(' ')}`;
        }).join(', '));
        requestAnimationFrame(watch);
      };
      watch();
    });
    for (const uci of tab === 'Разбор' ? ['e2e4', 'e7e5', 'd1h5', 'e8e7'] : ['h5e5']) {
      await move(page, uci);
      await page.waitForTimeout(900);
    }
    expect(await page.evaluate(() => [...(window as never as { seen: Set<string> }).seen])).toHaveLength(1);
  }
  await expect(page.locator('.move')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Разбор' }).click();
  await expect(page.locator('.move')).toHaveCount(5);
});

test('the whole game is reviewed, and its worst moves open on the board', async ({ page }) => {
  await page.goto('/#/play');
  for (const [i, uci] of ['f2f3', 'e7e5', 'g2g4', 'd8h4'].entries()) {
    await move(page, uci);
    await expect(page.locator('.move')).toHaveCount(i + 1);
  }
  const button = page.getByRole('button', { name: 'Разобрать партию' });
  await button.click();
  const review = page.getByRole('region', { name: 'Разбор партии' });
  await review.getByRole('button', { name: /g4.*Грубая ошибка/ }).click({ timeout: 30_000 });
  await expect(page.locator('.move[aria-current]')).toHaveText('g4');
  await expect(page.locator('.move.blunder')).toHaveText('g4');
  await expect(button).toBeDisabled();
});

test('a game on the clock can be reviewed before its end and waits for the player', async ({ page }) => {
  const tree = ['e4', 'e5', 'Nf3', 'Nc6'].reduce((all, san) => playMove(all, san)!, createTree());
  const game = { id: `test-${Date.now()}`, control: { minutes: 5, increment: 0 }, side: 'white', rating: 1100, tree, left: { white: 200_000, black: 250_000 }, end: null };
  await page.goto('/');
  // Another game is on the board of «Игра» already.
  await page.evaluate((tree) => localStorage.setItem('tree', JSON.stringify(tree)), playMove(createTree(), 'd4')!);
  await page.evaluate((game) => localStorage.setItem('match', JSON.stringify(game)), game);
  await page.goto('/#/match');
  await page.getByRole('button', { name: 'Разобрать' }).click();
  await expect(page).toHaveURL(/#\/play$/);
  await expect(page.locator('.move')).toHaveCount(4);
  await expect(page.getByRole('region', { name: 'Разбор партии' }).getByRole('table')).toBeVisible({ timeout: 30_000 });
  // The way back to the old game covers nothing.
  await expect(page.locator('.panel-footer').getByRole('button', { name: 'К прежней партии' })).toBeVisible();
  await expect(page.locator('.toast')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByText('Часы стоят.')).toBeVisible();
});
