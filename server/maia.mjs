// Downloads the Maia-3 weights once. Run directly with `npm run maia`.
import { createHash } from 'node:crypto';
import { mkdir, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const maiaDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const file = path.join(maiaDir, 'maia3-5m.pt');
const url = 'https://huggingface.co/UofTCSSLab/Maia3-5M/resolve/b6559de2398d7140b985f28fd2c19fb5e47ddabe/maia3-5m.pt';
const size = 20968049;
const sha256 = 'ba14208b2992d85502f5fb501934abf6aaaeb355e9f3fdf90e326911f562524f';

export async function ensureMaia() {
  if ((await stat(file).catch(() => null))?.size === size) return;
  console.log('Скачиваю Maia-3, 21 МБ. Это нужно один раз.');
  const response = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new Error(`сервер ответил ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(data).digest('hex') !== sha256) throw new Error('скачанный файл повреждён');
  await mkdir(maiaDir, { recursive: true });
  await writeFile(`${file}.part`, data);
  await rename(`${file}.part`, file);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await ensureMaia();
