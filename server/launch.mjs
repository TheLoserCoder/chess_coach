// One-step launch: installs packages when they change, builds, starts the server and opens a browser.
import { execSync, exec } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureMaia } from './maia.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (command) => execSync(command, { cwd: root, stdio: 'inherit' });

const stamp = path.join(root, 'node_modules', '.chess-coach-lock');
const lock = createHash('sha256').update(readFileSync(path.join(root, 'package-lock.json'))).digest('hex');
try {
  if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== lock) {
    console.log('Ставлю зависимости. Интернет нужен только для этого шага.');
    run('npm ci --no-audit --no-fund');
    writeFileSync(stamp, lock);
  }
  run('npm run build --silent');
} catch {
  console.error('Не получилось подготовить тренажёр. Причина в сообщении выше.');
  process.exit(1);
}

await ensureMaia().catch((error) => {
  console.warn(`Maia-3 не скачалась: ${error.message}. Остальное работает, попробую при следующем запуске.`);
});

await import('./index.mjs');

if (!process.argv.includes('--no-open')) {
  const opener = { win32: 'start ""', darwin: 'open' }[process.platform] ?? 'xdg-open';
  exec(`${opener} http://localhost:${process.env.PORT ?? 4173}`, () => {});
}
