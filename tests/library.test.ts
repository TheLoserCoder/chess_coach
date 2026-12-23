import { Chess } from 'chess.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module of the server
import { openLibrary } from '../server/library.mjs';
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
    const { puzzles } = await library.mine({ moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 Bc5', side: 'black', band: 1, count: 2, depth: 12 });
    expect(puzzles.length).toBeGreaterThan(0);
    for (const { fen, solution } of puzzles) {
      const chess = new Chess(fen);
      expect(chess.turn()).toBe('b');
      for (const san of solution) chess.move(san);
      expect(solution.length % 2).toBe(1);
    }
  }, 60_000);

  it('finds popular mistakes', async () => {
    // After 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nd4 beginners take the pawn and run into Qg5.
    const { moves } = await library.traps({ moves: 'e4 e5 Nf3 Nc6 Bc4 Nd4', band: 0, depth: 12, top: 5 });
    const take = moves.find((move: { san: string }) => move.san === 'Nxe5');
    expect(take.loss).toBeGreaterThan(5);
    // Both queen moves attack the knight on e5.
    expect(['Qg5', 'Qe7']).toContain(take.punish[0]);
  }, 60_000);
});
