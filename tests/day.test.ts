import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Course, StepProgress } from '../src/lib/course';
import { mistakeStep, partAfter, planOf, puzzleStep, todayOf, type Day } from '../src/lib/day';
import type { ProgressMap } from '../src/lib/lesson';
import { expand } from '../src/lib/module';
// @ts-expect-error plain JS module of the server
import { openLibrary } from '../server/library.mjs';
import { coursesDir, lessons } from './lessons';

const NOW = new Date(2026, 0, 10, 12).getTime();
const YESTERDAY = NOW - 86_400_000;
const row = (step: string, at: number, more: Partial<StepProgress> = {}): StepProgress => ({ course: 'c', lesson: 'l', step, done: 1, tries: 1, mistakes: 0, streak: 1, at, due: at, ...more }) as StepProgress;
const rows = (...all: StepProgress[]): ProgressMap => Object.fromEntries(all.map((item) => [item.step, item]));
const lesson = (id: string) => ({ id, title: id, steps: [{ id: `${id}-1`, type: 'text', text: 'a' }, { id: `${id}-2`, type: 'text', text: 'b' }] });
const course = { id: 'c', title: 'C', side: 'white', sections: [{ id: 's', title: 'S', kind: 'opening', lessons: ['one', 'two', 'three'].map(lesson) }] } as unknown as Course;
const day = (id: string, name: string, steps?: string[]): Day => ({ id, title: id, text: id, stage: 'x', parts: [{ kind: 'opening', course: 'c', lesson: name, steps }, { kind: 'puzzles', title: 'Вилки', theme: 'fork', count: 2 }] });
const days = [day('a', 'one'), day('b', 'two', ['two-2']), day('gone', 'removed')];
const plan = (progress: ProgressMap = {}, own: ProgressMap = {}, mistakes = 0) => planOf(days, [{ course, progress }], own, mistakes);
const finished = (id: string, name: string, at: number) => [rows(row(`${name}-1`, at), row(`${name}-2`, at)), rows(row(puzzleStep(id, 'fork'), at, { tries: 2 }))] as const;

describe('the plan of days', () => {
  it('counts steps, only the chosen ones, and puzzles', () => {
    const [a, b] = plan(rows(row('one-1', NOW), row('two-2', NOW)), rows(row(puzzleStep('a', 'fork'), NOW, { done: 0 as never })));
    expect(a.parts.map(({ have, need }) => [have, need])).toEqual([[1, 2], [1, 2]]);
    expect(b.parts.map(({ have, need }) => [have, need])).toEqual([[1, 1], [0, 2]]);
  });

  it('leaves out lessons that are not there', () => {
    expect(plan()[2].parts.map(({ kind }) => kind)).toEqual(['puzzles']);
  });

  it('keeps parts whose module is not loaded, and offers another day without the internet', () => {
    const outline = { ...course, id: 'far' };
    const list = [{ ...day('x', 'one'), parts: [{ kind: 'opening', course: 'far', lesson: 'one' }] } as Day, ...days];
    const state = planOf(list, [{ course, progress: {} }, { course: outline, progress: {}, absent: true }], {}, 0);
    expect(state[0]).toMatchObject({ done: false, parts: [{ load: true, have: 0 }] });
    expect(todayOf(state, NOW).state?.day.id).toBe('x');
    expect(todayOf(state, NOW, false).state?.day.id).toBe('a');
  });

  it('goes on to what is left behind the part, then to what was skipped', () => {
    const [a] = plan();
    expect(partAfter(a)?.key).toBe('c/one');
    expect(partAfter(a, 'c/one')?.key).toBe('fork');
    expect(partAfter(a, 'fork')?.key).toBe('c/one');
    expect(partAfter(plan(...finished('a', 'one', NOW))[0], 'c/one')).toBeUndefined();
  });

  it('shows a day finished today until the next one is begun', () => {
    expect(todayOf(plan(), NOW).state?.day.id).toBe('a');
    const [progress, own] = finished('a', 'one', NOW - 1000);
    expect(todayOf(plan(progress, own), NOW)).toMatchObject({ state: { day: { id: 'a' }, done: true }, next: { day: { id: 'b' } } });
    expect(todayOf(plan({ ...progress, ...rows(row('two-2', NOW)) }, own), NOW).state?.day.id).toBe('b');
    expect(todayOf(plan(...finished('a', 'one', YESTERDAY)), NOW).state?.day.id).toBe('b');
  });

  it('keeps a finished day finished, whatever is repeated or reset later', () => {
    const [progress] = finished('a', 'one', NOW);
    const own = rows(row('a', YESTERDAY));
    expect(todayOf(plan(progress, own, 5), NOW).state?.day.id).toBe('b');
    expect(plan({}, own)[0].done).toBe(true);
  });

  it('ends the day with own mistakes when some are due', () => {
    const [progress, own] = finished('a', 'one', NOW);
    expect(plan(progress, own, 1)[0]).toMatchObject({ done: false, parts: [{}, {}, { key: 'mistakes', have: 0, need: 1 }] });
    const solved = { ...own, ...rows(row(mistakeStep('a'), NOW, { done: 0 as never })) };
    expect(plan(progress, solved, 9)[0].parts[2]).toMatchObject({ have: 1, need: 3 });
    expect(plan(progress, solved, 0)[0].done).toBe(true);
  });
});

describe('days.json', () => {
  const list = (JSON.parse(readFileSync(`${lessons}/days.json`, 'utf8')) as { days: Day[] }).days;
  const courses = readdirSync(coursesDir).map((file) => ({ course: expand(JSON.parse(readFileSync(`${coursesDir}/${file}`, 'utf8')) as Course), progress: {} }));
  let library: { puzzles: (query: object) => unknown[] };
  beforeAll(async () => {
    library = await openLibrary(undefined, lessons);
  }, 30_000);

  it('names only lessons and steps that exist, and every day ends with puzzles', () => {
    const state = planOf(list, courses, {}, 0);
    expect(new Set(list.map(({ id }) => id)).size).toBe(list.length);
    for (const { day: { id, title, text, stage, parts: wanted }, parts } of state) {
      expect(id, id).toMatch(/^[a-z0-9-]+$/);
      expect([title, text, stage].every(Boolean), id).toBe(true);
      expect(parts.map(({ key }) => key), id).toEqual(wanted.map((part) => (part.kind === 'puzzles' ? part.theme : `${part.course}/${part.lesson}`)));
      expect(new Set(parts.map(({ key }) => key)).size, id).toBe(parts.length);
      expect(wanted.map((part) => (part.kind === 'puzzles' ? part.count : (part.steps?.length ?? parts.find(({ key }) => key === `${part.course}/${part.lesson}`)!.need))), id).toEqual(parts.map(({ need }) => need));
      expect(wanted.at(-1)!.kind, id).toBe('puzzles');
      expect(wanted.length, id).toBeLessThanOrEqual(6);
    }
  });

  it('has enough puzzles of every theme for the player', () => {
    const themes = new Set(list.flatMap(({ parts }) => parts.flatMap((part) => (part.kind === 'puzzles' ? [part.theme] : []))));
    for (const theme of themes) expect(library.puzzles({ theme, min: 900, max: 1500, limit: 30 }).length, theme).toBe(30);
  }, 30_000);
});
