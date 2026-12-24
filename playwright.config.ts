import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const channel = process.env.CI ? undefined : 'chrome';

// Every project gets its own server and an empty database.
const project = (name: string, device: string, port: number) => ({
  server: {
    command: 'npm start',
    url: `http://localhost:${port}`,
    env: { PORT: String(port), COACH_CLAUDE: path.resolve('tests/fake-claude.mjs'), COACH_DB: path.join(os.tmpdir(), `coach-e2e-${name}-${Date.now()}.db`) },
  },
  project: { name, use: { ...devices[device], channel, baseURL: `http://localhost:${port}` } },
});
const projects = [project('desktop', 'Desktop Chrome', 4175), project('phone', 'Pixel 7', 4176)];

export default defineConfig({
  testDir: 'e2e',
  timeout: 40_000,
  workers: 2,
  webServer: projects.map((p) => p.server),
  projects: projects.map((p) => p.project),
});
