import { expect, test } from '@playwright/test';

test('nothing around the board moves while moves are played', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.lines strong').first()).not.toBeEmpty({ timeout: 30_000 });
  await expect(page.locator('.people strong').first()).not.toBeEmpty({ timeout: 30_000 });
  // Records every position the main blocks take, frame by frame.
  await page.evaluate(() => {
    const seen = ((window as never as { seen: Set<string> }).seen = new Set());
    const names = ['.cg-host', '.review', '.lines', '.people', '.moves', 'fieldset'];
    const watch = () => {
      seen.add(names.map((name) => {
        const box = document.querySelector(name)!.getBoundingClientRect();
        return [name, box.x, box.y, box.width, box.height].map((n) => (typeof n === 'number' ? Math.round(n) : n)).join(' ');
      }).join(', '));
      requestAnimationFrame(watch);
    };
    watch();
  });
  const box = (await page.locator('cg-board').boundingBox())!;
  const click = (square: string) =>
    page.mouse.click(box.x + ((square.charCodeAt(0) - 96.5) * box.width) / 8, box.y + ((8.5 - Number(square[1])) * box.width) / 8);
  for (const move of ['e2e4', 'e7e5', 'd1h5', 'e8e7']) {
    await click(move.slice(0, 2));
    await click(move.slice(2));
    await page.waitForTimeout(900);
  }
  await expect(page.locator('.move')).toHaveCount(4);
  expect(await page.evaluate(() => [...(window as never as { seen: Set<string> }).seen])).toHaveLength(1);
});
