import type { GameTree } from './tree';

/** A game played apart from the one on the screen, put away to go on with later. */
export interface KeptBranch {
  id: string;
  /** The screen it grew from. */
  title: string;
  /** The side Claude played. */
  side: 'white' | 'black' | null;
  orientation: 'white' | 'black';
  at: number;
  tree: GameTree;
}

/** The oldest ones make room for new ones. */
const KEPT = 30;

/**
 * Adds a branch to the kept ones, the last one first. A single move that was only looked at is not worth keeping,
 * unless it was played against Claude.
 */
export function keepBranch(kept: KeptBranch[], branch: KeptBranch): KeptBranch[] {
  const moves = Object.keys(branch.tree.nodes).length - 1;
  const known = kept.find(({ id }) => id === branch.id);
  if (moves < (branch.side ? 1 : 2)) return kept;
  return [{ ...branch, title: known?.title ?? branch.title }, ...kept.filter((other) => other !== known)].slice(0, KEPT);
}

/** The moves of the line that was open, from the start of the branch. */
export function movesOf({ nodes, current }: GameTree): string[] {
  const moves = [];
  for (let node = nodes[current]; node.parent; node = nodes[node.parent]) moves.unshift(node.move!.san);
  return moves;
}
