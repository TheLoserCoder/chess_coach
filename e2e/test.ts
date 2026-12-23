import { test as base } from '@playwright/test';

export { expect, type Page } from '@playwright/test';

/** Tests run side by side on one server, so each keeps its open game to itself. */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route('**/api/state**', (route) => route.abort());
    await use(page);
  },
});
