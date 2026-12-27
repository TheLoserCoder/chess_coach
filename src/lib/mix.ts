import type { Course, Lesson, LineStep, PuzzleStep, Step, StepProgress } from './course';
import { allLessons, isDrill, type ProgressMap } from './lesson';

/**
 * Random repetition. `weak`: what was answered with mistakes. `old`: what has not been repeated for long.
 * `mix`: both and the rest, from all courses. `any`: everything the player has met, with equal chances.
 */
export const KINDS = ['weak', 'old', 'mix', 'any'] as const;
export type MixKind = (typeof KINDS)[number];

/** A task of a repetition. The steps are kept by id, because a course may change until the repetition goes on. */
export interface Pick {
  course: string;
  step: string;
}
export interface Candidate extends Pick {
  row: StepProgress;
}

/** So many tasks make one repetition, and with fewer there is nothing to mix. */
export const MIX = 10;
export const FEWEST = 3;
/** So many of them may be mistakes from the player's own games. */
export const FROM_GAMES = 3;
/** Under this name, which no course can have, stand the mistakes from games; the step is the number of the move. */
export const GAMES = '~games';
/** Runs of a random repetition are kept under this lesson: they must not look like work on the lesson itself. */
export const MIXED = '~mix';

const DAY = 86_400_000;
const LONG_AGO = 14 * DAY;
/** Mistakes are forgotten after this many clean runs in a row: the lesson itself takes three, the others come days later. */
const FORGOTTEN = 5;

export const keyOf = ({ course, step }: Pick): string => `${course}/${step}`;
export const isWeak = ({ mistakes, failed, streak }: StepProgress): boolean => mistakes > 0 || (failed > 0 && streak < FORGOTTEN);
export const isOld = ({ done, due, at }: StepProgress, now: number): boolean => (!!done && due <= now) || now - at > LONG_AGO;

/** The drills the player has tried. */
export const triedIn = (course: Course, progress: ProgressMap): Candidate[] => {
  const steps = new Set(allLessons(course).flatMap((lesson) => lesson.steps.filter((step) => isDrill(step) && progress[step.id]?.tries).map(({ id }) => id)));
  return [...steps].map((step) => ({ course: course.id, step, row: progress[step] }));
};

/** The tasks a kind of repetition chooses from. */
export function poolOf(kind: MixKind, all: Candidate[], now = Date.now()): Candidate[] {
  if (kind === 'weak') return all.filter(({ row }) => isWeak(row));
  if (kind === 'old') return all.filter(({ row }) => isOld(row, now));
  return all;
}

/** How likely a task is to be chosen, compared with the others. */
function weightOf(kind: MixKind, { row }: Candidate, now: number): number {
  const weak = isWeak(row) ? 1 + Math.min(row.failed, 5) + (row.mistakes ? 2 : 0) : 0;
  if (kind === 'weak') return weak;
  if (kind === 'old') return 1 + (now - row.at) / DAY;
  return kind === 'mix' ? 1 + weak + (isOld(row, now) ? 3 : 0) : 1;
}

/**
 * A random set, what needs it most first in chance, not in order. Every task taken from a course halves the chances
 * of the others from it, so that one large course does not push out the rest.
 */
export function choose(kind: MixKind, all: Candidate[], size: number, now = Date.now(), random = Math.random): Pick[] {
  const rest = poolOf(kind, all, now).map((item) => ({ item, weight: weightOf(kind, item, now) }));
  const chosen: Pick[] = [];
  while (chosen.length < size && rest.length) {
    let left = random() * rest.reduce((sum, { weight }) => sum + weight, 0);
    const at = rest.findIndex(({ weight }) => (left -= weight) < 0);
    const [{ item }] = rest.splice(at < 0 ? rest.length - 1 : at, 1);
    chosen.push({ course: item.course, step: item.step });
    for (const other of rest) if (other.item.course === item.course) other.weight /= 2;
  }
  return chosen;
}

export function shuffle<T>(list: T[], random = Math.random): T[] {
  const mixed = [...list];
  for (let i = mixed.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  return mixed;
}

/** The kind the start screen offers: `turn`, from 0 to 1, chooses among those there is enough for; a mix comes more seldom. */
export function kindFor(turn: number, sizes: Record<'weak' | 'old' | 'mix', number>): MixKind | undefined {
  const chances = ([['weak', 2], ['old', 2], ['mix', 1]] as const).filter(([kind]) => sizes[kind] >= FEWEST);
  let left = turn * chances.reduce((sum, [, chance]) => sum + chance, 0);
  return chances.find(([, chance]) => (left -= chance) < 0)?.[0] ?? chances.at(-1)?.[0];
}

/** Clean runs in a row that a step needs to count as learnt. */
export const repeatOf = (step: Step): number => (step.type === 'line' ? step.repeat ?? 3 : 1);

export type DrillStep = LineStep | PuzzleStep;
/** The drills of a lesson the player has tried: these are repeated at random after it. */
export const mixedOf = (steps: Step[], progress: ProgressMap): DrillStep[] =>
  steps.filter((step): step is DrillStep => isDrill(step) && !!progress[step.id]?.tries);

/** With two lines or more the runs of one line do not follow each other, they wait for the mixed repetition. */
export const isSpread = (steps: Step[]): boolean => steps.filter((step) => step.type === 'line' && step.play).length > 1;

/**
 * The runs that are left in a lesson, in random order: every task as often as it needs to be learnt, once if it is.
 * They go in rounds, so that the same line does not come twice in a row while there is another one.
 */
export function roundsOf(course: string, steps: DrillStep[], progress: ProgressMap, random = Math.random): Pick[] {
  const left = steps.map((step) => ({ pick: { course, step: step.id }, runs: Math.max(1, repeatOf(step) - (progress[step.id]?.streak ?? 0)) }));
  const queue: Pick[] = [];
  for (let round = 0; left.some(({ runs }) => runs > round); round++) {
    const next = shuffle(left.filter(({ runs }) => runs > round).map(({ pick }) => pick), random);
    if (next.length > 1 && next[0].step === queue.at(-1)?.step) next.push(next.shift()!);
    queue.push(...next);
  }
  return queue;
}

/** After a run of the task at `at`: puts it back among the later ones until it stands there `needed` times. */
export function comeBack(queue: Pick[], at: number, needed: number, random = Math.random): Pick[] {
  const next = [...queue];
  const task = queue[at];
  const waiting = queue.slice(at + 1).filter((other) => keyOf(other) === keyOf(task)).length;
  for (let i = waiting; i < needed; i++) {
    // Two others come before it, if there are any.
    const from = Math.min(at + 3, next.length);
    next.splice(from + Math.floor(random() * (next.length - from + 1)), 0, task);
  }
  return next;
}

/** A task with everything the board needs. */
export interface MixItem {
  course: Course;
  lesson: Lesson;
  step: DrillStep;
}

export function itemOf(course: Course, id: string): MixItem | undefined {
  for (const lesson of allLessons(course)) {
    const step = lesson.steps.find((step) => step.id === id);
    if (step && (step.type === 'line' || step.type === 'puzzle') && isDrill(step)) return { course, lesson, step };
  }
  return undefined;
}
