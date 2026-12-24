import { expect, test, type Page } from './test';

// Tests share one player, so each of these has a course no other test opens.
const card = (page: Page, name: string) => page.locator('.card').filter({ hasText: name });
const reset = (page: Page) => page.getByRole('button', { name: 'Обнулить прогресс' });

async function pass(page: Page, id: string) {
  const course = await (await page.request.get(`/api/courses/${id}`)).json();
  const [lesson] = course.sections[0].lessons;
  for (const step of lesson.steps) await page.request.post('/api/course-progress', { data: { course: id, lesson: lesson.id, step: step.id, mistakes: 0, repeat: 1 } });
  return lesson as { id: string; title: string };
}
const progress = async (page: Page, id: string) => (await (await page.request.get(`/api/course-progress?course=${id}`)).json()).length;

test('a module is removed from its card and brought back', async ({ page }) => {
  await page.goto('/#/lessons');
  const menu = page.getByRole('button', { name: 'Действия с модулем «Гамбит Руссо»' });
  await menu.click();
  await page.getByRole('button', { name: 'Удалить модуль' }).click();
  await page.getByRole('button', { name: 'Отмена' }).click();
  await page.getByRole('button', { name: 'Удалить модуль' }).click();
  await page.getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(card(page, 'Гамбит Руссо')).toHaveCount(0);
  await page.getByRole('button', { name: 'Вернуть', exact: true }).click();
  await expect(card(page, 'Гамбит Руссо')).toHaveCount(1);

  await menu.click();
  await page.getByRole('button', { name: 'Удалить модуль' }).click();
  await page.getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(card(page, 'Гамбит Руссо')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.card').first()).toBeVisible();
  await expect(card(page, 'Гамбит Руссо')).toHaveCount(0);
  await page.goto('/#/lessons/rousseau');
  await expect(page.getByText('Этот модуль удалён')).toBeVisible();
  await page.goto('/#/lessons');
  await page.getByRole('link', { name: /Удалённые/ }).click();
  await page.locator('.row').filter({ hasText: 'Гамбит Руссо' }).getByRole('button', { name: 'Вернуть' }).click();
  await expect(page.locator('.row').filter({ hasText: 'Гамбит Руссо' })).toHaveCount(0);
  await page.locator('.back').click();
  await expect(card(page, 'Гамбит Руссо')).toHaveCount(1);
});

test('a lesson is reset and removed, and both can be taken back', async ({ page }) => {
  const { title } = await pass(page, 'evans');
  await page.goto('/#/lessons/evans?part=basics');
  const row = page.locator('.lessons .row').filter({ hasText: title });
  const menu = page.getByRole('button', { name: `Действия: ${title}` });
  await expect(row.getByLabel('Пройден', { exact: true })).toBeVisible();
  await menu.click();
  await reset(page).click();
  await page.getByRole('button', { name: 'Обнулить', exact: true }).click();
  await expect(row.getByLabel('Пройдено 0%')).toBeVisible();
  expect(await progress(page, 'evans')).toBe(0);
  await page.getByRole('button', { name: 'Вернуть', exact: true }).click();
  await expect(row.getByLabel('Пройден', { exact: true })).toBeVisible();

  await menu.click();
  await page.getByRole('button', { name: 'Удалить урок' }).click();
  await page.getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.goto('/#/lessons/~removed');
  await page.locator('.row').filter({ hasText: title }).getByRole('button', { name: 'Вернуть' }).click();
  await page.goto('/#/lessons/evans?part=basics');
  await expect(row.getByLabel('Пройден', { exact: true })).toBeVisible();
});

test('a module is reset and removed on its own page', async ({ page }) => {
  await pass(page, 'danish');
  await page.goto('/#/lessons/danish');
  await expect(page.getByRole('link', { name: 'Продолжить' })).toBeVisible();
  const menu = page.getByRole('button', { name: 'Действия с модулем' });
  await menu.click();
  await reset(page).click();
  await page.getByRole('button', { name: 'Обнулить', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Начать' })).toBeVisible();
  expect(await progress(page, 'danish')).toBe(0);
  await menu.click();
  await expect(reset(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Удалить модуль' }).click();
  await page.getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(page.locator('.card').first()).toBeVisible();
  await expect(card(page, 'Северный гамбит')).toHaveCount(0);
});

test('all the progress is reset from the lessons page', async ({ page }) => {
  // Only the request is looked at: other tests need their progress.
  let asked: unknown;
  await page.route('**/api/course-progress/reset', (route) => {
    asked = route.request().postDataJSON();
    return route.fulfill({ json: { rows: [] } });
  });
  await pass(page, 'vienna');
  await page.goto('/#/lessons');
  await page.getByRole('button', { name: 'Действия со всеми уроками' }).click();
  await page.getByRole('button', { name: 'Обнулить весь прогресс' }).click();
  await page.getByRole('button', { name: 'Обнулить всё' }).click();
  await expect(page.getByText('Прогресс обнулён')).toBeVisible();
  expect(asked).toEqual({ all: true });
});
