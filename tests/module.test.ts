import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { Course, StepProgress } from '../src/lib/course';
import { allLessons, dueItems, isHard } from '../src/lib/lesson';
import { awardsOf, countOf, draw, expand, findLesson, moduleOf, RIVALS, toPass, withoutRemoved } from '../src/lib/module';
// @ts-expect-error plain JS module of the server
import { outlineOf } from '../server/courses.mjs';
import { coursesDir } from './lessons';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const line = (id: string) => ({ id, type: 'line' as const, fen: START, orientation: 'white' as const, play: 'white' as const, moves: [] });
const course = expand({
  id: 'c', title: '', summary: '', side: 'black', tags: [], openings: [],
  sections: [
    { id: 'o', title: '', kind: 'opening', lessons: [{ id: 'main', title: '', steps: ['a', 'b', 'c', 'd', 'e'].map(line) }] },
    { id: 't', title: '', kind: 'traps', lessons: [{ id: 'trap', title: '', steps: [{ id: 'x', type: 'text', text: '' }], uses: ['b'] }] },
    { id: 'p', title: '', kind: 'practice', lessons: [{ id: 'spar', title: '', steps: [{ id: 's', type: 'play', fen: START, side: 'black', rating: 1100, goal: '' }] }] },
    { id: 'w', title: '', kind: 'article', side: 'white', lessons: [{ id: 'white', title: '', steps: [{ id: 'y', type: 'text', text: '' }] }] },
  ],
} satisfies Course);
const done = (...steps: string[]) => Object.fromEntries(steps.map((step) => [step, { step, lesson: 'main', done: 1, due: 0, at: 1 } as StepProgress]));

describe('a module', () => {
  const [black, white] = moduleOf(course);
  test('sorts lessons into categories for each side and leaves out empty ones', () => {
    expect([black.side, white.side]).toEqual(['black', 'white']);
    expect(black.categories.map(({ id }) => id)).toEqual(['basics', 'traps', 'exam', 'rivals', 'awards']);
    expect(white.categories.map(({ id }) => id)).toEqual(['basics', 'awards']);
  });
  test('shares the progress of a repeated step and asks for it once', () => {
    const progress = done('b', 'x');
    const traps = black.categories.find(({ id }) => id === 'traps')!;
    expect(traps.lessons[0].steps.map(({ id }) => id)).toEqual(['x', 'b']);
    expect(countOf(black, traps, progress)).toEqual([1, 1]);
    expect(dueItems(course, progress).map(({ lesson, step }) => [lesson.id, step.id])).toEqual([['main', 'b']]);
  });
  test('leaves out removed lessons, but not the steps others took from them', () => {
    const without = (...lessons: string[]) => withoutRemoved(course, lessons.map((lesson) => ({ course: 'c', lesson, at: 1 })));
    expect(without()).toBe(course);
    expect(without('')).toBeUndefined();
    expect(without('main', 'trap', 'spar', 'white')).toBeUndefined();
    const left = without('main')!;
    expect(allLessons(left).map(({ id }) => id)).toEqual(['trap', 'spar', 'white']);
    expect(dueItems(left, done('a', 'b')).map(({ lesson, step }) => [lesson.id, step.id])).toEqual([['trap', 'b']]);
  });
  test('makes exams of different lines and opponents from the start of the opening', () => {
    expect(black.exams.map(({ lesson }) => lesson.id)).toEqual(['~exam-basics-black']);
    expect(new Set(draw(black.exams[0]).map(({ step }) => step.id)).size).toBe(5);
    expect([5, 10].map(toPass)).toEqual([4, 8]);
    expect(black.rivals.map(({ steps }) => (steps[0].type === 'play' ? [steps[0].rating, steps[0].side, steps[0].fen] : null))).toEqual(RIVALS.map((rating) => [rating, 'black', START]));
    expect(findLesson(moduleOf(course), '~rival-black-800')).toMatchObject({ category: 'rivals', next: { id: '~rival-black-1100' } });
    expect(findLesson(moduleOf(course), 'nothing')).toBeUndefined();
  });
  test('asks long lines and puzzles in a test of their own', () => {
    const long = (id: string, own: number) => ({ ...line(id), moves: Array.from({ length: own * 2 - 1 }, () => ({ san: '', uci: '', fen: START })) });
    const puzzle = (id: string, own: number) => ({ id, type: 'puzzle' as const, fen: START, hints: [], solution: Array.from({ length: own * 2 - 1 }, () => '') });
    const steps = [long('l7', 7), long('l8', 8), long('l9', 9), long('l10', 10), puzzle('p3', 3), puzzle('p4', 4), puzzle('p5', 5)];
    const [{ exams }] = moduleOf({ ...course, sections: [{ id: 'h', title: '', kind: 'plans', lessons: [{ id: 'hard', title: '', steps }] }] });
    expect(exams.map(({ lesson, pool }) => [lesson.id, pool.map(({ step }) => step.id)])).toEqual([['~exam-hard-black', ['l8', 'l9', 'l10', 'p4', 'p5']]]);
  });
  test('counts achievements from the progress', () => {
    const got = (progress: Record<string, StepProgress>) => awardsOf(black, progress).filter(({ have, need }) => have >= need).map(({ id }) => id);
    expect(got({})).toEqual([]);
    expect(got(done('a', 'b', 'c', 'd', 'e'))).toEqual(['first', 'basics', 'memory']);
    expect(got(done('x', 'b', '~exam-basics-black', ...RIVALS.map((rating) => `~rival-black-${rating}`)))).toEqual(['first', 'traps', 'exam', 'rivals']);
  });
});

test('an outline names the same hard steps as the whole course', () => {
  for (const item of ready) {
    const hard = (from: Course) => allLessons(from).flatMap(({ steps }) => steps.filter(isHard).map(({ id }) => id));
    expect(hard(outlineOf(item)), item.id).toEqual(hard(item));
  }
});

const ready = readdirSync(coursesDir).map((file) => JSON.parse(readFileSync(`${coursesDir}/${file}`, 'utf8')) as Course);
test.each(ready.map((item) => [item.title, item] as const))('«%s» has puzzles, exams and opponents for both sides, and traps if it is an opening', (_, item) => {
  for (const side of moduleOf(expand(item))) {
    // A module about ideas, not about an opening, has no opening traps to set.
    const needed = ['basics', 'puzzles', 'exam', 'rivals', 'awards', ...(item.openings.length ? ['traps'] : [])];
    expect(side.categories.map(({ id }) => id)).toEqual(expect.arrayContaining(needed));
    expect(side.rivals).toHaveLength(RIVALS.length);
  }
  for (const lesson of allLessons(item)) expect(lesson.steps.length, lesson.id).toBeGreaterThan(0);
});
