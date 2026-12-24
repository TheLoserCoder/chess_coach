import type { Course } from '../../lib/course';
import { allLessons } from '../../lib/lesson';
import { START_FEN } from '../../lib/tree';
import { BoardPicture } from '../BoardPicture';

/** The first drawn position of the course is its picture. */
export function Cover({ course }: { course: Course }) {
  const fen = course.cover ?? allLessons(course).flatMap((lesson) => lesson.steps).find((item) => item.fen && item.fen !== START_FEN)?.fen;
  return <BoardPicture fen={fen ?? START_FEN} orientation={course.side === 'black' ? 'black' : 'white'} />;
}
