import { readFileSync } from 'node:fs';
import { lessons as folder } from '../tests/lessons';
import { expect, test } from './test';

test('leads through the lesson of the day and then offers the next one', async ({ page }) => {
  // The mistakes of other tests would add a part of their own.
  await page.route('**/api/training*', (route) => route.fulfill({ json: { left: 0, move: null } }));
  const { days } = JSON.parse(readFileSync(`${folder}/days.json`, 'utf8'));
  const [today, tomorrow] = days;
  const lessons = today.parts.filter((part: { kind: string }) => part.kind !== 'puzzles');
  for (const { course: id, lesson: name } of lessons) {
    const course = await (await page.request.get(`/api/courses/${id}`)).json();
    const lesson = course.sections.flatMap((section: { lessons: { id: string }[] }) => section.lessons).find((item: { id: string }) => item.id === name);
    for (const step of lesson.steps) await page.request.post('/api/course-progress', { data: { course: id, lesson: name, step: step.id, mistakes: 0, repeat: 1 } });
  }
  await page.goto('/');
  const card = page.getByRole('region', { name: 'Урок на сегодня' });
  await expect(card.getByRole('heading', { name: today.title })).toBeVisible();
  await expect(card.getByLabel('Пройдено')).toHaveCount(lessons.length);

  // A finished lesson goes on to what is left of the day.
  const last = lessons.at(-1);
  await card.locator(`a[href*="${last.lesson}"]`).click();
  for (;;) {
    const onward = page.getByRole('button', { name: 'Дальше по плану' });
    const next = page.getByRole('button', { name: 'Дальше', exact: true });
    await onward.or(next).first().waitFor();
    if (await onward.isVisible()) {
      await onward.click();
      break;
    }
    await next.click();
  }

  const { count, title } = today.parts.at(-1);
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  for (let i = 1; i <= count; i++) {
    await page.getByRole('button', { name: 'Показать решение' }).click();
    await expect(page.locator('.panel-header').getByText(`${i} / ${count}`)).toBeVisible({ timeout: 20_000 });
    if (i < count) await page.getByRole('button', { name: 'Дальше' }).click();
  }
  await page.getByRole('link', { name: 'Готово' }).click();

  await expect(card.getByRole('heading', { name: 'Урок на сегодня пройден' })).toBeVisible();
  await expect(card.getByRole('heading', { name: today.title })).toBeVisible();
  await page.reload();
  await expect(card.getByRole('heading', { name: 'Урок на сегодня пройден' })).toBeVisible();
  await card.getByRole('link', { name: 'Следующий урок' }).click();
  await expect(page).toHaveURL(new RegExp(`day=${tomorrow.id}`));
});

test('lists the whole plan and opens any day', async ({ page }) => {
  await page.goto('/#/days');
  await expect(page.getByRole('heading', { name: 'Программа' })).toBeVisible();
  await page.getByRole('link', { name: /Спёртый мат/ }).first().click();
  await expect(page).toHaveURL(/day=smothered/);
  await expect(page.locator('.board').first()).toBeVisible();
});
