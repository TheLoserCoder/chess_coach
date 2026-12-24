import type { Course, CourseMove } from '../../lib/course';
import type { Item } from '../../lib/lesson';
import { numbered } from '../../lib/uci';

const told = (start: string, moves: CourseMove[]) => {
  const comments = moves.filter((move) => move.comment).map((move) => `${move.san}: ${move.comment}`);
  return [`Линия: ${numbered(start, moves.map((move) => move.san))}.`, ...comments].join('\n');
};

/** A step of a lesson in words, for a teacher who has not read the course. */
export function describe(course: Course, { lesson, step }: Item): string {
  const parts = [`Модуль «${course.title}», урок «${lesson.title}».`, step.title && `Шаг «${step.title}».`];
  if (step.type === 'text') parts.push('Ученик читает статью.');
  if (step.type === 'line') parts.push(step.play ? `Ученик вспоминает линию за ${step.play === 'white' ? 'белых' : 'чёрных'}, ответ сразу не называйте.` : 'Ученик смотрит линию с пояснениями.', told(step.fen, step.moves));
  if (step.type === 'puzzle') parts.push(`Ученик решает задачу, решение сразу не называйте. Решение: ${step.solution.join(' ')}.`, step.explain);
  if (step.type === 'play') parts.push(`Ученик играет против Maia ${step.rating}. Цель: ${step.goal}.`);
  if (step.text) parts.push(`Текст шага: ${step.text}`);
  return parts.filter(Boolean).join('\n');
}
