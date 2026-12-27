import { gzipSync } from 'node:zlib';
import { expect, test } from './test';

const course = {
  id: 'far', title: 'Далёкий модуль', summary: 'Его ещё нет на компьютере', side: 'white', group: 'gambits', tags: ['1.e4', 'гамбит'], openings: [],
  sections: [{ id: 'main', title: 'Начало', kind: 'article', lessons: [{ id: 'first', title: 'Первый урок', steps: [{ id: 'one', type: 'text', text: 'Готово' }] }] }],
};

test('a module of the catalog is found, loaded and opened', async ({ page }) => {
  let here = false;
  await page.route('**/api/shelf', async (route) => {
    const shelf = await (await route.fetch()).json();
    await route.fulfill({ json: here ? { ...shelf, courses: [...shelf.courses, course] } : { ...shelf, missing: [{ course, size: 1_240_000, tooNew: false }] } });
  });
  await page.route('**/api/courses/far', (route) => (here ? route.fulfill({ json: course }) : route.fulfill({ status: 404, json: { error: 'Нет такого курса' } })));
  let online = false;
  await page.route('**/api/packages/far/install', (route) => {
    here = online;
    return route.fulfill(online ? { json: {} } : { status: 502, json: { error: 'Не получилось загрузить: нет связи с интернетом' } });
  });

  await page.goto('/#/lessons');
  await page.getByRole('searchbox').fill('далёкий');
  const card = page.locator('.card');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('1,2 МБ');
  await card.getByRole('button').click();
  await expect(card).toContainText('нет связи с интернетом');

  // A bookmark or a day leads straight to the lesson.
  await page.goto('/#/lessons/far/first');
  await expect(page.getByText('Модуль «Далёкий модуль» ещё не загружен.')).toBeVisible();
  online = true;
  await page.getByRole('button', { name: /Загрузить/ }).click();
  await expect(page.getByText('Готово').first()).toBeVisible();
});

test('a module is added from a file', async ({ page }, info) => {
  const id = `file-${info.project.name}`;
  await page.goto('/#/lessons');
  const add = async (buffer: Buffer) => {
    await page.getByRole('button', { name: 'Действия со всеми уроками' }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Добавить модуль из файла' }).click();
    await (await chooser).setFiles({ name: 'module.json.gz', mimeType: 'application/gzip', buffer });
  };
  await add(Buffer.from('не модуль'));
  await expect(page.getByRole('status')).toContainText('Это не файл модуля');
  await add(gzipSync(JSON.stringify({ ...course, id, title: 'Модуль из файла' })));
  await expect(page.getByRole('status')).toContainText('Модуль «Модуль из файла» добавлен');
  await expect(page.locator('.card').filter({ hasText: 'Модуль из файла' })).toBeVisible();
});
