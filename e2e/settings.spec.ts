import { move } from './helpers';
import { expect, test } from './test';

test('the board, its own colours and the pieces are chosen in the settings', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Настройки' }).click();
  const variable = (name: string) => page.evaluate((key) => document.documentElement.style.getPropertyValue(key), name);

  await page.getByRole('group', { name: 'Доска' }).getByRole('button', { name: 'Зелёная' }).click();
  expect(await variable('--dark')).toBe('#769656');
  await page.getByLabel('Тёмные клетки').fill('#123456');
  await page.getByRole('group', { name: 'Рисунок клеток' }).getByRole('button', { name: 'Дерево' }).click();

  // Trying another board on does not lose the player's own one.
  const boards = page.getByRole('group', { name: 'Доска' });
  await boards.getByRole('button', { name: 'Синяя' }).click();
  await boards.getByRole('button', { name: 'Своя' }).click();
  const classic = await variable('--wK');
  await page.getByRole('group', { name: 'Фигуры' }).getByRole('button', { name: 'Мерида' }).click();
  expect(await variable('--wK')).not.toBe(classic);

  await page.goto('/#/play');
  await page.reload();
  const board = page.locator('cg-board');
  await expect(board).toHaveCSS('background-image', /webp.*rgb\(18, 52, 86\).*rgb\(238, 238, 210\)/);
  await expect(page.locator('cg-board piece.king.white')).toHaveCSS('background-image', /^url\(/);
  // Letters keep the colour of the other squares.
  await expect(page.locator('.files .coord-light').first()).toHaveCSS('color', 'rgb(18, 52, 86)');
});

test('every sound of every set can be heard', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Настройки' }).click();
  for (const [name, folder] of [['Дерево', 'wood'], ['Сукно', 'felt'], ['Щелчок', 'click'], ['Капли', 'drops'], ['Стекло', 'glass'], ['Маримба', 'marimba']]) {
    const answer = page.waitForResponse((response) => response.url().includes(`/sounds/${folder}/`));
    await page.getByRole('group', { name: 'Набор звуков' }).getByRole('button', { name }).click();
    expect((await answer).headers()['content-type']).toBe('audio/mpeg');
  }
  const victory = page.waitForResponse('**/sounds/marimba/victory-1.mp3');
  await page.getByRole('group', { name: 'Послушать' }).getByRole('button', { name: 'Победа' }).click();
  expect((await victory).ok()).toBe(true);
  await page.reload();
  await page.getByRole('button', { name: 'Настройки' }).click();
  await expect(page.getByRole('button', { name: 'Маримба' })).toHaveAttribute('aria-pressed', 'true');
});

test('the settings open over a game and leave it where it was', async ({ page }) => {
  await page.goto('/#/play');
  await move(page, 'e2e4');
  await expect(page.locator('.move')).toHaveCount(1);
  await move(page, 'e7e5');
  await expect(page.locator('.move')).toHaveCount(2);
  await page.keyboard.press('ArrowLeft');
  const current = page.locator('.move[aria-current]');
  await expect(current).toHaveText('e4');

  await page.getByRole('button', { name: 'Настройки' }).click();
  const window = page.getByRole('dialog', { name: 'Настройки' });
  await window.getByRole('button', { name: 'Зелёная' }).click();
  await expect(page.locator('cg-board')).toHaveCSS('background-image', /rgb\(118, 150, 86\)/);
  await page.keyboard.press('ArrowLeft');
  await expect(current).toHaveText('e4');

  await page.keyboard.press('Escape');
  await expect(window).toHaveCount(0);
  await expect(current).toHaveText('e4');
  await page.keyboard.press('ArrowRight');
  await expect(current).toHaveText('e5');
});
