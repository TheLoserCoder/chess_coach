import type { MistakeKind, Phase } from './mistakes';

/** What server/stats.mjs answers. */

/** One judged move of the player. */
export interface MoveRow {
  id: number;
  gameId: string;
  at: string;
  opponent: string;
  fen: string;
  uci: string;
  san: string;
  loss: number;
  kind: MistakeKind | null;
  /** What exactly happened, for kinds with several causes. */
  detail: string | null;
  phase: Phase;
  best: string;
  bestLine: string;
  replyLine: string;
}

export interface Summary {
  games: number;
  moves: number;
  mistakes: number;
  /** Mistakes per 100 moves. */
  rate: number;
  blunders: number;
  missed: number;
  tempo: number;
  position: number;
  /** Mistakes of opponents, and how many of them the player used. */
  chances: number;
  chancesUsed: number;
}

export interface Pattern {
  kind: MistakeKind;
  count: number;
  /** Mistakes of this kind per 100 moves in the older and newer half of the games. */
  before: number;
  now: number;
  /** How many of these mistakes the player has solved as tasks. */
  solved: number;
  examples: MoveRow[];
}

export interface Group extends Summary {
  key: string;
  at: string;
  /** These come with single games only. */
  side?: 'white' | 'black';
  opponent?: string;
}

export interface Report {
  total: Summary;
  assisted: number;
  /** Most costly kinds first. */
  patterns: Pattern[];
  /** The same wrong move in the same position, more than once. */
  habits: { count: number; example: MoveRow }[];
  phases: (Summary & { key: Phase })[];
  groups?: Group[];
}

export type StatsQuery = Partial<Record<'from' | 'to' | 'source' | 'color' | 'phase' | 'kind' | 'game' | 'opening' | 'by', string>>;

/** Fewer games than this say little about habits. */
export const ENOUGH_GAMES = 10;
