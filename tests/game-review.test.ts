import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { nodesOf, weakMoves } from '../src/lib/game-review';
import { lineOf } from '../src/lib/line';
import { createTree, goTo, playMove, type GameTree } from '../src/lib/tree';
// @ts-expect-error plain JS module
import { joinMoves } from '../server/pgn.mjs';
// @ts-expect-error plain JS module
import { createReview } from '../server/review.mjs';

const ownMoves = (sans: string, side: 'w' | 'b', start?: string) => {
  const chess = new Chess(start);
  sans.split(' ').forEach((san) => chess.move(san));
  return chess.history({ verbose: true }).filter(({ color }) => color === side).map(({ before, lan }) => ({ fen: before, uci: lan }));
};
const sansOf = ({ moves }: { moves: { san: string }[] }) => moves.map(({ san }) => san).join(' ');

describe('a game from the own moves of one side', () => {
  it('finds the moves of the opponent', () => {
    expect(joinMoves(ownMoves('e4 e5 Nf3 Nc6 Bc4', 'w'))).toMatchObject({ whole: true });
    expect(sansOf(joinMoves(ownMoves('e4 e5 Nf3 Nc6 Bc4', 'w')))).toBe('e4 e5 Nf3 Nc6 Bc4');
    // White's last move is not known: Black did not answer it.
    expect(sansOf(joinMoves(ownMoves('e4 e5 Nf3 Nc6 Bc4', 'b')))).toBe('e4 e5 Nf3 Nc6');
  });
  it('starts from the middle and stops at a takeback', () => {
    const start = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    expect(sansOf(joinMoves(ownMoves('e4 Ke7 e5', 'w', start)))).toBe('e4 Ke7 e5');
    const parted = joinMoves([...ownMoves('e4 e5 Nf3', 'w'), ...ownMoves('d4 d5 c4', 'w')]);
    expect(parted.whole).toBe(false);
    expect(sansOf(parted)).toBe('e4 e5 Nf3');
  });
});

describe('the review of a game', () => {
  // White stands at 60% until the queen is lost by 2.Qh5 g6 3.Qxg6, then at 10%.
  const analyse = async ({ fen }: { fen: string }) => {
    const chess = new Chess(fen);
    const win = fen.includes('6Q1') || !/Q/.test(fen.split(' ')[0]) ? 10 : 60;
    const move = chess.moves({ verbose: true }).at(-1)!;
    return { fen, lines: [{ san: [move.san], uci: move.lan, score: { cp: win * 10 - 500 }, win }] };
  };
  const library = async () => ({ position: ({ fen }: { fen: string }) => ({ opening: / e3 | - 0 1$/.test(fen) ? { name: 'Open Game' } : null, games: Number(fen.split(' ')[5]) < 2 ? 9 : 0 }) });
  const own = ownMoves('e4 e5 Qh5 g6 Qxg6 hxg6 a3', 'w').map((move, i) => ({ ...move, assisted: 0, book: 0, kind: i === 2 ? 'moved-into-attack' : null, detail: null }));
  const review = createReview({ analyse, library, stored: (id: string) => (id === 'g' ? { game: { id, side: 'white' }, own } : undefined) });

  it('counts what each move lost and names the turning points', async () => {
    const answer = await review({ id: 'g' });
    expect(answer.game).toMatchObject({ id: 'g', side: 'white', whole: true });
    expect(answer.line).toBe('1.e4 e5 2.Qh5 g6 3.Qxg6 hxg6 4.a3');
    expect(answer.moments).toEqual([5]);
    expect(answer.moves[4]).toMatchObject({ ply: 5, move: '3.Qxg6', by: 'white', loss: 50, kind: 'moved-into-attack' });
    expect(answer.white).toMatchObject({ moves: 4, blunders: 1 });
    expect(answer.black).toMatchObject({ moves: 3, blunders: 0 });
    expect(answer.knownPlies).toBe(1);
  });
  it('reads any game from PGN and explains what is wrong with a request', async () => {
    expect(await review({ pgn: '[White "A"]\n[Black "B"]\n\n1. e4 e5 *' })).toMatchObject({ game: { white: 'A', black: 'B' }, line: '1.e4 e5' });
    await expect(review({ id: 'x' })).rejects.toThrow('Нет такой партии');
    await expect(review({})).rejects.toThrow('Нужно поле pgn');
    await expect(review({ pgn: '1. e5' })).rejects.toThrow('PGN не читается');
  });
});

describe('a review on the board', () => {
  it('finds the weak moves in a tree with branches', () => {
    const play = (tree: GameTree, ...sans: string[]) => sans.reduce((all, san) => playMove(all, san)!, tree);
    const game = play(createTree(), 'f3', 'e5', 'g4');
    const line = lineOf(game);
    const tree = play(goTo(game, 'n2'), 'e4');
    const ids = nodesOf(tree, line)!;
    expect(ids).toEqual(['n0', 'n1', 'n2', 'n3']);
    const side = { moves: 0, averageLoss: 0, inaccuracies: 0, mistakes: 0, blunders: 0 };
    const moves = [
      { ply: 1, move: '1.f3', by: 'white' as const, loss: 6, better: '1.e4' },
      { ply: 2, move: '1...e5', by: 'black' as const, loss: 0 },
      { ply: 3, move: '2.g4', by: 'white' as const, loss: 40, better: '2.e4' },
    ];
    expect(weakMoves({ white: side, black: side, moments: [3], moves }, ids)).toEqual({ n1: 'inaccuracy', n3: 'blunder' });
    expect(nodesOf(play(createTree(), 'e4'), line)).toBeNull();
  });
});
