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
  await page.getByRole('link', { name: 'Песочница' }).click();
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
  await page.getByRole('link', { name: 'Песочница' }).click();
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
  await page.getByRole('button', { name: 'Открыть в песочнице' }).click();
  await expect(page.getByRole('tab', { name: 'Анализ' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.cg-wrap')).toHaveClass(/orientation-black/);
  await expect(page.getByRole('button', { name: 'Открыть в песочнице' })).toHaveCount(0);
  await move(page, 'e7e5', 'black');
  await expect(page.locator('.move')).toHaveText(['e5']);
  await page.goBack();
  await expect(page).toHaveURL(/#\/play$/);
  await expect(page.locator('.move')).toHaveText(['e4']);
  await page.goForward();
  await expect(page.locator('.move')).toHaveText(['e5']);

  // The position set up by hand is still there.
  if (isMobile) await page.goto('/#/sandbox');
  else await page.getByRole('link', { name: 'Песочница' }).click();
  await expect(page.getByRole('textbox', { name: 'FEN' })).toHaveValue(/^8\/8\/8\/8/);
});

test('a game on the clock does not offer the sandbox', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /5\+0/ }).click();
  await expect(page.locator('.clock')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Открыть в песочнице' })).toHaveCount(0);
});
