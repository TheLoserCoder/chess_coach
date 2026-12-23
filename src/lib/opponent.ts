import { Chess } from 'chess.js';
import { moveSquares, pickHumanMove, type HumanMove } from './maia';
import { positionKey } from './mistakes';
import { winPercent, type Analysis } from './uci';

/** How the player has answered in a position, without hints. */
export interface Answers {
  count: number;
  averageLoss: number;
}

export const isLearned = (answers?: Answers) => !!answers && answers.count >= 3 && answers.averageLoss < 4;
const isWeak = (answers?: Answers) => !!answers && answers.count >= 1 && answers.averageLoss >= 8;

export interface Candidate extends HumanMove {
  key: string;
}

/** Moves people really play here, with the positions they lead to. */
export function candidates(fen: string, moves: HumanMove[]): Candidate[] {
  return moves
    .filter((move) => move.share >= 0.02)
    .slice(0, 8)
    .map((move) => {
      const chess = new Chess(fen);
      chess.move(moveSquares(move.uci));
      return { ...move, key: positionKey(chess.fen()) };
    });
}

/**
 * Picks a move that is awkward for this player: lines with good answers become rare,
 * lines with bad answers frequent. Moves that lose too much are left out, since a bad
 * move is not awkward. `analysis` must hold several lines of the current position.
 */
export function pickAwkwardMove(
  options: Candidate[],
  answers: Record<string, Answers>,
  analysis: Analysis | null,
  random = Math.random(),
): { move: HumanMove; avoided: Candidate | null } | null {
  const learned = options.filter((option) => isLearned(answers[option.key]));
  const white = analysis?.fen.split(' ')[1] === 'w';
  const chance = (uci: string) => {
    const line = analysis?.lines.find((item) => item.pv[0] === uci);
    return line && (white ? winPercent(line.score) : 100 - winPercent(line.score));
  };
  const best = analysis ? chance(analysis.lines[0].pv[0])! : 0;
  const weighted = options
    .filter((option) => analysis && (chance(option.uci) ?? -100) >= best - 10)
    .map((option) => {
      const known = answers[option.key];
      return { ...option, share: option.share * (isLearned(known) ? 0.01 : isWeak(known) ? 4 : 1) };
    })
    .sort((a, b) => b.share - a.share);
  const move = pickHumanMove(weighted, random);
  if (!move) return null;
  return { move, avoided: learned.find((option) => option.uci !== move.uci) ?? null };
}
