import type { CourseMove, Step } from './course';
import { pathsOf, puzzleMoves } from './lesson';

/** The run of a drill that was on the board. Moves are kept, not counts, because a course may change between two visits. */
export interface DrillSpot {
  moves: string[];
  help: number;
  mistakes: number;
  /** The finished run is already in the progress. */
  counted: boolean;
  /** The way into the tree «Что дальше». */
  walked: string[];
}

/** The move of a line or of one of its side lines the reader stopped at. */
export interface ReadingSpot {
  path: string[];
  at: number;
}

/** Where a lesson was left. Steps are found by id, so new steps in a course do not shift the place. */
export interface Place {
  step: string;
  /** What the step itself keeps. */
  spot?: unknown;
  time: number;
}

/** Places by course and lesson. */
export type Places = Record<string, Record<string, Place>>;

/** Older places are forgotten: the list goes to the other devices as a whole. */
const KEPT = 12;

export const ucis = (moves: CourseMove[]): string[] => moves.map((move) => move.uci);

/** How many moves from the start are still the same. */
export function matching(moves: CourseMove[], played: string[] = []): number {
  const differs = played.findIndex((uci, i) => moves[i]?.uci !== uci);
  return differs < 0 ? played.length : differs;
}

/** The way in a tree with exactly these moves. */
export const wayOf = (ways: CourseMove[][], played: string[] = []): CourseMove[] | undefined =>
  played.length ? ways.find((way) => way.length === played.length && matching(way, played) === played.length) : undefined;

/** The move of the main line that a side line replaces, counted from 1. */
export const branchAt = (main: CourseMove[], path: CourseMove[]): number => Math.min(main.length, matching(main, ucis(path)) + 1);

/** The way in a line and the move on it that a spot means today. */
export function readingAt(main: CourseMove[], spot?: ReadingSpot): { path: CourseMove[]; at: number } {
  if (!spot) return { path: main, at: 0 };
  const same = matching(main, spot.path);
  if (same === spot.path.length) return { path: main, at: Math.min(spot.at, main.length) };
  const way = wayOf(pathsOf(main), spot.path);
  return way ? { path: way, at: Math.min(spot.at, way.length) } : { path: main, at: Math.min(spot.at, same) };
}

/** The place in the showing of a line, if that is where it was left. Older places call it a guided run. */
export function teaches(spot?: ReadingSpot | (DrillSpot & { guided?: boolean })): ReadingSpot | undefined {
  if (!spot) return undefined;
  if ('path' in spot) return spot;
  return spot.guided ? { path: spot.moves, at: spot.moves.length } : undefined;
}

/** The end of a finished step: there the player stands when going back to it. */
export function endOfStep(step: Step): ReadingSpot | DrillSpot | undefined {
  if (step.type === 'line' && !step.play) return { path: ucis(step.moves), at: step.moves.length };
  if (step.type !== 'line' && step.type !== 'puzzle') return undefined;
  return { moves: ucis(step.type === 'line' ? step.moves : puzzleMoves(step)), help: 0, mistakes: 0, counted: true, walked: [] };
}

export function withPlace(places: Places, course: string, lesson: string, place: Place): Places {
  const old = places[course]?.[lesson];
  if (old?.step === place.step && JSON.stringify(old.spot) === JSON.stringify(place.spot)) return places;
  const lessons = Object.entries({ ...places[course], [lesson]: place }).sort(([, a], [, b]) => b.time - a.time);
  return { ...places, [course]: Object.fromEntries(lessons.slice(0, KEPT)) };
}

export function withoutPlace(places: Places, course: string, lesson: string): Places {
  const { [lesson]: _, ...rest } = places[course] ?? {};
  return { ...places, [course]: rest };
}

export function withoutCourse(places: Places, course: string): Places {
  const { [course]: _, ...rest } = places;
  return rest;
}

/** The lesson left last, with its time. */
export function lastPlace(places: Places, course: string): { lesson: string; time: number } | undefined {
  const [last] = Object.entries(places[course] ?? {}).filter(([lesson]) => !lesson.startsWith('~')).sort(([, a], [, b]) => b.time - a.time);
  return last && { lesson: last[0], time: last[1].time };
}
