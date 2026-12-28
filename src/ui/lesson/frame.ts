import type { ReactNode } from 'react';
import type { Course, Lesson, Shape, StepProgress } from '../../lib/course';
import type { BoardArrow, BoardMark } from '../Arrows';
import { play, soundOf } from '../sound';
import type { Settings } from '../storage';
import { outcome } from '../../lib/tree';

export interface Aids {
  /** Words about the next move, or its piece when there are no words. */
  hints: boolean;
  /** The arrow of the next move. */
  arrows: boolean;
}

/** What the lesson gives to the step on the screen. */
export interface Frame {
  course: Course;
  /** Tells the board which step it is on. */
  scene: string;
  /** The button that shows and hides the evaluation bar. */
  barButton: ReactNode;
  lesson: Lesson;
  /** A test: one run from memory, no words about the line and nothing that gives the answer away. */
  exam?: boolean;
  /** Help the player has turned on in an exam. A line passed with a shown piece or move is not a clean one. */
  aids?: Aids & { toggle: (key: keyof Aids) => void };
  /** A random repetition: a line starts from memory, has one run at a time and comes back later after a mistake. */
  mixed?: boolean;
  /** The lesson has several lines: the clean runs a line still needs come after the lesson, in random order. */
  spread?: boolean;
  /** Where a task of a repetition is from. */
  from?: string;
  /** Any move that is good enough solves the puzzle: it is a mistake from a game and not a studied position. */
  anyGood?: boolean;
  settings: Settings;
  change: (part: Partial<Settings>) => void;
  /** The header of the panel. It shows the name of the step when it is `titled`. */
  header: (name?: ReactNode) => ReactNode;
  /** The cross that closes the lesson. */
  exit: ReactNode;
  /** The list next to the board has the name of the lesson, so the header has that of the step and the body does not repeat it. */
  titled?: boolean;
  /** The footer with the step's own main button; «Дальше» is the main one when there is none and the step is done. */
  footer: (action?: ReactNode) => ReactNode;
  progress?: StepProgress;
  /** Where the player was in this step when the lesson was left. Read it once, when the step opens. */
  spot?: unknown;
  /** Remembers the place in the step, so that a closed window opens on it again. */
  keep: (spot?: unknown) => void;
  /** Records one run of the step. */
  save: (mistakes: number, repeat?: number) => Promise<StepProgress | undefined>;
}

export function sound(move: { san: string; fen: string }, own = true) {
  play(soundOf(move.san, outcome(move.fen), !own));
}

export const squares = (uci?: string): [string, string] | undefined => (uci ? [uci.slice(0, 2), uci.slice(2, 4)] : undefined);

export function drawing(shapes: Shape[] = []): { arrows: BoardArrow[]; marks: BoardMark[] } {
  return {
    arrows: shapes.flatMap(({ from, to, color = 'good', label }) => (to ? [{ uci: from + to, tone: color, main: color === 'good', label }] : [])),
    marks: shapes.flatMap(({ from, to, color = 'good' }) => (to ? [] : [{ square: from, tone: color }])),
  };
}
