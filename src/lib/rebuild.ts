import { Chess } from 'chess.js';
import { positionKey } from './mistakes';
import { joinLines, lineOf, type Line } from './line';
import { createTree, goTo, playMove, type GameTree } from './tree';

/** The player's own moves of one game, in order. */
export interface OwnMove {
  fen: string;
  uci: string;
}

const input = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

/**
 * Restores a whole game from one side's moves: the opponent's move is the one that
 * leads from the position after a move to the next stored position.
 */
export function rebuildGame(moves: OwnMove[]): GameTree {
  let tree = createTree();
  const first = moves[0] && positionKey(moves[0].fen);
  const usual = new Chess().moves({ verbose: true }).some((move) => positionKey(move.after) === first);
  // Black's first move follows an unseen white one; a game from a lesson starts in the middle.
  if (first && !usual) tree = createTree(moves[0].fen);
  for (const move of moves) {
    const target = positionKey(move.fen);
    if (positionKey(tree.nodes[tree.current].fen) !== target) {
      const chess = new Chess(tree.nodes[tree.current].fen);
      const link = chess.moves({ verbose: true }).find((candidate) => positionKey(candidate.after) === target);
      const linked = link && playMove(tree, input(link.lan));
      // A gap happens after a takeback; the part before it is still a real game.
      if (!linked) break;
      tree = linked;
    }
    tree = playMove(tree, input(move.uci)) ?? tree;
  }
  return goTo(tree, tree.root);
}

/** The game up to one of its positions. Only the position when the game cannot be followed to it. */
export function lineTo(moves: OwnMove[], fen: string): Line {
  const here = { start: fen, moves: [], at: 0 };
  return joinLines(lineOf(rebuildGame(moves)), here) ?? here;
}
