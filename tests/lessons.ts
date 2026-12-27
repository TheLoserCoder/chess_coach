import { existsSync } from 'node:fs';
import path from 'node:path';

/** The folder with lessons, games and days that the tests look at: the branch `lessons`, or what COACH_LESSONS names. */
export const lessons = path.resolve(process.env.COACH_LESSONS ?? 'lessons');
if (!existsSync(lessons)) throw new Error('Нет папки с уроками. Выполните npm run lessons');
export const coursesDir = path.join(lessons, 'courses');
