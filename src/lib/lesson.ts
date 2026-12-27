import { Chess } from 'chess.js';
import type { Course, CourseMove, Lesson, PuzzleStep, Section, Side, Step, StepProgress } from './course';

export type ProgressMap = Record<string, StepProgress>;
export interface Item {
  lesson: Lesson;
  step: Step;
}

export const sideOf = (fen: string): Side => (fen.split(' ')[1] === 'w' ? 'white' : 'black');

/** Steps the player answers from memory; only these come back for repetition. */
export const isDrill = (step: Step): boolean => step.type === 'puzzle' || (step.type === 'line' && !!step.play);

/** The steps of an outline have neither moves nor solutions. */
const isOutline = (step: Step): boolean => (step.type === 'puzzle' ? !step.solution : step.type === 'line' && !step.moves);

/** Moves the player makes in the step. */
const ownMoves = (step: Step): number => {
  if (step.type === 'puzzle') return Math.ceil(step.solution.length / 2);
  return step.type === 'line' && step.play ? Math.floor((step.moves.length + (sideOf(step.fen) === step.play ? 1 : 0)) / 2) : 0;
};

/** Long enough for the test of hard lines: a puzzle of four moves, a line of eight. */
export const isHard = (step: Step): boolean => step.hard ?? (!isOutline(step) && ownMoves(step) >= (step.type === 'puzzle' ? 4 : 8));

const isDue = (step: Step, progress: ProgressMap, now: number): boolean =>
  isDrill(step) && !!progress[step.id]?.done && progress[step.id].due <= now;

export const allLessons = (course: Course): Lesson[] => course.sections.flatMap((section) => section.lessons);

/** The part to learn: the idea and the main moves. Everything else is for those who want to go deeper. */
export const isCore = (section: Section): boolean => section.kind === 'article' || section.kind === 'opening';

export interface Part {
  side: Course['side'];
  core: boolean;
  sections: Section[];
  lessons: Lesson[];
}

/** The parts of a course, without empty ones: for each side the main one and the rest, the course's own side first. */
export function partsOf(course: Course): Part[] {
  const sideOfSection = (section: Section) => section.side ?? course.side;
  const sides = [...new Set([course.side, ...course.sections.map(sideOfSection)])];
  return sides
    .flatMap((side) =>
      [true, false].map((core) => ({
        side,
        core,
        sections: course.sections.filter((section) => sideOfSection(section) === side && isCore(section) === core),
      })),
    )
    .map((part) => ({ ...part, lessons: part.sections.flatMap((section) => section.lessons) }))
    .filter((part) => part.lessons.length);
}

export const dueItems = (course: Course, progress: ProgressMap, now = Date.now()): Item[] =>
  allLessons(course).flatMap((lesson) => lesson.steps.filter((step) => !lesson.uses?.includes(step.id) && isDue(step, progress, now)).map((step) => ({ lesson, step })));

/** Share of finished steps, 0 to 1. */
export function shareDone(steps: Step[], progress: ProgressMap): number {
  return steps.length ? steps.filter((step) => progress[step.id]?.done).length / steps.length : 0;
}

/** When the player was last in a lesson. A step can stand in several, so only the runs made in this one count. */
export const touched = (lesson: Lesson, progress: ProgressMap): number =>
  Math.max(0, ...lesson.steps.map((step) => (progress[step.id]?.lesson === lesson.id ? progress[step.id].at : 0)));

/**
 * The lesson to go on with: the one after the lesson worked on last, then what is left before it in the same part,
 * then the rest of the course. New steps in old lessons must not throw the player back.
 */
export function nextLesson(course: Course, progress: ProgressMap): Lesson | undefined {
  const parts = partsOf(course).map((part) => part.lessons);
  const last = parts.flat().reduce<Lesson | undefined>((best, lesson) => (touched(lesson, progress) > (best ? touched(best, progress) : 0) ? lesson : best), undefined);
  const part = parts.find((lessons) => last && lessons.includes(last)) ?? [];
  const after = part.slice(last && part.indexOf(last));
  return [...after, ...part, ...parts.flat()].find((lesson) => shareDone(lesson.steps, progress) < 1);
}

/** Where to open a lesson: its first unfinished step, or the start if everything is done. */
export const firstOpen = (steps: Step[], progress: ProgressMap): number =>
  Math.max(0, steps.findIndex((step) => !progress[step.id]?.done));

/** A puzzle in the form of a line, so that both are played the same way. */
export function puzzleMoves(step: PuzzleStep): CourseMove[] {
  const chess = new Chess(step.fen);
  return step.solution.map((san, i) => {
    const move = chess.move(san);
    return { san: move.san, uci: move.lan, fen: chess.fen(), wrong: i === 0 ? step.wrong : undefined };
  });
}

/** The way to every move of a tree, a move before its side lines. */
export function pathsOf(moves: CourseMove[], before: CourseMove[] = []): CourseMove[][] {
  return moves.flatMap((move, i) => {
    const lead = [...before, ...moves.slice(0, i)];
    return [[...lead, move], ...(move.variations ?? []).flatMap((side) => pathsOf(side, lead))];
  });
}

/** «5.» before a white move, «5...» before a black one where the number is needed. */
export function plyNumber(before: string, force: boolean): string {
  const [, turn, , , , full] = before.split(' ');
  return turn === 'w' ? `${full}.` : force ? `${full}...` : '';
}
