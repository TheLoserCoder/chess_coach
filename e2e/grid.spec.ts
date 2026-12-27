import { expect, test, type Page } from './test';
import { draw, survey, type Survey } from './grid';

/** Every kind of screen: its address and what tells that it is loaded. */
const screens: [name: string, address: string, ready: string][] = [
  ['Главная', '', '.history .rows'],
  ['Программа', 'days', '.rows .row'],
  ['Уроки', 'lessons', '.card'],
  ['Модуль', 'lessons/caro-kann?side=white&part=basics', '.module-part .row'],
  ['Модуль с вариантами', 'lessons/sicilian?side=white&part=traps', '.module-part .row'],
  ['Задачи модуля', 'lessons/traxler?side=black&part=puzzles', '.module-part .row'],
  ['Соперники', 'lessons/traxler?side=black&part=rivals', '.module-part .row'],
  ['Достижения', 'lessons/traxler?side=black&part=awards', '.award'],
  ['Общие идеи', 'lessons/tactics', '.module-part .row'],
  ['Удалённые', 'lessons/~removed', '.rows .row'],
  ['Мои партии', 'games', '.rows .row'],
  ['Библиотека', 'library', '.rows .row'],
  ['Закладки', 'bookmarks', '.card'],
  ['Ошибки', 'stats', '.rows .row'],
  ['Ошибки по датам', 'stats/dates', '.table tbody tr'],
  ['Ошибки по партиям', 'stats/games', '.table tbody tr'],
  ['Ходы с ошибкой', 'stats/allowed-mate', '.example'],
  ['Урок', 'lessons/traxler/first-moves', '.panel .task'],
  ['Урок дня', 'lessons/tactics/t-see?day=three-questions', '.panel .panel-footer .primary, .panel .panel-footer button:last-child'],
  ['Повторение', 'repeat/any', '.panel .task'],
  ['Игра', 'play', '.panel .tabs'],
  ['Лаборатория', 'sandbox', '.palette'],
  ['Задача', 'puzzle', '.panel .task'],
  ['Задача дня', 'puzzle?day=fork&theme=fork', '.day-side .row'],
  ['Тренировка', 'train/allowed-mate', '.panel .task'],
];

const sizes = [[1920, 1000], [1440, 900], [1280, 720], [1024, 768]];

/** Two short games and a lesson, so that lists and statistics are not empty. */
async function fill(page: Page) {
  const game = (day: number) => `[Event "x"]\n[Date "2026.02.0${day}"]\n[White "me"]\n[Black "grid"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1`;
  await page.goto('/#/games');
  await page.getByRole('button', { name: 'PGN' }).click();
  await page.getByLabel('Ваш ник').fill('me');
  await page.getByLabel('Партии в PGN').fill(`${game(1)}\n\n${game(2)}`);
  await page.getByRole('button', { name: 'Добавить' }).click();
  await expect(page.getByText(/Новых: \d/)).toBeVisible();
  const course = await (await page.request.get('/api/courses/caro-kann')).json();
  const [lesson] = course.sections[0].lessons;
  await page.request.post('/api/course-progress', { data: { course: course.id, lesson: lesson.id, step: lesson.steps[0].id, mistakes: 0, repeat: 1 } });
  const tactics = await (await page.request.get('/api/courses/tactics')).json();
  const puzzles = tactics.sections.flatMap((section: { lessons: { id: string; steps: { id: string; type: string }[] }[] }) => section.lessons.flatMap(({ id, steps }) => steps.filter(({ type }) => type === 'puzzle').map((step) => ({ lesson: id, step: step.id }))));
  for (const puzzle of puzzles.slice(0, 4)) await page.request.post('/api/course-progress', { data: { course: 'tactics', ...puzzle, mistakes: 1, repeat: 1 } });
  await page.request.post('/api/course-removed', { data: { items: [{ course: 'rousseau' }, { course: 'caro-kann', lesson: course.sections[1].lessons.at(-1).id }], removed: true } });
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1';
  const bookmark = { tags: ['Атака', 'Ловушки'], title: 'Итальянская партия', fen, side: 'white', at: Date.now() };
  // Enough cards to reach the right edge.
  for (let i = 0; i < 9; i++) await page.request.post('/api/bookmarks', { data: { ...bookmark, id: `position:${i}` } });
  await page.request.post('/api/bookmarks', { data: { ...bookmark, id: 'step:caro-kann/x', place: { course: course.id, lesson: lesson.id, step: lesson.steps[0].id, courseTitle: course.title, lessonTitle: lesson.title } } });
  await expect.poll(async () => (await (await page.request.get('/api/moves?kind=allowed-mate')).json()).total, { timeout: 60_000 }).toBeGreaterThan(1);
}

test('every screen stands on one grid', async ({ page }, info) => {
  test.setTimeout(240_000);
  await fill(page);
  const phone = info.project.name === 'grid-phone';
  const report: string[] = [];
  for (const [width, height] of phone ? [[412, 839]] : sizes) {
    await page.setViewportSize({ width, height });
    // Pages share one frame. A board screen fills the window; with the list of steps the board stands elsewhere than without it.
    const frames: Record<string, { name: string } & Pick<Survey, 'left' | 'right'>> = {};
    for (const [name, address, ready] of screens) {
      await page.goto(`/#/${address}`);
      await page.locator(ready).first().waitFor();
      await page.evaluate(() => Promise.all(document.getAnimations().filter((item) => item.effect?.getComputedTiming().iterations !== Infinity).map((item) => item.finished.catch(() => undefined))));
      const found = await survey(page);
      // On a phone the board takes the whole width.
      const board = (await page.locator('.board-screen').count()) > 0;
      const list = page.locator('.lesson-list');
      if (await list.count()) {
        // The list of the steps is as far from the left edge of the window as the panel from the right one.
        const [left, right] = [(await list.boundingBox())!.x, width - found.right].map(Math.round);
        if (Math.abs(left - right) > 1) found.flaws.push({ rule: 'край страницы', what: `Слева от списка ${left}, а справа от панели ${right}`, boxes: [] });
      }
      const edges = (frames[!board ? 'page' : (await list.count()) ? 'lesson' : 'board'] ??= { name, left: found.left, right: found.right });
      if (!phone || !board) {
        for (const [side, title] of [['left', 'Левый'], ['right', 'Правый']] as const) {
          if (Math.abs(found[side] - edges[side]) > 0.75) found.flaws.push({ rule: 'край страницы', what: `${title} край на ${found[side]}, а на экране «${edges.name}» на ${edges[side]}`, boxes: [] });
        }
      }
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) found.flaws.push({ rule: 'ширина', what: 'Экран шире окна', boxes: [] });
      if (!found.flaws.length) continue;
      report.push(`${name}, ${width} × ${height}`, ...found.flaws.map(({ rule, what }, i) => `  ${i + 1}. ${rule}: ${what}`));
      await draw(page, found, edges);
      await page.screenshot({ path: info.outputPath(`${name} ${width}.png`) });
      await page.evaluate(() => document.querySelectorAll('.grid-mark').forEach((mark) => mark.remove()));
    }
  }
  expect(report.join('\n'), `Снимки с отметками: ${info.outputDir}`).toBe('');
});
