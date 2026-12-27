import { useSyncExternalStore } from 'react';
import type { NewGame, NewMove } from '../lib/games';
import { call, Refused } from './api';
import { read, write } from './sync';

/**
 * Moves and results of games on their way to the database. They wait in the browser while the trainer does not
 * answer and go out in the same order when it is back, also after a reload.
 */
interface Letter { id: string; path: string; body: unknown }

const BOX = 'outbox';
const AGAIN_IN = 5000;
const letters = (): Letter[] => {
  const box = read(BOX);
  return Array.isArray(box) ? box : [];
};
const waits = (id: string) => letters().some((letter) => letter.id === id);

let stuck = false;
const listeners = new Set<() => void>();
function mark(now: boolean) {
  if (stuck === now) return;
  stuck = now;
  listeners.forEach((listener) => listener());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const STUCK = 'Тренажёр не отвечает. Ходы записаны здесь и сохранятся сами, когда он вернётся.';
/** True while the trainer does not answer and moves wait for it. */
export const useStuck = (): boolean => useSyncExternalStore(subscribe, () => stuck);

let running: Promise<void> | undefined;
let timer: number | undefined;

async function empty() {
  for (let [next] = letters(); next; [next] = letters()) {
    const { id, path, body } = next;
    try {
      await call(path, body);
    } catch (reason) {
      // What the trainer refuses it would refuse again, and it must not hold up the rest.
      if (!(reason instanceof Refused)) throw reason;
      console.warn(`${path}: ${reason.message}`);
    }
    write(BOX, letters().filter((letter) => letter.id !== id));
  }
}

/** Sends everything that waits; what does not go out is tried again by itself. */
export function flush(): Promise<void> {
  window.clearTimeout(timer);
  running ??= empty().then(() => mark(false), () => {
    mark(true);
    timer = window.setTimeout(() => void flush(), AGAIN_IN);
  }).finally(() => {
    running = undefined;
  });
  return running;
}

async function send(path: string, body: unknown): Promise<void> {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  write(BOX, [...letters(), { id, path, body }]);
  // The browser has no room or keeps nothing, so the letter goes out at once.
  if (!waits(id)) return void (await call(path, body));
  await flush();
  // It may have come right after the last look into the box.
  if (waits(id) && !stuck) await flush();
}

export const keepMove = (game: NewGame, moves: NewMove[]) => send('games', { game, moves });
export const keepResult = (id: string, result: string) => send('games/finish', { id, result });
