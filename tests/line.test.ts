import { describe, expect, it } from 'vitest';
import { joinLines, lineOf, readLine, sandboxHref, treeOf } from '../src/lib/line';
import { lineTo } from '../src/lib/rebuild';
import { currentNode, goBack, parseGame, goToEnd, START_FEN, toPgn } from '../src/lib/tree';

const game = goToEnd(parseGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 *'));

describe('a line of a game', () => {
  it('goes through an address and back, on the same move', () => {
    const tree = goBack(goBack(game));
    const query = new URLSearchParams(sandboxHref(lineOf(tree), 'black').split('?')[1]);
    const back = treeOf(readLine(query)!)!;
    expect(toPgn(back)).toBe(toPgn(game));
    expect(currentNode(back).fen).toBe(currentNode(tree).fen);
    expect(query.get('side')).toBe('black');
  });

  it('is refused when a move or the start is impossible', () => {
    expect(treeOf({ start: START_FEN, moves: ['e2e5'], at: 1 })).toBeNull();
    expect(treeOf({ start: 'nonsense', moves: [], at: 0 })).toBeNull();
    expect(readLine(new URLSearchParams())).toBeUndefined();
  });

  it('gets the moves that led to its start', () => {
    const start = currentNode(goBack(goBack(game))).fen;
    const joined = joinLines(lineOf(game), { start, moves: ['f1b5', 'a7a6'], at: 1 })!;
    expect(joined).toMatchObject({ start: START_FEN, at: 5 });
    expect(toPgn(treeOf(joined)!)).toBe('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *');
    expect(joinLines(lineOf(game), { start: '8/8/8/4k3/8/8/4K2R/8 w - - 0 1', moves: [], at: 0 })).toBeNull();
  });

  it('leads to a mistake through the moves of its game', () => {
    const path = Object.values(game.nodes);
    const own = [0, 2, 4].map((i) => ({ fen: path[i].fen, uci: path[i + 1].move!.uci }));
    expect(lineTo(own, path[4].fen)).toEqual({ start: START_FEN, moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'], at: 4 });
    expect(lineTo([], path[4].fen)).toEqual({ start: path[4].fen, moves: [], at: 0 });
  });
});
