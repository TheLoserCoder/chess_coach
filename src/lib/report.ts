import { MISTAKE, positionKey, type MistakeKind, type Phase } from './mistakes';

/** One of the player's moves as the database keeps it. */
export interface MoveRow {
  id: number;
  gameId: string;
  playedAt: string;
  fen: string;
  uci: string;
  san: string;
  loss: number;
  kind: MistakeKind | null;
  phase: Phase;
  best: string;
  bestLine: string;
  replyLine: string;
  /** How many times in a row the player solved it as a task. */
  solved: number;
}

export interface Pattern {
  kind: MistakeKind;
  count: number;
  /** Mistakes of this kind per 100 moves in the older and newer half of the games. */
  before: number;
  now: number;
  examples: MoveRow[];
  /** How many of these mistakes the player has solved as tasks. */
  solved: number;
}

export interface Habit {
  fen: string;
  san: string;
  count: number;
  example: MoveRow;
}

export interface Report {
  games: number;
  moves: number;
  mistakes: number;
  /** Most costly kinds first. */
  patterns: Pattern[];
  /** The same wrong move in the same position, more than once. */
  habits: Habit[];
  /** Mistakes per 100 moves in each part of the game. */
  phases: { phase: Phase; moves: number; rate: number }[];
}

/** Fewer games than this say little about habits. */
export const ENOUGH_GAMES = 10;

const rate = (count: number, total: number) => (total ? (count / total) * 100 : 0);

/** Keeps the first row of every position. */
const distinct = (rows: MoveRow[]) => [...Map.groupBy(rows, (row) => positionKey(row.fen)).values()].map((list) => list[0]);

export function buildReport(rows: MoveRow[]): Report {
  const mistakes = rows.filter((row) => row.loss >= MISTAKE && row.kind);
  const started = new Map<string, string>();
  for (const row of rows) started.set(row.gameId, row.playedAt);
  const games = [...started].sort((a, b) => a[1].localeCompare(b[1])).map(([id]) => id);
  const newer = new Set(games.slice(Math.floor(games.length / 2)));
  const newerMoves = rows.filter((row) => newer.has(row.gameId)).length;

  const groups = Map.groupBy(mistakes, (row) => row.kind!);
  const cost = (list: MoveRow[]) => list.reduce((sum, row) => sum + row.loss, 0);
  const patterns = [...groups]
    .sort((a, b) => cost(b[1]) - cost(a[1]))
    .map(([kind, list]) => {
      const recent = list.filter((row) => newer.has(row.gameId)).length;
      return {
        kind,
        count: list.length,
        before: rate(list.length - recent, rows.length - newerMoves),
        now: rate(recent, newerMoves),
        solved: list.filter((row) => row.solved > 0).length,
        examples: distinct([...list].sort((a, b) => b.loss - a.loss)).slice(0, 3),
      };
    });

  const habits = [...Map.groupBy(mistakes, (row) => `${positionKey(row.fen)}|${row.uci}`).values()]
    .filter((list) => new Set(list.map((row) => row.gameId)).size > 1)
    .map((list) => ({ fen: list[0].fen, san: list[0].san, count: list.length, example: list[0] }))
    .sort((a, b) => b.count - a.count || b.example.loss - a.example.loss)
    .slice(0, 5);

  const phases = (['opening', 'middlegame', 'endgame'] as const).map((phase) => {
    const moves = rows.filter((row) => row.phase === phase).length;
    return { phase, moves, rate: rate(mistakes.filter((row) => row.phase === phase).length, moves) };
  });
  return { games: games.length, moves: rows.length, mistakes: mistakes.length, patterns, habits, phases };
}
