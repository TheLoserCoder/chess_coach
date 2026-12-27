import { Chess } from 'chess.js';
import { move } from './helpers';
import { expect, test, type Page } from './test';

interface Row { step: string; course: string; lesson: string; streak: number; done: number; failed: number; tries: number }
const rows = async (page: Page, course: string): Promise<Row[]> => (await page.request.get(`/api/course-progress?course=${course}`)).json();
const learn = (page: Page, course: string, lesson: string, step: string, mistakes = 0, repeat = 3) =>
  page.request.post('/api/course-progress', { data: { course, lesson, step, mistakes, repeat } });

test('a lesson with several lines ends with them in random order', async ({ page }) => {
  const course = await (await page.request.get('/api/courses/scandinavian')).json();
  type Step = { id: string; type: string; play?: string; repeat?: number };
  const lesson = course.sections.flatMap((s: { lessons: { id: string; steps: Step[]; uses?: string[] }[] }) => s.lessons)
    .find((l: { steps: Step[] }) => l.steps.filter((s) => s.type === 'line' && s.play).length > 1 && l.steps.every((s) => s.type !== 'play'));
  const lines = lesson.steps.filter((s: Step) => s.type === 'line' && s.play);
  for (const step of lesson.steps) await learn(page, 'scandinavian', lesson.id, step.id, 0, step.type === 'line' && step.play ? step.repeat ?? 3 : 1);
  await page.goto(`/#/lessons/scandinavian/${lesson.id}`);
  // Everything has been tried and only waits for the repetition, so the lesson opens on its last step.
  await expect(page.locator('.count-text').first()).toContainText(`${lesson.steps.length} / ${lesson.steps.length}`);
  await page.getByRole('button', { name: 'Повторить вразброс' }).click();
  await expect(page).toHaveURL(/\?mix$/);
  await expect(page.locator('.task')).toContainText(/Повторите сами|Найдите лучший ход|Ход соперника/);
  const total = Number((await page.locator('.count-text').innerText()).split('/')[1]);
  const wanted = lesson.steps.filter((s: Step) => s.type === 'puzzle' || lines.includes(s)).reduce((sum: number, s: Step) => sum + Math.max(1, (lines.includes(s) ? s.repeat ?? 3 : 1) - 1), 0);
  expect(total).toBe(wanted);
  // The same place after a reload.
  const name = await page.locator('.panel-body').innerText();
  await page.reload();
  await expect(page.locator('.panel-body')).toHaveText(name, { useInnerText: true });
  await page.getByRole('link', { name: 'Закрыть повторение' }).click();
  await expect(page).toHaveURL(new RegExp(`${lesson.id}$`));
});

test('the start screen and the lessons offer a random repetition', async ({ page }) => {
  // Puzzles of one lesson, answered with mistakes.
  const course = await (await page.request.get('/api/courses/tactics')).json();
  type Lesson = { id: string; steps: { id: string; type: string }[] };
  const found = course.sections.flatMap((s: { lessons: Lesson[] }) => s.lessons.flatMap((l) => l.steps.filter((x) => x.type === 'puzzle').map((x) => [l.id, x.id]))).slice(0, 4);
  for (const [lesson, step] of found) await learn(page, 'tactics', lesson, step, 1, 1);

  await page.goto('/');
  const row = page.locator('.due a[href^="#/repeat/"]');
  await expect(row).toContainText(/Где были ошибки|Давно не повторяли|Смесь повторений/);
  await row.click();
  await expect(page.locator('.task')).toBeVisible();
  await expect(page.locator('.count-text')).toContainText('1 / ');

  await page.goto('/#/lessons');
  await page.getByRole('link', { name: 'Случайное повторение' }).click();
  await expect(page).toHaveURL(/repeat\/any/);
  await expect(page.locator('.task')).toBeVisible();
  expect((await rows(page, 'tactics')).filter((item) => item.failed > 0).length).toBeGreaterThanOrEqual(4);
});

test('a task with a mistake comes back, and the end tells what was remembered', async ({ page }) => {
  test.setTimeout(90_000);
  const id = 'calculation';
  const course = await (await page.request.get(`/api/courses/${id}`)).json();
  type Puzzle = { id: string; type: string; fen: string; solution: string[] };
  const puzzles: [string, Puzzle][] = course.sections.flatMap((s: { lessons: { id: string; steps: Puzzle[] }[] }) => s.lessons.flatMap((l) => l.steps.filter((x) => x.type === 'puzzle').map((x) => [l.id, x]))).slice(0, 3);
  for (const [lesson, step] of puzzles) await learn(page, id, lesson, step.id, 1, 1);
  await page.goto(`/#/lessons/${id}`);
  await page.getByRole('link', { name: 'Повторить 3' }).or(page.getByRole('link', { name: 'Повторить' })).first().click();

  const count = page.locator('.count-text');
  /** Solves the task on the board; with `help` its move is shown first, and that is a mistake. */
  const solve = async (at: number, help: boolean) => {
    await expect(count).toContainText(new RegExp(`^${at} /`));
    const now = await page.evaluate((name) => {
      const spot = JSON.parse(localStorage.getItem('places')!)[name]['~review'].spot;
      return spot.queue[spot.index].step as string;
    }, id);
    const { fen, solution } = puzzles.find(([, step]) => step.id === now)![1];
    const chess = new Chess(fen);
    const side = chess.turn() === 'w' ? 'white' : 'black';
    const hint = page.getByRole('button', { name: 'Подсказка' });
    if (help) while (await hint.isEnabled()) await hint.click();
    for (const [i, san] of solution.entries()) {
      const { lan } = chess.move(san);
      if (i % 2) continue;
      await expect(hint).toBeEnabled({ enabled: !help || i > 0 });
      await move(page, lan, side);
      // The board tells about a move a moment later.
      await expect(page.locator('.task')).toContainText(/Ход соперника|Решено/);
    }
    await expect(page.locator('.task')).toContainText('Решено');
    return now;
  };
  const missed = await solve(1, true);
  await expect(count).toHaveText('1 / 4');
  await page.getByRole('button', { name: 'Дальше' }).click();
  const others = [await solve(2, false)];
  await page.getByRole('button', { name: 'Дальше' }).click();
  others.push(await solve(3, false));
  await page.getByRole('button', { name: 'Дальше' }).click();
  expect(others).not.toContain(missed);
  expect(await solve(4, false)).toBe(missed);
  await page.getByRole('button', { name: 'Результат' }).click();
  await expect(page.getByRole('status')).toHaveText('С первого раза без ошибок: 2 из 3.');
  await expect(page.locator('.row')).toHaveCount(3);
});
