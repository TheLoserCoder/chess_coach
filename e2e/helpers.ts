import type { Page } from '@playwright/test';

/** Clicks the centre of a square. */
export async function square(page: Page, name: string, side: 'white' | 'black' = 'white') {
  const box = (await page.locator('cg-board').boundingBox())!;
  const size = box.width / 8;
  const [x, y] = [name.charCodeAt(0) - 97, 8 - Number(name[1])];
  await page.mouse.click(box.x + ((side === 'white' ? x : 7 - x) + 0.5) * size, box.y + ((side === 'white' ? y : 7 - y) + 0.5) * size);
}

export async function move(page: Page, uci: string, side?: 'white' | 'black') {
  await square(page, uci.slice(0, 2), side);
  await square(page, uci.slice(2, 4), side);
}

export async function chooseOpponent(page: Page, name: 'Нет' | 'Белые' | 'Чёрные') {
  await page.getByRole('button', { name: 'Соперник' }).click();
  await page.getByRole('group', { name: 'Maia играет' }).getByRole('button', { name }).click();
  await page.keyboard.press('Escape');
}

/** Watches a line of a lesson to its end and goes on to repeat it. */
export async function watch(page: Page) {
  const next = page.getByRole('button', { name: 'Следующий ход' });
  const repeat = page.getByRole('button', { name: 'Повторить самому' });
  await next.or(repeat).first().waitFor();
  while (await next.isVisible()) await next.click();
  await repeat.click();
}
