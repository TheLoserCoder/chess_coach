import { expect, test, type Page } from './test';
import { move, square, watch } from './helpers';

const line = ['e7e5', 'b8c6', 'g8f6', 'f8c5', 'c5f2', 'f6e4'];

/** By address: the names of lessons are edited more often than the tests. */
const lesson = (page: Page, id: string) => page.locator(`a[href="#/lessons/traxler/${id}"]`);

/** Plays Black's moves of the first line; the opponent answers after each one. */
async function run(page: Page, from = 0) {
  for (const [i, uci] of line.entries()) {
    if (i < from) continue;
    await expect(page.locator('.transcript .ply')).toHaveCount(i * 2 + 1);
    await move(page, uci, 'black');
  }
}

test('a line is shown move by move and then learnt by three clean runs', async ({ page }) => {
  // The full address: tests share one player, and a finished part opens the next one.
  await page.goto('/#/lessons/traxler?side=black&part=basics');
  await lesson(page, 'first-moves').click();
  await expect(page.locator('.task')).toContainText('Сначала посмотрите');
  await expect(page.locator('.transcript .ply')).toHaveCount(0);
  await page.getByRole('button', { name: 'Следующий ход' }).click();
  await expect(page.locator('.transcript .ply')).toHaveCount(1);
  await watch(page);

  // A mistake is explained and spoils the run.
  await expect(page.locator('.transcript .ply')).toHaveCount(1);
  await move(page, 'g7g5', 'black');
  await expect(page.locator('.task .bad')).toContainText('слабее', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Вернуть', exact: true }).click();
  await run(page);
  await expect(page.locator('.task')).toContainText('Были ошибки');

  for (let clean = 1; clean <= 3; clean++) {
    await page.getByRole('button', { name: 'Ещё раз' }).click();
    await run(page);
    await expect(page.locator('.pips .on')).toHaveCount(clean);
  }
  await expect(page.locator('.task')).toContainText('Линия выучена');
  await page.reload();
  await expect(page.locator('.task')).toContainText('Линия выучена');
  await page.getByRole('button', { name: 'Дальше' }).click();
  await expect(page.locator('.count-text')).toHaveText('2 / 2');
});

test('a learnt step is shown again when it is opened, and both parts stay at hand', async ({ page }) => {
  for (let i = 0; i < 2; i++) {
    await page.request.post('/api/course-progress', { data: { course: 'scholars-mate', lesson: 'defend', step: 'm-bc4', mistakes: 0, repeat: 2 } });
  }
  await page.goto('/#/lessons/scholars-mate/defend');
  const task = page.locator('.task');
  await page.getByRole('button', { name: 'Разделы урока' }).or(page.locator('.step-list')).first().waitFor();
  if (!(await page.locator('.step-list').isVisible())) await page.getByRole('button', { name: 'Разделы урока' }).click();
  await page.locator('.step-list').getByRole('button').nth(1).click();
  await expect(page.locator('.count-text')).toContainText('2 / 3');
  await expect(task).toContainText('Сначала посмотрите');
  await page.getByRole('button', { name: 'Следующий ход' }).click();
  await page.getByRole('button', { name: 'Следующий ход' }).click();
  await expect(page.locator('.transcript .current')).toContainText('Занимаем центр');
  await task.getByRole('button', { name: 'Повторить самому' }).click();
  await expect(task).toContainText('Повторите сами: ваш ход за чёрных');
  await task.getByRole('button', { name: 'Показать с объяснениями' }).click();
  await expect(task).toContainText('Сначала посмотрите');
});

test('hints lead to the move and its reason', async ({ page }) => {
  await page.goto('/#/lessons/vienna/vw-exf4');
  await watch(page);
  const task = page.locator('.task');
  await expect(task).toContainText('Повторите сами');
  await move(page, 'e2e4');
  await expect(page.locator('.transcript .ply')).toHaveCount(2);
  const hint = page.getByRole('button', { name: 'Подсказка' });
  while (await hint.isEnabled()) await hint.click();
  await expect(task).toContainText('Конь защищает e4');
  await expect(page.locator('.arrows polygon.good')).toHaveCount(1);
});

test('a finished line goes on as a tree of ideas', async ({ page }) => {
  await page.goto('/#/lessons/traxler/first-moves');
  await watch(page);
  await run(page);
  const ahead = page.locator('.ahead');
  await expect(ahead.getByRole('heading', { name: 'Что дальше' })).toBeVisible();
  await ahead.getByRole('button', { name: '♔g1' }).click();
  await expect(ahead.locator('.current')).toContainText('Король прячется');
  // The move of the tree can be made on the board or with the arrow keys.
  await move(page, 'd8h4', 'black');
  await expect(ahead.locator('.current')).toContainText('мат на f2');
  await page.keyboard.press('ArrowLeft');
  await expect(ahead.locator('.current')).toContainText('Король прячется');
  // Any other move silences the lesson until its position is back.
  await move(page, 'g7g5', 'black');
  await expect(page.getByRole('heading', { name: 'Своя ветка' })).toBeVisible();
  await page.getByRole('button', { name: 'К уроку' }).click();
  await expect(ahead.locator('.current')).toContainText('Король прячется');
});

test('walks through an annotated game and solves a puzzle', async ({ page }) => {
  await page.goto('/#/lessons/traxler/game-queen');
  for (let i = 0; i < 20; i++) await page.getByRole('button', { name: 'Следующий ход' }).click();
  await expect(page.getByRole('button', { name: 'Следующий урок' })).toHaveClass('primary');
  await page.goto('/#/lessons/traxler/king-hunt');
  await page.getByRole('button', { name: 'Подсказка' }).click();
  await expect(page.locator('.task')).toContainText('Какое поле');
  await move(page, 'c5f2', 'black');
  await expect(page.locator('.task')).toContainText('Решено');
});

/** On a phone the filters are folded under their button. */
async function openFilters(page: Page) {
  await expect(page.getByLabel('Поиск по урокам')).toBeVisible();
  const button = page.getByRole('button', { name: 'Фильтры' });
  if (await button.isVisible()) await button.click();
}

test('modules stand in groups and can be searched and filtered', async ({ page }) => {
  await page.goto('/#/lessons');
  const heading = (name: string) => page.getByRole('heading', { name, exact: true });
  await expect(heading('Защиты и противоядия')).toBeVisible();
  await expect(heading('Гамбиты и контратаки')).toBeVisible();
  await page.getByRole('navigation', { name: 'Группы модулей' }).getByRole('link', { name: /Гамбиты/ }).click();
  await expect(heading('Защиты и противоядия')).toHaveCount(0);
  await openFilters(page);
  await page.getByRole('group', { name: 'Играем за' }).getByRole('button', { name: 'Чёрных' }).click();
  await page.getByLabel('Поиск по урокам').fill('траксл');
  await expect(page.locator('.card')).toHaveCount(1);
  // The choice is still there on the way back from a module and after a reload.
  await page.getByRole('link', { name: /Контратака Тракслера/ }).click();
  await page.locator('.back').click();
  await expect(page.locator('.card')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.card')).toHaveCount(1);
  await page.getByLabel('Поиск по урокам').fill('такого нет');
  await expect(page.getByText('Ничего не нашлось.')).toBeVisible();
  await page.getByRole('button', { name: 'Сбросить' }).click();
  await expect(page.locator('.card').nth(1)).toBeVisible();
});

test('cards show ready pictures that follow the look of the board', async ({ page }) => {
  await page.goto('/#/lessons');
  const picture = page.locator('.card img.mini').first();
  await expect(picture).toBeVisible();
  await expect(page.locator('.card piece')).toHaveCount(0);
  // The colour of the light corner square, a pixel away from its rook.
  const corner = () => picture.evaluate((image: HTMLImageElement) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = image.naturalWidth;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(1, 1, 1, 1).data.slice(0, 3)].join();
  });
  expect(await corner()).toBe('236,220,191');
  await page.evaluate(() => {
    const settings = JSON.parse(localStorage.getItem('settings')!);
    settings.look.board = { light: '#dfe6ec', dark: '#7a9ab5', last: '#ffd02a', texture: 'none' };
    localStorage.setItem('settings', JSON.stringify(settings));
  });
  await page.reload();
  await expect(picture).toBeVisible();
  expect(await corner()).toBe('223,230,236');
});

test('a chosen filter stays readable under the pointer', async ({ page }) => {
  await page.goto('/#/lessons');
  await openFilters(page);
  const chip = page.getByRole('group', { name: 'Первый ход' }).getByRole('button', { name: '1.e4' });
  await chip.click();
  await chip.hover();
  await expect(chip).toHaveCSS('background-color', 'rgb(244, 236, 226)');
});

test('variants of one opening share a card and a module page', async ({ page }) => {
  await page.goto('/#/lessons');
  await expect(page.locator('.card').filter({ hasText: 'Сицилианская' })).toHaveCount(1);
  await page.getByLabel('Поиск по урокам').fill('найдорф');
  await page.getByRole('link', { name: /^Сицилианская защита/ }).click();
  await expect(page).toHaveURL(/lessons\/najdorf/);
  const variants = page.getByRole('group', { name: 'Вариант' });
  await expect(variants.getByRole('button')).toHaveText(['Гамбит крыла', 'Дракон', 'Найдорф']);
  await variants.getByRole('button', { name: 'Дракон' }).click();
  await expect(page).toHaveURL(/lessons\/dragon/);
  await expect(page.locator('.course-header')).toContainText('югославская атака');
  await expect(variants.getByRole('button', { name: 'Дракон' })).toHaveAttribute('aria-pressed', 'true');
});

test('modules are sorted by progress at first, and the chosen order is kept', async ({ page }) => {
  // The course that comes last by its title gets the only progress of this group.
  const course = await (await page.request.get('/api/courses/tal')).json();
  const [lesson] = course.sections[0].lessons;
  await page.request.post('/api/course-progress', { data: { course: 'tal', lesson: lesson.id, step: lesson.steps[0].id, mistakes: 0, repeat: 1 } });
  await page.goto('/#/lessons?group=players');
  const titles = page.locator('.card h3');
  await expect(titles).toHaveText([/^Таль/, /^Нежметдинов/]);
  await page.getByLabel('Сортировка').selectOption('По названию');
  await expect(titles).toHaveText([/^Нежметдинов/, /^Таль/]);
  await page.reload();
  await expect(titles).toHaveText([/^Нежметдинов/, /^Таль/]);
});

test('a tag is made in the side panel and given to modules there', async ({ page }) => {
  await page.goto('/#/lessons');
  await openFilters(page);
  await page.getByRole('button', { name: 'Изменить теги' }).click();
  await page.getByLabel('Новый тег').fill('Блиц');
  await page.getByRole('button', { name: 'Добавить тег' }).click();
  const modules = page.getByRole('group', { name: 'Модули с тегом «Блиц»' });
  await modules.getByRole('button', { name: 'Латышский гамбит' }).click();
  await modules.getByRole('button', { name: 'Сицилианская защита' }).click();
  await expect(modules.getByRole('button', { pressed: true })).toHaveCount(2);
  await page.keyboard.press('Escape');
  const tag = page.getByRole('group', { name: 'Теги' }).getByRole('button', { name: 'Блиц' });
  await tag.click();
  await expect(page.locator('.card')).toHaveCount(2);

  // Without modules the tag stays until its name is erased.
  await page.getByRole('button', { name: 'Изменить теги' }).click();
  await page.getByRole('button', { name: 'Модули с тегом «Блиц»' }).click();
  for (const name of ['Латышский гамбит', 'Сицилианская защита']) await modules.getByRole('button', { name }).click();
  await expect(modules.getByRole('button', { pressed: true })).toHaveCount(0);
  await page.reload();
  await openFilters(page);
  await expect(tag).toBeVisible();
  await page.getByRole('button', { name: 'Изменить теги' }).click();
  await page.getByLabel('Тег Блиц').fill('');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Тег Блиц')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.reload();
  await openFilters(page);
  await expect(page.getByRole('group', { name: 'Теги' }).getByRole('button', { name: 'атака' })).toBeVisible();
  await expect(tag).toHaveCount(0);
});

test('tags can be added, filtered and renamed', async ({ page }) => {
  await page.goto('/#/lessons');
  await page.getByRole('button', { name: 'Теги модуля' }).first().click();
  // The window of the first card stands over the side panel, whose buttons must not catch the clicks.
  for (let i = 0; i < 2; i++) await page.getByRole('dialog').getByRole('button', { name: 'атака' }).click();
  await page.getByLabel('Новый тег').fill('Любимое');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await openFilters(page);
  await page.getByRole('group', { name: 'Теги' }).getByRole('button', { name: 'Любимое' }).click();
  await expect(page.locator('.card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Изменить теги' }).click();
  await page.getByLabel('Тег Любимое').fill('Острое');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.reload();
  await openFilters(page);
  await expect(page.getByRole('button', { name: 'Острое' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Любимое' })).toHaveCount(0);
});

test('sandbox sets up a position and analyses it', async ({ page }) => {
  await page.goto('/#/sandbox');
  await page.getByRole('button', { name: 'Очистить' }).click();
  await expect(page.getByRole('alert')).toContainText('белого короля');
  for (const [piece, at] of [['Белый король', 'g6'], ['Белый ладья', 'a1'], ['Чёрный король', 'g8']]) {
    await page.getByRole('button', { name: piece }).click();
    await square(page, at);
  }
  await expect(page.locator('.lines strong').first()).toHaveText('+М1', { timeout: 30_000 });
  await page.locator('.panel-footer').getByRole('button', { name: 'Анализировать' }).click();
  await move(page, 'a1a8');
  await expect(page.locator('.panel')).toContainText('Мат, победили белые');
});

test('sandbox starts the game over in one click and can bring it back', async ({ page }) => {
  await page.goto('/#/sandbox');
  await page.locator('.panel-footer').getByRole('button', { name: 'Анализировать' }).click();
  const reset = page.getByRole('button', { name: 'Сбросить партию' });
  await expect(reset).toBeDisabled();
  await move(page, 'e2e4');
  await expect(page.locator('.move')).toHaveCount(1);
  await move(page, 'e7e5');
  await expect(page.locator('.move')).toHaveCount(2);
  await reset.click();
  await expect(reset).toBeDisabled();
  await expect(page.getByRole('tab', { name: 'Анализ' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.move')).toHaveCount(0);
  await page.getByRole('button', { name: 'Вернуть', exact: true }).click();
  await expect(reset).toBeEnabled();
  await expect(page.locator('.move')).toHaveCount(2);
});

test('library opens a famous game and finds others by opening', async ({ page }) => {
  await page.goto('/#/library');
  await page.getByLabel('Игрок').fill('нежметдинов');
  await expect(page.locator('.row')).toHaveCount(2);
  await page.locator('button.row-link').first().click();
  await expect(page.locator('.moves .move').nth(5)).toBeVisible();
  await page.goto('/#/library');
  await page.getByRole('button', { name: 'База Lichess' }).click();
  await page.getByLabel('Дебют').fill('Danish');
  await page.getByRole('button', { name: /^Danish Gambit$/ }).click();
  await expect(page.locator('.row strong').first()).toContainText('Danish Gambit');
});

test('moves in a text are shown and played, and an own move silences the lesson', async ({ page }) => {
  await page.goto('/#/lessons/traxler?side=black&part=basics');
  await page.locator('.lessons a').first().click();
  const text = page.locator('.panel-body .prose');
  await expect(text.first()).toBeVisible();
  const link = text.locator('.move-link').first();
  await link.hover();
  await expect(page.locator('.arrows polygon.text')).toHaveCount(1);
  await page.mouse.move(5, 5);
  await expect(page.locator('.arrows polygon.text')).toHaveCount(0);
  await link.click();
  await expect(page.locator('cg-board square.moved-to')).toHaveCount(1);
  await expect(text.first()).toBeVisible();
  await page.getByRole('button', { name: 'К уроку' }).click();

  // Black is to move after 4.Ng5: an own move leaves it, taking the move back returns.
  await move(page, 'h7h6', 'black');
  await expect(page.locator('.panel')).toContainText('Объяснения вернутся');
  await expect(text).toHaveCount(0);

  // There the engine shows its moves, judges the last one, and can be switched off.
  await expect(page.locator('.review')).toContainText('h6');
  await expect(page.locator('.lines button').first()).toBeEnabled({ timeout: 20_000 });
  await expect(page.locator('.arrows polygon.good')).toHaveCount(1);
  await expect(page.locator('.review')).not.toHaveClass(/pending/, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Подсказки движка' }).click();
  await expect(page.locator('.lines, .review')).toHaveCount(0);
  await expect(page.locator('.arrows polygon.good')).toHaveCount(0);
  await page.getByRole('button', { name: 'Подсказки движка' }).click();
  await page.locator('.lines button').first().click();
  await expect(page.locator('.transcript .ply')).toHaveCount(2);
  await page.getByRole('button', { name: 'Назад по ходам' }).click();
  await page.getByRole('button', { name: 'Назад по ходам' }).click();
  await expect(text.first()).toBeVisible();
});

test('the pieces of a lesson stay on the board between steps', async ({ page }) => {
  await page.goto('/#/lessons/traxler?side=black&part=basics');
  await page.locator('a[href*="#/lessons/traxler/"]').first().click();
  await expect(page.locator('.bar b')).toBeVisible({ timeout: 30_000 });
  await page.locator('cg-board').evaluate((board) => ((board as HTMLElement).dataset.kept = 'yes'));
  await page.getByRole('button', { name: /^(Дальше|Следующий урок)$/ }).click();
  await expect(page.locator('cg-board')).toHaveAttribute('data-kept', 'yes');
  await page.getByRole('button', { name: 'Градусник' }).click();
  await expect(page.locator('.bar')).toBeHidden();
});

/** Closes the window and opens the trainer anew, as its shortcut does. */
async function reopen(page: Page) {
  const next = await page.context().newPage();
  await page.close();
  await next.goto('/');
  return next;
}

test('going back shows the step before as it was left, also in the lesson before', async ({ page }) => {
  const step = page.locator('.count-text');
  const played = page.locator('.transcript .ply');
  await page.goto('/#/lessons/scholars-mate/c3');
  await expect(step).toHaveText('1 / 7');
  await page.getByRole('button', { name: 'Дальше' }).click();
  // Another test may have finished this step; then it opens at its end.
  const again = page.getByRole('button', { name: 'Показать с объяснениями' });
  await again.or(page.getByText('Сначала посмотрите')).first().waitFor();
  if (await again.isVisible()) await again.click();
  await expect(played).toHaveCount(0);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Следующий ход' }).click();
  await expect(played).toHaveCount(3);
  await page.getByRole('button', { name: 'Дальше' }).click();
  await expect(step).toHaveText('3 / 7');
  await page.getByRole('button', { name: 'Предыдущий раздел' }).click();
  await expect(step).toHaveText('2 / 7');
  await expect(played).toHaveCount(3);
  await page.getByRole('button', { name: 'Предыдущий раздел' }).click();
  await expect(step).toHaveText('1 / 7');
  await page.getByRole('button', { name: 'Предыдущий урок' }).click();
  await expect(page).not.toHaveURL(/c3$/);
  await expect(step).toHaveText(/^(\d+) \/ \1$/);
});

test('a closed window opens on the same move of the same step', async ({ page }) => {
  // Only runs from memory count.
  await page.request.post('/api/course-progress', { data: { course: 'traxler', lesson: 'first-moves', step: 'm-start', mistakes: 1, repeat: 3 } });
  const { request } = page;
  const runs = async () => {
    const rows: { step: string; tries: number }[] = await (await request.get('/api/course-progress?course=traxler')).json();
    return rows.find((row) => row.step === 'm-start')!.tries;
  };
  const before = await runs();
  await page.goto('/#/lessons/traxler/first-moves');
  await watch(page);
  await expect(page.locator('.transcript .ply')).toHaveCount(1);
  await move(page, line[0], 'black');
  await expect(page.locator('.transcript .ply')).toHaveCount(3);
  let now = await reopen(page);
  await expect(now.locator('.transcript .ply')).toHaveCount(3);

  // The end of a run and the way into the tree of ideas stay too, and the run is counted once.
  await run(now, 1);
  await expect.poll(runs).toBe(before + 1);
  await now.locator('.ahead').getByRole('button', { name: '♔g1' }).click();
  now = await reopen(now);
  await expect(now.locator('.ahead .current')).toContainText('Король прячется');
  expect(await runs()).toBe(before + 1);

  // Going to a step by hand is remembered, even though the first one is not finished.
  await now.getByRole('button', { name: 'Дальше' }).click();
  await expect(now.locator('.count-text')).toHaveText('2 / 2');
  now = await reopen(now);
  await expect(now.locator('.count-text')).toHaveText('2 / 2');

  // From the start screen the lesson goes on from there as well.
  await now.goto('/#/');
  await now.locator('.due a[href="#/lessons/traxler/first-moves"]').click();
  await expect(now.locator('.count-text')).toHaveText('2 / 2');
});

test('an annotated game opens on the move it was left at', async ({ page }) => {
  await page.goto('/#/lessons/traxler/game-queen');
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Следующий ход' }).click();
  const current = await page.locator('.transcript .current').innerText();
  const now = await reopen(page);
  await expect(now.locator('.transcript .current')).toHaveText(current, { useInnerText: true });
});

test('a course has a side for White and one for Black', async ({ page }) => {
  await page.goto('/#/lessons/traxler?side=black&part=basics');
  await expect(lesson(page, 'what-is-it')).toBeVisible();
  await page.getByRole('button', { name: 'За белых' }).click();
  await expect(lesson(page, 'what-is-it')).toHaveCount(0);
  await lesson(page, 'w-what').click();
  await expect(page).toHaveURL(/w-what$/);
  await expect(page.locator('.panel-body h2').first()).toBeVisible();
});

test('the steps of a lesson are listed by name and open as they were left', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  const step = page.locator('.count-text');
  const played = page.locator('.transcript .ply');
  const list = page.locator('.step-list');
  if (!phone) await page.setViewportSize({ width: 1920, height: 1000 });
  /** Next to the board the list is always there; without room it is behind the count. */
  const choose = async (number: number) => {
    if (phone) await page.getByRole('button', { name: 'Разделы урока' }).click();
    await list.getByRole('button').nth(number - 1).click();
  };
  await page.goto('/#/lessons/scholars-mate/bc4-order');
  await expect(step).toHaveText('1 / 9');
  const board = await page.locator('cg-board').boundingBox();
  await choose(2);
  await expect(step).toHaveText('2 / 9');
  // Another test may have finished this step; then it opens at its end.
  const again = page.getByRole('button', { name: 'Показать с объяснениями' });
  await again.or(page.getByText('Сначала посмотрите')).first().waitFor();
  if (await again.isVisible()) await again.click();
  await expect(played).toHaveCount(0);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Следующий ход' }).click();
  await expect(played).toHaveCount(3);
  await choose(5);
  await expect(step).toHaveText('5 / 9');
  await choose(2);
  await expect(step).toHaveText('2 / 9');
  await expect(played).toHaveCount(3);
  expect(await page.locator('cg-board').boundingBox()).toEqual(board);
  if (phone) return expect(list).toHaveCount(0);

  // The list stands at the left edge of the window, the panel at the right one, level and equally far from the board.
  await choose(1);
  const at = async (selector: string) => (await page.locator(selector).first().boundingBox())!;
  const [side, bar, panel, heading] = [await at('.lesson-list'), await at('.bar'), await at('.panel-header h2'), await at('.lesson-side h2')];
  expect(bar.x - side.x - side.width).toBe(24);
  const right = await at('.panel');
  expect(right.width).toBe(side.width);
  expect([side.x, 1920 - right.x - right.width]).toEqual([16, 16]);
  expect(Math.abs(heading.y + heading.height / 2 - panel.y - panel.height / 2)).toBeLessThanOrEqual(1);
  // The cross is the last button, after the one that calls the coach.
  await expect(page.locator('.panel-header > .icon-button').last()).toHaveAccessibleName('Закрыть урок');
  // The card has the name of the lesson, the panel that of the step, and nothing is said twice.
  await expect(page.locator('.panel h2')).toHaveText([(await list.getByRole('button').first().locator('span').last().textContent())!]);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(list).toHaveCount(0);
  await page.getByRole('button', { name: 'Разделы урока' }).click();
  await expect(list.locator('[aria-current]')).toBeVisible();
});

test('the name of the lesson leads to the other lessons of the module', async ({ page }, info) => {
  if (info.project.name !== 'phone') await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/#/lessons/traxler/what-is-it');
  const name = page.getByRole('button', { name: /^Сменить урок/ });
  await name.click();
  const menu = page.getByRole('dialog', { name: /^Сменить урок/ });
  await expect(menu.getByRole('heading', { name: 'Основы' })).toBeVisible();
  await expect(menu.getByRole('heading', { name: 'Ловушки' })).toBeAttached();
  await expect(menu.locator('[aria-current]')).toBeInViewport();
  const other = menu.locator('a[href$="/first-moves"]');
  const title = (await other.locator('span').last().textContent())!;
  await other.click();
  await expect(page).toHaveURL(/first-moves$/);
  await expect(name).toHaveText(title);
  await expect(menu).toHaveCount(0);
  // Back leads to the lesson before, as after any other link.
  await page.goBack();
  await expect(page).toHaveURL(/what-is-it$/);
});

test('a learnt step picked from the list starts anew, with the showing', async ({ page }, info) => {
  const course = await (await page.request.get('/api/courses/scholars-mate')).json();
  const { steps } = course.sections.flatMap((section: { lessons: { id: string; steps: { id: string }[] }[] }) => section.lessons).find((lesson: { id: string }) => lesson.id === 'c3');
  await page.request.post('/api/course-progress', { data: { course: 'scholars-mate', lesson: 'c3', step: steps[2].id, mistakes: 0, repeat: 1 } });
  if (info.project.name !== 'phone') await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/#/lessons/scholars-mate/c3');
  await expect(page.locator('.count-text')).toHaveText(/^[12] \/ 7$/);
  if (info.project.name === 'phone') await page.getByRole('button', { name: 'Разделы урока' }).click();
  await page.locator('.step-list').getByRole('button').nth(2).click();
  await expect(page.locator('.count-text')).toHaveText('3 / 7');
  await expect(page.locator('.task')).toContainText('Сначала посмотрите');
  await expect(page.locator('.panel')).not.toContainText('Напомню о ней позже');
});

test('other moves of the opponent wait inside the line that is learnt', async ({ page }) => {
  await page.goto('/#/lessons/vienna/vw-nc6');
  await page.getByRole('button', { name: 'Разделы урока' }).or(page.locator('.step-list')).first().waitFor();
  if (!(await page.locator('.step-list').isVisible())) await page.getByRole('button', { name: 'Разделы урока' }).click();
  await page.locator('.step-list').getByRole('button').nth(1).click();
  const next = page.getByRole('button', { name: 'Следующий ход' });
  const others = page.getByRole('button', { name: /^Другие ходы чёрных/ });
  for (let i = 0; i < 5; i++) await next.click();
  await expect(others).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.transcript .ply')).toHaveCount(5);
  await others.click();
  const branch = page.locator('.variation').first();
  await branch.getByRole('button').first().click();
  await expect(branch.locator('.current')).toHaveCount(1);
  // The side line ends, and the lesson goes on from the move it replaced.
  await next.click();
  await page.getByRole('button', { name: 'К основной линии' }).click();
  await expect(page.locator('.transcript > .current')).toHaveCount(1);
  await next.click();
  await expect(page.locator('.transcript > .ply')).toHaveCount(6);
});
