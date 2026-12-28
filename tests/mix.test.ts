import { describe, expect, test } from 'vitest';
import type { LineStep, StepProgress } from '../src/lib/course';
import { choose, comeBack, isOld, isWeak, kindFor, roundsOf, type Candidate } from '../src/lib/mix';

const DAY = 86_400_000;
const NOW = 100 * DAY;
const row = (more: Partial<StepProgress>): StepProgress => ({ course: 'c', lesson: 'l', step: 's', done: 1, tries: 3, mistakes: 0, streak: 3, at: NOW, due: NOW + DAY, failed: 0, ...more });
const candidate = (course: string, step: string, more: Partial<StepProgress> = {}): Candidate => ({ course, step, row: row({ course, step, ...more }) });
/** The same numbers every time. */
const numbers = (seed = 1) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

test('mistakes are remembered until the line has been clean for long, and old is what waits', () => {
  expect(isWeak(row({ mistakes: 1, streak: 0 }))).toBe(true);
  expect(isWeak(row({ failed: 2, streak: 3 }))).toBe(true);
  expect(isWeak(row({ failed: 2, streak: 5 }))).toBe(false);
  expect(isWeak(row({}))).toBe(false);
  expect(isOld(row({ due: NOW }), NOW)).toBe(true);
  expect(isOld(row({ at: NOW - 15 * DAY }), NOW)).toBe(true);
  expect(isOld(row({ done: 0, due: 0 }), NOW)).toBe(false);
});

describe('a random set', () => {
  const all = [
    ...Array.from({ length: 50 }, (_, i) => candidate('large', `l${i}`)),
    ...Array.from({ length: 5 }, (_, i) => candidate('small', `s${i}`, { mistakes: 1, failed: 1, streak: 0 })),
    candidate('old', 'o', { due: NOW - DAY, at: NOW - 20 * DAY }),
  ];
  test('has only what its kind asks for and nothing twice', () => {
    expect(choose('weak', all, 10, NOW, numbers()).map(({ course }) => course)).toEqual(Array(5).fill('small'));
    expect(choose('old', all, 10, NOW, numbers())).toEqual([{ course: 'old', step: 'o' }]);
    const any = choose('any', all, 100, NOW, numbers());
    expect(new Set(any.map(({ step }) => step)).size).toBe(all.length);
  });
  test('is not taken over by one large course and differs from time to time', () => {
    const sets = Array.from({ length: 20 }, (_, i) => choose('mix', all, 10, NOW, numbers(i + 1)));
    expect(sets.every((set) => new Set(set.map(({ course }) => course)).size > 1)).toBe(true);
    expect(new Set(sets.map((set) => JSON.stringify(set))).size).toBe(20);
  });
});

test('the start screen offers only a kind there is enough for, a mix more seldom', () => {
  expect(kindFor(0.5, { weak: 0, old: 2, mix: 2 })).toBeUndefined();
  expect(kindFor(0.5, { weak: 0, old: 0, mix: 3 })).toBe('mix');
  const kinds = Array.from({ length: 10 }, (_, i) => kindFor(i / 10, { weak: 5, old: 5, mix: 9 }));
  expect(kinds.filter((kind) => kind === 'mix')).toHaveLength(2);
  expect(kinds.filter((kind) => kind === 'weak')).toHaveLength(4);
});

test('the lines of a lesson come in turns until each is learnt', () => {
  const line = (id: string, repeat = 3): LineStep => ({ id, type: 'line', fen: '', orientation: 'white', play: 'white', repeat, moves: [] });
  const steps = [line('a'), line('b'), line('c', 1)];
  const progress = { a: row({ streak: 1 }), b: row({ streak: 0 }), c: row({ streak: 4 }) };
  for (let seed = 1; seed < 30; seed++) {
    const queue = roundsOf('x', steps, progress, numbers(seed)).map(({ step }) => step);
    expect([...queue].sort().join('')).toBe('aabbbc');
    // Only at the very end, when nothing else is left, a line may follow itself.
    queue.slice(0, 5).forEach((step, i) => i && expect(step).not.toBe(queue[i - 1]));
  }
});

test('a task with a mistake comes back after two others', () => {
  const queue = ['a', 'b', 'c', 'd', 'e'].map((step) => ({ course: 'x', step }));
  for (let seed = 1; seed < 30; seed++) {
    const next = comeBack(queue, 0, 1, numbers(seed)).map(({ step }) => step);
    expect(next).toHaveLength(6);
    expect(next.lastIndexOf('a')).toBeGreaterThanOrEqual(3);
  }
  // It stands there already, or nothing else is left.
  expect(comeBack([...queue, queue[0]], 0, 1)).toHaveLength(6);
  expect(comeBack(queue, 4, 2).slice(5).map(({ step }) => step)).toEqual(['e', 'e']);
});
