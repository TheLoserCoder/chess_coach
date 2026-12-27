import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { lessons } from './tests/lessons';

const channel = process.env.CI ? undefined : 'chrome';

// Every project gets its own server and an empty database.
const project = (name: string, device: string, port: number, files: { testMatch?: string; testIgnore?: string }) => ({
  server: {
    command: 'npm start',
    url: `http://localhost:${port}`,
    env: { PORT: String(port), COACH_CLAUDE: path.resolve('tests/fake-claude.mjs'), COACH_DB: path.join(os.tmpdir(), `coach-e2e-${name}-${Date.now()}.db`), COACH_COURSES: path.join(os.tmpdir(), `coach-e2e-${name}-${Date.now()}`), COACH_PACKAGES: path.join(os.tmpdir(), `coach-e2e-${name}-packages`), COACH_LESSONS: lessons, COACH_SITE: 'http://127.0.0.1:9' },
  },
  project: { name, ...files, use: { ...devices[device], channel, baseURL: `http://localhost:${port}` } },
});
const projects = [
  project('desktop', 'Desktop Chrome', 4175, { testIgnore: 'grid.spec.ts' }),
  project('phone', 'Pixel 7', 4176, { testIgnore: 'grid.spec.ts' }),
  // The look at the grid brings games of its own, which others must not meet.
  project('grid', 'Desktop Chrome', 4177, { testMatch: 'grid.spec.ts' }),
  project('grid-phone', 'Pixel 7', 4178, { testMatch: 'grid.spec.ts' }),
];

export default defineConfig({
  testDir: 'e2e',
  timeout: 40_000,
  workers: 2,
  webServer: projects.map((p) => p.server),
  projects: projects.map((p) => p.project),
});
