import { describe, expect, it } from 'vitest';
import { afterMove, clockText, endOf, flagged, isTicking, newMatch, paceOf, thinkTime, type Match } from '../src/lib/match';
import { createTree, playMove, type GameTree } from '../src/lib/tree';

const play = (moves: string, fen?: string): GameTree => moves.split(' ').filter(Boolean).reduce((tree, san) => playMove(tree, san)!, createTree(fen));
const blitz = (tree = createTree()): Match => ({ ...newMatch('m', { minutes: 3, increment: 2 }, 'white', 1100), tree });

describe('a game on the clock', () => {
  it('starts the clocks after a move of each side', () => {
    const first = afterMove(blitz(), play('e4'), 'white', 9000);
    expect(isTicking(first)).toBe(false);
    expect(first.left.white).toBe(180_000);
    const second = afterMove(first, play('e4 e5'), 'black', 9000);
    expect(isTicking(second)).toBe(true);
    expect(afterMove(second, play('e4 e5 Nf3'), 'white', 9000).left).toEqual({ white: 173_000, black: 180_000 });
    expect(isTicking({ ...second, control: null })).toBe(false);
  });

  it('ends by mate, stalemate and a position that comes for the third time', () => {
    expect(endOf(play('f3 e5 g4 Qh4'))).toEqual({ by: 'checkmate', result: '0-1' });
    expect(endOf(play('Qg6', '7k/8/8/6Q1/8/8/8/K7 w - - 0 1'))).toEqual({ by: 'stalemate', result: '1/2-1/2' });
    const dance = 'Nf3 Nf6 Ng1 Ng8';
    expect(endOf(play(dance))).toBeNull();
    expect(endOf(play(`${dance} ${dance}`))).toEqual({ by: 'draw', result: '1/2-1/2' });
  });

  it('gives a draw on time when there is nothing to mate with', () => {
    expect(flagged(blitz(), 'white').end?.result).toBe('0-1');
    expect(flagged(blitz(createTree('8/8/4k3/8/8/3QK3/8/8 w - - 0 1')), 'white').end?.result).toBe('1/2-1/2');
    expect(flagged(blitz(createTree('8/8/4k3/7p/8/3QK3/8/8 w - - 0 1')), 'white').end?.result).toBe('0-1');
  });

  it('never lets Maia think her clock away', () => {
    const late = { ...blitz(play('e4 e5 Nf3 Nc6')), left: { white: 5000, black: 6000 } };
    expect(thinkTime(late, 1)).toBeLessThanOrEqual(500);
    expect(thinkTime(blitz(), 1)).toBeLessThanOrEqual(1200);
  });

  it('writes the time and the pace', () => {
    expect([180_000, 59_100, 9_940, -5].map(clockText)).toEqual(['3:00', '1:00', '0:09,9', '0:00,0']);
    expect([{ minutes: 1, increment: 0 }, { minutes: 3, increment: 2 }, { minutes: 10, increment: 0 }, { minutes: 30, increment: 0 }].map(paceOf)).toEqual(['Пуля', 'Блиц', 'Рапид', 'Классика']);
  });
});
