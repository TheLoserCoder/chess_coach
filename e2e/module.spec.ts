import { expect, test } from './test';
import { move } from './helpers';
import { createTree, playMove } from '../src/lib/tree';

test('a module opens by categories, and a trap lesson closes back to its own one', async ({ page }) => {
  // The side is named: another test may have just left this course on the other one.
  await page.goto('/#/lessons/traxler?side=black&part=basics');
  const parts = page.getByRole('list', { name: 'Категории модуля' });
  await expect(parts.getByRole('link')).toHaveText([/Основы/, /Ловушки/, /Задачи/, /Углубление/, /Разборы/, /Проверка/, /Соперники/, /Достижения/]);
  await parts.getByRole('link', { name: /Ловушки/ }).click();
  await page.getByRole('link', { name: /Ловушки после 5\.Bxf7\+/ }).click();
  await expect(page.locator('.panel .count-text')).toHaveText('1 / 4');
  await page.getByRole('link', { name: 'Закрыть урок' }).click();
  await expect(page.getByRole('heading', { name: 'Ставим ловушки' })).toBeVisible();
  await parts.getByRole('link', { name: /Достижения/ }).click();
  await expect(page.locator('.award')).toHaveCount(8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.goto('/#/lessons/traxler?side=black&part=puzzles');
  await page.getByRole('link', { name: 'Решать' }).first().click();
  await expect(page.getByText('Ход чёрных. Найдите лучший ход.')).toBeVisible();
});

test('an exam asks lines without hints and tells the result', async ({ page }) => {
  // Without chance the exam takes the first five lines of the category.
  await page.addInitScript(() => (Math.random = () => 0));
  const course = await (await page.request.get('/api/courses/scholars-mate')).json();
  const lines = course.sections.filter((s: { side?: string; kind: string }) => s.side === 'white' && s.kind === 'opening')
    .flatMap((s: { lessons: { steps: { play?: string; fen: string; moves: { uci: string }[] }[] }[] }) => s.lessons.flatMap((l) => l.steps)).filter((s: { play?: string }) => s.play).slice(0, 5);
  await page.goto('/#/lessons/scholars-mate?side=white&part=exam');
  await page.locator('.module-part .row-link').first().click();
  for (const [i, line] of lines.entries()) {
    if (i === 2) {
      // An exam that was left goes on from the same line and remembers the mistakes.
      await page.evaluate(() => (location.hash = '#/'));
      await expect(page.locator('main.home')).toBeVisible();
      await page.goBack();
    }
    await expect(page.locator('.count-text')).toHaveText(`${i + 1} / 5`);
    await expect(page.locator('.pips, .step-title')).toHaveCount(0);
    const first = line.fen.split(' ')[1] === 'w' ? 0 : 1;
    for (let ply = first; ply < line.moves.length; ply += 2) {
      await expect(page.locator('.transcript .ply')).toHaveCount(ply);
      // One line with help, the others from memory.
      if (i === 0 && ply === first) await page.getByRole('button', { name: 'Показать ход' }).click();
      await expect(page.locator('.arrows polygon.good')).toHaveCount(i === 0 && ply === first ? 1 : 0);
      await move(page, line.moves[ply].uci);
    }
    await expect(page.locator('.task')).toContainText(i ? 'Верно, без ошибок' : 'Были ошибки');
    await page.getByRole('button', { name: i < 4 ? 'Дальше' : 'Результат' }).click();
  }
  await expect(page.getByRole('status')).toHaveText('Сдано: без ошибок 4 из 5, нужно 4.');
  await page.getByRole('link', { name: 'К модулю' }).click();
  await expect(page.locator('.module-part').getByText(/Сдана/)).toBeVisible();
});

test('only a won game beats a rival', async ({ page }) => {
  const course = await (await page.request.get('/api/courses/scholars-mate')).json();
  const { fen } = course.sections.find((s: { kind: string }) => s.kind === 'practice').lessons[0].steps[0];
  const tree = ['Bb5', 'Ng4', 'Qd1', 'Qf6', 'Be2'].reduce((all, san) => playMove(all, san)!, createTree(fen));
  const id = '~rival-black-1400';
  await page.addInitScript(([key, spot]) => localStorage.setItem('places', JSON.stringify({ 'scholars-mate': { [key as string]: { step: key, spot, time: 1 } } })), [id, { tree, game: `test-${Date.now()}` }] as const);
  await page.goto(`/#/lessons/scholars-mate/${id}`);
  await expect(page.locator('.move')).toHaveCount(5);
  // A look into the sandbox leaves the game as it is.
  await page.getByRole('button', { name: 'Открыть в лаборатории' }).click();
  await expect(page.getByRole('tab', { name: 'Анализ' })).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Соперник 1400' })).toBeVisible();
  await expect(page.locator('.move')).toHaveCount(5);
  await move(page, 'f6f2', 'black');
  await expect(page.getByText('Мат, вы победили.')).toBeVisible();
  await page.getByRole('link', { name: 'Закрыть урок' }).click();
  await expect(page.getByRole('link', { name: /Maia 1400 Побеждён/ })).toBeVisible();
  await expect.poll(async () => (await (await page.request.get('/api/games')).json()).find((g: { opponent: string }) => g.opponent === 'Maia-3 1400')?.result).toBe('0-1');
});

test('a game with a rival has no help and is kept when the window closes', async ({ page }) => {
  await page.goto('/#/lessons/scholars-mate?side=black&part=rivals');
  await page.getByRole('link', { name: /Maia 800/ }).click();
  await expect(page.getByText('Ваш ход.')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.move')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Вернуть ход|Градусник|Claude/ })).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.move')).toHaveCount(1);
});

test('an exam gives hints and arrows when they are turned on, and does not count such a line', async ({ page }) => {
  await page.addInitScript(() => (Math.random = () => 0));
  const course = await (await page.request.get('/api/courses/scholars-mate')).json();
  const [line] = course.sections.filter((s: { side?: string; kind: string }) => s.side === 'white' && s.kind === 'opening')
    .flatMap((s: { lessons: { steps: { play?: string; fen: string; moves: { uci: string }[] }[] }[] }) => s.lessons.flatMap((l) => l.steps)).filter((s: { play?: string }) => s.play);
  await page.goto('/#/lessons/scholars-mate?side=white&part=exam');
  await page.locator('.module-part .row-link').first().click();
  const arrows = page.getByRole('button', { name: 'Стрелка верного хода' });
  const hints = page.getByRole('button', { name: 'Подсказки к ходам' });
  await expect(arrows).toHaveAttribute('aria-pressed', 'false');
  await expect(hints).toHaveAttribute('aria-pressed', 'false');
  await arrows.click();
  const first = line.fen.split(' ')[1] === 'w' ? 0 : 1;
  for (let ply = first; ply < line.moves.length; ply += 2) {
    await expect(page.locator('.transcript .ply')).toHaveCount(ply);
    await expect(page.locator('.arrows polygon.good')).toHaveCount(1);
    await move(page, line.moves[ply].uci);
  }
  await expect(page.locator('.task')).toContainText('Пройдено с подсказками, в зачёт не идёт.');
  await page.getByRole('button', { name: 'Дальше' }).click();
  // The next line keeps the choice, until it is turned off.
  await expect(page.locator('.arrows polygon.good')).toHaveCount(1);
  await arrows.click();
  await expect(page.locator('.arrows polygon.good')).toHaveCount(0);
});
