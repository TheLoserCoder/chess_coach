import { expect, test } from 'vitest';
import { fits, positionBookmark, positionId, stepBookmark } from '../src/lib/bookmark';
import type { Course, CourseMove, Lesson, Step } from '../src/lib/course';

const move = (uci: string, variations?: CourseMove[][]): CourseMove => ({ uci, san: uci, fen: `after ${uci}`, variations });
const course = { id: 'c', title: 'Курс' } as Course;
const lesson = { id: 'l', title: 'Урок' } as Lesson;

test('the counters of a position do not make another bookmark', () => {
  expect(positionId('8/8 w - - 0 1')).toBe(positionId('8/8 w - - 5 30'));
  expect(positionId('8/8 w - - 0 1')).not.toBe(positionId('8/8 b - - 0 1'));
  expect(positionBookmark('  ', '8/8 w - - 0 1', 'white', 0).title).toMatch(/^Позиция, /);
});

test('a line comes back to its move, also in a side line; a task starts anew', () => {
  const line = { id: 's', type: 'line', title: 'Раздел', fen: 'start w', orientation: 'black', moves: [move('e2e4'), move('e7e5', [[move('c7c5')]])] } as Step;
  const spot = { path: ['e2e4', 'c7c5'], at: 2 };
  expect(stepBookmark(course, lesson, line, spot, 1)).toMatchObject({ id: 'step:c/s', title: 'Раздел', fen: 'after c7c5', side: 'black', place: { lesson: 'l', spot } });
  const played = stepBookmark(course, lesson, line, { moves: ['e2e4'], counted: true }, 1);
  expect(played.fen).toBe('start w');
  expect(played.place!.spot).toBeUndefined();
  expect(stepBookmark(course, lesson, { id: 'p', type: 'puzzle', fen: 'x b', solution: [], hints: [] }, undefined, 1)).toMatchObject({ title: 'Урок', side: 'black' });
});

test('the search and the filters go together', () => {
  const own = { ...positionBookmark('Жертва на f7', '8/8 w - - 0 1', 'white', 0), tags: ['Атака'] };
  const step = stepBookmark({ ...course, title: 'Чёрный Тракслер' } as Course, lesson, { id: 't', type: 'text', text: '', orientation: 'black' }, undefined, 0);
  expect(fits(own, {})).toBe(true);
  expect(fits(own, { text: ' атака  f7' })).toBe(true);
  expect(fits(own, { text: 'атака g7' })).toBe(false);
  expect(fits(own, { kind: 'positions', side: 'white', tags: ['Атака'] })).toBe(true);
  expect(fits(own, { course: 'c' })).toBe(false);
  expect(fits(step, { text: 'черный', kind: 'steps', side: 'black', course: 'c' })).toBe(true);
  expect(fits(step, { tags: ['Атака'] })).toBe(false);
});
