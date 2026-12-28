// Gathers in one folder everything the installed trainer needs: `node installer/stage.mjs <folder>`, on Windows, after
// `npm run build`. Node.js, the window and Stockfish go in ready, so the player installs nothing else.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildStamp, root } from '../server/app.mjs';
import { ensureNative, nativeEngine } from '../server/native.mjs';
import { ensureWindow, version as electron } from '../server/window.mjs';

const target = path.resolve(process.argv[2] ?? 'installer/out/app');
const at = (...parts) => path.join(root, ...parts);
const copy = (from, to = from) => cpSync(at(from), path.join(target, to), { recursive: true });

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });

for (const name of ['dist', 'server', 'window', 'starter', 'docs/agent', 'index.html', 'public/icon.ico', 'public/icon-512.png', 'start.vbs', 'installer/stop.ps1']) {
  copy(name, name === 'installer/stop.ps1' ? 'stop.ps1' : name);
}

// The page is built with its libraries inside; the server needs only these two.
copy('node_modules/chess.js');
for (const name of readdirSync(at('node_modules/stockfish'))) if (name !== 'bin') copy(`node_modules/stockfish/${name}`);
// Without «single» for the full engine, 99 MB: only a phone or another computer could ask for it, and it falls back to the light one.
for (const name of ['stockfish-19', 'stockfish-19-lite', 'stockfish-19-lite-single']) for (const end of ['js', 'wasm']) copy(`node_modules/stockfish/bin/${name}.${end}`);

if (process.platform === 'win32') {
  // Both check the sha256 of what they download, and Stockfish is started once.
  await ensureWindow();
  await ensureNative();
  if (!nativeEngine()) throw new Error('Нет программы Stockfish');
  copy(`data/electron/${electron}`);
  copy('data/stockfish-19');
  mkdirSync(path.join(target, 'node'));
  cpSync(process.execPath, path.join(target, 'node', 'node.exe'));
} else console.warn('Не Windows: Node.js, окно и Stockfish не положены, папка годится только для проверки.');

// Licences of what is inside.
const licence = (folder) => existsSync(folder) && readdirSync(folder).find((name) => /^(licen[cs]e|copying)/i.test(name));
const licences = path.join(target, 'licenses');
mkdirSync(licences);
const own = JSON.parse(readFileSync(at('package.json'), 'utf8'));
for (const name of Object.keys(own.dependencies)) {
  const found = licence(at('node_modules', name));
  if (found) cpSync(at('node_modules', name, found), path.join(licences, `${name.replace(/[@/]/g, '_')}.txt`));
}
const node = licence(path.dirname(process.execPath));
if (node) cpSync(path.join(path.dirname(process.execPath), node), path.join(licences, 'node.txt'));
writeFileSync(path.join(licences, 'README.txt'), `Исходный код тренажёра: https://github.com/TheLoserCoder/chess_coach
Stockfish 19 (GPL-3.0): https://github.com/official-stockfish/Stockfish/tree/sf_19
Лицензия окна (Electron) лежит рядом с ним, в data/electron/${electron}.
`);

const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
writeFileSync(path.join(target, 'installed.json'), `${JSON.stringify({ version: own.version, commit })}\n`);
writeFileSync(path.join(target, path.relative(root, buildStamp.file)), `${own.version}-${commit.slice(0, 12)}`);
console.log(`Готово: ${target}`);
