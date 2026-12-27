import type { Course, Lesson } from './course';
import { allLessons, shareDone, type ProgressMap } from './lesson';

export type PartKind = 'opening' | 'strategy' | 'tactics' | 'endgame' | 'game' | 'play' | 'puzzles' | 'mistakes';

/** A lesson of a course, or only some of its steps. */
interface LessonPart {
  kind: Exclude<PartKind, 'puzzles' | 'mistakes'>;
  course: string;
  lesson: string;
  steps?: string[];
}
/** Puzzles from the library on one theme, chosen for the player's rating. */
interface PuzzlePart {
  kind: 'puzzles';
  title: string;
  /** As Lichess names it: `fork`, `pin`. */
  theme: string;
  count: number;
}

/** One day of the plan in content/days.json: a few parts about one subject. */
export interface Day {
  /** The progress of the day hangs on it. */
  id: string;
  title: string;
  text: string;
  /** Days that follow each other and have the same stage stand under one heading. */
  stage: string;
  parts: (LessonPart | PuzzlePart)[];
}

/** The progress of days is kept next to that of courses, under this name. The step of a finished day is its id. */
export const DAYS = '~days';
export const puzzleStep = (day: string, theme: string) => `${day}/${theme}`;
export const mistakeStep = (day: string) => `${day}/mistakes`;
/** So many of the player's own mistakes end a day. */
export const OWN_MISTAKES = 3;

export interface OpenLessons {
  course: Course;
  progress: ProgressMap;
  /** Only the outline is here, the lessons are still to be loaded. */
  absent?: boolean;
}

export interface PartState {
  /** Tells the parts of one day apart. */
  key: string;
  kind: PartKind;
  title: string;
  /** Finished steps and all, or solved puzzles and all. */
  have: number;
  need: number;
  /** When it was last worked on; 0 for never. */
  at: number;
  open?: { course: Course; lesson: Lesson; steps?: string[] };
  theme?: string;
  /** Its module must be loaded first. */
  load?: boolean;
}

export interface DayState {
  day: Day;
  /** From 1. */
  number: number;
  parts: PartState[];
  done: boolean;
  /** When the last part was finished. */
  finished?: number;
  /** Whether that is written down already. */
  kept: boolean;
}

export const partDone = ({ have, need }: PartState): boolean => have >= need;
export const lessonKey = (course: string, lesson: string) => `${course}/${lesson}`;

/** The steps of a lesson that belong to a part of a day. */
export const stepsOf = (lesson: Lesson, only?: string[]) => (only ? lesson.steps.filter((step) => only.includes(step.id)) : lesson.steps);

function solved(rows: ProgressMap, step: string, need: number) {
  const row = rows[step];
  return { have: row?.done ? need : Math.min(row?.tries ?? 0, need), need, at: row?.at ?? 0 };
}

/**
 * The plan with the player's progress. Lessons that were removed or are not in this version of the trainer are left out.
 * `mistakes` is how many of the player's own mistakes are due: they close the day.
 */
export function planOf(days: Day[], courses: OpenLessons[], rows: ProgressMap, mistakes: number): DayState[] {
  const known = new Map(courses.map((open) => [open.course.id, { ...open, lessons: new Map(allLessons(open.course).map((lesson) => [lesson.id, lesson])) }]));
  return days.map((day, i) => {
    const parts = day.parts.flatMap((part): PartState[] => {
      if (part.kind === 'puzzles') return [{ key: part.theme, kind: part.kind, title: part.title, theme: part.theme, ...solved(rows, puzzleStep(day.id, part.theme), part.count) }];
      const open = known.get(part.course);
      const lesson = open?.lessons.get(part.lesson);
      if (!open || !lesson) return [];
      const steps = stepsOf(lesson, part.steps);
      return [{
        key: lessonKey(part.course, part.lesson),
        kind: part.kind,
        title: lesson.title,
        have: Math.round(shareDone(steps, open.progress) * steps.length),
        need: steps.length,
        at: Math.max(0, ...steps.map((step) => open.progress[step.id]?.at ?? 0)),
        open: { course: open.course, lesson, steps: part.steps },
        load: open.absent,
      }];
    });
    const own = solved(rows, mistakeStep(day.id), OWN_MISTAKES);
    const row = rows[day.id];
    // The day is not reopened by mistakes that come later.
    if (own.at || (mistakes && !row)) parts.push({ key: 'mistakes', kind: 'mistakes', title: 'Свои ошибки', ...own, need: Math.min(OWN_MISTAKES, own.have + mistakes) });
    const done = !!row || parts.every(partDone);
    return { day, number: i + 1, parts, done, kept: !!row, finished: done ? (row?.at ?? Math.max(0, ...parts.map(({ at }) => at))) : undefined };
  });
}

/**
 * The lesson of today: the first unfinished day. A day finished today stays until the next one is begun, so that
 * the player sees that it is done. Without the internet a day whose modules are not loaded waits for its turn.
 */
export function todayOf(plan: DayState[], now = Date.now(), online = true): { state?: DayState; next?: DayState } {
  const left = plan.filter(({ done }) => !done);
  const next = (online ? undefined : left.find(({ parts }) => !parts.some((part) => part.load && !partDone(part)))) ?? left[0];
  const last = plan.reduce<DayState | undefined>((best, state) => ((state.finished ?? 0) > (best?.finished ?? 0) ? state : best), undefined);
  const fresh = last && last.finished! >= new Date(now).setHours(0, 0, 0, 0);
  const begun = fresh && next?.parts.some(({ at }) => at > last.finished!);
  return fresh && !begun ? { state: last, next } : { state: next };
}

/** The part to do after this one: what is left behind it, then what was skipped before it. */
export function partAfter({ parts }: DayState, key?: string): PartState | undefined {
  const at = parts.findIndex((part) => part.key === key);
  return [...parts.slice(at + 1), ...parts.slice(0, Math.max(at, 0))].find((part) => !partDone(part));
}
