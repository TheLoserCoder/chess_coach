import { Chess } from 'chess.js';
import { finalScore } from './review';
import { numbered, pvToSan, winPercent, type Analysis } from './uci';

/** Loss of winning chances, in percent, from which a move counts as a mistake. */
export const MISTAKE = 10;

export type MistakeKind = 'allowed-mate' | 'missed-mate' | 'moved-into-attack' | 'left-hanging' | 'lost-tactic' | 'missed-tactic' | 'plan';
export type Phase = 'opening' | 'middlegame' | 'endgame';

/** What the engine says about one of the player's moves. */
export interface Verdict {
  loss: number;
  kind: MistakeKind | null;
  phase: Phase;
  best: string;
  bestLine: string;
  replyLine: string;
}

const values: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

/** Position without move counters, so that the same position from different games matches. */
export const positionKey = (fen: string): string => fen.split(' ').slice(0, 4).join(' ');

/** White's material minus Black's, in pawns. */
export function material(fen: string): number {
  let total = 0;
  for (const char of fen.split(' ')[0]) {
    const value = values[char.toLowerCase()];
    if (value) total += char === char.toLowerCase() ? -value : value;
  }
  return total;
}

export function phaseOf(fen: string): Phase {
  let pieces = 0;
  for (const char of fen.split(' ')[0].toLowerCase()) if (char !== 'p') pieces += values[char] ?? 0;
  if (pieces <= 20) return 'endgame';
  return Number(fen.split(' ')[5]) <= 10 ? 'opening' : 'middlegame';
}

function follow(fen: string, moves: string[]): string {
  const chess = new Chess(fen);
  for (const uci of moves) {
    try {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      break;
    }
  }
  return chess.fen();
}

/** Material the side to move in `before` gains along a line that starts there. */
function gain(before: string, moves: string[]): number {
  const change = material(follow(before, moves)) - material(before);
  return before.split(' ')[1] === 'w' ? change : -change;
}

/** Judges a move from two analyses alone. Returns null when an analysis is missing. */
export function judgeMove(before: Analysis, played: string, afterFen: string, after?: Analysis): Verdict | null {
  const best = before.lines[0];
  const score = finalScore(afterFen) ?? after?.lines[0]?.score;
  if (!best || !score) return null;
  const white = before.fen.split(' ')[1] === 'w';
  const side = (value: typeof score) => (white ? winPercent(value) : 100 - winPercent(value));
  const mates = (value: typeof score, mine: boolean) => 'mate' in value && value.mate > 0 === (white === mine);
  const loss = best.pv[0] === played ? 0 : Math.max(0, side(best.score) - side(score));
  const reply = after?.lines[0]?.pv ?? [];

  let kind: MistakeKind | null = null;
  if (loss >= MISTAKE) {
    // Four plies are enough for a simple exchange to finish.
    const lost = gain(before.fen, [played, ...reply.slice(0, 4)]) <= -2;
    const capture = reply[0] && new Chess(afterFen).get(reply[0].slice(2, 4) as never);
    if (mates(score, false) && !mates(best.score, false)) kind = 'allowed-mate';
    else if (mates(best.score, true) && !mates(score, true)) kind = 'missed-mate';
    else if (lost && capture && reply[0].slice(2, 4) === played.slice(2, 4)) kind = 'moved-into-attack';
    else if (lost && capture) kind = 'left-hanging';
    else if (lost) kind = 'lost-tactic';
    else if (gain(before.fen, best.pv.slice(0, 4)) >= 2) kind = 'missed-tactic';
    else kind = 'plan';
  }
  return {
    loss: Math.round(loss * 10) / 10,
    kind,
    phase: phaseOf(before.fen),
    best: best.pv[0],
    bestLine: numbered(before.fen, pvToSan(before.fen, best.pv, 5)),
    replyLine: reply.length ? numbered(afterFen, pvToSan(afterFen, reply, 5)) : '',
  };
}
