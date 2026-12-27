import type { Line } from './line';
import { verdictOf, type Verdict } from './review';
import type { GameTree } from './tree';

/** The engine's answer about one side of a whole game. */
export interface SideSummary {
  moves: number;
  averageLoss: number;
  inaccuracies: number;
  mistakes: number;
  blunders: number;
}

/** The part of the answer of `POST /games/review` that the board shows. */
export interface GameReview {
  white: SideSummary;
  black: SideSummary;
  moments: number[];
  moves: { ply: number; move: string; by: 'white' | 'black'; loss: number; better?: string; reply?: string }[];
}

/** The nodes of a line in the tree, the root first. Null when the tree does not hold the whole line. */
export function nodesOf(tree: GameTree, { start, moves }: Line): string[] | null {
  if (tree.nodes[tree.root].fen !== start) return null;
  const ids = [tree.root];
  for (const uci of moves) {
    const next = tree.nodes[ids[ids.length - 1]].children.find((id) => tree.nodes[id].move!.uci === uci);
    if (!next) return null;
    ids.push(next);
  }
  return ids;
}

/** The weak moves of a reviewed game by their nodes. */
export function weakMoves(review: GameReview, ids: string[]): Record<string, Verdict> {
  return Object.fromEntries(review.moves.flatMap(({ ply, loss, better }) => {
    const verdict = verdictOf(loss, !better);
    return verdict === 'best' || verdict === 'good' ? [] : [[ids[ply], verdict]];
  }));
}
