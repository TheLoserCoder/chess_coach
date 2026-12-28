// The guide for agents that work with the trainer: docs/agent, one file for each part.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { RequestError } from './chess.mjs';
import { port, root } from './app.mjs';

const folder = path.join(root, 'docs', 'agent');
/** The first one is what an agent reads before anything else. */
const parts = ['start', 'architecture', 'lessons', 'games', 'board'];
/** The files name the usual port; an installed trainer has another one. */
const file = async (name) => (await readFile(path.join(folder, `${name}.md`), 'utf8')).replaceAll('localhost:4173', `localhost:${port}`);

export const guide = {
  parts,
  folder,
  /** `all` is the whole guide in one text, for an agent that cannot reach the trainer. */
  async read(part = 'start') {
    if (part === 'all') return (await Promise.all(parts.map(file))).join('\n\n---\n\n');
    if (!parts.includes(part)) throw new RequestError(`Нет такой части. Есть: ${parts.join(', ')}, all, prompt`, 404);
    return file(part);
  },
  /** What the player copies and gives to an agent. The folder is named only on the computer itself. */
  async prompt(address, here) {
    const text = (await file('prompt')).replaceAll('{address}', address);
    return here ? text.replaceAll('{folder}', root) : text.split('\n').filter((line) => !line.includes('{folder}')).join('\n');
  },
};
