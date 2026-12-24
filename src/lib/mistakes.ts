import { finalScore } from './review';
import { winPercent, type Analysis } from './uci';

/** Kinds of mistakes; server/judge.mjs decides which one it is. */
export type MistakeKind =
  | 'allowed-mate' | 'moved-into-attack' | 'left-hanging' | 'lost-tactic' | 'gave-draw'
  | 'missed-mate' | 'missed-tactic' | 'missed-chance'
  | 'lost-tempo'
  | 'king-safety' | 'bad-trade' | 'plan';
export type Phase = 'opening' | 'middlegame' | 'endgame';

/** Position without move counters, so that the same position from different games matches. */
export const positionKey = (fen: string): string => fen.split(' ').slice(0, 4).join(' ');

/** Winning chances a move loses, in percent, from two analyses. Null when one is missing. */
export function lossOf(before: Analysis, played: string, afterFen: string, after?: Analysis): number | null {
  const best = before.lines[0];
  const score = finalScore(afterFen) ?? after?.lines[0]?.score;
  if (!best || !score) return null;
  if (best.pv[0] === played) return 0;
  const loss = winPercent(best.score) - winPercent(score);
  return Math.max(0, before.fen.split(' ')[1] === 'w' ? loss : -loss);
}
