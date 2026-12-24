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

const isDue = (step: Step, progress: ProgressMap, now: number): boolean =>
  isDrill(step) && !!progress[step.id]?.done && progress[step.id].due <= now;

export const allLessons = (course: Course): Lesson[] => course.sections.flatMap((section) => section.lessons);

/** The part to learn: the idea and the main moves. Everything else is for those who want to go deeper. */
export const isCore = (section: Section): boolean => section.kind === 'article' || section.kind === 'opening';

/** The two parts of a course, without empty ones. */
export const partsOf = (course: Course): { core: boolean; sections: Section[]; lessons: Lesson[] }[] =>
  [true, false]
    .map((core) => ({ core, sections: course.sections.filter((section) => isCore(section) === core) }))
    .map((part) => ({ ...part, lessons: part.sections.flatMap((section) => section.lessons) }))
    .filter((part) => part.lessons.length);

export const dueItems = (course: Course, progress: ProgressMap, now = Date.now()): Item[] =>
  allLessons(course).flatMap((lesson) => lesson.steps.filter((step) => isDue(step, progress, now)).map((step) => ({ lesson, step })));

/** Share of finished steps, 0 to 1. */
export function shareDone(steps: Step[], progress: ProgressMap): number {
  return steps.length ? steps.filter((step) => progress[step.id]?.done).length / steps.length : 0;
}

/** The first lesson with something left to do, the main part before the rest. */
export const nextLesson = (course: Course, progress: ProgressMap): Lesson | undefined =>
  partsOf(course).flatMap((part) => part.lessons).find((lesson) => shareDone(lesson.steps, progress) < 1);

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
