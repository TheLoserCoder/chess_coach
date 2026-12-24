import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

describe('database', () => {
  it('keeps only the first answer in a position of one game', () => {
    expect(db.addGame({ game: game('a'), moves: [move('p1'), move('p2')] })).toEqual({ added: 2 });
    expect(db.addGame({ game: game('a'), moves: [move('p1', 'a2a4')] })).toEqual({ added: 0 });
    expect(db.pending().map((m: { uci: string }) => m.uci)).toEqual(['e2e4', 'e2e4']);
    expect(db.progress()).toMatchObject({ total: 2, done: 0 });
  });

  it('brings a mistake back later after each success and soon after a failure', () => {
    db.addGame({ game: game('a'), moves: [move('p1')] });
    db.addGame({ game: game('b'), moves: [move('p1'), move('good')] });
    for (const m of db.pending()) db.saveVerdict(verdict(m.id, m.fen.startsWith('p1') ? 30 : 1), 0);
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

  it('counts only answers given without hints', () => {
    db.addGame({ game: game('a'), moves: [move('p1')] });
    db.addGame({ game: game('b'), moves: [move('p1', 'e2e4', true)] });
    for (const m of db.pending()) db.saveVerdict(verdict(m.id, 2));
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
