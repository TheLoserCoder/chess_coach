import { readdirSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Course } from '../src/lib/course';
// @ts-expect-error plain JS module of the server
import { checkCourse, openCourses, readCourse } from '../server/courses.mjs';
import { coursesDir } from './lessons';

const course = (...steps: unknown[]) => ({
  id: 'demo',
  title: 'Курс',
  side: 'black',
  sections: [{ id: 'main', title: 'Раздел', kind: 'opening', lessons: [{ id: 'one', title: 'Урок', steps }] }],
});
const read = (...steps: unknown[]): { course: Course; errors: { path: string; text: string }[] } => readCourse(course(...steps));
const paths = (...steps: unknown[]) => read(...steps).errors.map((error) => error.path.replace('course.sections[0].lessons[0].', ''));
const store = async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'courses-'));
  return openCourses({ own: path.join(folder, 'own'), ready: path.join(folder, 'ready'), puzzles: async () => () => null });
};

describe('course format', () => {
  it('fills in ids, uci and positions, and reads its own result back unchanged', () => {
    const { course: first, errors } = read({ type: 'line', play: 'black', moves: '1. d4 d5 2. Bf4 c5' });
    expect(errors).toEqual([]);
    const step = first.sections[0].lessons[0].steps[0];
    if (step.type !== 'line') throw new Error();
    expect(step).toMatchObject({ orientation: 'black', play: 'black', repeat: 3 });
    expect(step.id).toMatch(/^s-/);
    expect(step.moves[3]).toEqual({ san: 'c5', uci: 'c7c5', fen: 'rnbqkbnr/pp2pppp/8/2pp4/3P1B2/8/PPP1PPPP/RN1QKBNR w KQkq - 0 3' });
    expect(readCourse(first)).toEqual({ course: first, errors: [] });
  });

  it('repeats steps of other lessons by id', () => {
    const input = course({ id: 'a', type: 'text', text: 'a' });
    const twin = (...uses: string[]) => ({ ...input, sections: [{ id: 'traps', title: 'Ловушки', kind: 'traps', lessons: [{ id: 'two', title: 'Урок', steps: [], uses }] }, ...input.sections] });
    expect(readCourse(twin('a')).errors).toEqual([]);
    expect(readCourse(twin('a')).course.sections[0].lessons[0].uses).toEqual(['a']);
    expect(readCourse(twin('b')).errors.map((error: { path: string }) => error.path)).toEqual(['course.sections[0].lessons[0].uses[0]']);
  });

  it('names the place of every mistake', () => {
    expect(paths({ type: 'line', moves: ['e4', 'Ke3', 'd4'] })).toEqual(['steps[0].moves[1].san']);
    expect(paths({ type: 'line', moves: [{ san: 'e4', coment: 'опечатка' }] })).toEqual(['steps[0].moves[0].coment']);
    expect(paths({ type: 'line', moves: [{ san: 'e4', risky: true }] })).toEqual(['steps[0].moves[0].comment']);
    expect(paths({ type: 'line', moves: [{ san: 'e4', variations: [['d4', 'd4']] }] })).toEqual(['steps[0].moves[0].variations[0][1].san']);
    expect(paths({ type: 'line', play: 'white', moves: 'e4', next: ['e5', 'e5'] })).toEqual(['steps[0].next[1].san']);
    expect(paths({ type: 'line', moves: 'e4', next: 'e5' })).toEqual(['steps[0].next']);
    expect(paths({ type: 'line', repeat: 2, moves: 'e4' })).toEqual(['steps[0].repeat']);
    expect(paths({ type: 'text', text: 'a', shapes: [{ from: 'z9', label: '123' }] })).toEqual(['steps[0].shapes[0].from', 'steps[0].shapes[0].label']);
    expect(paths({ id: 'a', type: 'text', text: 'a' }, { id: 'a', type: 'text', text: 'b' })).toEqual(['steps[1].id']);
    expect(paths({ type: 'video' }, null, { type: 'puzzle', fen: 'x' })).toEqual(['steps[0].type', 'steps[1]', 'steps[2].fen']);
  });
});

describe('outlines', () => {
  it('keep lessons and kinds of steps, leave out texts and moves, and follow changes', async () => {
    const courses = await store();
    const input = course({ id: 'why', type: 'text', text: 'Долгий текст' }, { id: 'main', type: 'line', play: 'black', moves: '1. d4 d5' }, { id: 'spar', type: 'play', fen: 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1', side: 'black', rating: 1100, goal: 'Победите' });
    await courses.save('demo', input);
    const [outline] = await courses.outlines();
    const { fen } = (input.sections[0].lessons[0].steps as { fen?: string }[])[2];
    expect(outline).toMatchObject({ id: 'demo', cover: fen });
    expect(outline.sections[0].lessons[0].steps).toEqual([{ id: 'why', type: 'text' }, { id: 'main', type: 'line', play: 'black' }, { id: 'spar', type: 'play', fen, side: 'black' }]);
    await courses.save('demo', { ...input, title: 'Другое название' });
    expect((await courses.outlines())[0].title).toBe('Другое название');
    expect((await courses.list())[0]).toMatchObject({ title: 'Другое название', lessons: 1, steps: 3, builtIn: false });
  });
});

describe('engine check', () => {
  // Black's best move is always c5 (50%), any other move leaves White with 70%.
  const engine = async ({ fen, moves }: { fen: string; moves?: string[] }) => {
    const black = fen.split(' ')[1] === 'b';
    const line = (san: string) => ({ san: [san], win: !black || san === 'c5' ? 50 : 70 });
    return { lines: moves ? [line(moves[0])] : [line('c5'), line('e6')] };
  };
  const issues = async (...steps: unknown[]) =>
    (await checkCourse(read(...steps).course, { engine })).issues.map((issue: { move: string }) => issue.move);

  it("judges only the student's moves and respects a declared risk", async () => {
    expect(await issues({ type: 'line', moves: 'd4 d5' })).toEqual(['d5']);
    expect(await issues({ type: 'line', moves: ['d4', { san: 'd5', risky: true, comment: 'Гамбит' }] })).toEqual([]);
    expect(await issues({ type: 'line', moves: 'd4 c5' })).toEqual([]);
    expect(await issues({ type: 'line', play: 'black', moves: 'd4 c5', next: ['c3', { san: 'e6', variations: [['d5']] }] })).toEqual(['e6', 'd5']);
    expect(await issues({ type: 'line', game: { white: 'А' }, moves: 'd4 d5' })).toEqual([]);
  });

  it('finds good moves that are called wrong', async () => {
    expect(await issues({ type: 'line', moves: ['d4', { san: 'c5', wrong: { d5: 'плохо' } }] })).toEqual([]);
    expect(await issues({ type: 'line', moves: ['d4', { san: 'c5', wrong: { c5: 'плохо' } }] })).toEqual(['c5']);
  });
});

describe('course storage', () => {
  it('saves valid courses only and keeps lessons added at the same time', async () => {
    const courses = await store();
    await expect(courses.save('demo', course({ type: 'line', moves: ['e5'] }))).rejects.toMatchObject({ status: 422 });
    await expect(courses.get('demo')).rejects.toMatchObject({ status: 404 });
    await expect(courses.get('../secret')).rejects.toMatchObject({ status: 400 });
    await courses.save('demo', course());
    const lesson = { title: 'Ещё', steps: [{ type: 'text', text: 'a' }] };
    await Promise.all(['two', 'three'].map((id) => courses.saveLesson('demo', 'main', id, lesson)));
    expect(await courses.list()).toMatchObject([{ id: 'demo', lessons: 3, steps: 2, checked: false, builtIn: false }]);
    await courses.remove('demo');
    expect(await courses.list()).toEqual([]);
  });

  it('wants a family and a variant together', () => {
    const paths = (extra: object) => readCourse({ ...course(), ...extra }).errors.map(({ path: at }: { path: string }) => at);
    expect(paths({ family: 'Сицилианская защита', variant: 'Дракон' })).toEqual([]);
    expect(paths({ family: 'Сицилианская защита' })).toEqual(['course.variant']);
    expect(paths({ variant: 'Дракон' })).toEqual(['course.family']);
  });

  // The copy in `content` is older than the rule, so it holds for the branch `lessons`.
  it.skipIf(!process.env.COACH_LESSONS).each(readdirSync(coursesDir))('%s does not lead again through a line the lesson has taught', async (name) => {
    const { sections }: Course = JSON.parse(await readFile(path.join(coursesDir, name), 'utf8'));
    const twice = sections.flatMap(({ lessons }) => lessons).flatMap(({ steps }) => {
      const seen = new Set<string>();
      return steps.filter((step) => step.type === 'line').filter((step) => {
        if (step.play) for (const fen of [step.fen, ...step.moves.map((move) => move.fen)]) seen.add(fen);
        return !step.play && !step.game && seen.has(step.fen);
      }).map((step) => step.id);
    });
    // Other moves belong to the line itself, as `variations`.
    expect(twice).toEqual([]);
  });

  it.each(readdirSync(coursesDir))('ships %s complete', async (name) => {
    const saved = JSON.parse(await readFile(path.join(coursesDir, name), 'utf8'));
    const { course: again, errors } = readCourse(saved);
    expect(errors).toEqual([]);
    const { updatedAt: _, check: __, ...content } = saved;
    expect(again).toEqual(content);
  });
});
