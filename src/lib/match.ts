import type { Side } from './course';
import { positionKey } from './mistakes';
import { createTree, currentNode, outcome, type GameTree } from './tree';

/** Minutes for the whole game and seconds added after every move. */
export interface Control {
  minutes: number;
  increment: number;
}

export type Ending = 'checkmate' | 'stalemate' | 'draw' | 'time' | 'resign';
export type Result = '1-0' | '0-1' | '1/2-1/2';

/** A whole game against Maia, from the first move to the result, without help. */
export interface Match {
  id: string;
  /** Null for a game without clocks. */
  control: Control | null;
  /** The player's side. */
  side: Side;
  rating: number;
  tree: GameTree;
  /** Milliseconds left at the start of the current move. */
  left: Record<Side, number>;
  end: { by: Ending; result: Result } | null;
  /** The game was opened in the sandbox since the player's last move, so the next one is not only their own. */
  helped?: boolean;
}

export const CONTROLS: Control[] = [
  { minutes: 1, increment: 0 },
  { minutes: 2, increment: 1 },
  { minutes: 3, increment: 2 },
  { minutes: 5, increment: 0 },
  { minutes: 10, increment: 0 },
  { minutes: 15, increment: 10 },
  { minutes: 30, increment: 0 },
];

export const nameOf = ({ minutes, increment }: Control): string => `${minutes}+${increment}`;

/** The usual names, by the length of a game of 40 moves. */
export function paceOf({ minutes, increment }: Control): string {
  const total = minutes * 60 + increment * 40;
  return total < 180 ? 'Пуля' : total < 480 ? 'Блиц' : total < 1500 ? 'Рапид' : 'Классика';
}

export const other = (side: Side): Side => (side === 'white' ? 'black' : 'white');

export function newMatch(id: string, control: Control | null, side: Side, rating: number): Match {
  const time = (control?.minutes ?? 0) * 60_000;
  return { id, control, side, rating, tree: createTree(), left: { white: time, black: time }, end: null };
}

/** Positions from the start of the game to the current one. */
export function pathOf(tree: GameTree): string[] {
  const path = [];
  for (let id: string | null = tree.current; id; id = tree.nodes[id].parent) path.unshift(tree.nodes[id].fen);
  return path;
}

export const winFor = (side: Side): Result => (side === 'white' ? '1-0' : '0-1');

/** How the game ended on the board, if it did. Unlike analysis, a game also ends when a position comes for the third time. */
export function endOf(tree: GameTree): Match['end'] {
  const { fen } = currentNode(tree);
  const by = outcome(fen);
  if (by === 'checkmate') return { by, result: winFor(fen.split(' ')[1] === 'w' ? 'black' : 'white') };
  if (by) return { by, result: '1/2-1/2' };
  const key = positionKey(fen);
  return pathOf(tree).filter((item) => positionKey(item) === key).length >= 3 ? { by: 'draw', result: '1/2-1/2' } : null;
}

/** The clocks start once both sides have made a move, so that nobody pays for opening the board. */
export const isTicking = (match: Match): boolean => !!match.control && !match.end && pathOf(match.tree).length > 2;

/** The side to move has no time left. It is a draw if the other one has nothing to mate with. */
export function flagged(match: Match, loser: Side): Match {
  const rival = other(loser);
  const men = currentNode(match.tree).fen.split(' ')[0].replace(rival === 'white' ? /[^A-Z]/g : /[^a-z]/g, '').toLowerCase();
  const enough = /[pqr]/.test(men) || men.length > 2;
  return { ...match, left: { ...match.left, [loser]: 0 }, end: { by: 'time', result: enough ? winFor(rival) : '1/2-1/2' } };
}

/** The match after a move that took `spent` milliseconds. */
export function afterMove(match: Match, tree: GameTree, mover: Side, spent: number): Match {
  const left = isTicking(match) ? { ...match.left, [mover]: match.left[mover] - spent + match.control!.increment * 1000 } : match.left;
  return { ...match, tree, left, end: endOf(tree) };
}

/** How long Maia thinks: the opening goes quickly, later moves take a share of the clock like a person's do. */
export function thinkTime(match: Match, random = Math.random()): number {
  const ply = pathOf(match.tree).length - 1;
  if (!match.control || ply < 2) return 500 + random * 700;
  const { minutes, increment } = match.control;
  const usual = ((minutes * 60_000) / 45 + increment * 700) * (ply < 12 ? 0.3 : 1) * (0.3 + 1.2 * random);
  return Math.max(250, Math.min(usual, 10_000, match.left[other(match.side)] / 12));
}

/** Tenths matter only at the end. */
export function clockText(ms: number): string {
  const time = Math.max(0, ms);
  if (time < 10_000) return `0:0${(Math.floor(time / 100) / 10).toFixed(1).replace('.', ',')}`;
  const seconds = Math.ceil(time / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
