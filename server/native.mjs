// The ordinary Stockfish program: two to three times faster than the build for browsers. It is downloaded once
// from the official release, while the trainer already works with the browser build. `npm run stockfish` does it by hand.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { maiaDir } from './maia.mjs';

const release = 'https://github.com/official-stockfish/Stockfish/releases/download/sf_19/';
const builds = {
  'win32 x64': {
    archive: 'stockfish-windows-x86-64-universal.zip',
    sha256: '3c8bf1f9ea66a09350a40df4f632288285ac206d99f33ab5842c408fc30b48a7',
    program: 'stockfish-windows-x86-64-universal.exe',
  },
  'linux x64': {
    archive: 'stockfish-linux-x86-64-universal.tar.gz',
    sha256: '9defc0d4e55d49c65a6d042f3e571a39fcea499ade6dbe741b53b8c65e03611f',
    program: 'stockfish-linux-x86-64-universal',
  },
};
const build = builds[`${process.platform} ${process.arch}`];
const folder = path.join(maiaDir, 'stockfish-19');
/** The path to another program, or `off` to stay with the browser build. */
const chosen = process.env.COACH_STOCKFISH;

/** The program's path, or null while there is none. */
export function nativeEngine() {
  if (chosen) return chosen !== 'off' && existsSync(chosen) ? chosen : null;
  const file = build && path.join(folder, 'stockfish', build.program);
  return file && existsSync(file) ? file : null;
}

/** An antivirus or an old processor may keep the program from running. */
function works(file) {
  return new Promise((resolve) => {
    const child = spawn(file, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const finish = (answer) => {
      clearTimeout(timer);
      child.kill();
      resolve(answer);
    };
    const timer = setTimeout(finish, 30_000, false);
    child.on('error', () => finish(false)).on('exit', () => finish(false));
    child.stdin.on('error', () => {});
    createInterface({ input: child.stdout }).on('line', (line) => line === 'readyok' && finish(true));
    child.stdin.write('uci\nisready\n');
  });
}

export async function ensureNative() {
  if (chosen || !build || nativeEngine()) return;
  console.log('Скачиваю Stockfish 19, 81 МБ. Это нужно один раз.');
  const response = await fetch(release + build.archive, { signal: AbortSignal.timeout(900_000) });
  if (!response.ok) throw new Error(`сервер ответил ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(data).digest('hex') !== build.sha256) throw new Error('скачанный файл повреждён');
  const part = `${folder}.part`;
  await rm(part, { recursive: true, force: true });
  await mkdir(part, { recursive: true });
  await writeFile(path.join(part, build.archive), data);
  // The tar of Windows itself reads zip; another one in PATH, such as that of Git, does not.
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  await promisify(execFile)(tar, ['-xf', build.archive], { cwd: part, windowsHide: true });
  await rm(path.join(part, build.archive));
  if (!(await works(path.join(part, 'stockfish', build.program)))) throw new Error('программа не запускается на этом компьютере');
  await rm(folder, { recursive: true, force: true });
  // Windows lets go of a program that has just ended a moment later.
  for (let left = 10; ; left--) {
    try {
      await rename(part, folder);
      break;
    } catch (error) {
      if (!left) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  console.log('Stockfish 19 готов.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await ensureNative();
