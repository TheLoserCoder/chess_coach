import { readFile } from 'node:fs/promises';
import { move } from './helpers';
import { expect, test, type Page } from './test';

/** The open settings survive a reload, as every step of the history does. */
const open = async (page: Page, tab = 'Доска и фигуры') => {
  if (!(await page.evaluate(() => history.state?.settings))) await page.getByRole('button', { name: 'Настройки' }).click();
  await page.getByRole('tab', { name: tab }).click();
};
/** Chooses a line in a drop-down list of presets. */
const pick = async (page: Page, list: string, name: string | RegExp) => {
  await page.getByRole('button', { name: new RegExp(`^${list}: `) }).click();
  await page.getByRole('group', { name: list }).getByRole('button', { name, exact: true }).click();
};
const variable = (page: Page, name: string) => page.evaluate((key) => document.documentElement.style.getPropertyValue(key), name);

test('the board, its own colours and the pieces are chosen in the settings', async ({ page }) => {
  await page.goto('/#/play');
  await open(page);
  await pick(page, 'Доска', 'Зелёная');
  expect(await variable(page, '--dark')).toBe('#769656');

  await page.getByRole('button', { name: /Тёмные клетки/ }).click();
  await page.getByLabel('Тёмные клетки: код цвета').fill('#123456');
  expect(await variable(page, '--dark')).toBe('#123456');
  await page.getByLabel('Тёмные клетки: код цвета').press('Tab');
  await page.getByRole('group', { name: 'Материал' }).getByRole('button', { name: 'Дуб' }).click();

  // Trying another board on does not lose the player's own one.
  await pick(page, 'Доска', 'Синяя');
  await pick(page, 'Доска', /^Своя/);
  const classic = await variable(page, '--wK');
  await pick(page, 'Фигуры', 'Мерида');
  expect(await variable(page, '--wK')).not.toBe(classic);

  await page.reload();
  await expect(page.locator('cg-board')).toHaveCSS('background-image', /oak.*webp.*rgb\(18, 52, 86\).*rgb\(238, 238, 210\)/);
  await expect(page.locator('cg-board piece.king.white')).toHaveCSS('background-image', /^url\(/);
  // Letters keep the colour of the other squares.
  await expect(page.locator('.files .coord-light').first()).toHaveCSS('color', 'rgb(18, 52, 86)');
});

test('the theme recolours the whole trainer, stays after a reload and can follow the system', async ({ page }) => {
  const back = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const frame = page.locator('meta[name="theme-color"]');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/#/play');
  expect(await back()).toBe('rgb(27, 23, 24)');
  await open(page, 'Тема');
  const themes = page.getByRole('group', { name: 'Тема' });
  await expect(themes.getByRole('button', { name: 'Тёплая' })).toHaveAttribute('aria-pressed', 'true');
  await themes.getByRole('button', { name: 'Снег' }).click();
  expect(await back()).toBe('rgb(238, 241, 245)');
  await expect(frame).toHaveAttribute('content', '#eef1f5');
  // The board keeps its own colours.
  expect(await variable(page, '--dark')).toBe('#a9704f');

  // The theme is there before the program of the page has started.
  await page.route('**/assets/*.js', (route) => route.abort());
  await page.reload();
  expect(await back()).toBe('rgb(238, 241, 245)');
  await page.unroute('**/assets/*.js');
  await page.reload();

  await open(page, 'Тема');
  await themes.getByRole('button', { name: 'Как в системе' }).click();
  expect(await back()).toBe('rgb(27, 23, 24)');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(back).toBe('rgb(241, 233, 221)');
  await themes.getByRole('button', { name: 'Чёрная' }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await back()).toBe('rgb(0, 0, 0)');
});

test('own pieces are loaded from pictures, kept and removed', async ({ page }) => {
  await page.goto('/#/play');
  await open(page);
  const input = page.getByLabel('Файлы с фигурами');
  const words: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
  const files = await Promise.all(
    ['w', 'b'].flatMap((color) =>
      Object.entries(words).map(async ([letter, word]) => ({
        name: `${color === 'w' ? 'white' : 'black'}_${word}.svg`, mimeType: 'image/svg+xml', buffer: await readFile(`src/pieces/pixel/${color}${letter}.svg`),
      })),
    ),
  );
  await input.setInputFiles(files.slice(1));
  await expect(page.getByText('Не хватает: белый король.')).toBeVisible();
  // A picture that is no drawing gets into the set as well.
  const png = await page.locator('.preview').screenshot();
  await input.setInputFiles([{ name: 'white_king.png', mimeType: 'image/png', buffer: png }, ...files.slice(1)]);
  await page.getByLabel('Название набора фигур').fill('Клубные');
  await page.getByRole('button', { name: 'Добавить', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Фигуры: Клубные' })).toBeVisible();
  expect(await variable(page, '--wK')).toMatch(/\/api\/pieces\/own-/);

  await page.reload();
  const king = page.locator('cg-board piece.king.white');
  await expect(king).toHaveCSS('background-image', /own-/);
  const url = (await variable(page, '--wK')).slice(5, -2);
  expect((await page.request.get(url)).headers()['content-type']).toBe('image/webp');
  expect((await page.request.get(url.replace('wK', 'bN'))).headers()['content-security-policy']).toContain('sandbox');

  await open(page);
  await page.getByRole('button', { name: 'Фигуры: Клубные' }).click();
  await page.getByRole('button', { name: 'Удалить «Клубные»' }).click();
  await expect(page.getByRole('button', { name: 'Фигуры: Обычные' })).toBeVisible();
  expect((await page.request.get(url)).status()).toBe(404);
});

test('arrows are tuned on their own sample and changed on the board', async ({ page }) => {
  await page.goto('/#/play');
  await open(page, 'Стрелки');
  const sample = page.locator('.preview');
  await expect(sample.locator('.arrows text')).toHaveText(['2', '3', '34']);
  await page.getByRole('group', { name: 'Цифры' }).getByRole('button', { name: 'Нет' }).click();
  await expect(sample.locator('.arrows text')).toHaveCount(0);
  await expect(sample.locator('.arrows.over polygon')).toHaveCount(6);
  await page.getByRole('group', { name: 'Над фигурами' }).getByRole('button', { name: 'Нет' }).click();
  await expect(sample.locator('.arrows.over polygon')).toHaveCount(0);
  const thin = await sample.locator('polygon.good').getAttribute('points');
  await page.getByLabel('Толщина').fill('200');
  expect(await sample.locator('polygon.good').getAttribute('points')).not.toBe(thin);
  await page.getByRole('button', { name: /Лучший ход/ }).click();
  await page.getByLabel('Лучший ход: код цвета').fill('#c77700');
  await expect(sample.locator('polygon.good')).toHaveCSS('fill', 'rgb(199, 119, 0)');

  await page.reload();
  // The look is there once the settings have come from the server.
  await expect.poll(() => variable(page, '--arrow-good')).toBe('#c77700');
  await open(page, 'Стрелки');
  await page.getByRole('button', { name: 'Вернуть обычные стрелки' }).click();
  await expect(sample.locator('.arrows.over polygon')).toHaveCount(6);
  expect(await variable(page, '--arrow-good')).toBe('#2f7d32');
});

test('a colour is picked by pointer and by keys', async ({ page }) => {
  await page.goto('/');
  await open(page);
  await page.getByRole('button', { name: /Светлые клетки/ }).click();
  const shades = page.getByRole('slider', { name: 'Светлые клетки: оттенок' });
  await shades.scrollIntoViewIfNeeded();
  const box = (await shades.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  // Leaving the field with the button held neither loses the colour nor closes the window.
  await page.mouse.move(box.x - 40, box.y - 40);
  await page.mouse.up();
  expect(await variable(page, '--light')).toBe('#ffffff');
  await shades.press('ArrowDown');
  expect(await variable(page, '--light')).toBe('#fcfcfc');
  await expect(page.getByRole('dialog', { name: 'Настройки' })).toBeVisible();
});

test('own presets are saved, written to a file, removed and loaded back', async ({ page }) => {
  await page.goto('/');
  await open(page);
  await pick(page, 'Доска', 'Мрамор');
  await page.getByRole('group', { name: 'Материал' }).getByRole('button', { name: 'Кожа' }).click();
  await page.getByRole('button', { name: 'Сохранить как пресет' }).click();
  await page.getByLabel('Название пресета').fill('Club');
  await page.getByLabel('Название пресета').press('Enter');
  const list = page.getByRole('button', { name: 'Доска: Club' });
  await list.click();
  const mine = page.getByRole('group', { name: 'Доска' }).getByRole('button', { name: 'Club', exact: true });
  await expect(mine).toHaveAttribute('aria-pressed', 'true');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Выгрузить «Club»' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Club.json');
  const path = await file.path();
  await page.getByRole('button', { name: 'Удалить «Club»' }).click();
  await expect(mine).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('input[accept*=json]').setInputFiles(path);
  await expect(page.getByRole('status')).toHaveText('Загружено: Club');
  await pick(page, 'Доска', 'Мрамор');
  await pick(page, 'Доска', 'Club');
  await expect(list).toBeFocused();

  await page.locator('input[accept*=json]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(page.getByRole('status')).toHaveText('В этом файле нет пресетов тренажёра.');
});

test('every sound of every set can be heard and sounds can be mixed', async ({ page }) => {
  await page.goto('/');
  const sounds = await page.evaluate(async () => {
    const names = ['move', 'capture', 'castle', 'promote', 'check', 'illegal', 'correct', 'wrong', 'start', 'victory', 'defeat', 'draw'];
    const sets = ['wood', 'felt', 'click', 'drops', 'glass', 'marimba'];
    return Promise.all(sets.flatMap((set) => names.map(async (name) => (await fetch(`/sounds/${set}/${name}-1.mp3`)).headers.get('content-type'))));
  });
  expect(new Set(sounds)).toEqual(new Set(['audio/mpeg']));

  await open(page, 'Звуки');
  const heard = (path: string) => page.waitForRequest(`**/sounds/${path}`);
  let request = heard('marimba/move-*.mp3');
  await pick(page, 'Набор звуков', /^Маримба/);
  await request;
  await expect(page.getByRole('button', { name: 'Набор звуков: Маримба' })).toBeVisible();
  request = heard('glass/check-*.mp3');
  await page.getByLabel('Шах', { exact: true }).selectOption('Стекло');
  await request;
  await expect(page.getByRole('button', { name: 'Набор звуков: Свой' })).toBeVisible();
  await page.reload();
  await open(page, 'Звуки');
  await expect(page.getByLabel('Шах', { exact: true })).toHaveValue('glass');
});

test('a refused move has a sound, a chosen piece has none', async ({ page }) => {
  const played: string[] = [];
  page.on('request', (request) => request.url().includes('/sounds/') && played.push(request.url().split('/').pop()!));
  await page.goto('/#/play');
  const board = (await page.locator('cg-board').boundingBox())!;
  const at = (square: string) => [board.x + ((square.charCodeAt(0) - 97 + 0.5) * board.width) / 8, board.y + ((8.5 - Number(square[1])) * board.width) / 8] as const;
  // Another own piece, then a legal move.
  await page.mouse.click(...at('d2'));
  await move(page, 'e2e4');
  await expect(page.locator('.move')).toHaveCount(1);
  await expect.poll(() => played.length).toBe(1);
  expect(played[0]).toMatch(/^move/);
  await move(page, 'e7e4');
  await expect.poll(() => played).toContain('illegal-1.mp3');
  await expect(page.locator('.move')).toHaveCount(1);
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

  await open(page);
  const window = page.getByRole('dialog', { name: 'Настройки' });
  await pick(page, 'Доска', 'Зелёная');
  await expect(page.locator('cg-board')).toHaveCSS('background-image', /rgb\(118, 150, 86\)/);
  await page.keyboard.press('ArrowLeft');
  await expect(current).toHaveText('e4');

  // Escape closes the open list first, then the window.
  await page.getByRole('button', { name: /^Доска: / }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: 'Доска' })).toHaveCount(0);
  await expect(window).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(window).toHaveCount(0);
  await expect(current).toHaveText('e4');
  await page.keyboard.press('ArrowRight');
  await expect(current).toHaveText('e5');
});

test('the prompt for other agents is copied, or shown where nothing can be copied', async ({ page }) => {
  await page.addInitScript(() => {
    const kept = window as unknown as { copied: string; refuse: boolean };
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => { if (kept.refuse) throw new Error(); kept.copied = text; } } });
  });
  await page.goto('/');
  await open(page, 'Тренажёр');
  await page.getByRole('button', { name: 'Скопировать промпт' }).click();
  await expect(page.getByText('Промпт скопирован.')).toBeVisible();
  const copied = () => page.evaluate(() => (window as unknown as { copied: string }).copied);
  expect(await copied()).toContain(`GET ${new URL(page.url()).origin}/api/guide`);
  await page.getByRole('button', { name: 'Скопировать руководство' }).click();
  await expect(page.getByText('Руководство скопировано.')).toBeVisible();
  expect(await copied()).toContain('# Как разбирать партии');

  await page.evaluate(() => { (window as unknown as { refuse: boolean }).refuse = true; });
  await page.getByRole('button', { name: 'Скопировать промпт' }).click();
  await expect(page.getByLabel('Текст для агента')).toHaveValue(/api\/guide/);
});
