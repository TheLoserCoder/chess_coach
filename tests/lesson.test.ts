import { describe, expect, test } from 'vitest';
import type { Course, CourseMove, PuzzleStep, StepProgress } from '../src/lib/course';
import { dueItems, firstOpen, nextLesson, partsOf, pathsOf, plyNumber, puzzleMoves, shareDone } from '../src/lib/lesson';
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
  test('goes on after the lesson worked on last, not from new steps in old ones', () => {
    const lessons = ['a', 'b', 'c', 'd'].map((id) => ({ id, title: '', steps: [text(`${id}1`), text(`${id}2`)] }));
    const long = { ...course, sections: [{ ...course.sections[0], lessons }] };
    const at = (step: string, time: number) => ({ ...done(step, 0), lesson: step[0], at: time });
    const progress = { a1: at('a1', 1), b1: at('b1', 2), b2: at('b2', 3), c1: at('c1', 4), c2: at('c2', 5) };
    expect(nextLesson(long, progress)?.id).toBe('d');
    expect(nextLesson(long, { ...progress, d1: at('d1', 6), d2: at('d2', 7) })?.id).toBe('a');
  });
  test('puts the idea and the main moves before everything else', () => {
    const [section] = course.sections;
    const deeper = { ...section, id: 'd', kind: 'offbeat' as const, lessons: [{ id: 'three', title: '', steps: [text('d')] }] };
    const mixed = { ...course, sections: [deeper, section] };
    expect(partsOf(mixed).map(({ core, lessons }) => [core, lessons.map((lesson) => lesson.id)])).toEqual([[true, ['one', 'two']], [false, ['three']]]);
    expect(nextLesson(mixed, {})).toBe(one);
  });
  test('keeps the two sides apart, the own one first', () => {
    const [section] = course.sections;
    const against = { ...section, id: 'w', side: 'white' as const, lessons: [{ id: 'against', title: '', steps: [text('w')] }] };
    const both = { ...course, sections: [against, section] };
    expect(partsOf(both).map(({ side, lessons }) => [side, lessons.length])).toEqual([['black', 2], ['white', 1]]);
    expect(nextLesson(both, {})).toBe(one);
    expect(nextLesson(both, { w: { ...done('w', 0), lesson: 'against', at: 5 }, a: done('a', 0), p: done('p', 0) })?.id).toBe('two');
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

test('finds the way to every move of a tree', () => {
  const move = (san: string, variations?: CourseMove[][]): CourseMove => ({ san, uci: '', fen: '', variations });
  const tree = [move('a'), move('b', [[move('c'), move('d')]]), move('e')];
  expect(pathsOf(tree).map((path) => path.map((item) => item.san).join(' '))).toEqual(['a', 'a b', 'a c', 'a c d', 'a b e']);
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
