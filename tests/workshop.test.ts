import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Chess } from 'chess.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { openCourses } from '../server/courses.mjs';
// @ts-expect-error plain JS module
import { createLive } from '../server/live.mjs';
import { keepBranch, movesOf, type KeptBranch } from '../src/lib/branches';
import { createTree, playMove } from '../src/lib/tree';

const start = new Chess().fen();
/** An engine that dislikes one move only. */
const analyse = async ({ fen, moves }: { fen: string; moves?: string[] }) => {
  const chess = new Chess(fen);
  const own = (win: number) => (chess.turn() === 'w' ? win : 100 - win);
  const best = chess.moves().find((san) => san !== 'g4') ?? '';
  return { fen, lines: [{ san: moves ?? [best], score: { cp: 0 }, win: own(moves?.[0] === 'g4' ? 20 : 52) }] };
};
const library = async () => ({ position: () => ({ opening: null, games: 0, moves: [] }) });

const idea = { type: 'text', title: 'Идея', text: 'Конь g1 держит f3.', claims: [{ kind: 'attacks', from: 'g1', to: 'f3' }] };
const move = (san: string, extra = {}) => ({ type: 'line', title: 'Линия', moves: [{ san, ...extra }] });

describe('a lesson made by the teacher', () => {
  let folder: string;
  let courses: ReturnType<typeof openCourses>;
  let live: ReturnType<typeof createLive>;
  beforeEach(async () => {
    folder = await mkdtemp(path.join(os.tmpdir(), 'coach-lessons-'));
    courses = openCourses({ ready: path.join(folder, 'none'), own: folder, puzzles: async () => () => null });
    live = createLive({ analyse, library, courses });
    live.show({ page: 'p', title: 'Партия', start, moves: ['e4', 'e5'], view: 'black' });
  });
  afterEach(() => rm(folder, { recursive: true }));
  const build = (input: object) => live.call('build_lesson', { title: 'Центр', ...input });
  const saved = async () => (await courses.get('coach')).sections[0].lessons;

  it('starts from the board, some moves back or on', async () => {
    const answer = await build({ steps: [idea, { ...move('e5'), back: 1 }, { ...move('Nc6'), lead: 'Nf3' }] });
    expect(answer).toMatchObject({ saved: true, course: 'coach', steps: 3 });
    const [lesson] = await saved();
    expect(lesson.steps[0]).toMatchObject({ text: idea.text, orientation: 'black' });
    expect(lesson.steps[0]).not.toHaveProperty('claims');
    expect(lesson.steps.map(({ fen }: { fen: string }) => fen.split(' ')[1])).toEqual(['w', 'b', 'b']);
    expect(live.messages().at(-1)).toMatchObject({ role: 'claude', lesson: { title: 'Центр', id: answer.lesson } });
  });

  it('names what is wrong and takes the corrections alone', async () => {
    const bad = { comment: 'Пешка бьёт h8.', claims: [{ kind: 'attacks', from: 'd4', to: 'h8' }], shapes: [{ from: 'a5', to: 'a6' }] };
    const first = await build({ steps: [idea, move('d4', bad)] });
    expect(first.saved).toBe(false);
    expect(first.problems.map(({ at }: { at: string }) => at).sort()).toEqual(['steps[1].moves[0].comment', 'steps[1].moves[0].shapes']);
    await expect(courses.get('coach')).rejects.toThrow('Нет такого курса');
    const second = await live.call('build_lesson', { draft: first.draft, fixes: [{ at: 'steps[1].moves[0]', value: { san: 'd4', comment: 'Пешка бьёт e5.', claims: [{ kind: 'attacks', from: 'd4', to: 'e5' }] } }] });
    expect(second.saved).toBe(true);
    expect((await saved())[0].steps[1].moves[0].comment).toBe('Пешка бьёт e5.');
  });

  it('does not let a mistake pass for a good move', async () => {
    const first = await build({ steps: [idea, move('g4')] });
    expect(first.problems).toMatchObject([{ at: 'steps[1]' }]);
    expect(first.problems[0].wrong[0]).toContain('g4');
    const risky = { san: 'g4', risky: true, comment: 'Это ошибка: пешка g4 стоит слабо.', claims: [{ kind: 'bad_move', san: 'g4', back: 1 }] };
    expect(await live.call('build_lesson', { draft: first.draft, fixes: [{ at: 'steps[1].moves[0]', value: risky }] })).toMatchObject({ saved: true });
  });

  it('leaves out what stays wrong and says so', async () => {
    const first = await build({ steps: [idea, move('d4', { comment: 'Ход Qh5 решает.' }), move('g4')] });
    const again = () => live.call('build_lesson', { draft: first.draft, fixes: [{ at: 'summary', value: 'О центре' }] });
    expect((await again()).saved).toBe(false);
    const last = await again();
    expect(last).toMatchObject({ saved: true, steps: 2, removed: ['steps[2]', 'steps[1].moves[0].comment'] });
    expect((await saved())[0].steps[1].moves[0]).not.toHaveProperty('comment');
  });

  it('never saves an impossible move', async () => {
    const first = await build({ steps: [idea, move('Qh8', { comment: 'Мат.' })] });
    expect(first).toMatchObject({ saved: false, problems: [{ at: 'steps[1].moves[0].san' }, { at: 'steps[1].moves' }] });
    await expect(live.call('build_lesson', { draft: first.draft, fixes: [{ at: '__proto__.x', value: 1 }] })).rejects.toThrow('Нет места');
    await expect(live.call('build_lesson', { draft: 'nothing', fixes: [{ at: 'title', value: 'x' }] })).rejects.toThrow('черновика нет');
  });

  it('looks from one side and asks once for what makes a puzzle better', async () => {
    const drill = { ...move('d4'), play: 'white' };
    const puzzle = { type: 'puzzle', title: 'Задача', text: 'Найдите ход.', opinion: true, solution: ['a3'], hints: ['Смотрите на f7'] };
    // A draft that is no lesson yet does not use up the question.
    const broken = await build({ steps: [idea, { ...drill, moves: ['Qh8'] }, puzzle] });
    const first = await live.call('build_lesson', { draft: broken.draft, fixes: [{ at: 'steps[1].moves', value: ['d4'] }] });
    expect(first.problems.map(({ at }: { at: string }) => at)).toEqual(expect.arrayContaining(['steps[2].explain', 'steps[2].hints']));
    await live.call('build_lesson', { draft: first.draft, fixes: [{ at: 'steps[2]', value: null }] });
    expect((await saved())[0].steps.map(({ orientation }: { orientation: string }) => orientation)).toEqual(['white', 'white']);
  });

  it('adds lessons to one module', async () => {
    await build({ steps: [idea] });
    const { lesson } = await build({ title: 'Второй', steps: [idea] });
    await build({ title: 'Второй, исправленный', steps: [idea], lesson });
    expect((await saved()).map(({ title }: { title: string }) => title)).toEqual(['Центр', 'Второй, исправленный']);
  });
});

describe('branches the player has left', () => {
  const branch = (sans: string[], part: Partial<KeptBranch> = {}): KeptBranch => ({
    id: 'a', title: 'Урок', side: null, orientation: 'white', at: 0, tree: sans.reduce((tree, san) => playMove(tree, san)!, createTree()), ...part,
  });
  it('are kept when something was played in them', () => {
    expect(keepBranch([], branch(['e4']))).toEqual([]);
    expect(keepBranch([], branch(['e4'], { side: 'black' }))).toHaveLength(1);
    const kept = keepBranch(keepBranch([], branch(['e4', 'e5'])), branch(['d4', 'd5'], { id: 'b' }));
    const longer = keepBranch(kept, branch(['e4', 'e5', 'Nf3'], { title: 'Доска' }));
    expect(longer.map(({ id, title, tree }) => [id, title, movesOf(tree).length])).toEqual([['a', 'Урок', 3], ['b', 'Урок', 2]]);
  });
});
