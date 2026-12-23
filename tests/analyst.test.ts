import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { readGames } from '../src/lib/games';
import { judgeMove, material, phaseOf } from '../src/lib/mistakes';
import { candidates, pickAwkwardMove } from '../src/lib/opponent';
import { buildReport, type MoveRow } from '../src/lib/report';
import type { Analysis, Score } from '../src/lib/uci';

const fenAfter = (...sans: string[]) => {
  const chess = new Chess();
  sans.forEach((san) => chess.move(san));
  return chess.fen();
};
const analysis = (fen: string, score: Score, ...pv: string[]): Analysis => ({ fen, depth: 14, lines: [{ rank: 1, depth: 14, score, pv }] });
const judge = (sans: string[], best: [Score, ...string[]], after: [Score, ...string[]]) => {
  const chess = new Chess(fenAfter(...sans.slice(0, -1)));
  const move = chess.move(sans.at(-1)!);
  return judgeMove(analysis(move.before, ...best), move.lan, move.after, analysis(move.after, ...after))!;
};

describe('kinds of mistakes', () => {
  it('sees a piece moved into attack', () => {
    // 2.Qg4 leaves the queen to the d7-pawn's bishop.
    const verdict = judge(['e4', 'd6', 'Qg4'], [{ cp: 40 }, 'd2d4', 'g8f6'], [{ cp: -800 }, 'c8g4', 'f2f3', 'g4d7']);
    expect(verdict).toMatchObject({ kind: 'moved-into-attack', phase: 'opening', best: 'd2d4', replyLine: '2...Bxg4 3.f3 Bd7' });
  });
  it('sees a piece left hanging', () => {
    const verdict = judge(['e4', 'd6', 'Nh3', 'a6', 'a3'], [{ cp: 0 }, 'h3f4'], [{ cp: -300 }, 'c8h3', 'b1c3', 'h3d7']);
    expect(verdict.kind).toBe('left-hanging');
  });
  it('sees mates on both sides', () => {
    expect(judge(['f3', 'e5', 'g4'], [{ cp: 0 }, 'e2e4'], [{ mate: -1 }, 'd8h4']).kind).toBe('allowed-mate');
    expect(judge(['f3', 'e5', 'g4', 'a6'], [{ mate: -1 }, 'd8h4'], [{ cp: 0 }, 'e2e4']).kind).toBe('missed-mate');
  });
  it('does not blame small losses or the best move', () => {
    expect(judge(['a3'], [{ cp: 30 }, 'e2e4'], [{ cp: 0 }, 'e7e5']).kind).toBeNull();
    expect(judge(['e4'], [{ cp: 30 }, 'e2e4'], [{ cp: -300 }, 'e7e5'])).toMatchObject({ loss: 0, kind: null });
  });
  it('knows material and phase', () => {
    expect(material(fenAfter('e4', 'd5', 'exd5'))).toBe(1);
    expect(phaseOf(fenAfter('e4'))).toBe('opening');
    expect(phaseOf('4k3/8/8/8/8/8/4P3/R3K3 w - - 0 5')).toBe('endgame');
  });
});

describe('import', () => {
  const pgn = (white: string, black: string, extra = '') =>
    `[Event "Live"]\n[Site "Chess.com"]\n[Date "2026.01.02"]\n[White "${white}"]\n[Black "${black}"]\n[Result "1-0"]\n${extra}\n1. e4 {[%clk 0:03:00]} 1... e5 2. Nf3 Nc6 1-0`;
  it('takes the moves of the player from many games', () => {
    const { games, skipped } = readGames([pgn('Me', 'x'), pgn('x', 'ME'), pgn('x', 'y'), pgn('me', 'x', '[Variant "Atomic"]\n')].join('\n\n'), ' me ');
    expect(skipped).toBe(2);
    expect(games.map((g) => [g.game.side, g.moves.map((m) => m.san)])).toEqual([
      ['white', ['e4', 'Nf3']],
      ['black', ['e5', 'Nc6']],
    ]);
    expect(games[0].game.id).not.toBe(games[1].game.id);
    expect(readGames(pgn('Me', 'x'), 'me').games[0].game.id).toBe(games[0].game.id);
  });
});

describe('report', () => {
  it('ranks kinds by cost, finds repeated moves and compares halves', () => {
    let id = 0;
    const row = (gameId: string, day: number, loss: number, kind: MoveRow['kind'], fen = `f${++id} w - - 0 1`): MoveRow => ({
      id: ++id, gameId, playedAt: `2026-01-0${day}`, fen, uci: 'e2e4', san: 'e4', loss, kind, phase: 'opening', best: '', bestLine: '', replyLine: '', solved: 0,
    });
    const report = buildReport([
      row('a', 1, 40, 'left-hanging', 'same w - - 0 1'), row('a', 1, 1, null),
      row('b', 2, 40, 'left-hanging', 'same w - - 4 9'), row('b', 2, 12, 'plan'),
    ]);
    expect(report).toMatchObject({ games: 2, moves: 4, mistakes: 3 });
    expect(report.patterns.map((p) => [p.kind, p.count, p.before, p.now])).toEqual([['left-hanging', 2, 50, 50], ['plan', 1, 0, 50]]);
    expect(report.habits).toHaveLength(1);
    expect(report.habits[0].count).toBe(2);
  });
});

describe('awkward opponent', () => {
  const fen = new Chess().fen();
  const options = candidates(fen, [
    { uci: 'e2e4', san: 'e4', share: 0.7 },
    { uci: 'd2d4', san: 'd4', share: 0.2 },
    { uci: 'g2g4', san: 'g4', share: 0.09 },
    { uci: 'a2a3', san: 'a3', share: 0.01 },
  ]);
  const lines: Analysis = {
    fen, depth: 12,
    lines: [['e2e4', 30], ['d2d4', 25], ['g2g4', -120]].map(([uci, cp], i) => ({ rank: i + 1, depth: 12, score: { cp: cp as number }, pv: [uci as string] })),
  };
  const known = { [options[0].key]: { count: 3, averageLoss: 1 } };
  it('leaves what the player has learned and never plays bad moves', () => {
    expect(options).toHaveLength(3);
    for (const random of [0, 0.5, 0.8]) expect(pickAwkwardMove(options, known, lines, random)?.move.uci).toBe('d2d4');
    expect(pickAwkwardMove(options, known, lines, 0)?.avoided?.uci).toBe('e2e4');
    expect(pickAwkwardMove(options, {}, lines, 0.5)?.move.uci).toBe('e2e4');
  });
  it('returns to weak spots', () => {
    expect(pickAwkwardMove(options, { [options[1].key]: { count: 2, averageLoss: 15 } }, lines, 0)?.move.uci).toBe('d2d4');
  });
});
