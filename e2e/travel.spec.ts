import { createTree, playMove } from '../src/lib/tree';
import { move } from './helpers';
import { expect, test, type Page } from './test';

const back = (page: Page) => page.getByRole('button', { name: 'Предыдущая страница' });
const forward = (page: Page) => page.getByRole('button', { name: 'Следующая страница' });

test('the buttons on top go back and forward through the screens and the settings', async ({ page, isMobile }) => {
  test.skip(isMobile, 'A phone has its own way back.');
  await page.goto('/');
  await expect(back(page)).toBeDisabled();
  await expect(forward(page)).toBeDisabled();
  await page.getByRole('link', { name: 'Уроки', exact: true }).click();
  await page.getByRole('link', { name: 'Лаборатория' }).click();
  await page.getByRole('button', { name: 'Настройки' }).click();
  const settings = page.getByRole('dialog', { name: 'Настройки' });
  await expect(settings).toBeVisible();
  await expect(forward(page)).toBeDisabled();

  await back(page).click();
  await expect(settings).toHaveCount(0);
  await expect(page).toHaveURL(/#\/sandbox$/);
  await back(page).click();
  await expect(page).toHaveURL(/#\/lessons$/);
  await forward(page).click();
  await forward(page).click();
  await expect(settings).toBeVisible();

  // A reload keeps the way in both directions.
  await back(page).click();
  await page.reload();
  await expect(forward(page)).toBeEnabled();
  await forward(page).click();
  await expect(settings).toBeVisible();

  // Closing the window is a step back, also when the key is pressed twice.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(page).toHaveURL(/#\/sandbox$/);
  // From the settings a section opens at once, and the one underneath just closes them.
  await page.getByRole('button', { name: 'Настройки' }).click();
  await page.getByRole('link', { name: 'Лаборатория' }).click();
  await expect(settings).toHaveCount(0);
  await page.getByRole('button', { name: 'Настройки' }).click();
  await page.getByRole('link', { name: 'Партии' }).click();
  await expect(settings).toHaveCount(0);
  await expect(page).toHaveURL(/#\/games$/);
  await expect(forward(page)).toBeDisabled();
});

test('the position on the board opens in the sandbox, and the way back finds everything as it was', async ({ page, isMobile }) => {
  await page.goto('/#/sandbox');
  await page.getByRole('button', { name: 'Очистить' }).click();
  await page.goto('/#/play');
  await move(page, 'e2e4');
  await expect(page.locator('.move')).toHaveCount(1);
  await page.getByRole('button', { name: 'Перевернуть доску' }).click();
  await page.getByRole('button', { name: 'Открыть в лаборатории' }).click();
  await expect(page.getByRole('tab', { name: 'Анализ' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.cg-wrap')).toHaveClass(/orientation-black/);
  await expect(page.getByRole('button', { name: 'Открыть в лаборатории' })).toHaveCount(0);
  await move(page, 'e7e5', 'black');
  await expect(page.locator('.move')).toHaveText(['e4', 'e5']);
  await page.goBack();
  await expect(page).toHaveURL(/#\/play$/);
  await expect(page.locator('.move')).toHaveText(['e4']);
  await page.goForward();
  await expect(page.locator('.move')).toHaveText(['e4', 'e5']);

  // The position set up by hand is still there.
  if (isMobile) await page.goto('/#/sandbox');
  else await page.getByRole('link', { name: 'Лаборатория' }).click();
  await expect(page.getByRole('textbox', { name: 'FEN' })).toHaveValue(/^8\/8\/8\/8/);
});

test('the sandbox takes the moves of the game along, so that they can be taken back', async ({ page }) => {
  await page.goto('/#/play');
  const moves = page.locator('.move');
  for (const [i, uci] of ['e2e4', 'e7e5', 'g1f3'].entries()) {
    await move(page, uci, 'white');
    await expect(moves).toHaveCount(i + 1);
  }
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await page.getByRole('button', { name: 'Открыть в лаборатории' }).click();
  await expect(moves).toHaveText(['e4', 'e5', /f3/]);
  await expect(page.locator('.move[aria-current]')).toHaveText('e5');
  await page.reload();
  await expect(page.locator('.move[aria-current]')).toHaveText('e5');
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.move[aria-current]')).toHaveCount(0);
  await move(page, 'd2d4', 'white');
  await expect(moves).toHaveCount(4);
  // A new start leads to the first move of the whole game, not to the position that was brought.
  const reset = page.getByRole('button', { name: 'Сбросить партию' });
  await reset.click();
  await expect(moves).toHaveCount(3);
  await expect(page.locator('.move[aria-current]')).toHaveCount(0);
  await expect(reset).toBeDisabled();
  // A look at the setup does not lose the game.
  await page.getByRole('tab', { name: 'Расстановка' }).click();
  await page.getByRole('tab', { name: 'Анализ' }).click();
  await expect(moves).toHaveCount(3);
});

test('a finished game starts over in the sandbox right after it was brought', async ({ page }) => {
  await page.goto('/#/sandbox?moves=f2f3+e7e5+g2g4+d8h4&fen=' + encodeURIComponent('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'));
  await expect(page.getByText('Мат, победили чёрные.')).toBeVisible();
  await page.getByRole('button', { name: 'Сбросить партию' }).click();
  await expect(page.locator('.move')).toHaveCount(4);
  await expect(page.locator('.move[aria-current]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Назад', exact: true })).toBeDisabled();
});

test('a lesson brings its game to the sandbox from the first move', async ({ page }) => {
  await page.goto('/#/lessons/vienna/vw-exf4');
  // The second step begins in the middle of the opening.
  await page.getByRole('button', { name: 'Дальше' }).or(page.getByRole('button', { name: 'Раздел', exact: true })).first().click();
  await page.getByRole('button', { name: 'Открыть в лаборатории' }).click();
  await expect(page.locator('.move').first()).toHaveText('e4');
  await expect(page.locator('.move[aria-current]')).toBeVisible();
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Вперёд', exact: true })).toBeEnabled();
});

test('a game on the clock waits while its position is in the sandbox', async ({ page }) => {
  // The player is to move with the clock running.
  const tree = ['e4', 'e5', 'Nf3', 'Nc6'].reduce((all, san) => playMove(all, san)!, createTree());
  const game = { id: `test-${Date.now()}`, control: { minutes: 5, increment: 0 }, side: 'white', rating: 1100, tree, left: { white: 200_000, black: 250_000 }, end: null };
  await page.goto('/');
  await page.evaluate((game) => localStorage.setItem('match', JSON.stringify(game)), game);
  await page.goto('/#/match');
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('button', { name: 'Открыть в лаборатории' }).click();
  await expect(page.locator('.move')).toHaveText(['e4', 'e5', /f3/, /c6/]);
  const left = () => page.evaluate(() => JSON.parse(localStorage.getItem('match')!).left.white as number);
  const before = await left();
  expect(before).toBeLessThan(200_000);
  await page.waitForTimeout(1000);
  await page.goBack();
  await expect(page.getByText('Часы стоят.')).toBeVisible();
  expect(await left()).toBe(before);
  await page.getByRole('button', { name: 'Продолжить' }).click();
  const sent = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith('/api/games'));
  await move(page, 'f1b5', 'white');
  expect((await sent).postData()).toContain('"assisted":true');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('match')!).helped)).toBe(false);
});

test('an exam waits on the same line while its position is in the sandbox', async ({ page }) => {
  await page.goto('/#/lessons/scholars-mate?side=white&part=exam');
  await page.locator('.module-part .row-link').first().click();
  const flask = page.getByRole('button', { name: 'Открыть в лаборатории' });
  await expect(page.getByText('1 / 5')).toBeVisible();
  // A shown move is a mistake, and it stays one.
  await page.getByRole('button', { name: 'Показать ход' }).click();
  const place = () => page.evaluate(() => JSON.stringify(Object.values(JSON.parse(localStorage.getItem('places')!)['scholars-mate']).map((item) => (item as { spot: unknown }).spot)));
  await expect.poll(place).toContain('"mistakes":1');
  const before = await place();
  await flask.click();
  await expect(page.getByRole('tab', { name: 'Анализ' })).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(page.getByText('1 / 5')).toBeVisible();
  await expect(flask).toBeVisible();
  expect(await place()).toBe(before);
});
