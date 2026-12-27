import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module of the server
import { openDatabase } from '../server/db.mjs';

const DAY = 86_400_000;
const game = (id: string) => ({ id, source: 'maia', playedAt: '2026-01-01T00:00:00Z', side: 'white', opponent: 'Maia', result: '*' });
const move = (fen: string, uci = 'e2e4', assisted = false) => ({ fen: `${fen} w - - 0 1`, uci, san: uci, after: 'x', assisted });
const verdict = (id: number, loss: number) => ({ id, loss, kind: loss >= 10 ? 'plan' : null, phase: 'opening', best: 'd2d4', bestLine: '1.d4', replyLine: '' });

let db: ReturnType<typeof openDatabase>;
beforeEach(() => {
  db = openDatabase(':memory:');
});

type Pending = { id: number; uci: string; fen: string };
/** Gives every waiting move a verdict and returns the moves. */
function judgeAll(lossOf: (move: Pending) => number, now?: number): Pending[] {
  const judged = [];
  for (let next: Pending = db.nextPending(); next; next = db.nextPending()) {
    db.saveVerdict(verdict(next.id, lossOf(next)), now);
    judged.push(next);
  }
  return judged;
}

describe('database', () => {
  it('keeps a loaded set of pieces only when it is whole', () => {
    const picture = `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`;
    const files = Object.fromEntries([...'wb'].flatMap((color) => [...'KQRBNP'].map((role) => [color + role, picture])));
    expect(() => db.savePieces({ files: { ...files, bN: undefined } })).toThrow('bN');
    expect(() => db.savePieces({ files: { ...files, bN: 'data:text/html;base64,AA==' } })).toThrow('bN');
    const { id } = db.savePieces({ files });
    expect(Buffer.from(db.piece({ id, piece: 'bN' }).data).toString()).toBe('<svg/>');
    expect(db.removePieces({ id })).toEqual({ removed: 12 });
    expect(db.piece({ id, piece: 'bN' })).toBeUndefined();
  });

  it('keeps only the first answer in a position of one game', () => {
    expect(db.addGame({ game: game('a'), moves: [move('p1'), move('p2')] })).toEqual({ added: 2 });
    expect(db.addGame({ game: game('a'), moves: [move('p1', 'a2a4')] })).toEqual({ added: 0 });
    expect(db.progress()).toMatchObject({ total: 2, done: 0 });
    expect(judgeAll(() => 0).map((m) => m.uci)).toEqual(['e2e4', 'e2e4']);
    expect(db.progress()).toMatchObject({ total: 2, done: 2 });
  });

  it('brings a mistake back later after each success and soon after a failure', () => {
    db.addGame({ game: game('a'), moves: [move('p1')] });
    db.addGame({ game: game('b'), moves: [move('p1'), move('good')] });
    judgeAll((m) => (m.fen.startsWith('p1') ? 30 : 1), 0);
    const first = db.training({}, 1);
    expect(first.left).toBe(1);
    db.saveTraining({ id: first.move.id, solved: true }, 1);
    expect(db.training({}, 2).move).toBeNull();
    expect(db.training({}, 1 + DAY).move.id).toBe(first.move.id);
    db.saveTraining({ id: first.move.id, solved: true }, 1 + DAY);
    expect(db.training({}, 1 + 3 * DAY).move).toBeNull();
    db.saveTraining({ id: first.move.id, solved: false }, 5 * DAY);
    expect(db.training({ kind: 'plan' }, 5 * DAY + 600_000).left).toBe(1);
    expect(db.training({ kind: 'missed-mate' }, 5 * DAY + 600_000).move).toBeNull();
  });

  it('takes over a database of the first version with everything in it', () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), 'coach-'));
    const file = path.join(folder, 'coach.db');
    const old = new DatabaseSync(file);
    old.exec(`
      CREATE TABLE games (id TEXT PRIMARY KEY, source TEXT NOT NULL, playedAt TEXT NOT NULL, side TEXT NOT NULL, opponent TEXT NOT NULL, result TEXT NOT NULL);
      CREATE TABLE moves (id INTEGER PRIMARY KEY, gameId TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
        key TEXT NOT NULL, fen TEXT NOT NULL, uci TEXT NOT NULL, san TEXT NOT NULL, after TEXT NOT NULL,
        assisted INTEGER NOT NULL, loss REAL, kind TEXT, phase TEXT, best TEXT, bestLine TEXT, replyLine TEXT,
        solved INTEGER NOT NULL DEFAULT 0, due INTEGER, UNIQUE (gameId, fen));
      INSERT INTO games VALUES ('a', 'import', '2026-01-01T00:00:00Z', 'white', 'x', '1-0');
      INSERT INTO moves VALUES (1, 'a', 'k', 'f w - - 0 1', 'e2e4', 'e4', 'x', 0, 20, 'plan', 'opening', 'd2d4', '1.d4', '', 2, 777);`);
    old.close();
    const next = openDatabase(file);
    // The old verdict stays visible until the new one is ready; solved tasks keep their place.
    expect(next.moves()).toMatchObject([{ loss: 20, at: '2026-01-01T00:00:00Z' }]);
    expect(next.progress()).toEqual({ total: 1, done: 0 });
    next.saveVerdict(verdict(1, 25));
    expect(next.moves()).toMatchObject([{ loss: 25, solved: 2 }]);
    expect(next.training({}, 776).left).toBe(0);
    expect(next.training({}, 777).left).toBe(1);
    next.close();
    expect(existsSync(`${file}.before-statistics`)).toBe(true);
    openDatabase(file).close();
    rmSync(folder, { recursive: true });
  });

  it('repeats a course line until it is learnt, then after growing pauses', () => {
    const play = (mistakes: number, now: number) => db.saveCourseProgress({ course: 'c', lesson: 'l', step: 's', repeat: 2, mistakes }, now);
    expect(play(0, 1)).toMatchObject({ streak: 1, done: 0, due: 1 });
    expect(play(1, 2)).toMatchObject({ streak: 0, done: 0, due: 2, tries: 2 });
    play(0, 3);
    expect(play(0, 4)).toMatchObject({ streak: 2, done: 1, due: 4 + DAY });
    expect(play(0, 5)).toMatchObject({ streak: 2, due: 4 + DAY });
    expect(play(0, 4 + DAY)).toMatchObject({ streak: 3, due: 4 + 4 * DAY });
    expect(play(2, 5 + DAY)).toMatchObject({ streak: 0, done: 1, due: 5 + DAY });
    expect(db.courseProgress({ course: 'c' })).toHaveLength(1);
    expect(db.courseProgress({ course: 'other' })).toEqual([]);
  });

  it('resets the progress of steps, courses or everything, and takes it back', () => {
    const run = (course: string, step: string) => db.saveCourseProgress({ course, lesson: 'l', step }, 1);
    for (const step of ['a', 'b']) run('c', step);
    run('other', 'a');
    const before = db.courseProgress({});
    const { rows } = db.resetCourseProgress({ items: [{ course: 'c', steps: ['a'] }] });
    expect(rows).toMatchObject([{ course: 'c', step: 'a' }]);
    expect(db.courseProgress({}).map((row: { course: string; step: string }) => row.course + row.step)).toEqual(['cb', 'othera']);
    db.restoreCourseProgress({ rows });
    expect(db.courseProgress({})).toEqual(expect.arrayContaining(before));
    db.resetCourseProgress({ items: [{ course: 'c' }] });
    expect(db.courseProgress({})).toHaveLength(1);
    // An empty request must not wipe everything.
    expect(() => db.resetCourseProgress({})).toThrow('items');
    db.addGame({ game: game('a'), moves: [move('p1')] });
    db.resetCourseProgress({ all: true });
    expect(db.courseProgress({})).toEqual([]);
    expect(db.gameMoves('a')).toHaveLength(1);
    expect(() => db.restoreCourseProgress({ rows: [{ course: 'c' }] })).toThrow('rows');
  });

  it('remembers removed courses and lessons until they are brought back', () => {
    db.saveRemovedCourses({ items: [{ course: 'c' }, { course: 'd', lesson: 'l' }], removed: true }, 1);
    db.saveRemovedCourses({ items: [{ course: 'c' }], removed: true }, 2);
    expect(db.removedCourses()).toEqual([{ course: 'c', lesson: '', at: 1 }, { course: 'd', lesson: 'l', at: 1 }]);
    db.saveRemovedCourses({ items: [{ course: 'c' }], removed: false });
    expect(db.removedCourses()).toHaveLength(1);
  });

  it('counts only answers given without hints', () => {
    db.addGame({ game: game('a'), moves: [move('p1')] });
    db.addGame({ game: game('b'), moves: [move('p1', 'e2e4', true)] });
    judgeAll(() => 2);
    expect(db.answers({ keys: ['p1 w - -', 'other'] })).toEqual({ 'p1 w - -': { count: 1, averageLoss: 2 } });
  });
});

describe('games and puzzles of the start screen', () => {
  it('stores the result once and the time control', () => {
    db.addGame({ game: { ...game('a'), clock: '5+0' }, moves: [move('p1')] });
    expect(db.finishGame({ id: 'a', result: '1-0' })).toEqual({ saved: 1 });
    expect(db.finishGame({ id: 'a', result: '0-1' })).toEqual({ saved: 0 });
    expect(db.games()[0]).toMatchObject({ result: '1-0', clock: '5+0' });
    expect(() => db.finishGame({ id: 'a', result: '*' })).toThrow('result');
  });

  it('adds the time control to a database made earlier', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'coach-')), 'coach.db');
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE games (id TEXT PRIMARY KEY, source TEXT NOT NULL, playedAt TEXT NOT NULL, side TEXT NOT NULL, opponent TEXT NOT NULL, result TEXT NOT NULL);
      INSERT INTO games VALUES ('old', 'maia', '2025-01-01', 'white', 'Maia', '*')`);
    old.close();
    const opened = openDatabase(file);
    opened.addGame({ game: game('old'), moves: [move('p1')] });
    expect(opened.games()).toHaveLength(1);
    opened.close();
    openDatabase(file).close();
  });

  it('rates the player by puzzles and does not repeat solved ones', () => {
    expect(db.puzzleRuns()).toEqual({ total: 0, solved: 0, rating: 1100 });
    expect(db.savePuzzleRun({ puzzle: 'x', rating: 1100, solved: true }, 1)).toEqual({ total: 1, solved: 1, rating: 1120 });
    expect(db.savePuzzleRun({ puzzle: 'y', rating: 1120, solved: false }, 1)).toEqual({ total: 2, solved: 1, rating: 1100 });
    expect(db.savePuzzleRun({ puzzle: 'mined', solved: true }, 1).rating).toBe(1100);
    expect([...db.knownPuzzles(2)].sort()).toEqual(['mined', 'x', 'y']);
    expect([...db.knownPuzzles(30 * DAY)].sort()).toEqual(['mined', 'x']);
  });
});

it('keeps bookmarks, the newest first, and saving a known one changes its title and tags', () => {
  const place = { course: 'c', lesson: 'l', step: 's', courseTitle: 'C', lessonTitle: 'L', spot: { path: ['e2e4'], at: 1 } };
  const position = { id: 'position:x', title: 'Моя', fen: 'x', side: 'white', at: 1, tags: ['атака'] };
  const step = { id: 'step:c/s', title: 'Раздел', fen: 'y', side: 'black', at: 2, tags: [], place };
  db.saveBookmark(position);
  db.saveBookmark(step);
  expect(db.bookmarks()).toEqual([step, position]);
  db.saveBookmark({ ...position, title: 'Другая', tags: ['атака', 'эндшпиль'], at: 5 });
  expect(db.bookmarks()[1]).toEqual({ ...position, title: 'Другая', tags: ['атака', 'эндшпиль'] });
  expect(db.removeBookmark({ id: step.id })).toEqual({ removed: 1 });
  expect(db.bookmarks()).toHaveLength(1);
  expect(() => db.saveBookmark({ ...position, title: '' })).toThrow('title');
});
