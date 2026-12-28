import { Chess } from 'chess.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
// @ts-expect-error plain JS module of the server
import { addPacks, openLibrary } from '../server/library.mjs';
// @ts-expect-error plain JS module of the server
import { analyse, stopEngine } from '../server/stockfish.mjs';

// Several threads make Stockfish answer a little differently each time.
process.env.COACH_THREADS = '1';

let library: Awaited<ReturnType<typeof openLibrary>>;
beforeAll(async () => {
  library = await openLibrary();
}, 30_000);
afterAll(() => stopEngine());

describe('library', () => {
  it('finds positions by FEN and by moves, also after a transposition', () => {
    const direct = library.position({ moves: '1. d4 d5 2. Bf4 Nf6 3. Nf3' });
    const other = library.position({ moves: 'Nf3 d5 d4 Nf6 Bf4' });
    expect(direct.games).toBeGreaterThan(1000);
    expect(other.moves).toEqual(direct.moves);
    expect(direct.opening.name).toContain('London');
    expect(library.position({ fen: direct.fen }).moves).toEqual(direct.moves);
    const byBand = [0, 1, 2, 3].map((band) => library.position({ fen: direct.fen, band }).games);
    expect(byBand.reduce((a, b) => a + b)).toBe(direct.games);
    expect(() => library.position({ moves: 'e4 Ke2' })).toThrow('Ke2');
  });

  it('has the same position keys as the build script when en passant is possible', () => {
    for (const moves of ['e4 e6 e5 d5', 'e4 c5 e5 d5', 'e4 d5 e5 f5']) {
      expect(new Chess(library.position({ moves }).fen).fen().split(' ')[3]).not.toBe('-');
      expect(library.position({ moves }).games, moves).toBeGreaterThan(50);
    }
  });

  it('covers the gambits the trainer is made for', () => {
    for (const name of ['Latvian Gambit', 'Nakhmanson', 'Halloween Gambit', 'Danish Gambit', 'Rousseau Gambit', 'Wing Gambit', 'London System', 'Alien Gambit', 'Traxler', 'Wayward Queen', 'Scandinavian', 'French Defense']) {
      expect(library.openings({ q: name }).length, name).toBeGreaterThan(0);
      expect(library.games({ opening: name }).length, name).toBeGreaterThan(0);
    }
  });

  it('has many games and puzzles of the openings being taught', () => {
    for (const opening of ['Traxler', 'Wayward Queen', 'Scandinavian', 'French Defense', 'London System']) {
      for (const band of [0, 1]) expect(library.games({ opening, band, limit: 100 }).length, `${opening} ${band}`).toBe(100);
      expect(library.puzzles({ opening, min: 600, max: 1800, limit: 200 }).length, opening).toBeGreaterThan(80);
    }
    const [mined] = library.puzzles({ opening: 'Traxler', theme: 'mined', limit: 1 });
    expect(mined.rating).toBeUndefined();
    expect(mined.url).toMatch(/^https:\/\/lichess\.org\/\w{8}#\d+$/);
  });

  it('keeps the statistics that rest on more games when a pack is added', () => {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE positions (hash INTEGER PRIMARY KEY, moves TEXT);
      CREATE TABLE games (a TEXT PRIMARY KEY, b, c, d, e, f, g, h, i, j); CREATE TABLE puzzles (id TEXT PRIMARY KEY, fen, moves, rating, themes, openings, game);
      INSERT INTO positions VALUES (1, 'e4 5/0/5 - - -'), (2, 'e4 5/0/5 - - 1/1/1')`);
    addPacks(db, ['M\tdemo\t100\nP\t1\t11\td4 6/0/5 - - -\nP\t2\t11\td4 6/0/5 - - -\nP\t3\t5\tc4 5/0/0 - - -\n']);
    expect(db.prepare('SELECT moves FROM positions ORDER BY hash').all().map((row) => row.moves)).toEqual(['d4 6/0/5 - - -', 'e4 5/0/5 - - 1/1/1', 'c4 5/0/0 - - -']);
    expect(db.prepare("SELECT value FROM meta WHERE key = 'packs'").get()).toEqual({ value: '{"demo":100}' });
  });

  it('gives puzzles from the solver’s side', () => {
    const puzzles = library.puzzles({ opening: 'London System', side: 'black', min: 900, max: 1300, limit: 50 });
    expect(puzzles.length).toBeGreaterThan(20);
    for (const puzzle of puzzles) {
      const chess = new Chess(puzzle.fen);
      expect(chess.turn()).toBe('b');
      for (const san of puzzle.solution) chess.move(san);
    }
    expect(library.puzzles({ id: puzzles[0].id })).toEqual([puzzles[0]]);
    expect(library.puzzles({ theme: 'mateIn1', limit: 1 })[0].solution).toHaveLength(1);
  });

  it('picks a random puzzle near the rating, of the opening and side asked for', () => {
    const any = library.randomPuzzle({ rating: 1100 });
    expect(Math.abs(any.rating - 1100)).toBeLessThanOrEqual(150);
    const known = new Set(library.puzzles({ opening: 'Traxler', limit: 200 }).slice(1).map((puzzle: { id: string }) => puzzle.id));
    const last = library.randomPuzzle({ opening: 'Italian Game: Two Knights Defense, Traxler Counterattack', side: 'black', rating: 1100, known });
    expect(known.has(last.id)).toBe(false);
    expect(last.side).toBe('black');
    expect(library.randomPuzzle({ opening: 'Traxler', side: 'white' }).side).toBe('black');
    expect(library.randomPuzzle({ opening: 'No such opening' })).toBeNull();
    expect(library.randomPuzzle({ theme: 'smotheredMate', rating: 1100 }).themes).toContain('smotheredMate');
    const hard = library.randomPuzzle({ hard: '1', rating: 1100 });
    expect(hard.solution.length).toBeGreaterThanOrEqual(7);
    expect(hard.rating).toBeGreaterThanOrEqual(1200);
    // The climb: from middling to hard ones.
    const [low, high] = ['0', '12'].map((level) => library.randomPuzzle({ level, rating: 1100 }));
    expect([low.solution.length, high.solution.length >= 7]).toEqual([3, true]);
    expect(high.rating - low.rating).toBeGreaterThan(200);
    const traxler = library.randomPuzzle({ opening: 'Italian Game: Two Knights Defense, Traxler Counterattack', side: 'black', hard: '1', rating: 1100 });
    expect([traxler.side, traxler.solution.length >= 7]).toEqual(['black', true]);
    expect(library.randomPuzzle({ opening: 'Grünfeld Defense', rating: 1100 }).openings.join()).toContain('Grunfeld_Defense');
    expect(library.randomPuzzle({ theme: 'noSuchTheme', rating: 1100 })).toBeNull();
  });
});

describe('server engine', () => {
  it('scores from White’s side and searches one given move', async () => {
    const mate = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2';
    const [best] = (await analyse({ fen: mate, depth: 8 })).lines;
    expect(best).toMatchObject({ san: ['Qh4#'], score: { mate: -1 }, win: 0 });
    const [other] = (await analyse({ fen: mate, depth: 8, moves: ['a6'] })).lines;
    expect(other.san[0]).toBe('a6');
    expect(other.win).toBeGreaterThan(0);
    await expect(analyse({ fen: mate, moves: ['Ke3'] })).rejects.toThrow('Ke3');
  }, 30_000);

  it('finds puzzles in games of a line that has no tag of its own', async () => {
    const { puzzles } = await library.mine({ moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 Bc5', side: 'black', band: 1, count: 8, depth: 12 });
    expect(puzzles.length).toBeGreaterThan(0);
    for (const { fen, solution } of puzzles) {
      const chess = new Chess(fen);
      expect(chess.turn()).toBe('b');
      for (const san of solution) chess.move(san);
      expect(solution.length % 2).toBe(1);
    }
  }, 60_000);

  it('finds popular mistakes', async () => {
    // Beginners attack the queen and allow the scholar's mate.
    const { moves } = await library.traps({ moves: 'e4 e5 Qh5 Nc6 Bc4', band: 0, depth: 12, top: 5 });
    expect(moves[0]).toMatchObject({ san: 'Nf6', punish: ['Qxf7#'] });
    expect(moves[0].loss).toBeGreaterThan(30);
  }, 60_000);
});
