import { describe, expect, it } from 'vitest';
import { collector } from '../src/lib/engine';
import type { Analysis } from '../src/lib/uci';

const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const info = (depth: number, rank: number, move: string) => `info depth ${depth} seldepth 9 multipv ${rank} score cp ${10 * rank} nodes 5 nps 5 pv ${move}`;

describe('lines of the engine', () => {
  it('counts a depth only when all its lines are there', () => {
    const seen: Analysis[] = [];
    const found = collector(fen, 2, (analysis) => seen.push(analysis));
    found.read(info(7, 1, 'e7e5'));
    expect(found.complete).toBeNull();
    found.read(info(7, 2, 'c7c5'));
    found.read(info(8, 1, 'c7c5'));
    expect(seen).toHaveLength(1);
    expect(found.complete).toMatchObject({ fen, depth: 7, lines: [{ rank: 1, score: { cp: -10 } }, { rank: 2, pv: ['c7c5'] }] });
  });

  it('expects no more lines than there are moves', () => {
    const found = collector('7k/8/8/8/8/8/r7/K7 w - - 0 1', 3, () => {});
    found.read(info(6, 1, 'a1a2'));
    found.read(info(6, 2, 'a1b1'));
    expect(found.complete?.depth).toBe(6);
  });
});
