import { expect, test } from 'vitest';
import type { CourseMove, Step } from '../src/lib/course';
import { endOfStep, lastPlace, matching, readingAt, wayOf, withoutPlace, withPlace, type Places, teaches } from '../src/lib/place';

const move = (uci: string): CourseMove => ({ uci, san: uci, fen: uci });

test('a changed line keeps the moves that are still the same', () => {
  const line = ['e2e4', 'e7e5', 'g1f3'].map(move);
  expect(matching(line, undefined)).toBe(0);
  expect(matching(line, ['e2e4', 'e7e5'])).toBe(2);
  expect(matching(line, ['e2e4', 'c7c5'])).toBe(1);
  expect(matching(line.slice(0, 1), ['e2e4', 'e7e5'])).toBe(1);
  expect(wayOf([line, line.slice(0, 2)], ['e2e4', 'e7e5'])).toHaveLength(2);
  expect(wayOf([line], ['d2d4'])).toBeUndefined();
});

test('going back opens a finished step at its end', () => {
  const line = { id: 'l', type: 'line', fen: '', moves: ['e2e4', 'e7e5'].map(move) } as unknown as Step;
  expect(endOfStep(line)).toEqual({ path: ['e2e4', 'e7e5'], at: 2 });
  expect(endOfStep({ ...line, play: 'white' } as Step)).toMatchObject({ moves: ['e2e4', 'e7e5'], counted: true });
  expect(endOfStep({ id: 't', type: 'text', text: '' })).toBeUndefined();
});

test('places are kept by lesson, the newest first', () => {
  let places: Places = {};
  places = withPlace(places, 'c', 'one', { step: 'a', time: 1 });
  places = withPlace(places, 'c', 'two', { step: 'b', time: 2 });
  expect(withPlace(places, 'c', 'two', { step: 'b', time: 9 })).toBe(places);
  expect(lastPlace(places, 'c')?.lesson).toBe('two');
  expect(lastPlace(withPlace(places, 'c', '~review', { step: 'a', time: 3 }), 'c')?.lesson).toBe('two');
  expect(lastPlace(withoutPlace(places, 'c', 'two'), 'c')?.lesson).toBe('one');
  for (let i = 0; i < 30; i++) places = withPlace(places, 'c', `l${i}`, { step: 'a', time: 10 + i });
  expect(Object.keys(places.c)).toHaveLength(12);
});

test('a line left while it was shown goes on being shown, a repeated one does not', () => {
  const run = { moves: ['e2e4', 'e7e5'], help: 0, mistakes: 0, counted: false, walked: [] };
  expect(teaches({ path: ['e2e4'], at: 1 })).toEqual({ path: ['e2e4'], at: 1 });
  expect(teaches(run)).toBeUndefined();
  expect(teaches({ ...run, guided: true })).toEqual({ path: run.moves, at: 2 });
  expect(teaches(undefined)).toBeUndefined();
});

test('a place in the tree after a shown line is found again', () => {
  const line = ['e2e4', 'e7e5'].map(move);
  const next = ['g1f3', 'b8c6'].map(move);
  expect(readingAt(line, { path: ['e2e4', 'e7e5', 'g1f3', 'b8c6'], at: 3 }, next)).toEqual({ path: [...line, ...next], at: 3 });
  expect(readingAt(line, { path: ['e2e4', 'e7e5', 'd2d4'], at: 3 }, next)).toEqual({ path: line, at: 2 });
});
