import { Chess, type Square } from 'chess.js';

export const START_FEN = new Chess().fen();

export interface MoveInput {
  from: string;
  to: string;
  promotion?: string;
}

export interface TreeNode {
  id: string;
  parent: string | null;
  children: string[];
  fen: string;
  /** Missing only on the root. */
  move?: { san: string; uci: string; from: string; to: string };
}

/** A game with branches. The first child of a node is its main continuation. */
export interface GameTree {
  nodes: Record<string, TreeNode>;
  root: string;
  current: string;
  nextId: number;
}

export function createTree(fen: string = START_FEN): GameTree {
  const normal = new Chess(fen).fen();
  return {
    nodes: { n0: { id: 'n0', parent: null, children: [], fen: normal } },
    root: 'n0',
    current: 'n0',
    nextId: 1,
  };
}

export const currentNode = (tree: GameTree): TreeNode => tree.nodes[tree.current];

/** Plays a move (squares or SAN) from the current node, reusing an existing branch. Null if the move is illegal. */
export function playMove(tree: GameTree, input: MoveInput | string): GameTree | null {
  const node = currentNode(tree);
  const chess = new Chess(node.fen);
  let move;
  try {
    move = chess.move(input);
  } catch {
    return null;
  }
  const uci = move.from + move.to + (move.promotion ?? '');
  const known = node.children.find((id) => tree.nodes[id].move?.uci === uci);
  if (known) return { ...tree, current: known };
  const id = `n${tree.nextId}`;
  return {
    ...tree,
    nextId: tree.nextId + 1,
    current: id,
    nodes: {
      ...tree.nodes,
      [node.id]: { ...node, children: [...node.children, id] },
      [id]: {
        id,
        parent: node.id,
        children: [],
        fen: chess.fen(),
        move: { san: move.san, uci, from: move.from, to: move.to },
      },
    },
  };
}

export const goTo = (tree: GameTree, id: string): GameTree =>
  tree.nodes[id] ? { ...tree, current: id } : tree;

export const goBack = (tree: GameTree): GameTree => goTo(tree, currentNode(tree).parent ?? tree.current);

export const goForward = (tree: GameTree): GameTree =>
  goTo(tree, currentNode(tree).children[0] ?? tree.current);

export function goToEnd(tree: GameTree): GameTree {
  let id = tree.current;
  while (tree.nodes[id].children[0]) id = tree.nodes[id].children[0];
  return goTo(tree, id);
}

/** Removes the node with everything after it and steps back to its parent. */
export function removeBranch(tree: GameTree, id: string): GameTree {
  const node = tree.nodes[id];
  if (!node?.parent) return tree;
  const doomed = new Set<string>();
  const queue = [id];
  for (let next = queue.pop(); next; next = queue.pop()) {
    doomed.add(next);
    queue.push(...tree.nodes[next].children);
  }
  const nodes = Object.fromEntries(Object.entries(tree.nodes).filter(([key]) => !doomed.has(key)));
  const parent = nodes[node.parent];
  nodes[parent.id] = { ...parent, children: parent.children.filter((child) => child !== id) };
  return { ...tree, nodes, current: doomed.has(tree.current) ? parent.id : tree.current };
}

/** Takes the last move back: the branch is dropped only if nothing was played after it. */
export function takeBack(tree: GameTree): GameTree {
  const node = currentNode(tree);
  return node.children.length ? goBack(tree) : removeBranch(tree, node.id);
}

/** Makes the line that runs through `id` the main one. */
export function promoteLine(tree: GameTree, id: string): GameTree {
  const nodes = { ...tree.nodes };
  for (let node = nodes[id]; node?.parent; node = nodes[node.parent]) {
    const parent = nodes[node.parent];
    const own = node.id;
    nodes[parent.id] = { ...parent, children: [own, ...parent.children.filter((c) => c !== own)] };
  }
  return { ...tree, nodes };
}

export function moveLabel(tree: GameTree, id: string, forceNumber: boolean): string {
  const node = tree.nodes[id];
  if (!node.parent) return '';
  const [, turn, , , , full] = tree.nodes[node.parent].fen.split(' ');
  if (turn === 'w') return `${full}.`;
  return forceNumber ? `${full}...` : '';
}

export function toPgn(tree: GameTree): string {
  const line = (id: string, force: boolean): string => {
    const node = tree.nodes[id];
    const [main, ...rest] = node.children;
    if (!main) return '';
    const text = (child: string, needNumber: boolean) => {
      const label = moveLabel(tree, child, needNumber);
      return (label ? label + ' ' : '') + tree.nodes[child].move!.san;
    };
    const parts = [text(main, force)];
    for (const side of rest) {
      const tail = line(side, false);
      parts.push(`(${text(side, true)}${tail ? ' ' + tail : ''})`);
    }
    const tail = line(main, rest.length > 0);
    if (tail) parts.push(tail);
    return parts.join(' ');
  };
  const fen = tree.nodes[tree.root].fen;
  const head = fen === START_FEN ? '' : `[SetUp "1"]\n[FEN "${fen}"]\n\n`;
  return head + [line(tree.root, true), '*'].filter(Boolean).join(' ');
}

/** Reads a FEN or a PGN (its main line). Throws a readable error when the text is neither. */
export function parseGame(text: string): GameTree {
  const source = text.trim();
  if (!source) throw new Error('Вставьте FEN или PGN.');
  if (/^([1-8pnbrqkPNBRQK]+\/){7}/.test(source)) {
    try {
      return createTree(source);
    } catch {
      throw new Error('Это похоже на FEN, но позиция невозможна.');
    }
  }
  const chess = new Chess();
  try {
    chess.loadPgn(source);
  } catch {
    throw new Error('Не получилось прочитать PGN. Проверьте, что он скопирован целиком.');
  }
  const moves = chess.history({ verbose: true });
  if (!moves.length) throw new Error('В этом тексте нет ходов.');
  let tree = createTree(moves[0].before);
  for (const { from, to, promotion } of moves) tree = playMove(tree, { from, to, promotion })!;
  return goTo(tree, tree.root);
}

export function legalDests(fen: string): Map<string, string[]> {
  const dests = new Map<string, string[]>();
  for (const move of new Chess(fen).moves({ verbose: true })) {
    const list = dests.get(move.from) ?? [];
    if (!list.includes(move.to)) list.push(move.to);
    dests.set(move.from, list);
  }
  return dests;
}

export function needsPromotion(fen: string, from: string, to: string): boolean {
  const piece = new Chess(fen).get(from as Square);
  return piece?.type === 'p' && (to[1] === '8' || to[1] === '1');
}

export type Outcome = 'checkmate' | 'stalemate' | 'draw' | null;

export function outcome(fen: string): Outcome {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isStalemate()) return 'stalemate';
  return chess.isInsufficientMaterial() || chess.isDrawByFiftyMoves() ? 'draw' : null;
}
