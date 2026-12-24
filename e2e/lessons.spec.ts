import { expect, test, type Page } from './test';
import { move, square } from './helpers';

const line = ['e7e5', 'b8c6', 'g8f6', 'f8c5', 'c5f2', 'f6e4'];

/** Plays Black's moves of the first line; the opponent answers after each one. */
async function run(page: Page, from = 0) {
  for (const [i, uci] of line.entries()) {
    if (i < from) continue;
    await expect(page.locator('.transcript .ply')).toHaveCount(i * 2 + 1);
    await move(page, uci, 'black');
  }
}

test('a line is shown once and then learnt by three clean runs', async ({ page }) => {
  await page.goto('/#/lessons');
  await page.getByRole('link', { name: /Контратака Тракслера/ }).click();
  await page.getByRole('link', { name: /До второй жертвы/ }).click();
  await run(page);
  await page.getByRole('button', { name: 'По памяти' }).click();

  // A mistake is explained and spoils the run.
  await expect(page.locator('.transcript .ply')).toHaveCount(1);
  await move(page, 'g7g5', 'black');
  await expect(page.locator('.task .bad')).toContainText('слабее', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Вернуть', exact: true }).click();
  await run(page);
  await expect(page.locator('.task')).toContainText('Были ошибки');

  for (let clean = 1; clean <= 3; clean++) {
    await page.getByRole('button', { name: 'Ещё раз' }).click();
    await run(page);
    await expect(page.locator('.pips .on')).toHaveCount(clean);
  }
  await expect(page.locator('.task')).toContainText('Линия выучена');
  await page.reload();
  await expect(page.locator('.count-text')).toHaveText('2 / 2');
});

test('a finished line goes on as a tree of ideas', async ({ page }) => {
  await page.goto('/#/lessons/traxler/first-moves');
  await run(page);
  const ahead = page.locator('.ahead');
  await expect(ahead.getByRole('heading', { name: 'Что дальше' })).toBeVisible();
  await ahead.getByRole('button', { name: '♔g1' }).click();
  await expect(ahead.locator('.current')).toContainText('Король прячется');
  // The move of the tree can be made on the board or with the arrow keys.
  await move(page, 'd8h4', 'black');
  await expect(ahead.locator('.current')).toContainText('мат на f2');
  await page.keyboard.press('ArrowLeft');
  await expect(ahead.locator('.current')).toContainText('Король прячется');
  // Any other move silences the lesson until its position is back.
  await move(page, 'g7g5', 'black');
  await expect(page.getByRole('heading', { name: 'Своя ветка' })).toBeVisible();
  await page.getByRole('button', { name: 'К уроку' }).click();
  await expect(ahead.locator('.current')).toContainText('Король прячется');
});

test('walks through an annotated game and solves a puzzle', async ({ page }) => {
  await page.goto('/#/lessons/traxler/game-queen');
  for (let i = 0; i < 20; i++) await page.getByRole('button', { name: 'Следующий ход' }).click();
  await expect(page.getByRole('button', { name: 'Следующий урок' })).toHaveClass('primary');
  await page.goto('/#/lessons/traxler/king-hunt');
  await page.getByRole('button', { name: 'Подсказка' }).click();
  await expect(page.locator('.task')).toContainText('Какое поле');
  await move(page, 'c5f2', 'black');
  await expect(page.locator('.task')).toContainText('Решено');
});

test('categories can be added, filtered and renamed', async ({ page }) => {
  await page.goto('/#/lessons');
  await page.getByRole('button', { name: 'Категории курса' }).first().click();
  await page.getByLabel('Новая категория').fill('Любимое');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.getByRole('group', { name: 'Категории' }).getByRole('button', { name: 'Любимое' }).click();
  await expect(page.locator('.card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Изменить категории' }).click();
  await page.getByLabel('Категория Любимое').fill('Острое');
  await page.keyboard.press('Enter');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Острое' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Любимое' })).toHaveCount(0);
});

test('sandbox sets up a position and analyses it', async ({ page }) => {
  await page.goto('/#/sandbox');
  await page.getByRole('button', { name: 'Очистить' }).click();
  await expect(page.getByRole('alert')).toContainText('белого короля');
  for (const [piece, at] of [['Белый король', 'g6'], ['Белый ладья', 'a1'], ['Чёрный король', 'g8']]) {
    await page.getByRole('button', { name: piece }).click();
    await square(page, at);
  }
  await expect(page.locator('.lines strong').first()).toHaveText('+М1', { timeout: 30_000 });
  await page.locator('.panel-footer').getByRole('button', { name: 'Анализ' }).click();
  await move(page, 'a1a8');
  await expect(page.locator('.panel')).toContainText('Мат, победили белые');
});

test('library opens a famous game and finds others by opening', async ({ page }) => {
  await page.goto('/#/library');
  await page.getByLabel('Игрок').fill('нежметдинов');
  await expect(page.locator('.row')).toHaveCount(2);
  await page.locator('button.row-link').first().click();
  await expect(page.locator('.moves .move').nth(5)).toBeVisible();
  await page.goto('/#/library');
  await page.getByRole('button', { name: 'База Lichess' }).click();
  await page.getByLabel('Дебют').fill('Danish');
  await page.getByRole('button', { name: /^Danish Gambit$/ }).click();
  await expect(page.locator('.row strong').first()).toContainText('Danish Gambit');
});

test('moves in a text are shown and played, and an own move silences the lesson', async ({ page }) => {
  await page.goto('/#/lessons/traxler');
  await page.locator('a[href*="#/lessons/traxler/"]').first().click();
  const text = page.locator('.panel-body .prose');
  await expect(text.first()).toBeVisible();
  const link = text.locator('.move-link').first();
  await link.hover();
  await expect(page.locator('.arrows polygon.text')).toHaveCount(1);
  await page.mouse.move(5, 5);
  await expect(page.locator('.arrows polygon.text')).toHaveCount(0);
  await link.click();
  await expect(page.locator('cg-board square.moved-to')).toHaveCount(1);
  await expect(text.first()).toBeVisible();
  await page.getByRole('button', { name: 'К уроку' }).click();

  // Black is to move after 4.Ng5: an own move leaves it, taking the move back returns.
  await move(page, 'h7h6', 'black');
  await expect(page.locator('.panel')).toContainText('Объяснения вернутся');
  await expect(text).toHaveCount(0);
  await page.getByRole('button', { name: 'Назад по ходам' }).click();
  await expect(text.first()).toBeVisible();
});

test('the pieces of a lesson stay on the board between steps', async ({ page }) => {
  await page.goto('/#/lessons/traxler');
  await page.locator('a[href*="#/lessons/traxler/"]').first().click();
  await expect(page.locator('.bar b')).toBeVisible({ timeout: 30_000 });
  await page.locator('cg-board').evaluate((board) => ((board as HTMLElement).dataset.kept = 'yes'));
  await page.getByRole('button', { name: /^(Дальше|Следующий урок)$/ }).click();
  await expect(page.locator('cg-board')).toHaveAttribute('data-kept', 'yes');
  await page.getByRole('button', { name: 'Градусник' }).click();
  await expect(page.locator('.bar')).toBeHidden();
});
