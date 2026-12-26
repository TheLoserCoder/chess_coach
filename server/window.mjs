// The program that shows the trainer in a window of its own: Electron, downloaded once into data/electron.
// It is not a package of npm: a running window would lock its files, and phones and servers do not need it.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { root } from './app.mjs';

export const version = '45.8.2';
/** From SHASUMS256.txt of the release. */
const builds = {
  'win32-x64': '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3',
  'win32-arm64': '5d12016a128e277d8f765daccd6102ceae349f526b6f77879fb7b75fe8a55e94',
};
const store = path.join(root, 'data', 'electron');
const folder = path.join(store, version);
/** Written last, so that a broken unpacking is not taken for a whole one. */
const ready = path.join(folder, '.ready');

export async function ensureWindow() {
  const build = `${process.platform}-${process.arch}`;
  if (!builds[build] || existsSync(ready)) return;
  console.log('Скачиваю окно тренажёра, 160 МБ. Это нужно один раз.');
  const url = `https://github.com/electron/electron/releases/download/v${version}/electron-v${version}-${build}.zip`;
  const response = await fetch(url, { signal: AbortSignal.timeout(900_000) });
  if (!response.ok) throw new Error(`сервер ответил ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(data).digest('hex') !== builds[build]) throw new Error('скачанный файл повреждён');
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const zip = path.join(store, `${version}.zip`);
  writeFileSync(zip, data);
  // The tar of Windows itself reads zip; another one in PATH, from Git, does not.
  execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', folder], { windowsHide: true });
  rmSync(zip, { force: true });
  writeFileSync(ready, '');
  for (const old of readdirSync(store)) {
    if (old === version) continue;
    try {
      rmSync(path.join(store, old), { recursive: true, force: true });
    } catch {
      // An older window is still open; its files go with the next version.
    }
  }
}

/** Opens the window or brings the open one to the front. False where there is no program for it. */
export function openWindow(address) {
  if (process.platform !== 'win32' || !existsSync(ready)) return false;
  const env = { ...process.env };
  // Set in the terminals of some editors; with it Electron would be only Node.
  delete env.ELECTRON_RUN_AS_NODE;
  spawn(path.join(folder, 'electron.exe'), [path.join(root, 'window'), address], { cwd: root, env, detached: true, stdio: 'ignore' })
    .on('error', (error) => console.error(`Окно не открылось: ${error.message}`))
    .unref();
  return true;
}
