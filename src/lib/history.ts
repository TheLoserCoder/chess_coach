import type { Course, CourseMove } from './course';
import { allLessons } from './lesson';
import { START_FEN } from './tree';

/** Positions are the same when only the move counters differ. */
const keyOf = (fen: string): string => fen.split(' ').slice(0, 4).join(' ');

export interface Played {
  san: string;
  uci: string;
  fen: string;
}

/** Finds how the positions of a course are reached from the first move, using the lines of the course itself. */
export function createHistory(course: Course) {
  const edges = new Map<string, CourseMove[]>();
  const add = (moves: CourseMove[], start: string) => {
    let before = start;
    for (const move of moves) {
      edges.set(keyOf(before), [...(edges.get(keyOf(before)) ?? []), move]);
      for (const side of move.variations ?? []) add(side, before);
      before = move.fen;
    }
  };
  for (const lesson of allLessons(course)) for (const step of lesson.steps) if (step.type === 'line') add([...step.moves, ...(step.next ?? [])], step.fen);

  const paths = new Map<string, Played[]>([[keyOf(START_FEN), []]]);
  for (const [key, path] of paths) {
    for (const { san, uci, fen } of edges.get(key) ?? []) if (!paths.has(keyOf(fen))) paths.set(keyOf(fen), [...path, { san, uci, fen }]);
  }
  const pathTo = (fen: string): Played[] | undefined => paths.get(keyOf(fen));

  /** Positions between two positions of the course: moves taken back, then moves made. The target comes last. */
  const route = (from: string, to: string): { fen: string; uci?: string }[] => {
    const [back, forth] = [pathTo(from), pathTo(to)];
    if (!back || !forth || keyOf(from) === keyOf(to)) return [];
    let shared = 0;
    while (shared < back.length && shared < forth.length && back[shared].fen === forth[shared].fen) shared++;
    const undone = back.slice(shared).map((_, i) => back[back.length - 2 - i] ?? { fen: START_FEN });
    return [...undone, ...forth.slice(shared)];
  };
  /** Other positions of the course for texts that speak of them, those that share the most moves first. */
  const around = (fen: string): string[] => {
    const here = new Set(pathTo(fen)?.map((move) => move.fen));
    const shared = (path: Played[]) => path.filter((move) => here.has(move.fen)).length;
    return [...paths.values()]
      .filter((path) => path.length)
      .map((path) => ({ fen: path[path.length - 1].fen, shared: shared(path) }))
      .sort((a, b) => b.shared - a.shared)
      .map((position) => position.fen);
  };
  return { pathTo, route, around };
}

export type History = ReturnType<typeof createHistory>;
