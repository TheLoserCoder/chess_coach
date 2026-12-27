import type { GameReview } from '../lib/game-review';
import type { Bookmark } from '../lib/bookmark';
import type { Course, CourseSummary, Removed, StepProgress } from '../lib/course';
import type { Day } from '../lib/day';
import type { MistakeKind } from '../lib/mistakes';
import type { Answers } from '../lib/opponent';
import type { OwnPieces } from './look';
import type { MoveRow, Report, StatsQuery } from '../lib/report';

export type TrainingMove = Pick<MoveRow, 'id' | 'gameId' | 'fen' | 'uci' | 'san' | 'loss' | 'kind' | 'best' | 'bestLine' | 'replyLine'>;

/** A game from the offline library. */
export interface LibraryGame {
  id: string;
  opening: string;
  white: number;
  black: number;
  result: string;
  date: string;
  plies: number;
  moves: string;
  url: string;
}

export interface StoredGame {
  id: string;
  playedAt: string;
  side: 'white' | 'black';
  opponent: string;
  result: string;
  clock: string | null;
  mistakes: number;
  pending: number;
}

/** A puzzle from the offline library. The solution starts with the player's move. */
export interface LibraryPuzzle {
  id: string;
  /** Missing for puzzles the engine found. */
  rating?: number;
  fen: string;
  side: 'white' | 'black';
  solution: string[];
  openings: string[];
  url: string;
}

export interface PuzzleRuns {
  total: number;
  solved: number;
  rating: number;
}

/** A module of the catalog that is not on this computer. */
export interface MissingCourse {
  course: Course;
  /** Bytes to load, together with the games and puzzles it needs. */
  size: number;
  /** It was made for a newer trainer. */
  tooNew: boolean;
}

/** What people played in a position, from the offline library. */
export interface PositionStats {
  opening: { eco: string; name: string } | null;
  games: number;
  moves: { san: string; uci: string; games: number; white: number; draws: number; black: number; share: number }[];
}

/** The trainer itself. `here` is true on the computer it runs on. */
export interface AppInfo {
  here: boolean;
  network: boolean;
  addresses: string[];
}

export const SILENT = 'Сервер тренажёра не отвечает';

/** The trainer has answered and does not accept the request. */
export class Refused extends Error {}

export async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/${path}`, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => {
    // The browser's own words are in English and say nothing to the player.
    throw new Error(SILENT);
  });
  const data = await response.json().catch(() => ({ error: SILENT }));
  if (!response.ok) throw new (response.status >= 400 && response.status < 500 && data.error !== SILENT ? Refused : Error)(data.error);
  return data;
}

/** What agents read about the trainer: the short prompt or the whole guide. */
export async function agentText(part: 'prompt' | 'all'): Promise<string> {
  const response = await fetch(`/api/guide/${part}`).catch(() => null);
  if (!response?.ok) throw new Error(SILENT);
  return response.text();
}

export const api = {
  app: () => call<AppInfo>('app'),
  setNetwork: (on: boolean) => call<AppInfo>('app/network', { on }),
  stopApp: () => call('app/stop', {}),
  /** The latest games from a site, or games from a PGN text. */
  importGames: (from: { nick: string; site?: string; pgn?: string }) => call<{ found: number; added: number; skipped: number }>('games/import', from),
  games: () => call<StoredGame[]>('games'),
  gameMoves: (id: string) => call<{ fen: string; uci: string }[]>(`game?id=${encodeURIComponent(id)}`),
  /** Every move of a game judged by the engine. */
  reviewGame: (pgn: string) => call<GameReview>('games/review', { pgn }),
  progress: () => call<{ total: number; done: number }>('progress'),
  stats: (query: StatsQuery = {}) => call<Report>(`stats?${new URLSearchParams(query)}`),
  moves: (query: StatsQuery & { limit?: string }) => call<{ total: number; moves: MoveRow[] }>(`moves?${new URLSearchParams(query)}`),
  training: (kind?: MistakeKind) => call<{ left: number; move: TrainingMove | null }>(`training${kind ? `?kind=${kind}` : ''}`),
  /** Different mistakes that are due, in random order. */
  trainingSet: async (count: number) => (await call<{ moves: TrainingMove[] }>(`training?count=${count}`)).moves,
  saveTraining: (id: number, solved: boolean) => call('training', { id, solved }),
  puzzle: (query: Record<string, string>) => call<LibraryPuzzle>(`puzzle?${new URLSearchParams(query)}`),
  puzzleRuns: () => call<PuzzleRuns>('puzzle-runs'),
  savePuzzleRun: (run: { puzzle: string; rating?: number; opening?: string; solved: boolean }) => call<PuzzleRuns>('puzzle-runs', run),
  answers: (keys: string[]) => call<Record<string, Answers>>('answers', { keys }),
  courses: () => call<CourseSummary[]>('courses'),
  days: async () => (await call<{ days: Day[] }>('days')).days,
  installCourse: (id: string) => call(`packages/${encodeURIComponent(id)}/install`, {}),
  importCourse: (course: object) => call<{ name: string; title: string }>('packages/import', course),
  /** Outlines of all courses (no texts, no moves) and the whole progress: one light answer for the lists. */
  shelf: () => call<{ courses: Course[]; missing: MissingCourse[]; progress: StepProgress[]; removed: Removed[] }>('shelf'),
  course: (id: string) => call<Course>(`courses/${encodeURIComponent(id)}`),
  courseProgress: (course?: string) => call<StepProgress[]>(`course-progress${course ? `?course=${encodeURIComponent(course)}` : ''}`),
  saveCourseProgress: (run: { course: string; lesson: string; step: string; mistakes: number; repeat: number; done?: boolean }) =>
    call<StepProgress>('course-progress', run),
  /** Without items the progress of every course is reset. The answer is what `restoreCourseProgress` takes. */
  resetCourseProgress: (items?: { course: string; steps?: string[] }[]) =>
    call<{ rows: StepProgress[] }>('course-progress/reset', items ? { items } : { all: true }),
  restoreCourseProgress: (rows: StepProgress[]) => call('course-progress/restore', { rows }),
  removed: () => call<Removed[]>('course-removed'),
  /** Without a lesson the whole course is meant. */
  saveRemoved: (items: { course: string; lesson?: string }[], removed: boolean) => call('course-removed', { items, removed }),
  categories: () => call<Record<string, string[]>>('course-categories'),
  saveCategories: (course: string, names: string[]) => call('course-categories', { course, names }),
  savePieces: (files: Record<string, string>) => call<OwnPieces>('pieces', { files }),
  removePieces: (id: string) => call('pieces/remove', { id }),
  bookmarks: () => call<Bookmark[]>('bookmarks'),
  saveBookmark: (bookmark: Bookmark) => call('bookmarks', bookmark),
  removeBookmark: (id: string) => call('bookmarks/remove', { id }),
  openings: (q: string) => call<{ eco: string; name: string; games: number; moves: string }[]>(`library/openings?limit=8&q=${encodeURIComponent(q)}`),
  position: (fen: string, band: string) => call<PositionStats>(`library/position?${new URLSearchParams({ fen, band })}`),
  libraryGames: (query: Record<string, string>) => call<LibraryGame[]>(`library/games?${new URLSearchParams(query)}`),
};
