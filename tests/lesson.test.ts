import { describe, expect, test } from 'vitest';
import type { Course, PuzzleStep, StepProgress } from '../src/lib/course';
import { dueItems, firstOpen, nextLesson, plyNumber, puzzleMoves, shareDone } from '../src/lib/lesson';
import { rebuildGame } from '../src/lib/rebuild';
import { START_FEN } from '../src/lib/tree';

const text = (id: string) => ({ id, type: 'text' as const, text: 'x' });
const puzzle: PuzzleStep = { id: 'p', type: 'puzzle', fen: 'r1b1k2N/pppp2pp/2n5/4p3/2B1K3/8/PPP2qPP/RNBQ3R b q - 0 10', solution: ['d5+', 'Bxd5', 'Bf5#'], hints: [], wrong: { Nd4: 'нет' } };
const course = {
  id: 'c', title: '', summary: '', side: 'black', tags: [], openings: [],
  sections: [{ id: 's', title: '', kind: 'article', lessons: [{ id: 'one', title: '', steps: [text('a'), puzzle] }, { id: 'two', title: '', steps: [text('b')] }] }],
} satisfies Course;
const done = (step: string, due: number) => ({ step, done: 1, due }) as StepProgress;

describe('lesson progress', () => {
  const [one, two] = course.sections[0].lessons;
  test('finds the next lesson and the first open step', () => {
    expect(nextLesson(course, {})).toBe(one);
    expect(firstOpen(one.steps, { a: done('a', 0) })).toBe(1);
    expect(shareDone(one.steps, { a: done('a', 0) })).toBe(0.5);
    expect(nextLesson(course, { a: done('a', 0), p: done('p', 0) })).toBe(two);
    expect(firstOpen(one.steps, { a: done('a', 0), p: done('p', 0) })).toBe(0);
  });
  test('brings back only drills whose time has come', () => {
    const progress = { a: done('a', 5), p: done('p', 10) };
    expect(dueItems(course, progress, 9)).toEqual([]);
    expect(dueItems(course, progress, 10).map((item) => item.step.id)).toEqual(['p']);
  });
});

test('a puzzle becomes a line with explained wrong answers on its first move', () => {
  const moves = puzzleMoves(puzzle);
  expect(moves.map((move) => move.uci)).toEqual(['d7d5', 'c4d5', 'c8f5']);
  expect(moves[0].wrong).toEqual({ Nd4: 'нет' });
});

test('numbers moves of both sides', () => {
  expect(plyNumber(START_FEN, false)).toBe('1.');
  expect(plyNumber(puzzle.fen, false)).toBe('');
  expect(plyNumber(puzzle.fen, true)).toBe('10...');
});

test('rebuilds a game that began in the middle with Black to move', () => {
  const tree = rebuildGame([{ fen: puzzle.fen, uci: 'd7d5' }]);
  expect(tree.nodes[tree.root].fen).toBe(puzzle.fen);
  expect(Object.keys(tree.nodes)).toHaveLength(2);
});
