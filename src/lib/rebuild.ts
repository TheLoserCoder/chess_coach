import { Chess } from 'chess.js';
import { positionKey } from './mistakes';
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
  const start = new Chess().fen();
  let tree = createTree(moves[0] && moves[0].fen.split(' ')[1] === 'w' ? moves[0].fen : start);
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
