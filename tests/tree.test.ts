import { describe, expect, it } from 'vitest';
import * as t from '../src/lib/tree';

const play = (tree: t.GameTree, ...moves: string[]) =>
  moves.reduce((acc, m) => t.playMove(acc, { from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] })!, tree);

describe('game tree', () => {
  it('plays both sides and rejects illegal moves', () => {
    const tree = play(t.createTree(), 'e2e4', 'e7e5');
    expect(t.toPgn(tree)).toBe('1. e4 e5 *');
    expect(t.playMove(tree, { from: 'e4', to: 'e5' })).toBeNull();
  });

  it('keeps branches, reuses known moves and writes them to PGN', () => {
    let tree = play(t.createTree(), 'e2e4', 'e7e5', 'g1f3');
    tree = t.goBack(t.goBack(tree));
    tree = play(tree, 'c7c5', 'b2b4');
    expect(t.toPgn(tree)).toBe('1. e4 e5 (1... c5 2. b4) 2. Nf3 *');
    const count = Object.keys(tree.nodes).length;
    tree = play(t.goTo(tree, tree.root), 'e2e4', 'c7c5');
    expect(Object.keys(tree.nodes)).toHaveLength(count);
    expect(t.toPgn(t.promoteLine(tree, tree.current))).toBe('1. e4 c5 (1... e5 2. Nf3) 2. b4 *');
  });

  it('takes back the last move but never drops later moves', () => {
    const tree = play(t.createTree(), 'e2e4', 'e7e5');
    expect(t.toPgn(t.takeBack(tree))).toBe('1. e4 *');
    expect(t.toPgn(t.takeBack(t.goBack(tree)))).toBe('1. e4 e5 *');
  });

  it('removes a branch together with everything after it', () => {
    const tree = play(t.createTree(), 'e2e4', 'e7e5', 'g1f3');
    const second = t.goBack(tree).current;
    const cut = t.removeBranch(tree, second);
    expect(Object.keys(cut.nodes)).toHaveLength(2);
    expect(t.currentNode(cut).move?.san).toBe('e4');
  });

  it('round-trips PGN and FEN and explains bad input', () => {
    const tree = t.goToEnd(t.parseGame('1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Nf6 5. Ng5 h6 6. Nxf7 Kxf7 *'));
    expect(t.currentNode(tree).move?.san).toBe('Kxf7');
    expect(t.currentNode(t.parseGame('8/P6k/8/8/8/8/8/K7 w - - 0 1')).fen).toContain('8/P6k');
    expect(() => t.parseGame('привет')).toThrow();
    expect(() => t.parseGame(' ')).toThrow('Вставьте');
    expect(() => t.parseGame('9/8/8/8/8/8/8/8 w - - 0 1')).toThrow();
  });

  it('knows promotions and finished games', () => {
    const fen = '8/P6k/8/8/8/8/8/K7 w - - 0 1';
    expect(t.needsPromotion(fen, 'a7', 'a8')).toBe(true);
    expect(t.legalDests(fen).get('a7')).toEqual(['a8']);
    expect(t.outcome('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toBe('stalemate');
    expect(t.outcome('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1')).toBe('checkmate');
  });
});
