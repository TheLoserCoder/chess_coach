/** The course format. The server (server/courses.mjs) checks it, docs/agent/lessons.md describes it. */
export type Side = 'white' | 'black';

export interface Shape {
  from: string;
  /** Missing for a marked square. */
  to?: string;
  color?: 'good' | 'other' | 'bad';
  /** One or two characters. */
  label?: string;
}

export interface CourseMove {
  san: string;
  /** Filled in by the server. `fen` is the position after the move. */
  uci: string;
  fen: string;
  comment?: string;
  /** A longer text about this move, Markdown. */
  article?: string;
  shapes?: Shape[];
  hint?: string;
  /** Other good answers (SAN). */
  accept?: string[];
  /** Tempting wrong answers (SAN) and why they are wrong. */
  wrong?: Record<string, string>;
  /** The engine dislikes the move and the course says so openly, as in a gambit. */
  risky?: boolean;
  /** Each one replaces this move. */
  variations?: CourseMove[][];
}

interface StepBase {
  /** Unique in the course and never changes, so progress survives edits. */
  id: string;
  title?: string;
  /** A long line or puzzle, in an outline only: there the steps have no moves. */
  hard?: boolean;
}

export interface TextStep extends StepBase {
  type: 'text';
  /** Markdown. */
  text: string;
  fen?: string;
  orientation?: Side;
  shapes?: Shape[];
}

export interface LineStep extends StepBase {
  type: 'line';
  text?: string;
  fen: string;
  orientation: Side;
  /** The player makes this side's moves; without it the line is only shown. */
  play?: Side;
  /** Runs without mistakes in a row until the line counts as learnt. Always set together with `play`. */
  repeat?: number;
  game?: { white?: string; black?: string; event?: string; year?: number; result?: string; url?: string };
  shapes?: Shape[];
  moves: CourseMove[];
  /** How the game goes on after the last move, with ideas: a tree to walk through once the line has been played. */
  next?: CourseMove[];
  /** How the line ends: who stands better, why and what to do next. */
  outcome?: string;
}

export interface PuzzleStep extends StepBase {
  type: 'puzzle';
  text?: string;
  /** The player is to move. */
  fen: string;
  /** SAN; the player's moves are the even ones, starting with 0. */
  solution: string[];
  hints: string[];
  wrong?: Record<string, string>;
  explain?: string;
  /** The same as in a line. */
  next?: CourseMove[];
  rating?: number;
  source?: string;
}

export interface PlayStep extends StepBase {
  type: 'play';
  text?: string;
  fen: string;
  side: Side;
  /** Maia's rating, 600 to 2600. */
  rating: number;
  goal: string;
}

export type Step = TextStep | LineStep | PuzzleStep | PlayStep;

export interface Lesson {
  id: string;
  title: string;
  summary?: string;
  steps: Step[];
  /** Ids of steps from other lessons that are repeated here, after the own ones. Their progress is shared. */
  uses?: string[];
}

export interface Section {
  id: string;
  title: string;
  kind: 'article' | 'opening' | 'traps' | 'puzzles' | 'offbeat' | 'plans' | 'games' | 'practice';
  /** Whom the section teaches. Without it the side of the course; the other side learns to play against the opening. */
  side?: Side;
  lessons: Lesson[];
}

export interface CheckIssue {
  lesson: string;
  step: string;
  move: string;
  text: string;
}

export interface Course {
  id: string;
  title: string;
  summary: string;
  side: Side | 'both';
  /** The shelf of the lessons page. Without it the app guesses from the tags. */
  group?: 'defences' | 'gambits' | 'ideas' | 'players' | 'endgame';
  /** Related courses share one module: «Сицилианская защита». Each is one of its variants. */
  family?: string;
  /** The short name of the course within its family: «Дракон». */
  variant?: string;
  tags: string[];
  openings: string[];
  sections: Section[];
  /** The position on its card, in an outline only: there the steps have no positions. */
  cover?: string;
  updatedAt?: string;
  /** Result of the last engine check; missing after an edit. */
  check?: { at: string; depth: number; issues: CheckIssue[] };
}

export type CourseSummary = Omit<Course, 'sections' | 'cover' | 'check'> & {
  builtIn: boolean;
  lessons: number;
  steps: number;
  checked: boolean;
};

/** Progress on one step, GET /api/course-progress. */
export interface StepProgress {
  course: string;
  lesson: string;
  step: string;
  done: 0 | 1;
  tries: number;
  /** Mistakes in the last run. */
  mistakes: number;
  /** Runs without mistakes in a row. Compare with `repeat`. */
  streak: number;
  at: number;
  /** When to repeat the step, milliseconds. */
  due: number;
  /** Runs with mistakes, all together. */
  failed: number;
}

/** What the player removed from the lessons. */
export interface Removed {
  course: string;
  /** Empty when the whole course is removed. */
  lesson: string;
  at: number;
}
