import { describe, expect, it } from 'vitest';
import { finalScore, reviewMove } from '../src/lib/review';
import { createTree, currentNode, playMove } from '../src/lib/tree';
import { formatScore, numbered, parseInfo, pvToSan, winPercent, type Analysis } from '../src/lib/uci';

const analysis = (fen: string, cp: number, ...pv: string[]): Analysis => ({ fen, depth: 16, lines: [{ rank: 1, depth: 16, score: { cp }, pv }] });

describe('UCI output', () => {
  const info = 'info depth 12 seldepth 18 multipv 2 score cp 35 nodes 1 nps 1 time 5 pv e7e5 g1f3';
  it('is read from White\'s side', () => {
    expect(parseInfo(info, true)).toEqual({ rank: 2, depth: 12, score: { cp: 35 }, pv: ['e7e5', 'g1f3'] });
    expect(parseInfo(info, false)?.score).toEqual({ cp: -35 });
    expect(parseInfo('info depth 9 score mate -3 pv e2e4', false)?.score).toEqual({ mate: 3 });
  });
  it('skips bounds and service lines', () => {
    expect(parseInfo('info depth 9 score cp 10 lowerbound pv e2e4', true)).toBeNull();
    expect(parseInfo('info string hello', true)).toBeNull();
  });
  it('is formatted for people', () => {
    expect([{ cp: 134 }, { cp: -52 }, { cp: 3 }, { mate: -2 }].map(formatScore)).toEqual(['+1,3', '−0,5', '0,0', '−М2']);
    expect(winPercent({ cp: 0 })).toBe(50);
    const fen = currentNode(playMove(createTree(), { from: 'e2', to: 'e4' })!).fen;
    expect(numbered(fen, pvToSan(fen, ['e7e5', 'g1f3', 'b8c6']))).toBe('1...e5 2.Nf3 Nc6');
  });
});

describe('move review', () => {
  const start = createTree();
  const after = currentNode(playMove(start, { from: 'g2', to: 'g4' })!).fen;
  const before = analysis(currentNode(start).fen, 30, 'e2e4', 'e7e5');

  it('explains a mistake with the better move and the reply', () => {
    const review = reviewMove(before, 'g2g4', after, analysis(after, -130, 'd7d5'))!;
    expect(review).toMatchObject({ verdict: 'mistake', better: 'e2e4', reply: 'd7d5' });
    expect(review.text).toBe('Оценка изменилась с +0,3 на −1,3. Сильнее было 1.e4 e5. Ответ соперника: 1...d5.');
  });
  it('praises the engine\'s first choice even if the score drifts', () => {
    expect(reviewMove(before, 'e2e4', after, analysis(after, -130, 'd7d5'))?.verdict).toBe('best');
  });
  it('judges Black from Black\'s side', () => {
    const black = analysis(after, -130, 'd7d5');
    expect(reviewMove(black, 'f7f6', createTree().nodes.n0.fen, analysis(before.fen, 300, 'e2e4'))?.verdict).toBe('blunder');
    expect(reviewMove(black, 'e7e5', createTree().nodes.n0.fen, analysis(before.fen, -125, 'e2e4'))?.verdict).toBe('good');
  });
  it('scores finished games without the engine', () => {
    expect(finalScore('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1')).toEqual({ mate: 1 });
    expect(finalScore('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toEqual({ cp: 0 });
  });
});
