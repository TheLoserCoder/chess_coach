import { move } from './helpers';
import { expect, test } from './test';

test('a position from the sandbox is kept under a name, renamed, removed and brought back', async ({ page }) => {
  await page.goto('/#/sandbox');
  await page.getByRole('tab', { name: 'Анализ' }).click();
  await move(page, 'b2b4');
  await page.getByRole('button', { name: 'В закладки', exact: true }).click();
  await page.getByLabel('Название закладки').fill('Орангутан');
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByRole('button', { name: 'Убрать из закладок' })).toBeVisible();

  await page.goto('/#/bookmarks');
  await page.getByRole('button', { name: 'Изменить «Орангутан»' }).click();
  await page.getByLabel('Название закладки').fill('Дебют Сокольского');
  await page.keyboard.press('Enter');
  const card = page.locator('.card', { hasText: 'Дебют Сокольского' });
  await expect(card).toContainText('Ход чёрных');
  await card.getByRole('button', { name: /^Убрать/ }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: 'Вернуть' }).click();
  await card.getByRole('link').click();
  await expect(page.getByRole('tab', { name: 'Анализ' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Убрать из закладок' })).toBeVisible();
  // Another position is not in the bookmarks yet.
  await move(page, 'e7e5');
  await expect(page.getByRole('button', { name: 'В закладки', exact: true })).toBeVisible();
});

test('a bookmark opens its lesson on the same step and move', async ({ page, isMobile }) => {
  const course = await (await page.request.get('/api/courses/traxler')).json();
  const lessons = course.sections.flatMap((section: { lessons: unknown[] }) => section.lessons) as { id: string; steps: { id: string; type: string; title?: string; moves?: unknown[] }[] }[];
  const lesson = lessons.find(({ steps }) => steps.findIndex((step) => step.type === 'line' && step.moves!.length > 2) > 0)!;
  const index = lesson.steps.findIndex((step, i) => i > 0 && step.type === 'line' && step.moves!.length > 2);
  const count = `${index + 1} / ${lesson.steps.length}`;
  await page.goto(`/#/lessons/traxler/${lesson.id}`);
  await expect(page.locator('.panel .count-text')).toHaveText(`1 / ${lesson.steps.length}`);
  for (let i = 0; i < index; i++) await page.getByRole('button', { name: 'Дальше' }).click();
  await page.getByRole('button', { name: 'Следующий ход' }).click();
  await page.getByRole('button', { name: 'Следующий ход' }).click();
  const pieces = () => page.locator('cg-board piece').evaluateAll((all) => all.map((piece) => `${piece.className} ${(piece as HTMLElement).style.transform}`).sort());
  await page.waitForTimeout(500);
  const before = await pieces();
  await page.getByRole('button', { name: 'Раздел в закладки' }).click();
  await expect(page.getByRole('button', { name: 'Убрать раздел из закладок' })).toBeVisible();

  // The lesson is left on another step.
  await page.getByRole('button', { name: 'Предыдущий раздел' }).click();
  await expect(page.locator('.panel .count-text')).not.toHaveText(count);
  await page.goto('/#/lessons');
  if (isMobile) await page.locator('.page-header').getByRole('link', { name: 'Закладки' }).click();
  else await page.getByRole('link', { name: 'Закладки' }).click();
  await page.locator('.module-part section', { has: page.getByRole('heading', { name: 'Разделы уроков' }) }).getByRole('link').first().click();
  await expect(page.locator('.panel .count-text')).toHaveText(count);
  await expect.poll(pieces).toEqual(before);
});

test('bookmarks are found by words, kind, side and own tags', async ({ page, isMobile }) => {
  const add = (id: string, title: string, side: string, tags: string[] = []) =>
    page.request.post('/api/bookmarks', { data: { id: `position:${id}`, title, fen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1', side, at: Date.now(), tags } });
  await add('find-1', 'Поиск: ладья слева', 'white');
  await add('find-2', 'Поиск: ладья справа', 'black');
  await page.goto('/#/bookmarks');
  const cards = page.locator('.module-part .card');
  await page.getByLabel('Поиск по закладкам').fill('ладья поиск');
  await expect(cards).toHaveCount(2);

  await page.getByRole('button', { name: 'Изменить «Поиск: ладья слева»' }).click();
  await page.getByLabel('Новый тег').fill('Окончания');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Окончания' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  if (isMobile) await page.getByRole('button', { name: 'Фильтры' }).click();
  await page.getByRole('group', { name: 'Теги' }).getByRole('button', { name: 'Окончания' }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('слева');
  await expect(page.getByRole('group', { name: 'Играем за' }).getByRole('button', { name: 'Чёрных' })).toBeDisabled();

  await page.getByRole('button', { name: 'Сбросить' }).click();
  await page.getByLabel('Поиск по закладкам').fill('поиск');
  await page.getByRole('group', { name: 'Играем за' }).getByRole('button', { name: 'Чёрных' }).click();
  await expect(cards).toContainText(['справа']);
  await page.getByRole('navigation', { name: 'Виды закладок' }).getByRole('link', { name: /^Разделы/ }).click();
  await expect(page.getByText('Ничего не нашлось.')).toBeVisible();
});
