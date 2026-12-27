import { expect, test, type Page } from './test';

const screens = ['', 'days', 'lessons', 'lessons/caro-kann', 'lessons/najdorf', 'lessons/traxler/first-moves', 'lessons/~removed', 'games', 'library', 'bookmarks', 'stats', 'stats/dates', 'stats/games', 'stats/moves', 'puzzle'];
const BLOCKS = ['h1', '.page h2', 'h3', 'tr', '.tile', '.row', '.card', '.chip', '.choice', '.course-header', '.parts li', '.board', '.panel', '.toolbar', '.numbers', '.example', '.empty', '.chart', '.filters'];

/** Top and height of every block on the page. */
const blocks = (page: Page) =>
  page.evaluate(
    (names) => names.flatMap((name) => [...document.querySelectorAll(name)].map((element, i) => {
      const { y, height } = element.getBoundingClientRect();
      return `${name} ${i}: ${Math.round(y)}, ${Math.round(height)}`;
    })),
    BLOCKS,
  );

for (const screen of screens) {
  test(`every block has its place before the data comes: #/${screen}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // Other tests change the same database, so the second visit gets the answers of the first one.
    const answers = new Map<string, { status: number; body: string }>();
    let held: Promise<void> | null = null;
    let asked = 0;
    await page.route(/\/api\/(?!state|live|app)/, async (route) => {
      asked++;
      const key = `${route.request().method()} ${route.request().url()}`;
      await held;
      if (!answers.has(key)) {
        const response = await route.fetch();
        answers.set(key, { status: response.status(), body: await response.text() });
      }
      await route.fulfill({ ...answers.get(key)!, contentType: 'application/json' });
      asked--;
    });
    const settled = async () => {
      await expect.poll(() => asked).toBe(0);
      await page.waitForTimeout(300);
      await expect(page.locator('.bone')).toHaveCount(0);
    };

    // The first visit tells the trainer how long its lists are.
    await page.goto(`/#/${screen}`);
    await expect(page.locator('main')).toBeVisible();
    await settled();

    let release = () => {};
    held = new Promise((done) => (release = done));
    await page.reload();
    await expect(page.locator('main')).toBeVisible();
    await page.waitForTimeout(150);
    const before = await blocks(page);
    release();
    await settled();
    expect(before).toEqual(await blocks(page));
  });
}
