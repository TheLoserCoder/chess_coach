import { moveSquares } from './maia';
import { positionKey } from './mistakes';
import { createTree, goTo, playMove, type GameTree } from './tree';

/** One line of a game, short enough for an address: where it starts, its moves and how many of them are on the board. */
export interface Line {
  start: string;
  /** In UCI. */
  moves: string[];
  at: number;
}

/** The line through the current move, with the main continuation after it. */
export function lineOf(tree: GameTree): Line {
  const moves: string[] = [];
  for (let node = tree.nodes[tree.current]; node.parent; node = tree.nodes[node.parent]) moves.unshift(node.move!.uci);
  const at = moves.length;
  for (let id = tree.nodes[tree.current].children[0]; id; id = tree.nodes[id].children[0]) moves.push(tree.nodes[id].move!.uci);
  return { start: tree.nodes[tree.root].fen, moves, at };
}

/** Null when the start or a move is impossible. */
export function treeOf({ start, moves, at }: Line): GameTree | null {
  let tree: GameTree;
  try {
    tree = createTree(start);
  } catch {
    return null;
  }
  let current = tree.root;
  for (const [i, uci] of moves.entries()) {
    const next = playMove(tree, moveSquares(uci));
    if (!next) return null;
    tree = next;
    if (i + 1 === at) current = tree.current;
  }
  return goTo(tree, current);
}

/** Puts the moves of `lead` that bring its start about before `line`. Null when `lead` never comes to that position. */
export function joinLines(lead: Line, line: Line): Line | null {
  const end = treeOf({ ...lead, at: lead.moves.length });
  if (!end) return null;
  const start = positionKey(line.start);
  let count = lead.moves.length;
  for (let id: string | null = end.current; id; id = end.nodes[id].parent, count--) {
    if (positionKey(end.nodes[id].fen) === start) return { start: lead.start, moves: [...lead.moves.slice(0, count), ...line.moves], at: count + line.at };
  }
  return null;
}

/** The address of the sandbox with this game in it. */
export const sandboxHref = ({ start, moves, at }: Line, side: 'white' | 'black') =>
  `#/sandbox?${new URLSearchParams({ fen: start, ...(moves.length && { moves: moves.join(' ') }), ...(at < moves.length && { at: String(at) }), side })}`;

export function readLine(query: URLSearchParams): Line | undefined {
  const start = query.get('fen');
  if (!start) return;
  const moves = query.get('moves')?.split(' ').filter(Boolean) ?? [];
  return { start, moves, at: query.has('at') ? Number(query.get('at')) : moves.length };
}
