import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { lossOf } from '../src/lib/mistakes';
import { candidates, pickAwkwardMove } from '../src/lib/opponent';
import { winPercent, type Analysis, type Score } from '../src/lib/uci';
// @ts-expect-error plain JS module of the server
import { createAnalyst, pathTo } from '../server/analyst.mjs';
// @ts-expect-error plain JS module of the server
import { openDatabase } from '../server/db.mjs';
// @ts-expect-error plain JS module
import { readGames } from '../server/pgn.mjs';
// @ts-expect-error plain JS module of the server
import { judge as judgeMove, material, phaseOf } from '../server/judge.mjs';
// @ts-expect-error plain JS module of the server
import { groupBy, moves as listMoves, report } from '../server/stats.mjs';

const fenAfter = (...sans: string[]) => {
  const chess = new Chess();
  sans.forEach((san) => chess.move(san));
  return chess.fen();
};
/** What server/stockfish.mjs answers: a score from White's side and the line in SAN. */
const engine = (fen: string, score: Score, ...san: string[]) => ({
  fen, lines: [{ san, uci: san.length ? new Chess(fen).move(san[0]).lan : null, score, win: winPercent(score) }],
});
/** Judges the last of the moves. The player's earlier ones form its path. */
const judge = (sans: string[], best: [Score, ...string[]], after: [Score, ...string[]], options = {}) => {
  const chess = new Chess();
  sans.forEach((san) => chess.move(san));
  const played = chess.history({ verbose: true });
  const move = played.pop()!;
  const path = played.filter(({ color }) => color === move.color).reverse().map(({ lan }) => ({ uci: lan }));
  return judgeMove({ fen: move.before, uci: move.lan, san: move.san }, engine(move.before, ...best), engine(move.after, ...after), { path, ...options });
};

describe('kinds of mistakes', () => {
  it('sees a piece moved into attack', () => {
    // 2.Qg4 leaves the queen to the c8-bishop.
    const verdict = judge(['e4', 'd6', 'Qg4'], [{ cp: 40 }, 'd4', 'Nf6'], [{ cp: -800 }, 'Bxg4', 'f3', 'Bd7']);
    expect(verdict).toMatchObject({ kind: 'moved-into-attack', phase: 'opening', best: 'd2d4', replyLine: '2...Bxg4 3.f3 Bd7' });
  });
  it('sees a piece left hanging', () => {
    const verdict = judge(['e4', 'd6', 'Nh3', 'a6', 'a3'], [{ cp: 0 }, 'Nf4'], [{ cp: -300 }, 'Bxh3', 'Nc3', 'Bd7']);
    expect(verdict.kind).toBe('left-hanging');
  });
  it('sees mates on both sides', () => {
    expect(judge(['f3', 'e5', 'g4'], [{ cp: 0 }, 'e4'], [{ mate: -1 }, 'Qh4#']).kind).toBe('allowed-mate');
    expect(judge(['f3', 'e5', 'g4', 'a6'], [{ mate: -1 }, 'Qh4#'], [{ cp: 0 }, 'e4']).kind).toBe('missed-mate');
  });
  it('does not blame small losses, the best move or a move of a course', () => {
    expect(judge(['a3'], [{ cp: 20 }, 'e4'], [{ cp: 0 }, 'e5']).kind).toBeNull();
    expect(judge(['e4'], [{ cp: 30 }, 'e4'], [{ cp: -300 }, 'e5'])).toMatchObject({ loss: 0, kind: null });
    const gambit = [['e4', 'd6', 'Qg4'], [{ cp: 40 }, 'd4'], [{ cp: -800 }, 'Bxg4']] as const;
    expect(judge([...gambit[0]], [...gambit[1]], [...gambit[2]], { book: true })).toMatchObject({ kind: null, book: 1 });
  });
  it('sees lost tempi only where the engine sees a loss', () => {
    const twice = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'Bd5'];
    expect(judge(twice, [{ cp: 30 }, 'O-O'], [{ cp: -20 }, 'Nf6'])).toMatchObject({ kind: 'lost-tempo', detail: 'twice' });
    expect(judge(twice, [{ cp: 30 }, 'O-O'], [{ cp: 10 }, 'Nf6']).kind).toBeNull();
    // Running from an attack is not a waste of time.
    expect(judge(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Na5', 'Be2'], [{ cp: 60 }, 'Nxe5'], [{ cp: 10 }, 'Nc6']).kind).toBeNull();
    expect(judge(['e4', 'e5', 'Nf3', 'Nc6', 'Ng1'], [{ cp: 30 }, 'Bb5'], [{ cp: -30 }, 'Nf6'])).toMatchObject({ detail: 'back' });
    expect(judge(['e4', 'd5', 'exd5', 'Qxd5', 'Nf3', 'Nf6', 'd4', 'Qe4+'], [{ cp: 40 }, 'c6'], [{ cp: 90 }, 'Be2']).kind).toBeNull();
    expect(judge(['e4', 'e5', 'Qf3', 'Nc6', 'Qg3'], [{ cp: 0 }, 'c3'], [{ cp: -60 }, 'Nf6'])).toMatchObject({ detail: 'twice' });
    expect(judge(['d4', 'd5', 'Qd3', 'e5', 'Qf5'], [{ cp: 0 }, 'dxe5'], [{ cp: -60 }, 'g6', 'Qf3', 'e4'])).toMatchObject({ kind: null });
    expect(judge(['e4', 'e5', 'Bd3', 'd5', 'h3'], [{ cp: 0 }, 'Nf3'], [{ cp: -60 }, 'Nf6'])).toMatchObject({ detail: 'pawn' });
    expect(judge(['d4', 'Nf6', 'Qd3', 'c5', 'Qa3'], [{ cp: 20 }, 'dxc5'], [{ cp: -40 }, 'e6']).kind).toBeNull();
    expect(judge(['e4', 'd5', 'e5', 'Bf5', 'Qg4'], [{ cp: 0 }, 'd4'], [{ cp: -60 }, 'e6', 'Qf4']).kind).toBeNull();
    expect(judge(['e4', 'e5', 'Qg4'], [{ cp: 30 }, 'Nf3'], [{ cp: -40 }, 'Nf6', 'Qf3'])).toMatchObject({ kind: 'lost-tempo', detail: 'chased' });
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
    expect(games.map((g: { game: { side: string }; moves: { san: string }[] }) => [g.game.side, g.moves.map((m) => m.san)])).toEqual([
      ['white', ['e4', 'Nf3']],
      ['black', ['e5', 'Nc6']],
    ]);
    expect(games[0].game.id).not.toBe(games[1].game.id);
    expect(readGames(pgn('Me', 'x'), 'me').games[0].game.id).toBe(games[0].game.id);
  });
});

describe('statistics', () => {
  let id = 0;
  const row = (gameId: string, day: number, part = {}) => ({
    id: ++id, gameId, source: 'maia', side: 'white', opponent: 'Maia', result: '*', opening: 'Italian Game: Two Knights', assisted: 0, book: 0,
    at: `2026-01-0${day}T12:00:00Z`, fen: `f${id} w - - 0 1`, uci: 'e2e4', san: 'e4', loss: 0, kind: null, gift: null, phase: 'opening', solved: 0, ...part,
  });
  const hanging = { loss: 40, kind: 'left-hanging', fen: 'same w - - 0 1' };
  const rows = [
    row('a', 1, hanging), row('a', 1, { loss: 1, gift: 20 }), row('a', 1, { ...hanging, assisted: 1 }),
    row('b', 2, hanging), row('b', 2, { loss: 12, kind: 'plan', phase: 'endgame', gift: 30 }), row('b', 2, { loss: 4, kind: 'lost-tempo' }),
    row('p', 2, { source: 'puzzle', loss: 50, kind: 'missed-mate' }),
  ];
  it('counts own moves of games, ranks kinds by cost and finds repeated moves', () => {
    const { total, assisted, patterns, habits } = report(rows);
    expect(total).toMatchObject({ games: 2, moves: 5, mistakes: 4, rate: 80, blunders: 2, missed: 0, tempo: 1, position: 1, chances: 2, chancesUsed: 1 });
    expect(assisted).toBe(1);
    expect(patterns.map((p: { kind: string; count: number; before: number; now: number }) => [p.kind, p.count, p.before, p.now]))
      .toEqual([['left-hanging', 2, 50, 33.3], ['plan', 1, 0, 33.3], ['lost-tempo', 1, 0, 33.3]]);
    expect(habits).toHaveLength(1);
  });
  it('filters and groups', () => {
    expect(report(rows, { source: 'tasks' }).total).toMatchObject({ moves: 1, missed: 1 });
    expect(report(rows, { from: '2026-01-02' }).total.moves).toBe(3);
    expect(report(rows, { by: 'day' }).groups.map((g: { key: string; mistakes: number }) => [g.key, g.mistakes])).toEqual([['2026-01-02', 3], ['2026-01-01', 1]]);
    expect(groupBy(rows, 'week').map((g: { key: string }) => g.key)).toEqual(['2025-12-29']);
    expect(report(rows, { by: 'opening', opening: 'Italian Game' }).groups).toHaveLength(1);
    expect(listMoves(rows, { kind: 'chance' }).total).toBe(1);
    expect(() => report(rows, { phase: 'x' })).toThrow('phase');
  });
});

describe('the analyst', () => {
  it('judges in the background and sees what the opponent gave away', async () => {
    const db = openDatabase(':memory:');
    const chess = new Chess();
    ['f3', 'e5', 'g4', 'a6', 'e4'].forEach((san) => chess.move(san));
    const own = chess.history({ verbose: true }).filter(({ color }) => color === 'w');
    const moves = own.map((m) => ({ fen: m.before, uci: m.lan, san: m.san, after: m.after, assisted: false }));
    // A branch of the same game: it must not be taken for the way to the last move.
    const other = new Chess();
    ['f3', 'd5', 'd3'].forEach((san) => other.move(san));
    const side = other.history({ verbose: true })[2];
    db.addGame({ game: { id: 'g', source: 'maia', playedAt: '2026-01-01T00:00:00Z', side: 'white', opponent: 'Maia', result: '*' }, moves: [moves[0], { fen: side.before, uci: side.lan, san: side.san, after: side.after }, moves[1], moves[2]] });
    const stored = db.gamePath('g');
    expect(pathTo(stored[3], stored).map(({ uci }: { uci: string }) => uci)).toEqual(['g2g4', 'f2f3']);

    const analyse = async ({ fen }: { fen: string }) => {
      const mate = fen === own[1].after;
      const board = new Chess(fen);
      return engine(fen, mate ? { mate: -1 } : { cp: 0 }, mate ? 'Qh4#' : board.moves().find((san) => san[0] === 'h' || san === 'a5')!);
    };
    const analyst = createAnalyst({ db, analyse, courses: { list: async () => [] }, library: async () => ({ position: () => ({ opening: { name: 'Barnes Opening' } }) }) });
    await analyst.wake();
    expect(db.progress()).toEqual({ total: 4, done: 4 });
    const judged = db.moves();
    expect(judged.find((m: { uci: string }) => m.uci === 'g2g4')).toMatchObject({ kind: 'allowed-mate', opening: 'Barnes Opening' });
    expect(judged.find((m: { uci: string }) => m.uci === 'e2e4')).toMatchObject({ gift: 50 });
    expect(db.training({}).left).toBe(1);
  });
});

describe('quick check of an answer', () => {
  it('counts lost chances for the side that moved', () => {
    const line = (fen: string, cp: number, uci: string): Analysis => ({ fen, depth: 14, lines: [{ rank: 1, depth: 14, score: { cp }, pv: [uci] }] });
    const [before, after] = [fenAfter('e4'), fenAfter('e4', 'a6')];
    expect(lossOf(line(before, 20, 'e7e5'), 'a7a6', after, line(after, 120, 'd2d4'))).toBeCloseTo(9, 0);
    expect(lossOf(line(before, 20, 'a7a6'), 'a7a6', after, line(after, 120, 'd2d4'))).toBe(0);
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
