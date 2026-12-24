import { expect, test, type Page } from './test';
import { move } from './helpers';

// Claude itself is replaced by tests/fake-claude.mjs. One server shows one board to the teacher, so these run one by one.
test.describe.configure({ mode: 'serial' });

const openTutor = (page: Page) => page.getByRole('button', { name: 'Claude и ходы людей' }).click();
const takeSide = (page: Page, name: string) => page.getByRole('group', { name: 'Claude играет' }).getByRole('button', { name }).click();
async function ask(page: Page, text: string) {
  await page.getByLabel('Сообщение для Claude').fill(text);
  await page.getByRole('button', { name: 'Отправить' }).click();
}

test('Claude sees a game, draws, and plays one side of it', async ({ page }) => {
  await page.goto('/#/play');
  await openTutor(page);
  await ask(page, 'Что здесь?');
  await expect(page.locator('.message.claude')).toContainText('Экран: Обычная партия', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Стрелки движка' }).click();
  await ask(page, 'Покажи стрелками');
  await expect(page.locator('.arrows polygon')).toHaveCount(1, { timeout: 20_000 });
  await expect(page.locator('.arrows .mark')).toHaveCount(1);

  await takeSide(page, 'Чёрные');
  await move(page, 'e2e4');
  await expect(page.locator('.message.claude').last()).toContainText('Мой ход', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Закрыть панель' }).click();
  await expect(page.locator('.move')).toHaveCount(2);
  await page.getByRole('button', { name: 'Вернуть ход' }).click();
  await expect(page.locator('.move')).toHaveCount(0);
});

test('a wrong claim never reaches the player and an opinion is marked', async ({ page }) => {
  await page.goto('/#/play');
  await openTutor(page);
  await ask(page, 'ошибись');
  const last = page.locator('.message.claude').last();
  await expect(last).toContainText('держит f3', { timeout: 20_000 });
  await expect(last).not.toContainText('e4');
  await expect(last).toContainText('Мнение тренера: Играть надо смело.');
  await ask(page, 'оговорись');
  await expect(last).toContainText('Исправлено.', { timeout: 20_000 });
  await expect(page.locator('.chat')).not.toContainText('ОГОВОРКА');
});

test('a lesson waits while its position is played out with Claude', async ({ page }) => {
  // Other tests go through this course too; here it always opens at its first step, with Black to move.
  await page.route('**/api/course-progress**', (route) => route.fulfill({ json: [] }));
  await page.goto('/#/lessons/traxler');
  await page.locator('.lessons .row-link').first().click();
  await expect(page.locator('cg-board')).toBeVisible();
  const heading = await page.locator('.panel-body h2').first().textContent();
  await openTutor(page);
  await ask(page, 'Что здесь?');
  await expect(page.locator('.message.claude').last()).toContainText('Экран: Урок', { timeout: 20_000 });
  await takeSide(page, 'Чёрные');
  await expect(page.locator('.branch-moves .move')).toHaveCount(1, { timeout: 20_000 });
  // The next test asks on the same server, so this answer has to be over.
  await expect(page.getByRole('button', { name: 'Отправить' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Вернуться' }).click();
  await expect(page.locator('.panel-body h2').first()).toHaveText(heading!);
  await expect(page.locator('cg-board')).toBeVisible();
});

test('Claude puts another position on the board and the sandbox stays as it was', async ({ page }) => {
  await page.goto('/#/sandbox');
  await openTutor(page);
  await ask(page, 'поставь пешечный конец');
  await expect(page.locator('cg-board piece')).toHaveCount(3, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Вернуться' }).click();
  await expect(page.locator('cg-board piece')).toHaveCount(32);
});

test('shows what people play in any position, and Maia\'s guess where games are rare', async ({ page }) => {
  await page.goto('/#/sandbox');
  await openTutor(page);
  await page.getByRole('tab', { name: 'Ходы людей' }).click();
  const people = page.locator('.people');
  await expect(people.locator('h2')).toContainText('Партий', { timeout: 20_000 });
  await expect(people.locator('button').first()).toContainText('e4');
  await people.locator('button').first().click();
  await expect(people.locator('p')).toContainText("King's Pawn");
  await page.goto('/#/play?fen=' + encodeURIComponent('8/5pk1/6p1/8/3R4/6P1/5PK1/3r4 w - - 0 40'));
  await expect(people.locator('h2')).toHaveText('Прогноз Maia', { timeout: 20_000 });
});
