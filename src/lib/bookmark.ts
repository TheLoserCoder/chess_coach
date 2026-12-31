import type { Course, Lesson, Side, Step } from './course';
import { readingAt, type ReadingSpot } from './place';
import { hasWords } from './shelf';
import { START_FEN } from './tree';

/** A position of the player's own, or a step of a lesson with the move it was left on. */
export interface Bookmark {
  /** One position and one step have one bookmark each, so the id is made of them. */
  id: string;
  title: string;
  /** What the picture shows. */
  fen: string;
  side: Side;
  /** When it was added, milliseconds. */
  at: number;
  /** The player's own. */
  tags: string[];
  /** Only for a step of a lesson. The names are kept as they were, so that the page needs no courses. */
  place?: { course: string; lesson: string; step: string; courseTitle: string; lessonTitle: string; spot?: ReadingSpot };
}

export const TITLE_LENGTH = 80;

/** The same pieces, turn, castling and en passant are the same position; the counters do not matter. */
export const positionId = (fen: string) => `position:${fen.split(' ').slice(0, 4).join(' ')}`;
export const stepId = (course: string, step: string) => `step:${course}/${step}`;

export function positionBookmark(title: string, fen: string, side: Side, at: number): Bookmark {
  const day = new Date(at).toLocaleDateString('ru', { day: 'numeric', month: 'long' });
  return { id: positionId(fen), title: title.trim() || `Позиция, ${day}`, fen, side, at, tags: [] };
}

/** `spot` is what the step itself keeps. Only reading comes back to its move: a task is started anew. */
export function stepBookmark(course: Course, lesson: Lesson, step: Step, spot: unknown, at: number): Bookmark {
  const reading = spot && typeof spot === 'object' && 'path' in spot ? (spot as ReadingSpot) : undefined;
  const start = step.fen ?? START_FEN;
  const { path, at: move } = readingAt(step.type === 'line' ? step.moves : [], reading, step.type === 'line' ? step.next : undefined);
  const side = step.type === 'play' ? step.side
    : step.type === 'puzzle' ? (start.split(' ')[1] === 'b' ? 'black' : 'white')
    : (step.type === 'line' && step.play) || step.orientation || 'white';
  return {
    id: stepId(course.id, step.id),
    title: (step.title ?? lesson.title).slice(0, TITLE_LENGTH),
    fen: path[move - 1]?.fen ?? start,
    side,
    at,
    tags: [],
    place: { course: course.id, lesson: lesson.id, step: step.id, courseTitle: course.title, lessonTitle: lesson.title, spot: reading },
  };
}

export type BookmarkKind = 'steps' | 'positions';
export const kindOf = ({ place }: Bookmark): BookmarkKind => (place ? 'steps' : 'positions');

export interface BookmarkFilter {
  text?: string;
  kind?: string;
  side?: string;
  /** The id of a course. */
  course?: string;
  tags?: string[];
}

/** The search looks at the title, the tags and the names of the course and the lesson. */
export function fits(bookmark: Bookmark, { text = '', kind, side, course, tags = [] }: BookmarkFilter): boolean {
  const { title, place } = bookmark;
  return (!kind || kindOf(bookmark) === kind)
    && (!side || bookmark.side === side)
    && (!course || place?.course === course)
    && tags.every((tag) => bookmark.tags.includes(tag))
    && hasWords(text, [title, ...bookmark.tags, place?.courseTitle ?? '', place?.lessonTitle ?? '']);
}
